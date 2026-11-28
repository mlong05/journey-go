package com.journeygo.security;

import com.journeygo.modules.auth.service.SessionService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.AuthenticationException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * ⚠️ SECURITY (SESSION-01): entry point phải phân biệt "phiên bị đá" với "hết hạn".
 */
class JwtAuthenticationEntryPointTest {

    private final JwtAuthenticationEntryPoint entryPoint = new JwtAuthenticationEntryPoint();

    @Test
    @DisplayName("401 thường (chưa đăng nhập / hết hạn): KHÔNG có header X-Session-Revoked")
    void normalUnauthorizedHasNoRevokedHeader() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/bookings");
        MockHttpServletResponse response = new MockHttpServletResponse();

        entryPoint.commence(request, response, new AuthenticationException("x") { });

        assertEquals(401, response.getStatus());
        assertNull(response.getHeader(JwtAuthenticationEntryPoint.SESSION_REVOKED_HEADER));
        assertNotNull(response.getContentAsString());
    }

    @Test
    @DisplayName("401 do phiên bị đá: CÓ header X-Session-Revoked=true")
    void revokedSessionHasRevokedHeader() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/bookings");
        request.setAttribute(SessionService.REQUEST_ATTR_SESSION_REVOKED, Boolean.TRUE);
        MockHttpServletResponse response = new MockHttpServletResponse();

        entryPoint.commence(request, response, new AuthenticationException("x") { });

        assertEquals(401, response.getStatus());
        assertEquals("true", response.getHeader(JwtAuthenticationEntryPoint.SESSION_REVOKED_HEADER));
    }
}
