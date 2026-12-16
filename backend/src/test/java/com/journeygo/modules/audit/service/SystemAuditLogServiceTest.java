package com.journeygo.modules.audit.service;

import com.journeygo.modules.audit.entity.SystemAuditLog;
import com.journeygo.modules.audit.repository.SystemAuditLogRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SystemAuditLogServiceTest {

    @Mock
    private SystemAuditLogRepository repository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("logSuccess luu dung actor, role da bo prefix ROLE_, category, action va outcome SUCCESS")
    void logSuccess_persistsExpectedAuditEntry() {
        User admin = User.builder().id(1L).email("admin@journeygo.com").build();
        when(userRepository.findById(1L)).thenReturn(Optional.of(admin));
        UserPrincipal principal = new UserPrincipal(
                1L, "admin@journeygo.com", "pw", "Admin", true,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

        auditLogService.logSuccess(
                SystemAuditLog.Category.FINANCE,
                "REFUND_APPROVED",
                principal,
                "RefundRequest",
                "42",
                "127.0.0.1",
                "Duyệt hoàn tiền RF-42");

        ArgumentCaptor<SystemAuditLog> captor = ArgumentCaptor.forClass(SystemAuditLog.class);
        verify(repository).save(captor.capture());
        SystemAuditLog saved = captor.getValue();
        assertEquals(admin, saved.getActor());
        assertEquals("admin@journeygo.com", saved.getActorEmail());
        assertEquals("ADMIN", saved.getActorRole());
        assertEquals(SystemAuditLog.Category.FINANCE, saved.getCategory());
        assertEquals("REFUND_APPROVED", saved.getAction());
        assertEquals("RefundRequest", saved.getEntityType());
        assertEquals("42", saved.getEntityId());
        assertEquals("127.0.0.1", saved.getIpAddress());
        assertEquals(SystemAuditLog.Outcome.SUCCESS, saved.getOutcome());
        assertEquals("Duyệt hoàn tiền RF-42", saved.getDetail());
    }

    @Test
    @DisplayName("logForActor ghi nhan dang nhap that bai (FAILURE) khi chua co UserPrincipal")
    void logForActor_recordsAuthFailureWithoutPrincipal() {
        auditLogService.logForActor(
                SystemAuditLog.Category.AUTH,
                "LOGIN_FAILED",
                null,
                "tourist@journeygo.com",
                null,
                "User",
                null,
                "203.0.113.10",
                SystemAuditLog.Outcome.FAILURE,
                "Sai mật khẩu");

        ArgumentCaptor<SystemAuditLog> captor = ArgumentCaptor.forClass(SystemAuditLog.class);
        verify(repository).save(captor.capture());
        SystemAuditLog saved = captor.getValue();
        assertNull(saved.getActor());
        assertEquals("tourist@journeygo.com", saved.getActorEmail());
        assertEquals(SystemAuditLog.Category.AUTH, saved.getCategory());
        assertEquals("LOGIN_FAILED", saved.getAction());
        assertEquals(SystemAuditLog.Outcome.FAILURE, saved.getOutcome());
    }

    @Test
    @DisplayName("Loi DB khi ghi nhat ky KHONG lam hong nghiep vu chinh")
    void logSuccess_swallowsRepositoryExceptions() {
        when(repository.save(any(SystemAuditLog.class))).thenThrow(new RuntimeException("DB down"));

        assertDoesNotThrow(() -> auditLogService.logSuccess(
                SystemAuditLog.Category.SYSTEM,
                "DATA_EXPORTED",
                null,
                "ExportDataset",
                "BOOKINGS",
                "127.0.0.1",
                "Export test"));
    }

    @Test
    @DisplayName("resolveClientIp uu tien X-Forwarded-For, X-Real-IP roi moi den remoteAddr")
    void resolveClientIp_extractsFirstForwardedIp() {
        HttpServletRequest req = mock(HttpServletRequest.class);
        when(req.getHeader("X-Forwarded-For")).thenReturn("198.51.100.5, 10.0.0.1");
        assertEquals("198.51.100.5", SystemAuditLogService.resolveClientIp(req));

        HttpServletRequest req2 = mock(HttpServletRequest.class);
        when(req2.getHeader("X-Forwarded-For")).thenReturn(null);
        when(req2.getHeader("X-Real-IP")).thenReturn("198.51.100.9");
        assertEquals("198.51.100.9", SystemAuditLogService.resolveClientIp(req2));

        HttpServletRequest req3 = mock(HttpServletRequest.class);
        when(req3.getHeader("X-Forwarded-For")).thenReturn(null);
        when(req3.getHeader("X-Real-IP")).thenReturn(null);
        when(req3.getRemoteAddr()).thenReturn("127.0.0.1");
        assertEquals("127.0.0.1", SystemAuditLogService.resolveClientIp(req3));
    }
}
