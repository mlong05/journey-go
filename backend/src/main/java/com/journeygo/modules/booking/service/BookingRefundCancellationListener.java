package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.event.RefundCompletedEvent;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Khi yêu cầu hoàn tiền HỦY TOUR hoàn tất ({@link RefundCompletedEvent}), đồng bộ hóa Booking:
 * <ul>
 *   <li>Giải phóng chỗ đã giữ trên {@code TourSlot} / {@code ExperienceSlot} (chỉ 1 lần, idempotent).</li>
 *   <li>Chuyển {@code Booking.status} sang {@link BookingStatus#CANCELLED} để du khách được phép đặt lại tour.</li>
 *   <li>Thu hồi các lời mời chưa dùng và gỡ liên kết tài khoản của hành khách được mời.</li>
 * </ul>
 *
 * <p>Chạy đồng bộ trong CÙNG giao dịch với {@code RefundService} (qua {@code @EventListener})
 * để trạng thái hoàn tiền và giải phóng slot commit nguyên tử cùng nhau.
 *
 * <p>KHÔNG áp dụng cho các yêu cầu hoàn mà du khách vẫn tiếp tục đi tour (VD: {@code PASSENGER_CHANGE},
 * {@code DUPLICATE_PAYMENT}).
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BookingRefundCancellationListener {

    private final RefundRequestRepository refundRequestRepository;
    private final BookingRepository bookingRepository;
    private final BookingExpiryService bookingExpiryService;
    private final BookingInvitationService bookingInvitationService;

    @EventListener
    public void onRefundCompleted(RefundCompletedEvent event) {
        if (event == null || event.refundId() == null || event.bookingId() == null) {
            return;
        }

        RefundRequest refund = refundRequestRepository.findById(event.refundId()).orElse(null);
        if (refund == null || !isTourCancellationRefund(refund)) {
            return;
        }

        Booking booking = bookingRepository.findByIdForUpdate(event.bookingId()).orElse(null);
        if (booking == null || booking.getStatus() != BookingStatus.CONFIRMED) {
            return;
        }

        booking.cancel("Đã hủy tour theo yêu cầu hoàn tiền " + refund.getRefundCode());
        bookingRepository.save(booking);
        bookingExpiryService.releaseSlots(booking);
        bookingInvitationService.revokeAllForBooking(booking.getId());

        log.info("[BookingRefund] Đã hủy booking id={} code={}, giải phóng {} chỗ và thu hồi lời mời sau hoàn tiền {}",
                booking.getId(), booking.getBookingCode(), booking.getSlotCount(), refund.getRefundCode());
    }

    /**
     * Chỉ yêu cầu hoàn do khách tự hủy tour ({@code refundSource} rỗng/null) mới hủy Booking và giải phóng chỗ.
     * Yêu cầu hoàn chênh lệch đổi hành khách ({@code PASSENGER_CHANGE}) hoặc hoàn giao dịch thanh toán trùng
     * ({@code DUPLICATE_PAYMENT}) vẫn giữ nguyên đơn tour đang hiệu lực.
     */
    private boolean isTourCancellationRefund(RefundRequest refund) {
        String source = refund.getRefundSource();
        return source == null || source.isBlank();
    }
}
