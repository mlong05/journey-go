package com.journeygo.security.oauth2;

import com.journeygo.modules.user.entity.AuthProvider;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.authentication.SimpleUrlAuthenticationSuccessHandler;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.util.Optional;
import java.util.UUID;

/**
 * Xử lý thành công sau khi người dùng xác thực qua OAuth2 (Google).
 *
 * <p>⚠️ SECURITY (SEC-02) — các lỗ hổng đã vá ở đây:
 * <ol>
 *   <li><b>Role escalation</b>: TRƯỚC đây đọc cookie {@code role} do client tự truyền
 *       ({@code ?role=CONTENT_PROVIDER}) rồi gán role đó cho tài khoản MỚI tạo.
 *       ⇒ Nay <b>luôn</b> tạo tài khoản với role {@code TOURIST}. Muốn làm đối tác thì
 *       đi qua luồng {@code /api/v1/partner-applications} (Admin duyệt).</li>
 *   <li><b>Không kiểm tra email_verified</b>: ⇒ Nay chỉ chấp nhận tài khoản Google đã
 *       xác minh email, tránh chiếm đoạt tài khoản trước xác thực (pre-account takeover).</li>
 *   <li><b>Lộ token qua URL</b>: ⇒ Nay chuyển hướng với {@code ?code=<mã một lần>};
 *       client POST mã đó để nhận token (xem {@link OAuth2AuthorizationCodeService}).</li>
 *   <li><b>Redirect URI không chặt</b>: ⇒ Nay so khớp cả scheme/host/port/path
 *       (xem {@link OAuth2RedirectUriValidator}).</li>
 * </ol>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class OAuth2AuthenticationSuccessHandler extends SimpleUrlAuthenticationSuccessHandler {

    private final UserRepository userRepository;
    private final com.journeygo.modules.user.repository.RoleRepository roleRepository;
    @org.springframework.context.annotation.Lazy
    private final PasswordEncoder passwordEncoder;
    private final HttpCookieOAuth2AuthorizationRequestRepository httpCookieOAuth2AuthorizationRequestRepository;
    private final OAuth2AuthorizationCodeService authorizationCodeService;
    private final OAuth2RedirectUriValidator redirectUriValidator;

    @Value("${app.oauth2.default-redirect-uri:http://localhost:3000/oauth2/redirect}")
    private String defaultRedirectUri;

    @Override
    public void onAuthenticationSuccess(HttpServletRequest request,
                                        HttpServletResponse response,
                                        Authentication authentication) throws IOException {
        String targetUrl = determineTargetUrl(request, response, authentication);

        if (response.isCommitted()) {
            log.debug("Response đã được commit, không thể redirect đến: {}", targetUrl);
            return;
        }

        clearAuthenticationAttributes(request);
        cleanupOAuth2Cookies(request, response);
        getRedirectStrategy().sendRedirect(request, response, targetUrl);
    }

    protected String determineTargetUrl(HttpServletRequest request,
                                        HttpServletResponse response,
                                        Authentication authentication) {
        String targetUrl = resolveRedirectUri(request);

        OAuth2User oAuth2User = (OAuth2User) authentication.getPrincipal();
        String email = (String) oAuth2User.getAttributes().get("email");
        String name = (String) oAuth2User.getAttributes().get("name");
        String picture = (String) oAuth2User.getAttributes().get("picture");
        String sub = (String) oAuth2User.getAttributes().get("sub");

        if (email == null || email.isBlank()) {
            return buildErrorUrl(targetUrl, "Email không tìm thấy từ tài khoản Google");
        }

        // ⚠️ SECURITY: chỉ chấp nhận email ĐÃ xác minh — tránh chiếm đoạt tài khoản
        // trước khi chủ tài khoản xác minh email (pre-account takeover).
        if (!isEmailVerified(oAuth2User)) {
            log.warn("[OAuth2] Từ chối đăng nhập: email Google chưa được xác minh (email={}).", email);
            return buildErrorUrl(targetUrl, "Email của tài khoản Google chưa được xác minh");
        }

        email = email.toLowerCase().trim();

        User user = userRepository.findByEmail(email).orElse(null);
        Long userId;
        if (user == null) {
            // ⚠️ SECURITY: tài khoản tạo qua OAuth2 LUÔN là TOURIST.
            // Không đọc role từ cookie/param ⇒ chặn leo thang quyền CONTENT_PROVIDER.
            Role userRole = roleRepository.findByName(Role.TOURIST)
                    .orElseGet(() -> roleRepository.save(new Role(Role.TOURIST, "Khách du lịch")));

            user = User.builder()
                    .email(email)
                    .fullName(name != null && !name.isBlank() ? name : email.split("@")[0])
                    .password(passwordEncoder.encode(UUID.randomUUID().toString()))
                    .role(userRole)
                    .authProvider(AuthProvider.GOOGLE)
                    .providerId(sub)
                    .avatarUrl(picture)
                    .active(true)
                    .build();
            user = userRepository.save(user);
            log.info("Đã tạo mới tài khoản Google OAuth2 cho email: {} với role: {}", email, Role.TOURIST);
            userId = user != null ? user.getId() : null;
            if (userId == null) {
                return buildErrorUrl(targetUrl, "Không tạo được tài khoản, vui lòng thử lại");
            }
        } else {
            if (!user.isActive()) {
                return buildErrorUrl(targetUrl, "Tài khoản của bạn đã bị vô hiệu hóa");
            }
            // Cập nhật thông tin avatar hoặc providerId nếu còn thiếu
            boolean modified = false;
            if (user.getAvatarUrl() == null && picture != null) {
                user.setAvatarUrl(picture);
                modified = true;
            }
            if (user.getProviderId() == null && sub != null) {
                user.setProviderId(sub);
                modified = true;
            }
            if (modified) {
                // Giữ lại tham chiếu tới user gốc: save() có thể trả về entity khác
                // (hoặc null trong môi trường test) ⇒ không phụ thuộc vào giá trị trả về.
                userRepository.save(user);
            }
            userId = user.getId();
        }

        // ⚠️ SECURITY: không truyền JWT trên URL. Chỉ truyền mã một lần, ngắn hạn.
        String code = authorizationCodeService.issueCode(userId);
        return UriComponentsBuilder.fromUriString(targetUrl)
                .queryParam("code", code)
                .build().toUriString();
    }

    /**
     * Đọc email_verified từ attributes OAuth2.
     *
     * <p>Google trả về boolean {@code true}/{@code "true"}. Nếu provider KHÔNG cung cấp
     * trường này ⇒ không coi là đã xác minh (fail-closed).
     */
    private boolean isEmailVerified(OAuth2User oAuth2User) {
        Object value = oAuth2User.getAttributes().get("email_verified");
        if (value == null) {
            return false;
        }
        if (value instanceof Boolean bool) {
            return bool;
        }
        return Boolean.parseBoolean(String.valueOf(value));
    }

    /**
     * Xác định URL chuyển hướng sau đăng nhập, chỉ dùng giá trị trong danh sách cho phép.
     */
    private String resolveRedirectUri(HttpServletRequest request) {
        Optional<String> redirectUri = CookieUtils.getCookie(request,
                        HttpCookieOAuth2AuthorizationRequestRepository.REDIRECT_URI_PARAM_COOKIE_NAME)
                .map(Cookie::getValue)
                // Cookie redirect_uri nay được ký HMAC ⇒ phải xác thực trước khi dùng.
                .map(this::readSignedRedirectUri)
                .flatMap(opt -> opt);

        return redirectUri.filter(redirectUriValidator::isAuthorized).orElse(defaultRedirectUri);
    }

    /**
     * Đọc & xác thực chữ ký của cookie {@code redirect_uri}.
     *
     * @return giá trị redirect URI nếu chữ ký hợp lệ; rỗng nếu không.
     */
    private Optional<String> readSignedRedirectUri(String cookieValue) {
        try {
            Cookie signedCookie = new Cookie(
                    HttpCookieOAuth2AuthorizationRequestRepository.REDIRECT_URI_PARAM_COOKIE_NAME, cookieValue);
            return Optional.ofNullable(CookieUtils.deserialize(signedCookie, String.class));
        } catch (IllegalArgumentException e) {
            log.warn("[OAuth2] Cookie redirect_uri không hợp lệ: {}", e.getMessage());
            return Optional.empty();
        }
    }

    private String buildErrorUrl(String targetUrl, String message) {
        return UriComponentsBuilder.fromUriString(targetUrl)
                .queryParam("error", message)
                .build().toUriString();
    }

    /**
     * Xoá cookie luồng OAuth2 sau khi dùng xong.
     */
    protected void cleanupOAuth2Cookies(HttpServletRequest request, HttpServletResponse response) {
        httpCookieOAuth2AuthorizationRequestRepository.removeAuthorizationRequestCookies(request, response);
    }
}
