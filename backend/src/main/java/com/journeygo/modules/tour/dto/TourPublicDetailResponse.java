package com.journeygo.modules.tour.dto;

import com.journeygo.modules.tour.dto.wizard.TourDetailResponse;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.VideoSource;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;

/**
 * Chi tiết tour cho du khách (trang chi tiết trên mobile/web).
 *
 * <p>Chỉ chứa thông tin công khai: KHÔNG có đáp án quiz, đáp án tự luận, mã QR của hoạt động
 * hay ghi chú kiểm duyệt. Nội dung văn hoá của điểm dừng (câu chuyện, ảnh tư liệu, hiện vật) cũng bị ẩn: du khách
 * chỉ nhận được sau khi check-in, qua {@code GET /journeys/{id}/destinations/{stopId}/culture}; ở đây chỉ còn
 * số lượng để app giới thiệu trước. Tour luồng cũ ({@code wizardTour = false}) chỉ có phần thông tin chung.
 */
@Builder
@Schema(description = "Chi tiết tour công khai cho du khách")
public record TourPublicDetailResponse(
        Long tourId,
        String title,
        @Schema(description = "true = tour tạo theo luồng 5 bước (có điểm dừng, lịch trình, bảng giá)") boolean wizardTour,
        TourFormat tourFormat,
        Integer durationMinutes,
        Integer durationDays,
        Integer durationNights,
        Boolean accommodationIncluded,
        @Schema(description = "Loại hình lưu trú (chỉ hiển thị khi tour nhiều ngày và đã bao gồm lưu trú)") String accommodation,
        TourDetailResponse.Ref region,
        TourDetailResponse.Ref theme,
        String providerName,
        @Schema(description = "ID nhà tour — dùng để mở chat hỗ trợ trước khi mua tour") Long providerId,
        @Schema(description = "ID hồ sơ đối tác (provider_profiles.id) của nhà tour — "
                + "dùng để áp dụng voucher đúng phạm vi đối tác. KHÁC với providerId (users.id).")
        Long providerProfileId,
        String description,
        List<String> highlights,
        @Schema(description = "Ảnh bìa đứng đầu, sau đó là album ảnh của tour") List<String> images,
        String coverImageUrl,
        List<TourDetailResponse.ItineraryDay> itinerary,
        String priceIncludes,
        String priceExcludes,
        String forceMajeure,
        String refundPolicy,
        String cancellationPolicy,
        String contactInfo,
        @Schema(description = "Giá hiển thị (giá người lớn với tour 5 bước)") BigDecimal price,
        @Schema(description = "Bảng giá theo loại khách — chỉ để hiển thị") List<Price> prices,
        Integer maxGuestsPerSlot,
        @Schema(description = "Ngày khởi hành từ hôm nay trở đi") List<LocalDate> upcomingDepartureDates,
        @Schema(description = "Giờ khởi hành (chữ tự do) — dùng chung cho mọi ngày") String departureTime,
        @Schema(description = "Địa điểm tập trung") String meetingPoint,
        @Schema(description = "Giờ đón và điểm đón") String pickupInfo,
        @Schema(description = "Phương tiện di chuyển") String transportation,
        List<Stop> stops,
        @Schema(description = "Tổng số nhiệm vụ (câu quiz + hoạt động thực địa)") int taskCount,
        @Schema(description = "Tổng điểm thưởng tối đa") int totalPoints
) {
    public record Price(GuestType guestType, String label, String ageRange, BigDecimal price,
                        boolean alwaysFree, boolean countsTowardSlot) {}

    /** Hoạt động thực địa: tên, thời lượng và điểm. Không có mã QR hay câu hỏi kèm đáp án. */
    public record Activity(String activityName, Integer durationSeconds, Integer points) {}

    public record Stop(Long id, int sequenceOrder, String name, String shortDescription, String guestNote,
                       String imageUrl, String videoUrl, VideoSource videoSource,
                       @Schema(description = "Có câu chuyện văn hoá (nội dung mở khi check-in)") boolean hasCulturalStory,
                       @Schema(description = "Số ảnh tư liệu văn hoá") int culturalImageCount,
                       @Schema(description = "Số hiện vật") int artifactCount,
                       @Schema(description = "Số câu quiz tại điểm dừng") int quizCount,
                       List<Activity> activities,
                       @Schema(description = "Vị trí check-in trạm (tour cũ: checkpoint đầu tiên có toạ độ) — để vẽ bản đồ") BigDecimal latitude,
                       BigDecimal longitude,
                       int maxPoints,
                       @Schema(description = "Bán kính check-in trạm (mét); tour cũ chưa có vị trí riêng: 300") Integer checkInRadiusMeters) {}

    /** Bán kính check-in khi điểm dừng chưa có vị trí riêng — khớp RealTourInfoProvider.STOP_CHECK_IN_RADIUS_METERS. */
    private static final int LEGACY_STOP_RADIUS_METERS = 300;

    /** Lọc dữ liệu của luồng 5 bước xuống phần công khai. */
    public static TourPublicDetailResponse fromWizard(TourDetailResponse d, BigDecimal price, LocalDate today) {
        return fromWizard(d, price, today, null);
    }

    /**
     * @param providerProfileId ID {@code provider_profiles.id} của nhà tour (có thể null nếu
     *                          nhà tour chưa có hồ sơ đối tác) — dùng cho voucher phạm vi PARTNER.
     */
    public static TourPublicDetailResponse fromWizard(TourDetailResponse d, BigDecimal price, LocalDate today,
                                                      Long providerProfileId) {
        List<Stop> stops = d.stops().stream().map(TourPublicDetailResponse::toStop).toList();
        int taskCount = stops.stream().mapToInt(s -> s.quizCount() + s.activities().size()).sum();
        List<String> images = new java.util.ArrayList<>();
        if (d.coverImageUrl() != null && !d.coverImageUrl().isBlank()) images.add(d.coverImageUrl());
        d.images().stream().filter(url -> !images.contains(url)).forEach(images::add);
        return TourPublicDetailResponse.builder()
                .tourId(d.tourId())
                .title(d.title())
                .wizardTour(true)
                .tourFormat(d.tourFormat())
                .durationMinutes(d.durationMinutes())
                .durationDays(d.durationDays())
                .durationNights(d.durationNights())
                .accommodationIncluded(d.tourFormat() == TourFormat.MULTI_DAY && d.durationDays() != null && d.durationDays() >= 2
                        ? d.accommodationIncluded() : null)
                .accommodation(d.tourFormat() == TourFormat.MULTI_DAY && d.durationDays() != null && d.durationDays() >= 2
                        && Boolean.TRUE.equals(d.accommodationIncluded()) ? d.accommodation() : null)
                .region(d.region())
                .theme(d.theme())
                .providerName(d.createdByName())
                .providerId(d.createdById())
                .providerProfileId(providerProfileId)
                .description(d.description())
                .highlights(d.highlights())
                .images(images)
                .coverImageUrl(d.coverImageUrl())
                // Bỏ những ngày đối tác để trống hoàn toàn
                .itinerary(d.itinerary().stream()
                        .filter(day -> day.title() != null || day.mainActivity() != null || day.content() != null)
                        .toList())
                .priceIncludes(d.priceIncludes())
                .priceExcludes(d.priceExcludes())
                .forceMajeure(d.forceMajeure())
                .refundPolicy(d.refundPolicy())
                .cancellationPolicy(d.cancellationPolicy())
                .contactInfo(d.contactInfo())
                .price(price)
                // Chỉ hiện loại khách đã có giá (0đ = miễn phí); tính chỗ theo khai báo của đối tác.
                .prices(d.prices().stream()
                        .filter(p -> p.price() != null)
                        .map(p -> new Price(p.guestType(), p.label(), p.ageRange(),
                                p.price(), p.alwaysFree(), p.countsTowardSlot()))
                        .toList())
                .maxGuestsPerSlot(d.maxGuestsPerSlot())
                .upcomingDepartureDates(d.departureDates().stream().filter(day -> !day.isBefore(today)).toList())
                .departureTime(d.departureTime())
                .meetingPoint(d.meetingPoint())
                .pickupInfo(d.pickupInfo())
                .transportation(d.transportation())
                .stops(stops)
                .taskCount(taskCount)
                .totalPoints(stops.stream().mapToInt(Stop::maxPoints).sum())
                .build();
    }

    private static Stop toStop(TourDetailResponse.Stop s) {
        // Ưu tiên vị trí check-in trạm; tour cũ chưa có thì lấy checkpoint đầu tiên có toạ độ.
        boolean stopLocated = s.latitude() != null && s.longitude() != null;
        TourDetailResponse.Experience located = stopLocated ? null : s.experiences().stream()
                .filter(e -> e.checkpointLatitude() != null && e.checkpointLongitude() != null)
                .findFirst().orElse(null);
        return new Stop(s.id(), s.sequenceOrder(), s.name(), s.shortDescription(), s.guestNote(),
                s.imageUrl(), s.videoUrl(), s.videoSource(),
                s.culturalContent() != null && !s.culturalContent().isBlank(),
                s.culturalImages() == null ? 0 : s.culturalImages().size(),
                s.artifacts() == null ? 0 : s.artifacts().size(),
                s.quiz().size(),
                s.experiences().stream()
                        .map(e -> new Activity(e.activityName(), e.durationSeconds(), e.points()))
                        .toList(),
                stopLocated ? s.latitude() : located == null ? null : located.checkpointLatitude(),
                stopLocated ? s.longitude() : located == null ? null : located.checkpointLongitude(),
                s.maxPoints(),
                stopLocated && s.checkInRadiusMeters() != null ? s.checkInRadiusMeters()
                        : located == null ? null : LEGACY_STOP_RADIUS_METERS);
    }

    /** Tour luồng cũ: chỉ có thông tin chung, điểm đến xem qua {@code GET /tours/{id}}. */
    public static TourPublicDetailResponse fromLegacy(TourResponse t) {
        return fromLegacy(t, null);
    }

    /**
     * @param providerProfileId ID {@code provider_profiles.id} của nhà tour (có thể null).
     */
    public static TourPublicDetailResponse fromLegacy(TourResponse t, Long providerProfileId) {
        return TourPublicDetailResponse.builder()
                .tourId(t.tourId())
                .title(t.title())
                .wizardTour(false)
                .durationDays(t.durationDays())
                .providerName(t.createdBy())
                .providerId(t.providerId())
                .providerProfileId(providerProfileId)
                .highlights(List.of())
                .images(t.coverImageUrl() == null ? List.of() : List.of(t.coverImageUrl()))
                .coverImageUrl(t.coverImageUrl())
                .itinerary(List.of())
                .price(Objects.requireNonNullElse(t.price(), BigDecimal.ZERO))
                .prices(List.of())
                .upcomingDepartureDates(List.of())
                .stops(List.of())
                .taskCount(t.taskCount())
                .totalPoints(t.totalTaskPoints())
                .build();
    }
}
