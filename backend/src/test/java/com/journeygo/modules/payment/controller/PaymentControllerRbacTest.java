package com.journeygo.modules.payment.controller;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.payment.dto.response.PaymentResponse;
import com.journeygo.modules.payment.entity.enums.PaymentOutcome;
import com.journeygo.modules.payment.service.PaymentMethodService;
import com.journeygo.modules.payment.service.PaymentService;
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
 * Phase 3.2 — RBAC / IDOR cho {@code PaymentController}.
 *
 * <p>Kiểm chứng:
 * <ul>
 *   <li>{@code POST /payments/{id}/query} chỉ chủ giao dịch hoặc Admin (Batch 0.4 / A4).</li>
 *   <li>Endpoint danh sách toàn hệ thống chỉ ADMIN.</li>
 *   <li>Callback VNPay (IPN / return) là PUBLIC — không yêu cầu JWT.</li>
 * </ul>
 */
@WebMvcTest(controllers = PaymentController.class)
@Import(RbacTestConfig.class)
class PaymentControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private PaymentService paymentService;

    @MockBean
    private PaymentMethodService paymentMethodService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach giao dich toan he thong")
    void touristCannotListAllPayments() throws Exception {
        mockMvc.perform(get("/api/v1/payments").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(paymentService, never()).getAll(any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem tong hop giao dich toan he thong")
    void touristCannotReadPaymentSummary() throws Exception {
        mockMvc.perform(get("/api/v1/payments/summary").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(paymentService, never()).getSummary();
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach truy van giao dich cua nguoi khac bi chan")
    void touristCannotQueryOtherPayment() throws Exception {
        when(paymentService.queryAndResolve(eq(99L), any(), eq(1L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(post("/api/v1/payments/99/query")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(paymentService).queryAndResolve(eq(99L), any(), eq(1L), eq(false));
    }

    @Test
    @DisplayName("3.2 - chu giao dich duoc truy van giao dich cua chinh minh")
    void ownerCanQueryOwnPayment() throws Exception {
        when(paymentService.queryAndResolve(eq(99L), any(), eq(1L), eq(false)))
                .thenReturn(PaymentOutcome.SUCCESS);

        mockMvc.perform(post("/api/v1/payments/99/query")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.outcome").value("SUCCESS"));

        verify(paymentService).queryAndResolve(eq(99L), any(), eq(1L), eq(false));
    }

    @Test
    @DisplayName("3.2 - Admin duoc truy van bat ky giao dich")
    void adminCanQueryAnyPayment() throws Exception {
        when(paymentService.queryAndResolve(eq(99L), any(), eq(1L), eq(true)))
                .thenReturn(PaymentOutcome.UNKNOWN);

        mockMvc.perform(post("/api/v1/payments/99/query")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.outcome").value("UNKNOWN"));

        verify(paymentService).queryAndResolve(eq(99L), any(), eq(1L), eq(true));
    }

    @Test
    @DisplayName("3.2 - callback VNPay (IPN) la PUBLIC — khong can JWT")
    void ipnIsPublic() throws Exception {
        when(paymentService.processIpn(any())).thenReturn(java.util.Map.of("RspCode", "00"));

        mockMvc.perform(get("/api/v1/payments/ipn").param("vnp_ResponseCode", "00"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.RspCode").value("00"));
    }

    @Test
    @DisplayName("3.2 - lich su thanh toan lay theo userId cua principal")
    void myPaymentsUsesPrincipalId() throws Exception {
        when(paymentService.getMyPayments(eq(42L), any(Pageable.class)))
                .thenReturn(PageResponse.<PaymentResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/payments/my").with(user(SecurityTestSupport.tourist(42L))))
                .andExpect(status().isOk());

        verify(paymentService).getMyPayments(eq(42L), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach doc chi tiet giao dich cua nguoi khac bi chan")
    void touristCannotReadOtherPaymentDetail() throws Exception {
        when(paymentService.getDetail(eq(99L), eq(1L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/payments/99/detail").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(paymentService).getDetail(eq(99L), eq(1L), eq(false));
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach doc giao dich cua nguoi khac bi chan")
    void touristCannotReadOtherPayment() throws Exception {
        when(paymentService.getById(eq(99L), eq(1L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/payments/99").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(paymentService).getById(eq(99L), eq(1L), eq(false));
    }
}
