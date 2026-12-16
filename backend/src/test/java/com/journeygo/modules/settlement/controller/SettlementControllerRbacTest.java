package com.journeygo.modules.settlement.controller;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.audit.service.SystemAuditLogService;
import com.journeygo.modules.settlement.dto.response.SettlementResponse;
import com.journeygo.modules.settlement.service.BatchSettlementService;
import com.journeygo.modules.settlement.service.FinanceSummaryService;
import com.journeygo.modules.settlement.service.SettlementService;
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
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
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
 * Phase 3.2 — RBAC / IDOR cho {@code SettlementController}.
 *
 * <p>Kiểm chứng nguyên tắc cô lập dữ liệu tài chính:
 * <ul>
 *   <li>Đối tác (CONTENT_PROVIDER) KHÔNG được xem đợt tất toán của đối tác khác.</li>
 *   <li>Du khách / kiểm duyệt viên bị chặn hoàn toàn khỏi mọi endpoint tài chính.</li>
 *   <li>Chỉ Admin được tạo / duyệt / từ chối đợt tất toán.</li>
 * </ul>
 */
@WebMvcTest(controllers = SettlementController.class)
@Import(RbacTestConfig.class)
class SettlementControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private SettlementService settlementService;

    @MockBean
    private BatchSettlementService batchSettlementService;

    @MockBean
    private FinanceSummaryService financeSummaryService;

    @MockBean
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem ung vien tat toan")
    void touristCannotReadCandidates() throws Exception {
        mockMvc.perform(get("/api/v1/settlements/candidates")
                        .param("providerProfileId", "3")
                        .param("revenuePeriod", "2026-10")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(settlementService, never()).getCandidates(anyLong(), anyString());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: doi tac xem dot tat toan cua doi tac KHAC bi chan")
    void providerCannotReadOtherProviderSettlement() throws Exception {
        when(settlementService.getByProviderProfile(eq(3L), any(Pageable.class)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/settlements/provider-profile/3")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isForbidden());

        verify(settlementService).getByProviderProfile(eq(3L), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - doi tac duoc xem dot tat toan cua chinh minh")
    void providerCanReadOwnSettlement() throws Exception {
        when(settlementService.getByProviderProfile(eq(3L), any(Pageable.class)))
                .thenReturn(PageResponse.<SettlementResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/settlements/provider-profile/3")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isOk());

        verify(settlementService).getByProviderProfile(eq(3L), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - Admin duoc xem danh sach tat toan toan he thong")
    void adminCanListAllSettlements() throws Exception {
        when(settlementService.getAll(any(), any(Pageable.class)))
                .thenReturn(PageResponse.<SettlementResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/settlements").with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(settlementService).getAll(any(), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - doi tac KHONG duoc tao dot tat toan")
    void providerCannotCreateSettlement() throws Exception {
        mockMvc.perform(post("/api/v1/settlements")
                        .with(user(SecurityTestSupport.provider(1L)))
                        .contentType("application/json")
                        .content("{\"providerProfileId\":3,\"revenuePeriod\":\"2026-10\"}"))
                .andExpect(status().isForbidden());

        verify(settlementService, never()).createSettlement(any(), anyLong());
    }

    @Test
    @DisplayName("3.2 - doi tac KHONG duoc duyet dot tat toan")
    void providerCannotApproveSettlement() throws Exception {
        mockMvc.perform(post("/api/v1/settlements/9/approve")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isForbidden());

        verify(settlementService, never()).approveSettlement(anyLong(), anyLong());
    }

    @Test
    @DisplayName("3.2 - doi tac KHONG duoc xem doanh thu nen tang")
    void providerCannotReadPlatformRevenue() throws Exception {
        mockMvc.perform(get("/api/v1/settlements/platform-revenue")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isForbidden());

        verify(settlementService, never()).getPlatformRevenueSummary(anyInt());
    }

    @Test
    @DisplayName("3.2 - kiem duyet vien KHONG duoc vao khu vuc tai chinh")
    void moderatorCannotReadSettlement() throws Exception {
        mockMvc.perform(get("/api/v1/settlements").with(user(SecurityTestSupport.moderator(1L))))
                .andExpect(status().isForbidden());

        verify(settlementService, never()).getAll(any(), any());
    }

    @Test
    @DisplayName("3.2 - Admin duoc duyet dot tat toan")
    void adminCanApproveSettlement() throws Exception {
        when(settlementService.approveSettlement(eq(9L), eq(1L)))
                .thenReturn(SettlementResponse.builder().id(9L).build());

        mockMvc.perform(post("/api/v1/settlements/9/approve")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(settlementService).approveSettlement(9L, 1L);
    }
}
