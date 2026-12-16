package com.journeygo.modules.export;

import com.journeygo.modules.audit.service.SystemAuditLogService;
import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 3.2 — RBAC cho {@code DataExportController} (D2 — xuất dữ liệu).
 *
 * <p>Endpoint export chứa dữ liệu nhạy cảm (đơn, hoàn tiền, doanh thu, nhật ký kiểm toán)
 * ⇒ CHỈ ADMIN được gọi. Mọi role khác phải bị 403.
 */
@WebMvcTest(controllers = DataExportController.class)
@Import(RbacTestConfig.class)
class DataExportControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private ExportDataService exportDataService;

    @MockBean
    private ExportFileWriter exportFileWriter;

    @MockBean
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xuat du lieu")
    void touristCannotExport() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/bookings")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(exportDataService, never()).collect(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - doi tac KHONG duoc xuat du lieu")
    void providerCannotExport() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/bookings")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isForbidden());

        verify(exportDataService, never()).collect(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - kiem duyet vien KHONG duoc xuat du lieu")
    void moderatorCannotExport() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/bookings")
                        .with(user(SecurityTestSupport.moderator(1L))))
                .andExpect(status().isForbidden());

        verify(exportDataService, never()).collect(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach tap du lieu xuat")
    void touristCannotListDatasets() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/datasets")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("3.2 - Admin duoc xuat du lieu")
    void adminCanExport() throws Exception {
        when(exportDataService.collect(any(), any(), any(), any(), any()))
                .thenReturn(new ExportDataService.ExportTable(List.of("Mã đơn"), List.of()));
        when(exportFileWriter.toXlsx(any(), anyString())).thenReturn(new byte[]{1, 2, 3});

        mockMvc.perform(get("/api/v1/admin/exports/bookings")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(exportDataService).collect(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - Admin duoc xem danh sach tap du lieu xuat")
    void adminCanListDatasets() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/datasets")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.BOOKINGS.slug").value("bookings"));
    }

    @Test
    @DisplayName("3.2 - endpoint xuat du lieu BAT BUOC dang nhap")
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/admin/exports/bookings"))
                .andExpect(status().isUnauthorized());
    }
}
