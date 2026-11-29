package com.journeygo.security;

import com.journeygo.modules.auth.service.SessionService;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (SESSION-01): filter phải từ chối access token của phiên đã bị đá.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class JwtAuthenticationFilterSessionTest {

    @Mock
    private JwtTokenProvider tokenProvider;

    @Mock
    private CustomUserDetailsService customUserDetailsService;

    @Mock
    private com.journeygo.modules.auth.service.TokenBlacklistService tokenBlacklistService;

    @Mock
    private SessionService sessionService;

    @Mock
    private FilterChain filterChain;

    private JwtAuthenticationFilter filter;

    @BeforeEach
    void setUp() {
        filter = new JwtAuthenticationFilter(tokenProvider, customUserDetailsService,
                tokenBlacklistService, sessionService);
        SecurityContextHolder.clearContext();
    }

    private MockHttpServletRequest requestWithToken() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/bookings");
        request.addHeader("Authorization", "Bearer token-abc");
        return request;
    }

    private UserPrincipal principal(String webSessionId) {
        User user = User.builder()
                .id(1L)
                .email("admin@journeygo.com")
                .fullName("Admin")
                .role(new Role(Role.ADMIN, "Admin"))
                .active(true)
                .build();
        user.setWebSessionId(webSessionId);
        return UserPrincipal.create(user);
    }

    @Test
    @DisplayName("Access token khớp webSessionId => xác thực thành công")
    void validSessionIsAuthenticated() throws Exception {
        when(tokenProvider.validateToken(anyString())).thenReturn(true);
        when(tokenProvider.getUsernameFromToken(anyString())).thenReturn("admin@journeygo.com");
        when(tokenProvider.getSessionIdFromToken(anyString())).thenReturn("sid-1");
        when(customUserDetailsService.loadUserByUsername(anyString())).thenReturn(principal("sid-1"));

        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(requestWithToken(), response, filterChain);

        assertNotNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    @DisplayName("Access token lệch webSessionId (đăng nhập ở nơi khác) => KHÔNG xác thực + đánh dấu revoked")
    void revokedSessionIsRejected() throws Exception {
        when(tokenProvider.validateToken(anyString())).thenReturn(true);
        when(tokenProvider.getUsernameFromToken(anyString())).thenReturn("admin@journeygo.com");
        when(tokenProvider.getSessionIdFromToken(anyString())).thenReturn("sid-OLD");
        when(customUserDetailsService.loadUserByUsername(anyString())).thenReturn(principal("sid-NEW"));

        MockHttpServletRequest request = requestWithToken();
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, filterChain);

        assertNull(SecurityContextHolder.getContext().getAuthentication());
        assertNotNull(request.getAttribute(SessionService.REQUEST_ATTR_SESSION_REVOKED));
    }

    @Test
    @DisplayName("Token không có claim sid (mobile) => không áp dụng chính sách phiên")
    void tokenWithoutSidIsAccepted() throws Exception {
        when(tokenProvider.validateToken(anyString())).thenReturn(true);
        when(tokenProvider.getUsernameFromToken(anyString())).thenReturn("admin@journeygo.com");
        when(tokenProvider.getSessionIdFromToken(anyString())).thenReturn(null);
        when(customUserDetailsService.loadUserByUsername(anyString())).thenReturn(principal(null));

        MockHttpServletRequest request = requestWithToken();
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, filterChain);

        assertNotNull(SecurityContextHolder.getContext().getAuthentication());
        assertNull(request.getAttribute(SessionService.REQUEST_ATTR_SESSION_REVOKED));
    }
}
