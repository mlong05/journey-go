package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

/**
 * BUG-BIZ-06 — Người được mời CHƯA xác nhận lời mời vẫn XEM ĐƯỢC thông tin tour
 * (chế độ xem trước / read-only).
 *
 * <p>Trước đây nút "Xem đơn" ở màn "Lời mời tham gia tour" báo
 * "Bạn không có quyền truy cập Booking này" (403) vì booking chưa gắn
 * {@code linkedUserId} cho hành khách được mời.
 *
 * <p>⇒ Người đang đăng nhập có lời mời {@code PENDING} còn hiệu lực (đúng email)
 * được xem booking, nhưng PII của hành khách KHÁC vẫn bị che.
 */
@ExtendWith(MockitoExtension.class)
class BookingPendingInviteePreviewAccessTest {

    @Mock private BookingRepository bookingRepository;
    @Mock private BookingPassengerRepository passengerRepository;
    @Mock private BookingInvitationService invitationService;
    @Mock private UserRepository userRepository;

    @InjectMocks private BookingService bookingService;

    private static final Long BOOKING_ID = 777L;
    private static final Long CALLER_ID = 555L;
    private static final String CALLER_EMAIL = "guest@example.com";

    private Booking booking() {
        User tourist = User.builder().id(1L).email("owner@test.com").build();
        return Booking.builder()
                .id(BOOKING_ID)
                .bookingCode("JGC-777")
                .tourist(tourist)
                .totalAmount(BigDecimal.valueOf(2_000_000))
                .status(BookingStatus.CONFIRMED)
                .slotCount(2)
                .currency("VND")
                .paymentDeadline(Instant.now().plus(10, ChronoUnit.MINUTES))
                .build();
    }

    private BookingPassenger passenger(long id, String fullName, String email, Long linkedUserId) {
        return BookingPassenger.builder()
                .id(id)
                .fullName(fullName)
                .email(email)
                .linkedUserId(linkedUserId)
                .status(BookingPassengerStatus.ACTIVE)
                .guestType(com.journeygo.modules.tour.entity.GuestType.ADULT)
                .price(BigDecimal.valueOf(1_000_000))
                .countsTowardSlot(true)
                .bookingCustomer(false)
                .build();
    }

    @Test
    @DisplayName("BUG-BIZ-06 - người được mời CHƯA xác nhận vẫn XEM ĐƯỢC booking (không 403)")
    void pendingInvitee_canViewBooking() {
        Booking booking = booking();
        BookingPassenger self = passenger(10L, "Tôi", CALLER_EMAIL, null);
        BookingPassenger other = passenger(11L, "Người khác", "other@example.com", null);

        when(bookingRepository.findByIdWithRelations(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(BOOKING_ID))
                .thenReturn(List.of(self, other));
        when(userRepository.findById(CALLER_ID))
                .thenReturn(Optional.of(User.builder().id(CALLER_ID).email(CALLER_EMAIL).build()));
        when(invitationService.hasUsablePendingInvitation(BOOKING_ID, CALLER_EMAIL)).thenReturn(true);
        when(invitationService.listInvitationsOfBooking(BOOKING_ID)).thenReturn(List.of());

        // Không ném lỗi ⇒ xem được thông tin tour.
        BookingResponse res = bookingService.getById(BOOKING_ID, CALLER_ID, false);

        assertNotNull(res);
        assertEquals(BOOKING_ID, res.id());
        assertEquals(2, res.passengers().size());
    }

    @Test
    @DisplayName("BUG-BIZ-06 - người xem trước KHÔNG thấy PII của hành khách khác")
    void pendingInvitee_cannotSeeOtherPassengerPii() {
        Booking booking = booking();
        BookingPassenger self = passenger(10L, "Tôi", CALLER_EMAIL, null);
        BookingPassenger other = passenger(11L, "Người khác", "other@example.com", null);

        when(bookingRepository.findByIdWithRelations(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(BOOKING_ID))
                .thenReturn(List.of(self, other));
        when(userRepository.findById(CALLER_ID))
                .thenReturn(Optional.of(User.builder().id(CALLER_ID).email(CALLER_EMAIL).build()));
        when(invitationService.hasUsablePendingInvitation(BOOKING_ID, CALLER_EMAIL)).thenReturn(true);
        when(invitationService.listInvitationsOfBooking(BOOKING_ID)).thenReturn(List.of());

        BookingResponse res = bookingService.getById(BOOKING_ID, CALLER_ID, false);

        BookingPassengerResponse selfRes = res.passengers().stream()
                .filter(p -> p.id() != null && p.id() == 10L).findFirst().orElseThrow();
        BookingPassengerResponse otherRes = res.passengers().stream()
                .filter(p -> p.id() != null && p.id() == 11L).findFirst().orElseThrow();

        // Người xem trước thấy PII của CHÍNH mình (khớp email được mời)…
        assertTrue(selfRes.personalInfoVisible());
        // …nhưng KHÔNG thấy PII của hành khách khác.
        assertFalse(otherRes.personalInfoVisible());
        assertNotNull(otherRes.fullName());   // vẫn thấy tên hiển thị
    }

    @Test
    @DisplayName("BUG-BIZ-06 - không có lời mời ⇒ vẫn bị TỪ CHỐI (403)")
    void withoutInvitation_stillDenied() {
        Booking booking = booking();
        BookingPassenger self = passenger(10L, "Tôi", CALLER_EMAIL, null);

        when(bookingRepository.findByIdWithRelations(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdOrderByCreatedAtAsc(BOOKING_ID))
                .thenReturn(List.of(self));
        when(userRepository.findById(CALLER_ID))
                .thenReturn(Optional.of(User.builder().id(CALLER_ID).email(CALLER_EMAIL).build()));
        when(invitationService.hasUsablePendingInvitation(BOOKING_ID, CALLER_EMAIL)).thenReturn(false);

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.getById(BOOKING_ID, CALLER_ID, false));
        assertEquals(com.journeygo.common.exception.ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }
}
