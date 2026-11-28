package com.journeygo.security.oauth2;

import com.nimbusds.oauth2.sdk.util.StringUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.oauth2.client.web.AuthorizationRequestRepository;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.stereotype.Component;

/**
 * Lưu {@link OAuth2AuthorizationRequest} trong cookie của trình duyệt.
 *
 * <p>⚠️ SECURITY (SEC-01): payload cookie nay là <b>JSON + chữ ký HMAC-SHA256</b>
 * (xem {@link CookieUtils}) ⇒ không còn deserialization Java ⇒ chặn RCE/DoS
 * qua cookie do client tự chế.
 *
 * <p>⚠️ SECURITY (SEC-02 / role escalation): TRƯỚC đây cookie {@code role} cho phép client
 * tự truyền {@code ?role=CONTENT_PROVIDER} và backend dùng để gán role khi tạo tài khoản
 * ⇒ leo thang quyền. <b>Đã gỡ hoàn toàn</b>: cookie {@code role} không còn được đọc/ghi.
 * Tài khoản tạo qua OAuth2 luôn là {@code TOURIST}; muốn thành đối tác thì đi qua
 * luồng {@code /api/v1/partner-applications} (Admin duyệt).
 */
@Slf4j
@Component
public class HttpCookieOAuth2AuthorizationRequestRepository
        implements AuthorizationRequestRepository<OAuth2AuthorizationRequest> {

    public static final String OAUTH2_AUTHORIZATION_REQUEST_COOKIE_NAME = "oauth2_auth_request";
    public static final String REDIRECT_URI_PARAM_COOKIE_NAME = "redirect_uri";

    /**
     * ⚠️ SECURITY: hằng số cũ của cookie {@code role} — GIỮ lại để các cookie cũ đã set
     * trước khi deploy bị xoá sạch, nhưng KHÔNG còn được đọc để quyết định vai trò.
     */
    public static final String ROLE_PARAM_COOKIE_NAME = "role";

    private static final int COOKIE_EXPIRE_SECONDS = CookieUtils.OAUTH2_COOKIE_EXPIRE_SECONDS;

    @Override
    public OAuth2AuthorizationRequest loadAuthorizationRequest(HttpServletRequest request) {
        return CookieUtils.getCookie(request, OAUTH2_AUTHORIZATION_REQUEST_COOKIE_NAME)
                .map(cookie -> {
                    try {
                        OAuth2AuthorizationRequestPayload payload =
                                CookieUtils.deserialize(cookie, OAuth2AuthorizationRequestPayload.class);
                        return payload.toAuthorizationRequest();
                    } catch (IllegalArgumentException e) {
                        // Cookie hỏng / bị sửa / không đúng định dạng ⇒ coi như không có
                        // authorization request ⇒ Spring bắt đầy lại luồng OAuth2.
                        log.warn("[OAuth2] Cookie authorization request không hợp lệ ({}): {}",
                                e.getMessage(), e.getClass().getSimpleName());
                        return null;
                    }
                })
                .orElse(null);
    }

    @Override
    public void saveAuthorizationRequest(OAuth2AuthorizationRequest authorizationRequest,
                                         HttpServletRequest request,
                                         HttpServletResponse response) {
        if (authorizationRequest == null) {
            clearCookies(request, response);
            return;
        }

        OAuth2AuthorizationRequestPayload payload =
                OAuth2AuthorizationRequestPayload.from(authorizationRequest);
        CookieUtils.addCookie(request, response, OAUTH2_AUTHORIZATION_REQUEST_COOKIE_NAME,
                CookieUtils.serialize(payload), COOKIE_EXPIRE_SECONDS);

        // Redirect URI sau khi đăng nhập: ký HMAC để client không thể sửa thành URL khác.
        String redirectUriAfterLogin = request.getParameter(REDIRECT_URI_PARAM_COOKIE_NAME);
        if (StringUtils.isNotBlank(redirectUriAfterLogin)) {
            CookieUtils.addCookie(request, response, REDIRECT_URI_PARAM_COOKIE_NAME,
                    CookieUtils.serialize(redirectUriAfterLogin.trim()), COOKIE_EXPIRE_SECONDS);
        }

        // ⚠️ SECURITY: KHÔNG ghi cookie `role` nữa — không còn đường tự nâng quyền.
    }

    @Override
    public OAuth2AuthorizationRequest removeAuthorizationRequest(HttpServletRequest request,
                                                                 HttpServletResponse response) {
        return this.loadAuthorizationRequest(request);
    }

    /**
     * Xoá toàn bộ cookie của luồng OAuth2 (gồm cookie {@code role} cũ để dọn dẹp).
     */
    public void removeAuthorizationRequestCookies(HttpServletRequest request, HttpServletResponse response) {
        clearCookies(request, response);
    }

    private void clearCookies(HttpServletRequest request, HttpServletResponse response) {
        CookieUtils.deleteCookie(request, response, OAUTH2_AUTHORIZATION_REQUEST_COOKIE_NAME);
        CookieUtils.deleteCookie(request, response, REDIRECT_URI_PARAM_COOKIE_NAME);
        // Dọn cookie `role` cũ (đã phát sinh từ bản deploy trước) cho tới khi hết hạn.
        CookieUtils.deleteCookie(request, response, ROLE_PARAM_COOKIE_NAME);
    }
}
