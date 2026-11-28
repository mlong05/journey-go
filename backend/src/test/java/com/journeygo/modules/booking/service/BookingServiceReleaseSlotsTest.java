package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingSlotHold;
import com.journeygo.modules.booking.entity.enums.BookingSlotType;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.tour.entity.TourSlot;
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

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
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
 */
@ExtendWith(MockitoExtension.class)
class BookingServiceReleaseSlotsTest {

    @Mock private BookingRepository bookingRepository;
    @Mock private BookingSlotHoldRepository slotHoldRepository;
    @Mock private BookingPassengerRepository passengerRepository;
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

    @InjectMocks private BookingService bookingService;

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
    @DisplayName("0.4.2 - hủy booking giải phóng ĐÚNG số chỗ theo từng hold")
    void cancelBooking_releasesPerHoldSlotCount() {
        Booking booking = booking(5);
        // Booking giữ 5 chỗ: 3 chỗ trên slot A + 2 chỗ trên slot B.
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 3, false),
                hold(2L, 22L, 2, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        bookingService.cancelBooking(999L, 100L, false, "Không đi được");

        // Phải trừ đúng số chỗ đã giữ trên TỪNG slot, KHÔNG phải booking.slotCount (5).
        verify(tourSlotRepository).atomicReleaseSlots(11L, 3);
        verify(tourSlotRepository).atomicReleaseSlots(22L, 2);
        verify(tourSlotRepository, never()).atomicReleaseSlots(anyLong(), eq(5));
    }

    @Test
    @DisplayName("0.4.2 - hold đã giải phóng trước đó thì KHÔNG giải phóng lần hai (idempotent)")
    void cancelBooking_doesNotReleaseTwice() {
        Booking booking = booking(2);
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 2, true)));

        bookingService.cancelBooking(999L, 100L, false, "Hủy");

        verify(tourSlotRepository, never()).atomicReleaseSlots(anyLong(), anyInt());
    }

    @Test
    @DisplayName("0.4.2 - booking giữ nhiều hold trên CÙNG một slot thì gom thành 1 lần trừ")
    void cancelBooking_mergesHoldsOnSameSlot() {
        Booking booking = booking(4);
        when(bookingRepository.findByIdWithRelations(999L)).thenReturn(Optional.of(booking));
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 1, false),
                hold(2L, 11L, 3, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        bookingService.cancelBooking(999L, 100L, false, "Hủy");

        verify(tourSlotRepository).atomicReleaseSlots(11L, 4);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 1);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 3);
    }

    @Test
    @DisplayName("0.4.2 - booking hết hạn giải phóng slot đúng số chỗ")
    void expireBooking_releasesCorrectSlotCount() {
        Booking booking = booking(3);
        booking.setPaymentDeadline(Instant.now().minus(5, ChronoUnit.MINUTES));
        when(bookingRepository.findByIdForUpdate(999L)).thenReturn(Optional.of(booking));
        when(slotHoldRepository.findByBooking_Id(999L)).thenReturn(List.of(
                hold(1L, 11L, 3, false)));
        when(tourSlotRepository.atomicReleaseSlots(anyLong(), anyInt())).thenReturn(1);

        assertEquals(true, bookingService.expireIfNeededInCurrentTransaction(999L));

        verify(tourSlotRepository).atomicReleaseSlots(11L, 3);
        verify(tourSlotRepository, never()).atomicReleaseSlots(11L, 1);
    }
}
