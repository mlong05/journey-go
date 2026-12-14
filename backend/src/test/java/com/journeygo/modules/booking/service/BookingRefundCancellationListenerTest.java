package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.event.RefundCompletedEvent;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookingRefundCancellationListenerTest {

    @Mock private RefundRequestRepository refundRequestRepository;
    @Mock private BookingRepository bookingRepository;
    @Mock private BookingExpiryService bookingExpiryService;
    @Mock private BookingInvitationService bookingInvitationService;

    @InjectMocks private BookingRefundCancellationListener listener;

    private Booking confirmedBooking() {
        return Booking.builder()
                .id(101L)
                .bookingCode("JG-101")
                .status(BookingStatus.CONFIRMED)
                .slotCount(2)
                .totalAmount(new BigDecimal("1000000"))
                .currency("VND")
                .build();
    }

    private RefundCompletedEvent event() {
        // Thứ tự record: (refundId, paymentId, bookingId, refundedAmount, completedAt)
        return new RefundCompletedEvent(501L, 201L, 101L, new BigDecimal("800000"), Instant.now());
    }

    @Test
    @DisplayName("Hoàn tiền hủy tour (refundSource = null) ⇒ chuyển Booking sang CANCELLED, nhả slot và thu hồi lời mời")
    void tourCancellationRefund_cancelsBookingReleasesSlotsAndRevokesInvitations() {
        RefundRequest refund = RefundRequest.builder()
                .id(501L)
                .refundCode("RF-501")
                .refundSource(null)
                .build();
        Booking booking = confirmedBooking();
        when(refundRequestRepository.findById(501L)).thenReturn(Optional.of(refund));
        when(bookingRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(booking));

        listener.onRefundCompleted(event());

        assertEquals(BookingStatus.CANCELLED, booking.getStatus());
        verify(bookingRepository).save(booking);
        verify(bookingExpiryService).releaseSlots(booking);
        verify(bookingInvitationService).revokeAllForBooking(101L);
    }

    @Test
    @DisplayName("Hoàn tiền do ĐỔI HÀNH KHÁCH (PASSENGER_CHANGE) ⇒ KHÔNG hủy Booking, KHÔNG nhả slot")
    void passengerChangeRefund_keepsBookingConfirmed() {
        RefundRequest refund = RefundRequest.builder()
                .id(501L)
                .refundCode("RF-PC")
                .refundSource("PASSENGER_CHANGE")
                .build();
        when(refundRequestRepository.findById(501L)).thenReturn(Optional.of(refund));

        listener.onRefundCompleted(event());

        verify(bookingRepository, never()).findByIdForUpdate(anyLong());
        verify(bookingExpiryService, never()).releaseSlots(any());
        verify(bookingInvitationService, never()).revokeAllForBooking(anyLong());
    }

    @Test
    @DisplayName("Hoàn tiền thanh toán trùng (DUPLICATE_PAYMENT) ⇒ KHÔNG hủy Booking hợp lệ")
    void duplicatePaymentRefund_keepsBookingConfirmed() {
        RefundRequest refund = RefundRequest.builder()
                .id(501L)
                .refundCode("RF-DUP")
                .refundSource("DUPLICATE_PAYMENT")
                .build();
        when(refundRequestRepository.findById(501L)).thenReturn(Optional.of(refund));

        listener.onRefundCompleted(event());

        verify(bookingRepository, never()).findByIdForUpdate(anyLong());
        verify(bookingExpiryService, never()).releaseSlots(any());
        verify(bookingInvitationService, never()).revokeAllForBooking(anyLong());
    }

    @Test
    @DisplayName("Hoàn tiền thanh toán muộn hết chỗ (LATE_PAYMENT_NO_CAPACITY) ⇒ bỏ qua, không chạm Booking EXPIRED")
    void latePaymentNoCapacityRefund_doesNotCancel() {
        RefundRequest refund = RefundRequest.builder()
                .id(501L)
                .refundCode("RF-LATE")
                .refundSource("LATE_PAYMENT_NO_CAPACITY")
                .build();
        when(refundRequestRepository.findById(501L)).thenReturn(Optional.of(refund));

        listener.onRefundCompleted(event());

        verify(bookingRepository, never()).findByIdForUpdate(anyLong());
    }
}
