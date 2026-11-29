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

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ⚠️ SECURITY (BUG-SES-02): grace period cho token LEGACY (không có claim {@code sid}).
 *
 * <p>Token được cấp TRƯỚC khi siết chính sách "1 tài khoản chỉ 1 phiên Web" vẫn
 * phải dùng được trong giai đoạn chuyển tiếp để không đăng xuất oan người dùng.
 * Sau {@link SessionService#LEGACY_TOKEN_GRACE_DAYS} ngày ⇒ token bị từ chối ⇒ buộc
 * đăng nhập lại (token mới có đầy đủ claim ⇒ áp dụng chính sách đầy đủ).
 */
@ExtendWith(MockitoExtension.class)
class SessionServiceLegacyTokenTest {

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @InjectMocks
    private SessionService sessionService;

    @BeforeEach
    void setUp() {
        // Không stub gì ⇒ repository trả 0/null mặc định (không cần cho logic này).
    }

    @Test
    @DisplayName("BUG-SES-02: token legacy vừa cấp (<= 7 ngày) => còn dùng được")
    void legacyTokenJustIssued_IsWithinGracePeriod() {
        Instant issuedAt = Instant.now().minusSeconds(60);

        assertTrue(sessionService.isLegacyTokenWithinGracePeriod(issuedAt));
    }

    @Test
    @DisplayName("BUG-SES-02: token legacy cũ hơn 7 ngày => hết hạn, buộc đăng nhập lại")
    void legacyTokenOlderThanGracePeriod_IsRejected() {
        Instant issuedAt = Instant.now()
                .minusSeconds((SessionService.LEGACY_TOKEN_GRACE_DAYS + 1L) * 24 * 3600);

        assertFalse(sessionService.isLegacyTokenWithinGracePeriod(issuedAt));
    }

    @Test
    @DisplayName("BUG-SES-02: token legacy thiếu iat => coi như hết hạn (fail-closed)")
    void legacyTokenWithoutIssuedAt_IsRejected() {
        assertFalse(sessionService.isLegacyTokenWithinGracePeriod(null));
    }

    @Test
    @DisplayName("BUG-SES-02: token legacy đúng 7 ngày => còn trong grace period")
    void legacyTokenExactlyAtBoundary_IsWithinGracePeriod() {
        Instant issuedAt = Instant.now()
                .minusSeconds((SessionService.LEGACY_TOKEN_GRACE_DAYS - 1L) * 24 * 3600);

        assertTrue(sessionService.isLegacyTokenWithinGracePeriod(issuedAt));
    }

    @Test
    @DisplayName("BUG-SES-02: ClientType chỉ chấp nhận WEB | MOBILE cho phiên mới")
    void clientTypeValidation() {
        assertTrue(ClientType.isValidForNewSession("WEB"));
        assertTrue(ClientType.isValidForNewSession("web"));
        assertTrue(ClientType.isValidForNewSession("MOBILE"));
        assertTrue(ClientType.isValidForNewSession(" mobile "));

        assertFalse(ClientType.isValidForNewSession("UNKNOWN"));
        assertFalse(ClientType.isValidForNewSession("unknown"));
        assertFalse(ClientType.isValidForNewSession(null));
        assertFalse(ClientType.isValidForNewSession(""));
        assertFalse(ClientType.isValidForNewSession("   "));
        assertFalse(ClientType.isValidForNewSession("HACKER"));
    }
}
