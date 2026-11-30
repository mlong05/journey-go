package com.journeygo.modules.booking.controller;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.booking.dto.request.CancelBookingRequest;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.service.BookingService;
import com.journeygo.modules.tour.service.TourTranslationService;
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
 * Phase 3.2 — RBAC / IDOR cho {@code BookingController}.
 *
 * <p>Kiểm chứng:
 * <ul>
 *   <li>Tạo booking: chỉ TOURIST / ADMIN.</li>
 *   <li>Danh sách toàn hệ thống {@code GET /api/v1/bookings}: chỉ ADMIN.</li>
 *   <li>Đọc / hủy booking của người khác: controller chuyển {@code callerId} + {@code isAdmin}
 *       xuống service ⇒ service chặn (IDOR).</li>
 * </ul>
 */
@WebMvcTest(controllers = BookingController.class)
@Import(RbacTestConfig.class)
class BookingControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private BookingService bookingService;

    @MockBean
    private TourTranslationService tourTranslationService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach booking toan he thong")
    void touristCannotListAllBookings() throws Exception {
        mockMvc.perform(get("/api/v1/bookings").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(bookingService, never()).getAll(any(), any());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach doc booking cua nguoi khac bi service chan")
    void touristCannotReadOtherBooking() throws Exception {
        when(bookingService.getById(eq(77L), eq(1L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/bookings/77").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(bookingService).getById(77L, 1L, false);
    }

    @Test
    @DisplayName("3.2 - Admin duoc doc booking bat ky")
    void adminCanReadAnyBooking() throws Exception {
        when(bookingService.getById(eq(77L), eq(1L), eq(true)))
                .thenReturn(BookingResponse.builder().id(77L).bookingCode("BK-1").build());

        mockMvc.perform(get("/api/v1/bookings/77").with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.bookingCode").value("BK-1"));

        verify(bookingService).getById(77L, 1L, true);
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach huy booking cua nguoi khac bi chan")
    void touristCannotCancelOtherBooking() throws Exception {
        when(bookingService.cancelBooking(eq(77L), eq(1L), eq(false), any()))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(post("/api/v1/bookings/77/cancel")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("{\"reason\":\"doi lich\"}"))
                .andExpect(status().isForbidden());

        verify(bookingService).cancelBooking(eq(77L), eq(1L), eq(false), any());
    }

    @Test
    @DisplayName("3.2 - doi tuong dich: du khach KHONG duoc doi booking cua nguoi khac")
    void touristCannotUpdateOtherBooking() throws Exception {
        when(bookingService.getById(eq(77L), eq(1L), eq(false)))
                .thenThrow(new com.journeygo.common.exception.AppException(
                        com.journeygo.common.exception.ErrorCode.UNAUTHORIZED));

        mockMvc.perform(get("/api/v1/bookings/77").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(bookingService, never()).getAll(any(), any());
    }

    @Test
    @DisplayName("3.2 - danh sach booking cua toi chi lay theo userId cua principal")
    void myBookingsUsesPrincipalId() throws Exception {
        when(bookingService.getMyBookings(eq(42L), any(Pageable.class)))
                .thenReturn(PageResponse.<BookingResponse>builder().content(List.of()).build());
        when(tourTranslationService.localizeBookingPage(any(), any()))
                .thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(get("/api/v1/bookings/my").with(user(SecurityTestSupport.tourist(42L))))
                .andExpect(status().isOk());

        verify(bookingService).getMyBookings(eq(42L), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - booking khong dung role duoc yeu cau se bi 403")
    void providerCannotCreateBooking() throws Exception {
        mockMvc.perform(post("/api/v1/bookings")
                        .with(user(SecurityTestSupport.provider(5L)))
                        .contentType("application/json")
                        .content("""
                                {"tourId":1,"experienceDate":"2026-12-01","passengers":[
                                  {"fullName":"Nguyen Van A","birthDate":"1990-05-20",
                                   "gender":"MALE","email":"a@gmail.com"}]}
                                """))
                .andExpect(status().isForbidden());

        verify(bookingService, never()).createBooking(any(), anyLong());
    }

    @Test
    @DisplayName("3.2 - Admin duoc xem danh sach booking toan he thong")
    void adminCanListAllBookings() throws Exception {
        when(bookingService.getAll(any(), any(Pageable.class)))
                .thenReturn(PageResponse.<BookingResponse>builder().content(List.of()).build());

        mockMvc.perform(get("/api/v1/bookings").with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(bookingService).getAll(any(), any(Pageable.class));
    }

    @Test
    @DisplayName("3.2 - huy booking cua chinh minh duoc phep")
    void touristCanCancelOwnBooking() throws Exception {
        when(bookingService.cancelBooking(eq(77L), eq(1L), eq(false), any()))
                .thenReturn(BookingResponse.builder().id(77L).build());
        when(tourTranslationService.localizeBooking(any(), any()))
                .thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(post("/api/v1/bookings/77/cancel")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("{\"reason\":\"doi lich\"}"))
                .andExpect(status().isOk());

        verify(bookingService).cancelBooking(eq(77L), eq(1L), eq(false), any());
    }

    @Test
    @DisplayName("3.2 - endpoint booking BAT BUOC dang nhap")
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/bookings/my"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/bookings/77"))
                .andExpect(status().isUnauthorized());
    }
}
