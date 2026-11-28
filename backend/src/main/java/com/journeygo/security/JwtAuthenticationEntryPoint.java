package com.journeygo.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.journeygo.common.dto.ApiResponse;
import com.journeygo.common.i18n.Messages;
import com.journeygo.modules.auth.service.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.stereotype.Component;

import java.io.IOException;

/**
 * Trả 401 cho các request không được xác thực.
 *
 * <p>⚠️ SECURITY (SESSION-01): nếu {@code JwtAuthenticationFilter} đã đánh dấu
 * request là "phiên bị thu hồi vì đăng nhập ở nơi khác" ⇒ trả kèm header
 * {@code X-Session-Revoked: true} ⇒ client hiển thị đúng thông báo và chuyển về
 * trang đăng nhập thay vì báo nhầm "phiên hết hạn".
 */
@Component
public class JwtAuthenticationEntryPoint implements AuthenticationEntryPoint {

    /** Header báo cho client: phiên đã bị thu hồi (đăng nhập ở nơi khác). */
    public static final String SESSION_REVOKED_HEADER = "X-Session-Revoked";

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Override
    public void commence(HttpServletRequest request,
                         HttpServletResponse response,
                         AuthenticationException authException) throws IOException {

        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);

        boolean sessionRevoked = Boolean.TRUE.equals(
                request.getAttribute(SessionService.REQUEST_ATTR_SESSION_REVOKED));

        // Chạy trong filter chain (trước DispatcherServlet) ⇒ đọc ngôn ngữ trực tiếp từ request.
        ApiResponse<Object> apiResponse = ApiResponse.error(
                HttpServletResponse.SC_UNAUTHORIZED,
                sessionRevoked
                        ? Messages.get(request, "common.sessionRevoked")
                        : Messages.get(request, "common.sessionExpired")
        );

        if (sessionRevoked) {
            response.setHeader(SESSION_REVOKED_HEADER, "true");
        }

        response.getWriter().write(objectMapper.writeValueAsString(apiResponse));
    }
}
