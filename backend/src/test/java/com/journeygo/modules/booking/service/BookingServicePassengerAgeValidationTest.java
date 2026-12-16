package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.CreateBookingRequest;
import com.journeygo.modules.booking.dto.response.BookingResponse;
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
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Validate ngay sinh vs loai hanh khach khi DAT TOUR.
 *
 * <p>Yeu cau: mobile/web kiem tra ngay sinh co khop khoang tuoi cua loai khach da
 * chon truoc khi bam "Dat tour" (giong man gui yeu cau doi hanh khach). Backend phai
 * kiem tra lai de khong tinh sai gia ve khi client gui len loai khach sai.
 */
@ExtendWith(MockitoExtension.class)
class BookingServicePassengerAgeValidationTest {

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
                        .build(),
                GuestType.CHILD, TourPrice.builder()
                        .guestType(GuestType.CHILD)
                        .price(new BigDecimal("250000"))
                        .countsTowardSlot(true)
                        .build()
        ));
        when(catalogService.priceTable(tour)).thenReturn(priceTable);
    }

    private void stubSlot(Tour tour) {
        TourSlot mySlot = TourSlot.builder().id(20L).tour(tour).slotDate(date).capacity(20)
                .bookedCount(10).status(TourSlotStatus.OPEN).build();
        when(tourSlotRepository.findByTour_TourIdAndSlotDate(10L, date)).thenReturn(Optional.of(mySlot));
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(mySlot));
    }

    private CreateBookingRequest requestWith(List<CreateBookingRequest.PassengerRequest> passengers) {
        return new CreateBookingRequest(10L, date, passengers, null, null);
    }

    @Test
    @DisplayName("Chon loai khach 'Tre em' nhung ngay sinh la nguoi lon => tu choi")
    void createBooking_rejectsGuestTypeNotMatchingBirthDate() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        // Ngay sinh cua nguoi lon (30 tuoi) nhung client chon "Tre em".
        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Khach lon", LocalDate.of(1996, 1, 1), "MALE",
                        "adult@test.com", GuestType.ADULT, "079196000001"),
                new CreateBookingRequest.PassengerRequest(
                        "Be nho lam tre em", LocalDate.of(1996, 1, 1), "MALE",
                        null, GuestType.CHILD, "079196000002")
        ));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(req, 100L));

        assertEquals(ErrorCode.BOOKING_GUEST_TYPE_MISMATCH, ex.getErrorCode());
        verify(bookingRepository, never()).save(any());
    }

    @Test
    @DisplayName("Ngay sinh sau ngay trai nghiem => tu choi")
    void createBooking_rejectsBirthDateAfterExperienceDate() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);

        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Khach", date.plusDays(1), "MALE",
                        "adult@test.com", GuestType.ADULT)
        ));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(req, 100L));

        assertEquals(ErrorCode.BOOKING_PASSENGER_BIRTHDATE_INVALID, ex.getErrorCode());
        verify(bookingRepository, never()).save(any());
    }

    @Test
    @DisplayName("Ngay sinh khop khoang tuoi cua loai khach => dat tour thanh cong")
    void createBooking_acceptsMatchingGuestType() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);
        stubSlot(tour);

        // Ngay sinh khop "Tre em" (5 - 11 tuoi tinh tai ngay trai nghiem).
        LocalDate childBirth = date.minusYears(8);
        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Khach lon", LocalDate.of(1992, 1, 1), "MALE",
                        "adult@test.com", GuestType.ADULT, "079192000001"),
                new CreateBookingRequest.PassengerRequest(
                        "Be", childBirth, "MALE", null, GuestType.CHILD)
        ));

        when(tourSlotRepository.atomicReserveSlots(20L, 2)).thenReturn(1);
        when(tourSlotRepository.findBookedCountForUpdate(20L)).thenReturn(12);
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> {
            Booking b = inv.getArgument(0);
            b.setId(999L);
            return b;
        });
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(slotHoldRepository.save(any(BookingSlotHold.class))).thenAnswer(inv -> inv.getArgument(0));

        BookingResponse booking = bookingService.createBooking(req, 100L);

        assertEquals(999L, booking.id());
        verify(passengerRepository, org.mockito.Mockito.atLeastOnce())
                .save(any(BookingPassenger.class));
    }

    @Test
    @DisplayName("Client cu khong gui loai khach => server tu tinh tu ngay sinh (khong ga client cu)")
    void createBooking_computesGuestTypeWhenClientOmitsIt() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);
        stubSlot(tour);

        // Ngay sinh tre em, KHONG gui guestType => server phai tu tinh la CHILD.
        LocalDate childBirth = date.minusYears(8);
        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Khach lon", LocalDate.of(1992, 1, 1), "MALE",
                        "adult@test.com", GuestType.ADULT, "079192000002"),
                new CreateBookingRequest.PassengerRequest(
                        "Be", childBirth, "MALE", null, null)
        ));

        when(tourSlotRepository.atomicReserveSlots(20L, 2)).thenReturn(1);
        when(tourSlotRepository.findBookedCountForUpdate(20L)).thenReturn(12);
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> {
            Booking b = inv.getArgument(0);
            b.setId(999L);
            return b;
        });
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(slotHoldRepository.save(any(BookingSlotHold.class))).thenAnswer(inv -> inv.getArgument(0));

        bookingService.createBooking(req, 100L);

        org.mockito.ArgumentCaptor<BookingPassenger> captor =
                org.mockito.ArgumentCaptor.forClass(BookingPassenger.class);
        verify(passengerRepository, org.mockito.Mockito.atLeastOnce()).save(captor.capture());
        boolean sawChild = captor.getAllValues().stream()
                .anyMatch(p -> p.getGuestType() == GuestType.CHILD);
        org.junit.jupiter.api.Assertions.assertTrue(sawChild,
                "Server phai tu suy ra CHILD tu ngay sinh khi client khong gui loai khach");
    }

    @Test
    @DisplayName("Tre nho & Em be KHONG tinh slot => 1 Nguoi lon chi kem toi da 1 (khong duoc 1 Tre nho + 1 Em be)")
    void createBooking_rejectsCombinedNonSlotGuestsExceedingAdults() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);
        when(catalogService.priceTable(tour)).thenReturn(new TourBookingCatalogService.PriceTable(Map.of(
                GuestType.ADULT, TourPrice.builder().guestType(GuestType.ADULT).price(new BigDecimal("500000")).countsTowardSlot(true).build(),
                GuestType.CHILD, TourPrice.builder().guestType(GuestType.CHILD).price(new BigDecimal("250000")).countsTowardSlot(true).build(),
                GuestType.TODDLER, TourPrice.builder().guestType(GuestType.TODDLER).price(new BigDecimal("100000")).countsTowardSlot(false).build(),
                GuestType.INFANT, TourPrice.builder().guestType(GuestType.INFANT).price(BigDecimal.ZERO).countsTowardSlot(false).build()
        )));

        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Nguoi lon 1", LocalDate.of(1992, 1, 1), "MALE",
                        "adult@test.com", GuestType.ADULT, "079192000010"),
                new CreateBookingRequest.PassengerRequest(
                        "Tre nho 1", date.minusYears(3), "MALE", null, GuestType.TODDLER),
                new CreateBookingRequest.PassengerRequest(
                        "Em be 1", date.minusYears(1), "FEMALE", null, GuestType.INFANT)
        ));

        AppException ex = assertThrows(AppException.class,
                () -> bookingService.createBooking(req, 100L));

        assertEquals(ErrorCode.VALIDATION_ERROR, ex.getErrorCode());
        verify(bookingRepository, never()).save(any());
    }

    @Test
    @DisplayName("Doi tac tick TICH SLOT cho ca 4 loai => khong bi gioi han 1 Nguoi lon kem 1 Tre nho/Em be, tru thang vao slot")
    void createBooking_allowsMultipleToddlersAndInfantsWhenAllCountTowardSlot() {
        User tourist = User.builder().id(100L).email("t@test.com").build();
        Tour tour = wizardTour();
        stubCommon(tour, tourist);
        when(catalogService.priceTable(tour)).thenReturn(new TourBookingCatalogService.PriceTable(Map.of(
                GuestType.ADULT, TourPrice.builder().guestType(GuestType.ADULT).price(new BigDecimal("500000")).countsTowardSlot(true).build(),
                GuestType.CHILD, TourPrice.builder().guestType(GuestType.CHILD).price(new BigDecimal("250000")).countsTowardSlot(true).build(),
                GuestType.TODDLER, TourPrice.builder().guestType(GuestType.TODDLER).price(new BigDecimal("150000")).countsTowardSlot(true).build(),
                GuestType.INFANT, TourPrice.builder().guestType(GuestType.INFANT).price(new BigDecimal("50000")).countsTowardSlot(true).build()
        )));
        stubSlot(tour);

        CreateBookingRequest req = requestWith(List.of(
                new CreateBookingRequest.PassengerRequest(
                        "Nguoi lon 1", LocalDate.of(1992, 1, 1), "MALE",
                        "adult@test.com", GuestType.ADULT, "079192000011"),
                new CreateBookingRequest.PassengerRequest(
                        "Tre nho 1", date.minusYears(3), "MALE", null, GuestType.TODDLER),
                new CreateBookingRequest.PassengerRequest(
                        "Tre nho 2", date.minusYears(4), "FEMALE", null, GuestType.TODDLER),
                new CreateBookingRequest.PassengerRequest(
                        "Em be 1", date.minusYears(1), "MALE", null, GuestType.INFANT)
        ));

        when(tourSlotRepository.atomicReserveSlots(20L, 4)).thenReturn(1);
        when(tourSlotRepository.findBookedCountForUpdate(20L)).thenReturn(14);
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> {
            Booking b = inv.getArgument(0);
            b.setId(1001L);
            return b;
        });
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));
        when(slotHoldRepository.save(any(BookingSlotHold.class))).thenAnswer(inv -> inv.getArgument(0));

        BookingResponse booking = bookingService.createBooking(req, 100L);

        assertEquals(1001L, booking.id());
        verify(tourSlotRepository).atomicReserveSlots(20L, 4);
    }
}
