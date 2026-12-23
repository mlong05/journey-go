package com.journeygo.modules.tour.dto.wizard;

import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.entity.enums.TourVisibility;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

@Schema(description = "Dòng tour trong danh sách Quản lý tour của đối tác")
public record TourSummaryResponse(
        Long tourId,
        String title,
        TourStatus status,
        TourVisibility visibility,
        String specificUserEmail,
        TourFormat tourFormat,
        String coverImageUrl,
        String regionName,
        String themeName,
        int stopCount,
        int versionNumber,
        Instant updatedAt,
        Instant submittedAt,
        Instant publishedAt
) {
    public static TourSummaryResponse fromEntity(Tour t) {
        return fromEntity(t, t.getStops().size());
    }

    /** Dùng với COUNT GROUP BY theo tourId để không nạp toàn bộ danh sách TourStop vào RAM. */
    public static TourSummaryResponse fromEntity(Tour t, int stopCount) {
        return new TourSummaryResponse(t.getTourId(), t.getTitle(), t.getStatus(),
                t.getVisibility(), t.getSpecificUserEmail(),
                t.getTourFormat(),
                t.getCoverImageUrl(),
                t.getRegion() != null ? t.getRegion().getName() : null,
                t.getTheme() != null ? t.getTheme().getName() : null,
                stopCount, t.getVersionNumber(), t.getUpdatedAt(), t.getSubmittedAt(), t.getPublishedAt());
    }
}
