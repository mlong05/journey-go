package com.journeygo.modules.booking.controller;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.dto.response.ProviderDepartureResponse;
import com.journeygo.modules.booking.dto.response.ProviderPassengerChangeResponse;
import com.journeygo.modules.booking.entity.enums.PassengerAttendanceStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.service.ProviderBookingService;
import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Pageable;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 3.2 — RBAC / IDOR cho {@code ProviderBookingController}.
 *
 * <p>Kiểm chứng nguyên tắc cô lập dữ liệu đối tác:
 * <ul>
 *   <li>Du khách / kiểm duyệt viên KHÔNG được xem danh sách khách đặt tour của đối tác.</li>
 *   <li>Đối tác chỉ xem được booking của tour do chính mình tạo (service chặn).</li>
 * </ul>
 */
@WebMvcTest(controllers = ProviderBookingController.class)
@Import(RbacTestConfig.class)
class ProviderBookingControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private ProviderBookingService providerBookingService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach khach dat tour cua doi tac")
    void touristCannotListProviderBookings() throws Exception {
        mockMvc.perform(get("/api/v1/provider/bookings").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(providerBookingService, never()).listProviderBookings(
                anyLong(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - kiem duyet vien KHONG duoc xem danh sach khach dat tour cua doi tac")
    void moderatorCannotListProviderBookings() throws Exception {
        mockMvc.perform(get("/api/v1/provider/bookings").with(user(SecurityTestSupport.moderator(1L))))
                .andExpect(status().isForbidden());

        verify(providerBookingService, never()).listProviderBookings(
                anyLong(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: doi tac doc booking cua doi tac KHAC bi chan")
    void providerCannotReadOtherProviderBooking() throws Exception {
        when(providerBookingService.getProviderBooking(eq(77L), eq(5L)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/provider/bookings/77")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isForbidden());

        verify(providerBookingService).getProviderBooking(77L, 5L);
    }

    @Test
    @DisplayName("3.2 - doi tac duoc xem booking cua chinh minh")
    void providerCanReadOwnBooking() throws Exception {
        when(providerBookingService.getProviderBooking(eq(77L), eq(5L)))
                .thenReturn(BookingResponse.builder().id(77L).build());

        mockMvc.perform(get("/api/v1/provider/bookings/77")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).getProviderBooking(77L, 5L);
    }

    @Test
    @DisplayName("3.2 - danh sach booking cua doi tac lay theo userId cua principal")
    void listUsesPrincipalId() throws Exception {
        when(providerBookingService.listProviderBookings(
                eq(5L), any(), any(), any(), any(Pageable.class)))
                .thenReturn(PageResponse.<BookingResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/provider/bookings")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).listProviderBookings(
                eq(5L), any(), any(), any(), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - lich khoi hanh lay theo userId cua principal")
    void departuresUsesPrincipalId() throws Exception {
        when(providerBookingService.listDepartures(
                eq(5L), any(), any(), any(), any(), anyBoolean(), any(Pageable.class)))
                .thenReturn(PageResponse.<ProviderDepartureResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/provider/bookings/departures")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).listDepartures(
                eq(5L), any(), any(), any(), any(), anyBoolean(), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - endpoint doi tac BAT BUOC dang nhap")
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/provider/bookings"))
                .andExpect(status().isUnauthorized());
    }

    // ── Yêu cầu đổi hành khách (màn xét duyệt của đối tác) ──────────────────

    @Test
    @DisplayName("Yeu cau doi hanh khach - du khach KHONG duoc xem")
    void touristCannotListProviderPassengerChanges() throws Exception {
        mockMvc.perform(get("/api/v1/provider/bookings/change-requests")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(providerBookingService, never()).listPassengerChanges(
                anyLong(), any(), any(), any(Pageable.class));
    }

    @Test
    @DisplayName("Yeu cau doi hanh khach - doi tac duoc xem, lay theo userId cua principal")
    void providerCanListPassengerChanges() throws Exception {
        when(providerBookingService.listPassengerChanges(
                eq(5L), any(), any(), any(Pageable.class)))
                .thenReturn(PageResponse.<ProviderPassengerChangeResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/provider/bookings/change-requests")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).listPassengerChanges(
                eq(5L), any(), any(), any(Pageable.class));
    }

    @Test
    @DisplayName("Yeu cau doi hanh khach - loc trang thai PENDING duoc truyen xuong service")
    void listPassengerChangesPassesStatus() throws Exception {
        when(providerBookingService.listPassengerChanges(
                eq(5L), eq(PassengerChangeStatus.PENDING), any(), any(Pageable.class)))
                .thenReturn(PageResponse.<ProviderPassengerChangeResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/provider/bookings/change-requests?status=PENDING")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).listPassengerChanges(
                eq(5L), eq(PassengerChangeStatus.PENDING), any(), any(Pageable.class));
    }

    // ── Điểm danh hành khách ─────────────────────────────────────────────────

    @Test
    @DisplayName("Diem danh - du khach KHONG duoc cap nhat diem danh")
    void touristCannotMarkAttendance() throws Exception {
        mockMvc.perform(patch("/api/v1/provider/bookings/10/passengers/20/attendance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attendanceStatus\":\"PRESENT\"}")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(providerBookingService, never()).updatePassengerAttendance(anyLong(), anyLong(), anyLong(), any());
    }

    @Test
    @DisplayName("Diem danh - doi tac duoc cap nhat diem danh hanh khach")
    void providerCanMarkAttendance() throws Exception {
        when(providerBookingService.updatePassengerAttendance(5L, 10L, 20L, PassengerAttendanceStatus.PRESENT))
                .thenReturn(BookingPassengerResponse.builder()
                        .id(20L)
                        .attendanceStatus(PassengerAttendanceStatus.PRESENT)
                        .build());

        mockMvc.perform(patch("/api/v1/provider/bookings/10/passengers/20/attendance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attendanceStatus\":\"PRESENT\"}")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).updatePassengerAttendance(5L, 10L, 20L, PassengerAttendanceStatus.PRESENT);
    }

    @Test
    @DisplayName("Diem danh hang loat - du khach bi chan, doi tac duoc phep")
    void bulkAttendanceRbac() throws Exception {
        mockMvc.perform(patch("/api/v1/provider/bookings/departures/attendance/bulk")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tourId\":3,\"date\":\"2026-12-01\",\"attendanceStatus\":\"PRESENT\"}")
                        .with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        when(providerBookingService.bulkUpdateDepartureAttendance(
                5L, 3L, LocalDate.of(2026, 12, 1), PassengerAttendanceStatus.PRESENT))
                .thenReturn(4);

        mockMvc.perform(patch("/api/v1/provider/bookings/departures/attendance/bulk")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tourId\":3,\"date\":\"2026-12-01\",\"attendanceStatus\":\"PRESENT\"}")
                        .with(user(SecurityTestSupport.provider(5L))))
                .andExpect(status().isOk());

        verify(providerBookingService).bulkUpdateDepartureAttendance(
                5L, 3L, LocalDate.of(2026, 12, 1), PassengerAttendanceStatus.PRESENT);
    }
}
