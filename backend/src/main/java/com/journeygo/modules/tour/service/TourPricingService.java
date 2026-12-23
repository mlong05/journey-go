package com.journeygo.modules.tour.service;

import com.journeygo.modules.tour.dto.TourResponse;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.repository.TourPriceRepository;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourRewardProjection;
import com.journeygo.modules.tourfeedback.repository.TourCustomerReviewRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * Giá tour không lưu trong DB: bằng tổng giá các Experience PUBLISHED
 * của những điểm đến nằm trong hành trình.
 */
@Service
@RequiredArgsConstructor
public class TourPricingService {

    private final TourRepository tourRepository;
    private final TourPriceRepository tourPriceRepository;
    /** Tính ngày khởi hành gần nhất cho CẢ tour luồng 5 bước lẫn tour luồng cũ. */
    private final TourAvailabilityService availabilityService;
    private final TourCustomerReviewRepository tourCustomerReviewRepository;

    @Transactional(readOnly = true)
    public TourResponse toResponse(Tour tour) {
        return mapperFor(List.of(tour)).apply(tour);
    }

    /** Một query cho cả danh sách tour, tránh N+1. */
    @Transactional(readOnly = true)
    public Function<Tour, TourResponse> mapperFor(Collection<Tour> tours) {
        List<Long> ids = tours.stream().map(Tour::getTourId).toList();
        if (ids.isEmpty()) return TourResponse::fromEntity;
        List<Long> wizardIds = tours.stream().filter(Tour::isWizardTour).map(Tour::getTourId).toList();
        List<Long> legacyIds = tours.stream().filter(t -> !t.isWizardTour()).map(Tour::getTourId).toList();

        // Chỉ chạy 3 query tổng hợp của luồng cũ khi danh sách thực sự có tour luồng cũ.
        Map<Long, BigDecimal> totals = new HashMap<>();
        Map<Long, TourRewardProjection> rewards = new HashMap<>();
        Map<Long, Long> disabledBadges = new HashMap<>();
        if (!legacyIds.isEmpty()) {
            tourRepository.sumExperiencePricesByTourIds(legacyIds)
                    .forEach(p -> totals.put(p.tourId(), p.totalPrice()));
            tourRepository.sumTaskRewardsByTourIds(legacyIds)
                    .forEach(r -> rewards.put(r.tourId(), r));
            tourRepository.countDisabledBadgesByTourIds(legacyIds)
                    .forEach(row -> disabledBadges.put((Long) row[0], (Long) row[1]));
        }

        // Tour tạo theo luồng 5 bước: giá hiển thị = giá vé người lớn; đếm số điểm dừng bằng COUNT GROUP BY.
        Map<Long, long[]> stopRewards = new HashMap<>();
        Map<Long, Integer> stopCounts = new HashMap<>();
        if (!wizardIds.isEmpty()) {
            tourPriceRepository.findByTourIdsAndGuestType(wizardIds, GuestType.ADULT)
                    .forEach(p -> totals.put(p.getTour().getTourId(), p.getPrice()));
            for (Object[] row : tourRepository.countStopsByTourIds(wizardIds)) {
                stopCounts.put((Long) row[0], ((Number) row[1]).intValue());
            }
            for (Object[] row : tourRepository.sumStopQuizByTourIds(wizardIds)) addReward(stopRewards, row);
            for (Object[] row : tourRepository.sumStopExperiencesByTourIds(wizardIds)) addReward(stopRewards, row);
        }
        Map<Long, LocalDate> nextDepartures = availabilityService.nextDepartureDates(tours);
        Map<Long, double[]> ratings = new HashMap<>();
        if (tourCustomerReviewRepository != null) {
            for (Object[] row : tourCustomerReviewRepository.aggregateBatchByTourIds(ids)) {
                Long tid = (Long) row[0];
                double avg = row[1] instanceof Number n ? Math.round(n.doubleValue() * 10.0) / 10.0 : 0.0;
                long cnt = row[2] instanceof Number n ? n.longValue() : 0L;
                ratings.put(tid, new double[]{avg, cnt});
            }
        }
        return tour -> {
            double[] rating = ratings.get(tour.getTourId());
            Double avgRating = (rating != null && rating[1] > 0) ? rating[0] : null;
            long revCount = rating != null ? (long) rating[1] : 0L;
            Integer precomputedStops = tour.isWizardTour()
                    ? stopCounts.getOrDefault(tour.getTourId(), 0)
                    : null;
            TourResponse.TourResponseBuilder builder = TourResponse.fromEntity(tour, precomputedStops)
                    .toBuilder()
                    .price(totals.getOrDefault(tour.getTourId(), BigDecimal.ZERO))
                    .nextDepartureDate(nextDepartures.get(tour.getTourId()))
                    .averageRating(avgRating)
                    .reviewCount(revCount);
            if (tour.isWizardTour()) {
                long[] reward = stopRewards.getOrDefault(tour.getTourId(), new long[2]);
                return builder
                        .taskCount((int) reward[0])
                        .totalTaskPoints((int) reward[1])
                        .badgeCount(0)
                        .build();
            }
            TourRewardProjection reward = rewards.get(tour.getTourId());
            long badges = tour.getDestinationCount() - disabledBadges.getOrDefault(tour.getTourId(), 0L);
            return builder
                    .taskCount(reward == null ? 0 : reward.taskCount().intValue())
                    .totalTaskPoints(reward == null ? 0 : reward.totalPoints().intValue())
                    .badgeCount((int) Math.max(0, badges))
                    .build();
        };
    }

    /** Cộng dồn [số nhiệm vụ, tổng điểm] từ một dòng [tourId, count, sum]. */
    private static void addReward(Map<Long, long[]> acc, Object[] row) {
        long[] total = acc.computeIfAbsent((Long) row[0], id -> new long[2]);
        total[0] += ((Number) row[1]).longValue();
        total[1] += ((Number) row[2]).longValue();
    }
}
