package com.journeygo.modules.content.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.journeygo.modules.content.entity.CulturalContent;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.time.Instant;
import java.util.List;

@Builder(toBuilder = true)
@Schema(description = "Thông tin nội dung văn hóa")
public record CulturalContentResponse(

        @Schema(description = "ID nội dung") Long id,
        @Schema(description = "ID điểm đến liên kết") Long destinationId,
        @Schema(description = "Tên điểm đến liên kết") String destinationName,
        @Schema(description = "Tiêu đề nội dung") String title,
        @Schema(description = "Loại nội dung") String contentType,
        @Schema(description = "Thứ tự sắp xếp") int sequenceOrder,
        @Schema(description = "Mô tả ngắn gọn") String description,
        @Schema(description = "Nội dung bài viết") String contentText,
        @Schema(description = "Đường dẫn file media") String mediaUrl,
        @JsonIgnore
        @Schema(hidden = true, description = "Cloudinary public ID nội bộ") String mediaPublicId,
        @Schema(description = "Thời lượng phát (giây)") Integer duration,
        @Schema(description = "Thư viện ảnh của nội dung") List<String> imageUrls,
        @Schema(description = "Số lượt phát / xem") long playCount,
        @Schema(description = "Đã xóa") boolean deleted,
        @Schema(description = "Thời gian tạo") Instant createdAt,
        @Schema(description = "Thời gian cập nhật") Instant updatedAt,
        @Schema(description = "Trạng thái kiểm duyệt (PENDING, APPROVED, REJECTED); null với nội dung cũ chưa qua kiểm duyệt") String reviewStatus,
        /**
         * ⚠️ SECURITY (BUG-SEC-02): {@code true} ⇒ nội dung đang bị khoá (chưa check-in),
         * {@code contentText} / {@code mediaUrl} bị ẩn và chỉ còn phần giới thiệu.
         */
        @Schema(description = "Nội dung đang bị khoá (du khách chưa check-in tại điểm đến)") boolean locked
) {
    public static CulturalContentResponse fromEntity(CulturalContent content) {
        if (content == null) return null;
        return CulturalContentResponse.builder()
                .id(content.getId())
                .destinationId(content.getDestination() != null ? content.getDestination().getId() : null)
                .destinationName(content.getDestination() != null ? content.getDestination().getName() : null)
                .title(content.getTitle())
                .contentType(content.getContentType())
                .sequenceOrder(content.getSequenceOrder())
                .description(content.getDescription())
                .contentText(content.getContentText())
                .mediaUrl(content.getMediaUrl())
                .mediaPublicId(content.getMediaPublicId())
                .duration(content.getDuration())
                .imageUrls(content.getImageUrls() == null ? List.of() : List.copyOf(content.getImageUrls()))
                .playCount(content.getPlayCount())
                .deleted(content.isDeleted())
                .createdAt(content.getCreatedAt())
                .updatedAt(content.getUpdatedAt())
                .locked(false)
                .build();
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-02): bản xem trước (public) — chỉ giữ phần giới thiệu,
     * ẩn toàn văn ({@code contentText}) và media ({@code mediaUrl}).
     *
     * <p>Ảnh chỉ giữ ảnh đầu tiác để làm ảnh bìa (tránh rò toàn bộ thư viện ảnh của nội dung).
     */
    public static CulturalContentResponse preview(CulturalContent content) {
        if (content == null) return null;
        List<String> images = content.getImageUrls() == null ? List.of() : content.getImageUrls();
        return CulturalContentResponse.builder()
                .id(content.getId())
                .destinationId(content.getDestination() != null ? content.getDestination().getId() : null)
                .destinationName(content.getDestination() != null ? content.getDestination().getName() : null)
                .title(content.getTitle())
                .contentType(content.getContentType())
                .sequenceOrder(content.getSequenceOrder())
                .description(content.getDescription())
                .contentText(null)
                .mediaUrl(null)
                .mediaPublicId(null)
                .duration(content.getDuration())
                .imageUrls(images.isEmpty() ? List.of() : List.of(images.get(0)))
                .playCount(content.getPlayCount())
                .deleted(content.isDeleted())
                .createdAt(content.getCreatedAt())
                .updatedAt(content.getUpdatedAt())
                .locked(true)
                .build();
    }
}
