package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.CreateBookingRequest;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingSlotHold;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourDepartureDate;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.TourPrice;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.tourmerge.entity.TourMerge;
import com.journeygo.modules.tourmerge.entity.enums.TourMergeStatus;
import com.journeygo.modules.tourmerge.repository.TourMergeRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.modules.voucher.service.VoucherService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Batch 0.4.3 (CON-02) — thứ tự khoá phải thống nhất: {@code TourSlot (id TĂNG DẦN) →
 * TourMerge}.
 *
 * <p>Trước Batch 0.4: {@code BookingService.reserveWizardTourSlot} khoá {@code TourMerge}
 * TRƯỚC rồi mới khoá {@code TourSlot}, trong khi {@code TourMergeService.reviewByMod}
 * khoá slot TRƯỚC rồi mới khoá merge ⇒ deadlock AB-BA khi du khách đặt tour đúng lúc
 * Moderator duyệt ghép đoàn.
 */
@ExtendWith(MockitoExtension.class)
class BookingServiceLockOrderTest {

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

    private final LocalDate date = LocalDate.now().plusDays(5);

    private Tour wizardTour() {
        return Tour.builder()
                .tourId(10L)
                .title("Tour A")
                .tourFormat(TourFormat.DAY_TRIP)
                .status(TourStatus.PUBLISHED)
                .approved(true)
                .departureDates(List.of(TourDepartureDate.builder().departureDate(date).build()))
                .build();
    }

    private void stubCommon(Tour tour, User tourist) {
        when(userRepository.findById(tourist.getId())).thenReturn(Optional.of(tourist));
        when(tourRepository.findByTourId(tour.getTourId())).thenReturn(Optional.of(tour));
        when(catalogService.findDepartureDate(tour, date)).thenReturn(Optional.of(date));
        when(bookingRepository.existsActiveConfirmedBooking(eq(tour.getTourId()), eq(tourist.getId()), any()))
                .thenReturn(false);
        when(bookingRepository.findActivePendingByTouristAndTour(eq(tourist.getId()), eq(tour.getTourId()), any()))
                .thenReturn(List.of());
        TourBookingCatalogService.PriceTable priceTable = new TourBookingCatalogService.PriceTable(Map.of(
                GuestType.ADULT, TourPrice.builder()
                        .guestType(GuestType.ADULT)
                        .price(new BigDecimal("500000"))
                        .countsTowardSlot(true)
                        .build()
        ));
        when(catalogService.priceTable(tour)).thenReturn(priceTable);
    }

    private CreateBookingRequest requestWithAdults(long tourId, int count) {
        List<CreateBookingRequest.PassengerRequest> passengers = new java.util.ArrayList<>();
        for (int i = 0; i < count; i++) {
            passengers.add(new CreateBookingRequest.PassengerRequest(
                    "Khách " + i, LocalDate.of(1992, 1, 1), "MALE",
                    "guest" + i + "@test.com", GuestType.ADULT,
                    String.format("079192%06d", i + 1)));
        }
        return new CreateBookingRequest(tourId, date, passengers, null, null);
    }

    @Test
    @DisplayName("0.4.3 - khoá TourSlot (id TĂNG DẦN) TRƯỚC, sau đó mới khoá TourMerge")
    void reserveWizardTourSlot_locksSlotsBeforeMerge() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        // Slot của khách có id=20, slot đối tác id=5 ⇒ khoá 5 TRƯỚC rồi 20.
        TourSlot partnerSlot = TourSlot.builder().id(5L).slotDate(date).capacity(20)
                .bookedCount(8).status(TourSlotStatus.OPEN).build();
        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(10).status(TourSlotStatus.OPEN).build();

        TourMerge approvedMerge = TourMerge.builder()
                .id(50L).hostSlot(mySlot).guestSlot(partnerSlot)
                .mergedCapacity(20).status(TourMergeStatus.APPROVED).build();

        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotId(20L)).thenReturn(Optional.of(approvedMerge));
        when(tourSlotRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(partnerSlot));
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotIdForUpdate(20L)).thenReturn(Optional.of(approvedMerge));
        when(tourSlotRepository.atomicIncrementBookedCount(20L, 2)).thenReturn(1);
        when(tourSlotRepository.findBookedCountForUpdate(20L)).thenReturn(12);
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> {
            Booking b = inv.getArgument(0);
            b.setId(999L);
            return b;
        });
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(slotHoldRepository.save(any(BookingSlotHold.class))).thenAnswer(inv -> inv.getArgument(0));

        bookingService.createBooking(requestWithAdults(10L, 2), 100L);

        // Thứ tự khoá: slot 5 (nhỏ hơn) TRƯỚC slot 20, và TourMerge SAU CẢ HAI.
        InOrder order = inOrder(tourSlotRepository, tourMergeRepository);
        order.verify(tourSlotRepository).findByIdForUpdate(5L);
        order.verify(tourSlotRepository).findByIdForUpdate(20L);
        order.verify(tourMergeRepository).findApprovedBySlotIdForUpdate(20L);
    }

    @Test
    @DisplayName("0.4.3 - đoàn ghép vừa đổi cặp slot ⇒ trả lỗi để client thử lại (không khoá sai thứ tự)")
    void reserveWizardTourSlot_returnsRetryWhenMergePairChanged() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        TourSlot partnerSlot = TourSlot.builder().id(5L).slotDate(date).capacity(20)
                .bookedCount(8).status(TourSlotStatus.OPEN).build();
        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(10).status(TourSlotStatus.OPEN).build();

        // Lúc ĐỌC: cặp ghép (20, 5). Lúc KHOÁ: cặp ghép đổi sang (20, 7) ⇒ không thể
        // khoá 2 slot theo thứ tự tăng dần nữa.
        TourMerge preMerge = TourMerge.builder()
                .id(50L).hostSlot(mySlot).guestSlot(partnerSlot)
                .mergedCapacity(20).status(TourMergeStatus.APPROVED).build();
        TourSlot changedOther = TourSlot.builder().id(7L).slotDate(date).capacity(20)
                .bookedCount(1).status(TourSlotStatus.OPEN).build();
        TourMerge lateMerge = TourMerge.builder()
                .id(51L).hostSlot(mySlot).guestSlot(changedOther)
                .mergedCapacity(20).status(TourMergeStatus.APPROVED).build();

        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotId(20L)).thenReturn(Optional.of(preMerge));
        when(tourSlotRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(partnerSlot));
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotIdForUpdate(20L)).thenReturn(Optional.of(lateMerge));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(requestWithAdults(10L, 1), 100L));

        assertEquals(ErrorCode.BOOKING_SLOT_RETRY, ex.getErrorCode());
        verify(bookingRepository, never()).save(any());
        verify(tourSlotRepository, never()).atomicReserveSlots(anyLong(), anyInt());
    }

    @Test
    @DisplayName("0.4.3 - tour không thuộc đoàn ghép: khoá slot rồi giữ chỗ nguyên tử")
    void reserveWizardTourSlot_reservesAtomicallyWithoutMerge() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(10).status(TourSlotStatus.OPEN).build();

        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotId(20L)).thenReturn(Optional.empty());
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));
        when(tourSlotRepository.atomicReserveSlots(20L, 2)).thenReturn(1);
        when(tourSlotRepository.findBookedCountForUpdate(20L)).thenReturn(12);
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> {
            Booking b = inv.getArgument(0);
            b.setId(999L);
            return b;
        });
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(slotHoldRepository.save(any(BookingSlotHold.class))).thenAnswer(inv -> inv.getArgument(0));

        bookingService.createBooking(requestWithAdults(10L, 2), 100L);

        verify(tourSlotRepository).atomicReserveSlots(20L, 2);
        verify(tourMergeRepository).findApprovedBySlotIdForUpdate(20L);
    }

    @Test
    @DisplayName("0.4.3 - slot đã đóng bán ⇒ từ chối, không giữ chỗ")
    void reserveWizardTourSlot_rejectsClosedSlot() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(10).status(TourSlotStatus.CLOSED).build();

        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotId(20L)).thenReturn(Optional.empty());
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(requestWithAdults(10L, 1), 100L));

        assertEquals(ErrorCode.BOOKING_SLOT_FULL, ex.getErrorCode());
        verify(tourSlotRepository, never()).atomicReserveSlots(anyLong(), anyInt());
    }

    @Test
    @DisplayName("0.4.3 - atomicReserveSlots trả 0 (slot đã hết chỗ) ⇒ từ chối")
    void reserveWizardTourSlot_rejectsWhenAtomicReserveFails() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(19).status(TourSlotStatus.OPEN).build();

        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findApprovedBySlotId(20L)).thenReturn(Optional.empty());
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));
        when(tourSlotRepository.atomicReserveSlots(20L, 2)).thenReturn(0);

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(requestWithAdults(10L, 2), 100L));

        assertEquals(ErrorCode.BOOKING_SLOT_FULL, ex.getErrorCode());
        verify(bookingRepository, never()).save(any());
    }
}
