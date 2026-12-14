package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.tourmerge.repository.TourMergeRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.modules.voucher.service.VoucherService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * BUG-BIZ-02 — Hủy Booking đã quá hạn thanh toán KHÔNG ĐƯỢC làm mất thay đổi "EXPIRED".
 *
 * <p>Trước khi sửa: {@code cancelBooking} gọi {@code expireAndRelease(booking)} rồi NÉM
 * {@code AppException(BOOKING_ALREADY_EXPIRED)}. Vì cả hai cùng nằm trong transaction
 * {@code REQUIRED} của caller ⇒ lỗi làm ROLLBACK ⇒ booking vẫn ở {@code PENDING_PAYMENT}
 * và slot vẫn bị giữ ⇒ overselling.
 *
 * <p>Sau khi sửa: phần hết hạn chạy ở transaction RIÊNG
 * ({@code BookingExpiryService.expireIfNeeded}, {@code Propagation.REQUIRES_NEW}) nên được
 * COMMIT độc lập ⇒ trạng thái EXPIRED + slot đã giải phóng được giữ lại.
 */
@ExtendWith(MockitoExtension.class)
class BookingServiceCancelExpiredTest {

    @Mock private BookingRepository bookingRepository;
    @Mock private BookingSlotHoldRepository slotHoldRepository;
    @Mock private com.journeygo.modules.booking.repository.BookingPassengerRepository passengerRepository;
    @Mock private ExperienceSlotRepository experienceSlotRepository;
    @Mock private ExperienceRepository experienceRepository;
    @Mock private FinanceProperties financeProperties;
    @Mock private TourRepository tourRepository;
    @Mock private TourSlotRepository tourSlotRepository;
    @Mock private UserRepository userRepository;
    @Mock private TourBookingCatalogService catalogService;
    @Mock private ApplicationEventPublisher eventPublisher;
    @Mock private BookingInvitationService invitationService;
    @Mock private UserVoucherRepository userVoucherRepository;
    @Mock private VoucherService voucherService;
    @Mock private ProviderProfileRepository providerProfileRepository;
    @Mock private TourMergeRepository tourMergeRepository;
    @Mock private BookingExpiryService expiryService;

    @InjectMocks private BookingService bookingService;

    private Booking expiredBooking() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        return Booking.builder()
                .id(999L)
                .bookingCode("JGC-999")
                .tourist(tourist)
                .totalAmount(BigDecimal.valueOf(1_000_000))
                .status(BookingStatus.PENDING_PAYMENT)
                .slotCount(2)
                .currency("VND")
                .paymentDeadline(Instant.now().minus(5, ChronoUnit.MINUTES))
                .build();
    }

    @Test
    @DisplayName("BUG-BIZ-02 - hủy booking quá hạn: expire ở transaction RIÊNG rồi mới ném lỗi")
    void cancelBooking_expired_expiresInSeparateTransactionThenThrows() {
        Booking booking = expiredBooking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(expiryService.expireIfNeeded(999L)).thenReturn(true);

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.cancelBooking(999L, 100L, false, "Hủy"));

        assertEquals(ErrorCode.BOOKING_ALREADY_EXPIRED, ex.getErrorCode());

        // ⚠️ QUAN TRỌNG: hết hạn phải được thực hiện TRƯỚC khi ném lỗi, và thực hiện
        // qua bean RIÊNG (BookingExpiryService) để REQUIRES_NEW có hiệu lực.
        verify(expiryService).expireIfNeeded(999L);

        // Booking KHÔNG được "cancel" bình thường (đã chuyển EXPIRED ở transaction kia).
        verify(bookingRepository, never()).save(any(Booking.class));
    }

    @Test
    @DisplayName("BUG-BIZ-02 - booking CHƯA quá hạn: hủy bình thường, KHÔNG gọi expire")
    void cancelBooking_notExpired_doesNotCallExpiry() {
        Booking booking = expiredBooking();
        booking.setPaymentDeadline(Instant.now().plus(5, ChronoUnit.MINUTES));
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(bookingRepository.findByIdForUpdate(999L)).thenReturn(Optional.of(booking));

        bookingService.cancelBooking(999L, 100L, false, "Hủy");

        verify(expiryService, never()).expireIfNeeded(anyLong());
        verify(bookingRepository).save(any(Booking.class));
    }

    @Test
    @DisplayName("BUG-BIZ-02 - booking quá hạn: slot phải được giải phóng qua expiry service")
    void cancelBooking_expired_releasesSlotsViaExpiryService() {
        Booking booking = expiredBooking();
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(expiryService.expireIfNeeded(999L)).thenReturn(true);

        assertThrows(AppException.class,
                () -> bookingService.cancelBooking(999L, 100L, false, "Hủy"));

        // Việc giải phóng slot nằm trong BookingExpiryService.expireIfNeeded (REQUIRES_NEW).
        verify(expiryService).expireIfNeeded(999L);
        verify(tourSlotRepository, never()).atomicReleaseSlots(anyLong(), anyInt());
    }
}
