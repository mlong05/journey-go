package com.journeygo.modules.journey.controller;

import com.journeygo.modules.journey.dto.JourneyResponse;
import com.journeygo.modules.journey.dto.StartJourneyRequest;
import com.journeygo.modules.journey.service.JourneyService;
import com.journeygo.modules.journey.service.JourneyTranslationService;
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
 * Phase 3.2 — RBAC / IDOR cho {@code JourneyController}.
 *
 * <p>Kiểm chứng:
 * <ul>
 *   <li>Toàn bộ endpoint hành trình yêu cầu đăng nhập (401 khi thiếu token).</li>
 *   <li>Hành trình của người khác bị chặn (service kiểm tra owner theo {@code userId}).</li>
 * </ul>
 */
@WebMvcTest(controllers = JourneyController.class)
@Import(RbacTestConfig.class)
class JourneyControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private JourneyService journeyService;

    @MockBean
    private JourneyTranslationService journeyTranslationService;

    @Test
    @DisplayName("3.2 - hanh trinh BAT BUOC dang nhap")
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/journeys/my"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/journeys/5"))
                .andExpect(status().isUnauthorized());

        verify(journeyService, never()).getJourneyDetail(anyLong(), anyLong());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: doc hanh trinh cua nguoi khac bi chan")
    void touristCannotReadOtherJourney() throws Exception {
        when(journeyService.getJourneyDetail(eq(5L), eq(1L)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/journeys/5").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(journeyService).getJourneyDetail(5L, 1L);
    }

    @Test
    @DisplayName("3.2 - doc hanh trinh cua chinh minh duoc phep")
    void touristCanReadOwnJourney() throws Exception {
        JourneyResponse journey = JourneyResponse.builder().id(5L).userId(1L).build();
        when(journeyService.getJourneyDetail(eq(5L), eq(1L))).thenReturn(journey);
        when(journeyTranslationService.localizeJourney(any(), any()))
                .thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(get("/api/v1/journeys/5").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(5));

        verify(journeyService).getJourneyDetail(5L, 1L);
    }

    @Test
    @DisplayName("3.2 - danh sach hanh trinh lay theo userId cua principal")
    void myJourneysUsesPrincipalId() throws Exception {
        when(journeyService.getMyJourneys(eq(42L), any()))
                .thenReturn(List.of());
        when(journeyTranslationService.localizeJourneys(any(), any()))
                .thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(get("/api/v1/journeys/my").with(user(SecurityTestSupport.tourist(42L))))
                .andExpect(status().isOk());

        verify(journeyService).getMyJourneys(eq(42L), any());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: check-in tai diem den cua hanh trinh nguoi khac bi chan")
    void touristCannotCheckInOtherJourney() throws Exception {
        when(journeyService.checkInDestination(eq(5L), eq(7L), any(), eq(1L)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(post("/api/v1/journeys/5/destinations/7/check-in")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("""
                                {"verificationMethod":"GPS","latitude":10.7,"longitude":106.7}
                                """))
                .andExpect(status().isForbidden());

        verify(journeyService).checkInDestination(eq(5L), eq(7L), any(), eq(1L));
    }

    @Test
    @DisplayName("3.2 - bo qua diem den cua nguoi khac bi chan")
    void touristCannotSkipOtherJourneyDestination() throws Exception {
        when(journeyService.skipDestination(eq(5L), eq(7L), eq(1L)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .patch("/api/v1/journeys/5/destinations/7/skip")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(journeyService).skipDestination(5L, 7L, 1L);
    }
}
