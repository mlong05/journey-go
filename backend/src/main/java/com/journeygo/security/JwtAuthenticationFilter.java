package com.journeygo.security;

import com.journeygo.modules.auth.service.SessionService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Date;

@Slf4j
@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtTokenProvider tokenProvider;
    private final CustomUserDetailsService customUserDetailsService;
    private final com.journeygo.modules.auth.service.TokenBlacklistService tokenBlacklistService;
    /** ⚠️ SECURITY (SESSION-01): kiểm tra phiên đăng nhập còn hiệu lực hay không. */
    private final com.journeygo.modules.auth.service.SessionService sessionService;

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        try {
            String jwt = getJwtFromRequest(request);

            if (StringUtils.hasText(jwt) && tokenProvider.validateToken(jwt)) {
                if (tokenBlacklistService.isBlacklisted(jwt)) {
                    log.warn("Token đã bị thu hồi / blacklist, từ chối xác thực");
                    filterChain.doFilter(request, response);
                    return;
                }

                String username = tokenProvider.getUsernameFromToken(jwt);
                UserDetails userDetails = customUserDetailsService.loadUserByUsername(username);

                // ⚠️ SECURITY (1.1.1): token CÒN HỢP LỆ nhưng tài khoản đã bị VÔ HIỆU HOÁ
                // (bị Admin khoá / bị xoá mềm) ⇒ phải từ chối xác thực.
                // Trước đây Spring Security KHÔNG tự gọi isEnabled() cho token đã cấp ⇒
                // tài khoản bị khoá vẫn dùng được token cũ tới khi hết hạn.
                if (!userDetails.isEnabled() || !userDetails.isAccountNonLocked()) {
                    log.warn("Tài khoản đã bị vô hiệu hóa — từ chối xác thực: {}", username);
                    filterChain.doFilter(request, response);
                    return;
                }

                // ⚠️ SECURITY (SESSION-01): token mang claim `sid` của phiên WEB.
                // Nếu `users.web_session_id` đã đổi (tài khoản đăng nhập ở nơi khác)
                // ⇒ phiên này đã bị đá ⇒ từ chối xác thực, buộc client đăng nhập lại.
                if (!isSessionStillValid(jwt, userDetails)) {
                    log.warn("Phiên đăng nhập đã bị thu hồi (đăng nhập ở nơi khác) — từ chối xác thực: {}", username);
                    // ⚠️ SECURITY (SESSION-01): đánh dấu request ⇒ JwtAuthenticationEntryPoint
                    // trả 401 kèm header `X-Session-Revoked` ⇒ frontend hiển thị đúng thông báo
                    // "đăng nhập ở nơi khác" thay vì "phiên hết hạn".
                    request.setAttribute(SessionService.REQUEST_ATTR_SESSION_REVOKED, Boolean.TRUE);
                    filterChain.doFilter(request, response);
                    return;
                }

                UsernamePasswordAuthenticationToken authentication =
                        new UsernamePasswordAuthenticationToken(userDetails, null, userDetails.getAuthorities());
                authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));

                SecurityContextHolder.getContext().setAuthentication(authentication);
            }
        } catch (Exception ex) {
            log.error("Không thể thiết lập xác thực người dùng trong security context: {}", ex.getMessage());
        }

        filterChain.doFilter(request, response);
    }

    /**
     * ⚠️ SECURITY (SESSION-01): kiểm tra phiên của access token còn hiệu lực.
     *
     * <p>Chỉ áp dụng cho token mang claim {@code sid} (phiên Web). Token không có
     * {@code sid} (mobile / token cũ) ⇒ không áp dụng chính sách phiên.
     *
     * <p>⚠️ SECURITY (BUG-SES-02): token LEGACY (không có {@code sid} VÀ không có
     * claim {@code ct}) được chấp nhận trong grace period
     * ({@link SessionService#LEGACY_TOKEN_GRACE_DAYS} ngày kể từ lúc cấp) để
     * người dùng không bị đăng xuất oan khi deploy. Sau thời hạn ⇒ từ chối ⇒
     * buộc đăng nhập lại (token mới có đầy đủ claim ⇒ áp dụng chính sách đầy đủ).
     */
    private boolean isSessionStillValid(String jwt, UserDetails userDetails) {
        String tokenSessionId = tokenProvider.getSessionIdFromToken(jwt);
        if (tokenSessionId == null || tokenSessionId.isBlank()) {
            // Token không mang claim sid.
            // ⇒ Nếu cũng KHÔNG có claim `ct` ⇒ đây là token LEGACY ⇒ áp dụng grace period.
            if (tokenProvider.getClientTypeFromToken(jwt) == com.journeygo.modules.auth.entity.enums.ClientType.UNKNOWN) {
                Date issuedAt = tokenProvider.getIssuedAtFromToken(jwt);
                boolean withinGrace = sessionService.isLegacyTokenWithinGracePeriod(
                        issuedAt == null ? null : issuedAt.toInstant());
                if (!withinGrace) {
                    log.warn("Token legacy đã quá hạn chuyển tiếp ({}) — buộc đăng nhập lại", issuedAt);
                }
                return withinGrace;
            }
            // Token MOBILE (có claim `ct=MOBILE`) ⇒ không áp dụng chính sách phiên.
            return true;
        }
        // Lấy webSessionId từ principal (đã load sẵn) ⇒ không query DB thêm lần nữa.
        String currentSessionId = (userDetails instanceof UserPrincipal principal)
                ? principal.getWebSessionId()
                : null;
        if (currentSessionId == null || currentSessionId.isBlank()) {
            // Không có phiên Web nào đang hoạt động ⇒ token này là của phiên đã bị đá.
            return false;
        }
        return currentSessionId.equals(tokenSessionId);
    }

    private String getJwtFromRequest(HttpServletRequest request) {
        String bearerToken = request.getHeader("Authorization");
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            return bearerToken.substring(7);
        }
        return null;
    }
}
