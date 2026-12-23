package com.journeygo.modules.tour.service;

import com.journeygo.modules.tour.dto.TourResponse;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.TourPrice;
import com.journeygo.modules.tour.repository.TourPriceRepository;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tourfeedback.repository.TourCustomerReviewRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TourPricingServiceTest {

    @Mock
    private TourRepository tourRepository;

    @Mock
    private TourPriceRepository tourPriceRepository;

    @Mock
    private TourAvailabilityService availabilityService;

    @Mock
    private TourCustomerReviewRepository tourCustomerReviewRepository;

    @InjectMocks
    private TourPricingService tourPricingService;

    @Test
    @DisplayName("Danh sách chỉ có tour 5 bước: bỏ qua 3 query luồng cũ và dùng COUNT GROUP BY cho stopCount")
    void mapperFor_wizardOnlyTours_skipsLegacyQueriesAndUsesPrecomputedStopCount() {
        Tour wizardTour = Tour.builder()
                .tourId(101L)
                .title("Hành trình Di sản Đà Nẵng")
                .tourFormat(TourFormat.MULTI_DAY)
                .build();
        TourPrice adultPrice = TourPrice.builder()
                .tour(wizardTour)
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("2500000"))
                .build();

        when(tourPriceRepository.findByTourIdsAndGuestType(List.of(101L), GuestType.ADULT))
                .thenReturn(List.of(adultPrice));
        when(tourRepository.countStopsByTourIds(List.of(101L)))
                .thenReturn(List.<Object[]>of(new Object[]{101L, 4L}));
        when(tourRepository.sumStopQuizByTourIds(List.of(101L)))
                .thenReturn(List.<Object[]>of(new Object[]{101L, 6L, 60L}));
        when(tourRepository.sumStopExperiencesByTourIds(List.of(101L)))
                .thenReturn(List.<Object[]>of(new Object[]{101L, 2L, 40L}));
        when(availabilityService.nextDepartureDates(List.of(wizardTour)))
                .thenReturn(Map.of(101L, LocalDate.of(2027, 1, 15)));
        when(tourCustomerReviewRepository.aggregateBatchByTourIds(List.of(101L)))
                .thenReturn(List.of());

        Function<Tour, TourResponse> mapper = tourPricingService.mapperFor(List.of(wizardTour));
        TourResponse response = mapper.apply(wizardTour);

        assertEquals(4, response.stopCount());
        assertEquals(4, response.destinationCount());
        assertEquals(new BigDecimal("2500000"), response.price());
        assertEquals(8, response.taskCount());
        assertEquals(100, response.totalTaskPoints());

        verify(tourRepository, never()).sumExperiencePricesByTourIds(anyList());
        verify(tourRepository, never()).sumTaskRewardsByTourIds(anyList());
        verify(tourRepository, never()).countDisabledBadgesByTourIds(anyList());
    }
}
