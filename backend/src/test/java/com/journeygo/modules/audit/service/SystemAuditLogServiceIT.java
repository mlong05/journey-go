package com.journeygo.modules.audit.service;

import com.journeygo.modules.audit.dto.SystemAuditLogResponse;
import com.journeygo.modules.audit.entity.SystemAuditLog;
import com.journeygo.support.IntegrationTestBase;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
class SystemAuditLogServiceIT extends IntegrationTestBase {

    @Autowired
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("Ghi log dang nhap qua logForActor va truy van lai bang list() thanh cong tren Hibernate that")
    void logForActor_thenList_returnsPersistedEntry() {
        String uniqueEmail = "tourist-audit-it@journeygo.com";
        auditLogService.logForActor(
                SystemAuditLog.Category.AUTH,
                "LOGIN_SUCCESS",
                null,
                uniqueEmail,
                "TOURIST",
                "User",
                "999",
                "127.0.0.1",
                SystemAuditLog.Outcome.SUCCESS,
                "Đăng nhập hệ thống bằng email/mật khẩu");

        Page<SystemAuditLogResponse> all = auditLogService.list(
                null, null, null, null,
                PageRequest.of(0, 20, Sort.by(Sort.Direction.DESC, "createdAt")));
        assertTrue(all.getContent().stream().anyMatch(r -> uniqueEmail.equals(r.getActorEmail())),
                "Phai doc lai duoc dong nhat ky vua ghi");

        Page<SystemAuditLogResponse> filtered = auditLogService.list(
                "AUTH", "LOGIN_SUCCESS", null, "tourist-audit-it",
                PageRequest.of(0, 20, Sort.by(Sort.Direction.DESC, "createdAt")));
        assertEquals(1, filtered.getTotalElements());
        assertEquals("TOURIST", filtered.getContent().get(0).getActorRole());
        assertEquals("SUCCESS", filtered.getContent().get(0).getOutcome());
    }
}
