package com.journeygo.modules.tour.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.moderation.service.TourModerationService;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

/**
 * Batch 1.5.1 (BIZ-03) — vòng đời tour.
 *
 * <p>Không được XÓA / HẠ tour khi còn đơn đặt đang hoạt động hoặc sắp diễn ra,
 * vì du khách đã thanh toán sẽ mất toàn bộ thông tin chuyến đi.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TourServiceDeleteGuardTest {

    @Mock private TourRepository tourRepository;
    @Mock private UserRepository userRepository;
    @Mock private DestinationRepository destinationRepository;
    @Mock private TourModerationService moderationService;
    @Mock private TourPricingService pricingService;
    @Mock private TourDetailMapper detailMapper;
    @Mock private TourAvailabilityService availabilityService;
    @Mock private com.journeygo.modules.providerprofile.service.ProviderProfileService providerProfileService;
    @Mock private ProviderProfileRepository providerProfileRepository;
    @Mock private BookingRepository bookingRepository;

    @InjectMocks
    private TourService service;

    private Tour tour;

    @BeforeEach
    void setUp() {
        tour = Tour.builder()
                .tourId(1L)
                .title("Tour Hội An")
                .tourFormat(TourFormat.DAY_TRIP)
                .status(TourStatus.PUBLISHED)
                .build();
        when(tourRepository.findByTourId(1L)).thenReturn(Optional.of(tour));
        when(tourRepository.save(any())).thenAnswer(i -> i.getArgument(0));
    }

    @Test
    @DisplayName("BIZ-03: tour còn đơn đặt hoạt động/sắp diễn ra ⇒ KHÔNG xóa được")
    void delete_blockedWhenActiveUpcomingBookingsExist() {
        when(bookingRepository.existsActiveUpcomingBookingForTour(anyLong(), any())).thenReturn(true);

        AppException ex = assertThrows(AppException.class, () -> service.delete(1L));

        assertEquals(ErrorCode.TOUR_HAS_ACTIVE_BOOKINGS, ex.getErrorCode());
        verify(tourRepository, never()).save(any());
    }

    @Test
    @DisplayName("BIZ-03: không còn đơn nào ⇒ xóa mềm bình thường")
    void delete_allowedWhenNoActiveUpcomingBookings() {
        when(bookingRepository.existsActiveUpcomingBookingForTour(anyLong(), any())).thenReturn(false);

        service.delete(1L);

        assertTrue(tour.isDeleted());
        verify(tourRepository).save(tour);
    }
}
