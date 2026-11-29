package com.journeygo.security.oauth2;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.authentication.SimpleUrlAuthenticationFailureHandler;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.util.Optional;

/**
 * Xử lý thất bại khi xác thực OAuth2 (Google) không thành công.
 *
 * <p>⚠️ SECURITY (SEC-02): redirect URI trong cookie nay được ký HMAC ⇒ phải xác thực
 * trước khi dùng, tránh open redirect. Nếu cookie không hợp lệ ⇒ dùng URI mặc định.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class OAuth2AuthenticationFailureHandler extends SimpleUrlAuthenticationFailureHandler {

    private final HttpCookieOAuth2AuthorizationRequestRepository httpCookieOAuth2AuthorizationRequestRepository;
    private final OAuth2RedirectUriValidator redirectUriValidator;

    @Value("${app.oauth2.default-redirect-uri:http://localhost:3000/oauth2/redirect}")
    private String defaultRedirectUri;

    @Override
    public void onAuthenticationFailure(HttpServletRequest request,
                                        HttpServletResponse response,
                                        AuthenticationException exception) throws IOException {
        String targetUrl = resolveRedirectUri(request);

        log.warn("OAuth2 đăng nhập thất bại: {}", exception.getMessage());

        targetUrl = UriComponentsBuilder.fromUriString(targetUrl)
                .queryParam("error", exception.getLocalizedMessage())
                .build().toUriString();

        httpCookieOAuth2AuthorizationRequestRepository.removeAuthorizationRequestCookies(request, response);

        getRedirectStrategy().sendRedirect(request, response, targetUrl);
    }

    /**
     * Đọc redirect URI từ cookie (có xác thực chữ ký HMAC) và kiểm tra nó nằm trong
     * danh sách được phép.
     */
    private String resolveRedirectUri(HttpServletRequest request) {
        Optional<String> signedRedirectUri = CookieUtils.getCookie(request,
                        HttpCookieOAuth2AuthorizationRequestRepository.REDIRECT_URI_PARAM_COOKIE_NAME)
                .map(Cookie::getValue)
                .map(this::readSignedRedirectUri)
                .flatMap(opt -> opt);

        return signedRedirectUri.filter(redirectUriValidator::isAuthorized)
                .orElse(defaultRedirectUri);
    }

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
}
