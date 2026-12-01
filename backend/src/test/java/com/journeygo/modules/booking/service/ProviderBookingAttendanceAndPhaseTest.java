package com.journeygo.modules.booking.service;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.ProviderDepartureResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.PassengerAttendanceStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ProviderBookingAttendanceAndPhaseTest {

    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    @Mock
    private BookingRepository bookingRepository;
    @Mock
    private BookingPassengerRepository passengerRepository;
    @Mock
    private BookingPassengerChangeRepository changeRepository;
    @Mock
    private TourRepository tourRepository;
    @Mock
    private TourSlotRepository tourSlotRepository;
    @Mock
    private RefundRequestRepository refundRequestRepository;

    @InjectMocks
    private ProviderBookingService service;

    private User provider;
    private Tour oneDayTour;
    private Tour threeDayTour;
    private LocalDate today;

    @BeforeEach
    void setUp() {
        today = LocalDate.now(VN);
        provider = new User();
        provider.setId(5L);

        oneDayTour = Tour.builder()
                .tourId(101L)
                .title("Tour 1 ngày")
                .durationDays(1)
                .createdBy(provider)
                .build();

        threeDayTour = Tour.builder()
                .tourId(102L)
                .title("Tour 3 ngày")
                .durationDays(3)
                .createdBy(provider)
                .build();
    }

    @Test
    @DisplayName("resolvePhase: phan loai chinh xac UPCOMING / ONGOING / ENDED cho tour 1 ngay va nhieu ngay")
    void resolvePhaseSingleAndMultiDay() {
        assertThat(ProviderBookingService.resolvePhase(today.plusDays(1), 1, today))
                .isEqualTo(ProviderBookingService.DeparturePhase.UPCOMING);
        assertThat(ProviderBookingService.resolvePhase(today, 1, today))
                .isEqualTo(ProviderBookingService.DeparturePhase.ONGOING);
        assertThat(ProviderBookingService.resolvePhase(today.minusDays(1), 1, today))
                .isEqualTo(ProviderBookingService.DeparturePhase.ENDED);

        // Tour 3 ngày khởi hành 2 ngày trước => hôm nay là ngày thứ 3 => vẫn ONGOING
        assertThat(ProviderBookingService.resolvePhase(today.minusDays(2), 3, today))
                .isEqualTo(ProviderBookingService.DeparturePhase.ONGOING);
        // Tour 3 ngày khởi hành 3 ngày trước => đã kết thúc hôm qua => ENDED
        assertThat(ProviderBookingService.resolvePhase(today.minusDays(3), 3, today))
                .isEqualTo(ProviderBookingService.DeparturePhase.ENDED);
    }

    @Test
    @DisplayName("listDepartures(ONGOING): bao gom tour 1 ngay hom nay va tour nhieu ngay dang chay, kem thong ke diem danh")
    void listDeparturesOngoingIncludesMultiDayAndAttendanceCounts() {
        TourSlot ongoingOneDay = TourSlot.builder()
                .tour(oneDayTour).slotDate(today).capacity(20).bookedCount(2).status(TourSlotStatus.OPEN).build();
        TourSlot ongoingThreeDay = TourSlot.builder()
                .tour(threeDayTour).slotDate(today.minusDays(1)).capacity(15).bookedCount(3).status(TourSlotStatus.OPEN).build();
        TourSlot endedOneDay = TourSlot.builder()
                .tour(oneDayTour).slotDate(today.minusDays(2)).capacity(20).bookedCount(1).status(TourSlotStatus.OPEN).build();

        when(tourSlotRepository.findProviderSlotsBetween(eq(5L), any(), any()))
                .thenReturn(List.of(ongoingOneDay, ongoingThreeDay, endedOneDay));
        when(bookingRepository.aggregateProviderRefundedSlots(eq(5L), any(), any(), anyList()))
                .thenReturn(List.of());
        when(bookingRepository.aggregateProviderBookings(eq(5L), any(), any(), anyList()))
                .thenReturn(List.of(
                        new Object[]{101L, today, BookingStatus.CONFIRMED, 1L, BigDecimal.valueOf(500_000)},
                        new Object[]{102L, today.minusDays(1), BookingStatus.CONFIRMED, 1L, BigDecimal.valueOf(1_500_000)},
                        new Object[]{101L, today.minusDays(2), BookingStatus.COMPLETED, 1L, BigDecimal.valueOf(500_000)}
                ));
        when(passengerRepository.aggregateProviderPassengers(eq(5L), any(), any(), anyList()))
                .thenReturn(List.of());
        when(passengerRepository.aggregateProviderAttendance(eq(5L), any(), any(), anyList(), anyList()))
                .thenReturn(List.of(
                        new Object[]{101L, today, PassengerAttendanceStatus.PRESENT, 2L},
                        new Object[]{102L, today.minusDays(1), PassengerAttendanceStatus.ABSENT, 1L},
                        new Object[]{102L, today.minusDays(1), PassengerAttendanceStatus.UNMARKED, 2L}
                ));

        PageResponse<ProviderDepartureResponse> page = service.listDepartures(
                5L, null, ProviderBookingService.DepartureScope.ONGOING, null, null, false, PageRequest.of(0, 20));

        assertThat(page.getContent()).hasSize(2);
        ProviderDepartureResponse multi = page.getContent().get(0);
        assertThat(multi.tourId()).isEqualTo(102L);
        assertThat(multi.phase()).isEqualTo("ONGOING");
        assertThat(multi.endDate()).isEqualTo(today.plusDays(1));
        assertThat(multi.absentCount()).isEqualTo(1);
        assertThat(multi.unmarkedCount()).isEqualTo(2);

        ProviderDepartureResponse single = page.getContent().get(1);
        assertThat(single.tourId()).isEqualTo(101L);
        assertThat(single.phase()).isEqualTo("ONGOING");
        assertThat(single.presentCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("updatePassengerAttendance: cho phep diem danh PRESENT/ABSENT khi tour ONGOING")
    void updateAttendanceAllowedWhenOngoing() {
        Booking booking = Booking.builder()
                .id(10L).tour(oneDayTour).experienceDate(today).status(BookingStatus.CONFIRMED).build();
        BookingPassenger passenger = BookingPassenger.builder()
                .id(20L).booking(booking).fullName("Nguyen Van A").status(BookingPassengerStatus.ACTIVE).build();

        when(bookingRepository.findByIdWithRelations(10L)).thenReturn(Optional.of(booking));
        when(refundRequestRepository.findRefundedBookingIds(eq(5L), anyList())).thenReturn(List.of());
        when(passengerRepository.findByIdAndBooking_Id(20L, 10L)).thenReturn(Optional.of(passenger));
        when(passengerRepository.save(any(BookingPassenger.class))).thenAnswer(inv -> inv.getArgument(0));

        BookingPassengerResponse resp = service.updatePassengerAttendance(5L, 10L, 20L, PassengerAttendanceStatus.PRESENT);

        assertThat(resp.attendanceStatus()).isEqualTo(PassengerAttendanceStatus.PRESENT);
        assertThat(resp.attendanceMarkedAt()).isNotNull();
        assertThat(passenger.getAttendanceMarkedBy()).isEqualTo(5L);
    }

    @Test
    @DisplayName("updatePassengerAttendance: chan khi tour UPCOMING hoac ENDED")
    void updateAttendanceBlockedWhenNotOngoing() {
        Booking upcoming = Booking.builder()
                .id(11L).tour(oneDayTour).experienceDate(today.plusDays(1)).status(BookingStatus.CONFIRMED).build();
        Booking ended = Booking.builder()
                .id(12L).tour(oneDayTour).experienceDate(today.minusDays(1)).status(BookingStatus.COMPLETED).build();

        when(bookingRepository.findByIdWithRelations(11L)).thenReturn(Optional.of(upcoming));
        when(bookingRepository.findByIdWithRelations(12L)).thenReturn(Optional.of(ended));
        when(refundRequestRepository.findRefundedBookingIds(eq(5L), anyList())).thenReturn(List.of());

        assertThatThrownBy(() -> service.updatePassengerAttendance(5L, 11L, 20L, PassengerAttendanceStatus.PRESENT))
                .isInstanceOf(AppException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.BOOKING_ATTENDANCE_NOT_ALLOWED);

        assertThatThrownBy(() -> service.updatePassengerAttendance(5L, 12L, 20L, PassengerAttendanceStatus.ABSENT))
                .isInstanceOf(AppException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.BOOKING_ATTENDANCE_NOT_ALLOWED);
    }

    @Test
    @DisplayName("updatePassengerAttendance: chan hanh khach da bi REPLACED")
    void updateAttendanceBlockedForReplacedPassenger() {
        Booking booking = Booking.builder()
                .id(13L).tour(oneDayTour).experienceDate(today).status(BookingStatus.CONFIRMED).build();
        BookingPassenger replaced = BookingPassenger.builder()
                .id(21L).booking(booking).fullName("Old Guest").status(BookingPassengerStatus.REPLACED).build();

        when(bookingRepository.findByIdWithRelations(13L)).thenReturn(Optional.of(booking));
        when(refundRequestRepository.findRefundedBookingIds(eq(5L), anyList())).thenReturn(List.of());
        when(passengerRepository.findByIdAndBooking_Id(21L, 13L)).thenReturn(Optional.of(replaced));

        assertThatThrownBy(() -> service.updatePassengerAttendance(5L, 13L, 21L, PassengerAttendanceStatus.PRESENT))
                .isInstanceOf(AppException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.BOOKING_PASSENGER_NOT_ACTIVE);
    }
}
