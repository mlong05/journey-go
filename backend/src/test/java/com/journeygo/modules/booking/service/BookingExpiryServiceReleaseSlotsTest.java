package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingSlotHold;
import com.journeygo.modules.booking.entity.enums.BookingSlotType;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.gamification.entity.UserVoucher;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Batch 0.4.2 (CON-03) — giải phóng slot phải TRỪ ĐÚNG số chỗ đã giữ và KHÔNG BAO GIỜ
 * làm {@code bookedCount} âm.
 *
 * <p>Trước Batch 0.4: {@code releaseSlots} dùng {@code booking.getSlotCount()} cho MỌI
 * slot của booking ⇒ giải phóng quá số chỗ thực sự đã giữ trên từng slot ⇒
 * {@code bookedCount} âm ⇒ sức chứa thực tế vượt quá {@code capacity} ⇒ overselling.
 *
 * <p>⚠️ BUG-BIZ-02: logic giải phóng slot đã được chuyển sang
 * {@link BookingExpiryService} (bean riêng) để {@code REQUIRES_NEW} có hiệu lực.
 */
@ExtendWith(MockitoExtension.class)
class BookingExpiryServiceReleaseSlotsTest {

    @Mock private BookingRepository bookingRepository;
    @Mock private BookingSlotHoldRepository slotHoldRepository;
    @Mock private ExperienceSlotRepository experienceSlotRepository;
    @Mock private TourSlotRepository tourSlotRepository;
    @Mock private UserVoucherRepository userVoucherRepository;
    @Mock private BookingInvitationService invitationService;

    @InjectMocks private BookingExpiryService expiryService;

    private Booking booking(int slotCount) {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        return Booking.builder()
                .id(999L)
                .bookingCode("JGC-999")
                .tourist(tourist)
                .totalAmount(java.math.BigDecimal.valueOf(1_000_000))
                .status(BookingStatus.PENDING_PAYMENT)
                .slotCount(slotCount)
                .currency("VND")
                .paymentDeadline(Instant.now().plus(10, ChronoUnit.MINUTES))
                .build();
    }

    private BookingSlotHold hold(long id, Long tourSlotId, int slotCount, boolean released) {
        BookingSlotHold hold = BookingSlotHold.builder()
                .id(id)
                .slotType(BookingSlotType.TOUR)
                .slotCount(slotCount)
                .released(released)
                .slotDate(java.time.LocalDate.now().plusDays(3))
                .build();
        if (tourSlotId != null) {
            hold.setTourSlot(TourSlot.builder().id(tourSlotId).build());
        }
        return hold;
    }

    @Test
    @DisplayName("0.4.2 - giải phóng ĐÚNG số chỗ theo từng hold")
    void releaseSlots_releasesPerHoldSlotCount() {
        Booking booking = booking(5);
        // Booking giữ 5 chỗ: 3 chỗ trên slot A + 2 chỗ trên slot B.
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 3, false),
                hold(2L, 22L, 2, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        expiryService.releaseSlots(booking);

        // Phải trừ đúng số chỗ đã giữ trên TỪNG slot, KHÔNG phải booking.slotCount (5).
        verify(tourSlotRepository).atomicReleaseSlots(11L, 3);
        verify(tourSlotRepository).atomicReleaseSlots(22L, 2);
        verify(tourSlotRepository, never()).atomicReleaseSlots(anyLong(), eq(5));
    }

    @Test
    @DisplayName("0.4.2 - hold đã giải phóng trước đó thì KHÔNG giải phóng lần hai (idempotent)")
    void releaseSlots_doesNotReleaseTwice() {
        Booking booking = booking(2);
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 2, true)));

        expiryService.releaseSlots(booking);

        verify(tourSlotRepository, never()).atomicReleaseSlots(anyLong(), anyInt());
    }

    @Test
    @DisplayName("0.4.2 - booking giữ nhiều hold trên CÙNG một slot thì gom thành 1 lần trừ")
    void releaseSlots_mergesHoldsOnSameSlot() {
        Booking booking = booking(4);
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 1, false),
                hold(2L, 11L, 3, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        expiryService.releaseSlots(booking);

        verify(tourSlotRepository).atomicReleaseSlots(11L, 4);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 1);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 3);
    }

    @Test
    @DisplayName("0.4.2 - booking hết hạn giải phóng slot đúng số chỗ")
    void expireIfNeeded_releasesCorrectSlotCount() {
        Booking booking = booking(3);
        booking.setPaymentDeadline(Instant.now().minus(5, ChronoUnit.MINUTES));
        when(bookingRepository.findByIdForUpdate(999L)).thenReturn(Optional.of(booking));
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 3, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        assertTrue(expiryService.expireIfNeeded(999L));

        verify(tourSlotRepository).atomicReleaseSlots(11L, 3);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 1);
    }

    @Test
    @DisplayName("BUG-BIZ-02 - booking CHƯA hết hạn thì KHÔNG expire")
    void expireIfNeeded_notExpired_returnsFalse() {
        Booking booking = booking(3);
        when(bookingRepository.findByIdForUpdate(999L)).thenReturn(Optional.of(booking));

        assertEquals(false, expiryService.expireIfNeeded(999L));

        verify(slotHoldRepository, never()).findByBooking_Id(anyLong());
    }

    @Test
    @DisplayName("BUG-BIZ-02 - booking đã THANH TOÁN thì KHÔNG expire (không release slot)")
    void expireIfNeeded_alreadyPaid_returnsFalse() {
        Booking booking = booking(3);
        booking.setStatus(BookingStatus.CONFIRMED);
        booking.setPaymentDeadline(Instant.now().minus(5, ChronoUnit.MINUTES));
        when(bookingRepository.findByIdForUpdate(999L)).thenReturn(Optional.of(booking));

        assertEquals(false, expiryService.expireIfNeeded(999L));

        verify(slotHoldRepository, never()).findByBooking_Id(anyLong());
    }

    @Test
    @DisplayName("Hoàn trả voucher về AVAILABLE khi usedOrderReference khớp bookingCode")
    void releaseVoucherIfApplied_matchingOrderReference_restoresVoucher() {
        Booking booking = booking(1);
        booking.setAppliedVoucherCode("UV-TEST-01");
        UserVoucher uv = UserVoucher.builder()
                .id(7L)
                .userId(100L)
                .userVoucherCode("UV-TEST-01")
                .status(UserVoucherStatus.USED)
                .usedOrderReference("JGC-999")
                .build();
        when(userVoucherRepository.findByUserVoucherCodeForUpdate("UV-TEST-01"))
                .thenReturn(Optional.of(uv));

        expiryService.releaseVoucherIfApplied(booking);

        assertEquals(UserVoucherStatus.AVAILABLE, uv.getStatus());
        verify(userVoucherRepository).save(uv);
    }

    @Test
    @DisplayName("KHÔNG hoàn trả voucher nếu usedOrderReference đã thuộc về đơn mới hơn (chống dùng 2 lần)")
    void releaseVoucherIfApplied_differentOrderReference_doesNotRestore() {
        Booking booking = booking(1);
        booking.setAppliedVoucherCode("UV-TEST-01");
        UserVoucher uv = UserVoucher.builder()
                .id(7L)
                .userId(100L)
                .userVoucherCode("UV-TEST-01")
                .status(UserVoucherStatus.USED)
                .usedOrderReference("JGC-NEW-BOOKING")
                .build();
        when(userVoucherRepository.findByUserVoucherCodeForUpdate("UV-TEST-01"))
                .thenReturn(Optional.of(uv));

        expiryService.releaseVoucherIfApplied(booking);

        assertEquals(UserVoucherStatus.USED, uv.getStatus());
        verify(userVoucherRepository, never()).save(org.mockito.ArgumentMatchers.any());
    }
}
