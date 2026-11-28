package com.journeygo.modules.auth.service;

import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.auth.repository.RefreshTokenRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (SESSION-01): logic quản lý phiên đăng nhập.
 */
@ExtendWith(MockitoExtension.class)
class SessionServiceTest {

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @InjectMocks
    private SessionService sessionService;

    private User user;

    @BeforeEach
    void setUp() {
        user = User.builder()
                .id(42L)
                .email("admin@journeygo.com")
                .fullName("Admin")
                .build();
    }

    @Test
    @DisplayName("SESSION-01: sessionId moi la chuoi ngau nhien khong trung lap")
    void newSessionIdIsUnique() {
        String a = sessionService.newSessionId();
        String b = sessionService.newSessionId();

        assertNotNull(a);
        assertNotNull(b);
        assertEquals(64, a.length(), "sessionId phai la 32 byte hex (64 ky tu)");
        assertFalse(a.equals(b));
    }

    @Test
    @DisplayName("SESSION-01: Login WEB => thu hoi phien WEB cu + gan sessionId moi")
    void startWebSessionRevokesPreviousWebSessions() {
        when(refreshTokenRepository.revokeUserTokensByClientType(user, ClientType.WEB)).thenReturn(2);

        String sessionId = sessionService.startSession(user, ClientType.WEB);

        assertNotNull(sessionId);
        assertEquals(sessionId, user.getWebSessionId());
        verify(refreshTokenRepository).revokeUserTokensByClientType(user, ClientType.WEB);
    }

    @Test
    @DisplayName("SESSION-01: Login MOBILE => KHONG thu hoi phien Web, KHONG gan sessionId")
    void startMobileSessionDoesNotTouchWebSessions() {
        String sessionId = sessionService.startSession(user, ClientType.MOBILE);

        assertNull(sessionId);
        assertNull(user.getWebSessionId());
        verify(refreshTokenRepository, never()).revokeUserTokensByClientType(any(), any());
    }

    @Test
    @DisplayName("SESSION-01: UNKNOWN => KHONG thu hoi phien (fail-safe)")
    void startUnknownSessionDoesNotTouchWebSessions() {
        String sessionId = sessionService.startSession(user, ClientType.UNKNOWN);

        assertNull(sessionId);
        assertNull(user.getWebSessionId());
        verify(refreshTokenRepository, never()).revokeUserTokensByClientType(any(), any());
    }

    @Test
    @DisplayName("SESSION-01: sessionId khop voi users.web_session_id => phien con hieu luc")
    void isSessionValidWhenMatches() {
        user.setWebSessionId("session-live");

        assertTrue(sessionService.isSessionValid("session-live", user));
    }

    @Test
    @DisplayName("SESSION-01: sessionId lech voi users.web_session_id => phien da bi da")
    void isSessionInvalidWhenMismatched() {
        user.setWebSessionId("session-new");

        assertFalse(sessionService.isSessionValid("session-old", user));
    }

    @Test
    @DisplayName("SESSION-01: user chua co phien Web => token co sid bi tu choi")
    void isSessionInvalidWhenNoWebSession() {
        assertFalse(sessionService.isSessionValid("session-anything", user));
    }

    @Test
    @DisplayName("SESSION-01: token khong co sid (mobile) => khong ap dung chinh sach phien")
    void isSessionValidWhenNoSidInToken() {
        assertTrue(sessionService.isSessionValid(null, user));
        assertTrue(sessionService.isSessionValid("", user));
    }

    @Test
    @DisplayName("SESSION-01: revokeCurrentWebSession => xoa web_session_id + thu hoi phien WEB")
    void revokeCurrentWebSession() {
        user.setWebSessionId("session-x");

        sessionService.revokeCurrentWebSession(user);

        assertNull(user.getWebSessionId());
        verify(refreshTokenRepository).revokeUserTokensByClientType(user, ClientType.WEB);
    }
}
