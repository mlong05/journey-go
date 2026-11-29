package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * BUG-BIZ-03 — Hành khách đã bị THAY THẾ ({@code REPLACED}) hoặc bị THU HỒI quyền
 * ({@code REVOKED}) KHÔNG được giữ quyền truy cập booking cũ.
 *
 * <p>Hiện trướng: sau khi đối tác duyệt thay hành khách, hành khách cũ (tài khoản
 * {@code banA@gmail.com}) vẫn thấy đơn trong tab "Chuyến đi của tôi / Đơn của tôi" vì
 * query {@code findByPassengerLinkedUserId} không lọc {@code p.status = ACTIVE}.
 */
@ExtendWith(MockitoExtension.class)
class BookingPassengerReplacedAccessTest {

    @Mock private BookingRepository bookingRepository;
    @Mock private BookingPassengerRepository passengerRepository;
    @Mock private BookingInvitationService invitationService;

    @InjectMocks private BookingService bookingService;

    private Booking booking() {
        User tourist = User.builder().id(1L).email("owner@test.com").build();
        return Booking.builder()
                .id(999L)
                .bookingCode("JGC-999")
                .tourist(tourist)
                .totalAmount(BigDecimal.valueOf(1_000_000))
                .status(BookingStatus.CONFIRMED)
                .slotCount(1)
                .currency("VND")
                .paymentDeadline(Instant.now().plus(10, ChronoUnit.MINUTES))
                .build();
    }

    private BookingPassenger passenger(long id, Long linkedUserId, BookingPassengerStatus status) {
        return BookingPassenger.builder()
                .id(id)
                .fullName("Hành khách " + id)
                .email("p" + id + "@test.com")
                .linkedUserId(linkedUserId)
                .status(status)
                .guestType(com.journeygo.modules.tour.entity.GuestType.ADULT)
                .price(BigDecimal.valueOf(1_000_000))
                .countsTowardSlot(true)
                .bookingCustomer(false)
                .build();
    }

    @Test
    @DisplayName("BUG-BIZ-03 - hành khách REPLACED bị TỪ CHỐI xem booking")
    void checkViewAccess_replacedPassengerDenied() {
        Booking booking = booking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(999L)).thenReturn(List.of(
                passenger(10L, 100L, BookingPassengerStatus.REPLACED)));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.getById(999L, 100L, false));
        assertEquals(com.journeygo.common.exception.ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }

    @Test
    @DisplayName("BUG-BIZ-03 - hành khách REVOKED bị TỪ CHỐI xem booking")
    void checkViewAccess_revokedPassengerDenied() {
        Booking booking = booking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(999L)).thenReturn(List.of(
                passenger(10L, 100L, BookingPassengerStatus.REVOKED)));

        assertThrows(AppException.class,
                () -> bookingService.getById(999L, 100L, false));
    }

    @Test
    @DisplayName("BUG-BIZ-03 - hành khách ACTIVE vẫn được xem booking")
    void checkViewAccess_activePassengerAllowed() {
        Booking booking = booking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(999L)).thenReturn(List.of(
                passenger(10L, 100L, BookingPassengerStatus.ACTIVE)));

        // Không ném lỗi ⇒ vẫn xem được.
        bookingService.getById(999L, 100L, false);
    }

    @Test
    @DisplayName("BUG-BIZ-03 - hành khách REPLACED không được bắt đầu hành trình")
    void assertJourneyAllowed_replacedPassengerDenied() {
        Booking booking = booking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(999L)).thenReturn(List.of(
                passenger(10L, 100L, BookingPassengerStatus.REPLACED)));

        assertThrows(AppException.class,
                () -> bookingService.assertJourneyAllowed(999L, 100L));
    }
}
