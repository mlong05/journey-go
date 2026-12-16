package com.journeygo.modules.refund.controller;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.audit.service.SystemAuditLogService;
import com.journeygo.modules.refund.dto.response.RefundResponse;
import com.journeygo.modules.refund.service.RefundService;
import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Pageable;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 3.2 — RBAC / IDOR cho {@code RefundController}.
 *
 * <p>Kiểm chứng các quy tắc đã chốt:
 * <ul>
 *   <li>Du khách KHÔNG được gọi {@code GET /api/v1/refunds} (danh sách toàn hệ thống) ⇒ 403.</li>
 *   <li>Du khách KHÔNG được duyệt / từ chối / chuyển khoản thủ công ⇒ 403.</li>
 *   <li>{@code GET /api/v1/refunds/code/{code}} yêu cầu đăng nhập + chỉ chủ sở hữu hoặc Admin.</li>
 * </ul>
 */
@WebMvcTest(controllers = RefundController.class)
@Import(RbacTestConfig.class)
class RefundControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private RefundService refundService;

    @MockBean
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach refund toan he thong")
    void touristCannotListAllRefunds() throws Exception {
        mockMvc.perform(get("/api/v1/refunds").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(refundService, never()).searchAll(any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc duyet refund")
    void touristCannotReviewRefund() throws Exception {
        mockMvc.perform(post("/api/v1/refunds/10/review")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("{\"approve\":false,\"rejectionReason\":\"Khong doi\"}"))
                .andExpect(status().isForbidden());

        verify(refundService, never()).reviewRefund(anyLong(), any(), anyLong());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc ghi nhan chuyen khoan thu cong")
    void touristCannotConfirmManualTransfer() throws Exception {
        mockMvc.perform(post("/api/v1/refunds/10/manual-transfer")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("{\"transferReference\":\"FT-1\"}"))
                .andExpect(status().isForbidden());

        verify(refundService, never()).confirmManualTransfer(anyLong(), any(), anyLong());
    }

    @Test
    @DisplayName("3.2 - Admin duoc xem danh sach refund toan he thong")
    void adminCanListAllRefunds() throws Exception {
        when(refundService.searchAll(any(), any(), any(Pageable.class)))
                .thenReturn(PageResponse.<RefundResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/refunds").with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        verify(refundService).searchAll(any(), any(), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - tra cuu refund theo ma BAT BUOC dang nhap")
    void getByCodeRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/refunds/code/RF-2026-0001"))
                .andExpect(status().isUnauthorized());

        verify(refundService, never()).getByCode(any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("3.2 - tra cuu refund theo ma: chi so huu hoac Admin duoc phep")
    void getByCodeDelegatesOwnerOrAdminToService() throws Exception {
        when(refundService.getByCode(eq("RF-2026-0001"), eq(7L), eq(false)))
                .thenReturn(RefundResponse.builder().refundCode("RF-2026-0001").build());

        mockMvc.perform(get("/api/v1/refunds/code/RF-2026-0001")
                        .with(user(SecurityTestSupport.tourist(7L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.refundCode").value("RF-2026-0001"));

        verify(refundService).getByCode("RF-2026-0001", 7L, false);
    }

    @Test
    @DisplayName("3.2 - doi tuong dich (IDOR): service chan tai khoan khong phai chu so huu")
    void getByCodeDelegatesIdorCheckToService() throws Exception {
        // Service chịu trách nhiệm ném lỗi 403 (ErrorCode.UNAUTHORIZED) khi
        // caller không phải chủ sở hữu. Controller KHÔNG bỏ qua check này.
        when(refundService.getByCode(eq("RF-2026-0001"), eq(999L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/refunds/code/RF-2026-0001")
                        .with(user(SecurityTestSupport.tourist(999L))))
                .andExpect(status().isForbidden());

        verify(refundService).getByCode("RF-2026-0001", 999L, false);
    }

    @Test
    @DisplayName("3.2 - Admin duoc tra cuu bat ky yeu cau hoan tien nao")
    void adminCanLookupAnyRefundCode() throws Exception {
        // Admin xem yêu cầu của người khác (id 999) ⇒ service nhận isAdmin = true.
        when(refundService.getByCode(eq("RF-2026-0001"), eq(1L), eq(true)))
                .thenReturn(RefundResponse.builder().refundCode("RF-2026-0001").build());

        mockMvc.perform(get("/api/v1/refunds/code/RF-2026-0001")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(refundService).getByCode("RF-2026-0001", 1L, true);
    }
}
