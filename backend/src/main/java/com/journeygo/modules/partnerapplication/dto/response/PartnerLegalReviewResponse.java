package com.journeygo.modules.partnerapplication.dto.response;

import com.journeygo.modules.partnerapplication.entity.PartnerApplication;
import com.journeygo.modules.partnerapplication.entity.enums.LegalReviewStatus;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerApplicationStatus;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * Thông tin đơn đăng ký đối tác dành riêng cho Kiểm duyệt viên thẩm định pháp lý.
 *
 * <p>Chỉ trả về đúng 2 nhóm thông tin phục vụ xác minh pháp lý &amp; giấy tờ:
 * <ol>
 *   <li>Thông tin người đại diện</li>
 *   <li>Thông tin doanh nghiệp &amp; tài liệu đính kèm</li>
 * </ol>
 * Không bao gồm thông tin ngân hàng/thanh toán, cam kết hay ghi chú nội bộ của Admin.
 */
@Schema(description = "Chi tiết đơn đăng ký đối tác dành riêng cho Kiểm duyệt viên (chỉ gồm Thông tin người đại diện & Thông tin doanh nghiệp)")
public record PartnerLegalReviewResponse(
        @Schema(description = "ID đơn") Long id,
        @Schema(description = "Trạng thái đơn") PartnerApplicationStatus status,

        // ── Trạng thái thẩm định pháp lý ─────────────────────────────────────────
        @Schema(description = "Kết quả thẩm định pháp lý của kiểm duyệt viên") LegalReviewStatus legalReviewStatus,
        @Schema(description = "Lý do / ghi chú thẩm định pháp lý") String legalReviewNote,
        @Schema(description = "Tên kiểm duyệt viên thẩm định") String legalReviewerName,
        @Schema(description = "Thời điểm kiểm duyệt viên thẩm định") Instant legalReviewedAt,

        // ── 1. Thông tin người đại diện ──────────────────────────────────────────
        @Schema(description = "Email người đại diện") String email,
        @Schema(description = "Email đã xác minh") boolean emailVerified,
        @Schema(description = "Số điện thoại") String phone,
        @Schema(description = "Họ tên người đại diện") String representativeName,
        @Schema(description = "Chức vụ người đại diện") String representativePosition,

        // ── 2. Thông tin doanh nghiệp ────────────────────────────────────────────
        @Schema(description = "Tên doanh nghiệp / cơ sở") String businessName,
        @Schema(description = "Loại hình đối tác") String partnerType,
        @Schema(description = "Phạm vi hoạt động (quốc tế / nội địa)") String travelScope,
        @Schema(description = "Mã số thuế") String taxCode,
        @Schema(description = "Thông tin đăng ký kinh doanh") String businessRegistrationInfo,
        @Schema(description = "URL giấy phép hoạt động") String operationLicenseUrl,
        @Schema(description = "URL giấy phép lữ hành") String travelLicenseUrl,
        @Schema(description = "URL giấy ký quỹ") String signatureDocumentUrl,
        @Schema(description = "URL giấy đăng ký kinh doanh / GPKD") String businessRegistrationUrl,
        @Schema(description = "Tỉnh / Thành phố") String province,
        @Schema(description = "Phường / Xã") String ward,
        @Schema(description = "Số nhà, tên đường...") String addressDetail,
        @Schema(description = "Phạm vi hoạt động") String businessScope,

        @Schema(description = "Thời điểm gửi đơn") Instant submittedAt,
        @Schema(description = "Thời điểm tạo") Instant createdAt,
        @Schema(description = "Thời điểm cập nhật") Instant updatedAt
) {

    public static PartnerLegalReviewResponse fromEntity(PartnerApplication app) {
        return new PartnerLegalReviewResponse(
                app.getId(),
                app.getStatus(),
                app.getLegalReviewStatus(),
                app.getLegalReviewNote(),
                app.getLegalReviewer() == null ? null : app.getLegalReviewer().getFullName(),
                app.getLegalReviewedAt(),
                app.getEmail(),
                app.isEmailVerified(),
                app.getPhone(),
                app.getRepresentativeName(),
                app.getRepresentativePositionDisplay(),
                app.getBusinessName(),
                app.getPartnerType() == null ? null : app.getPartnerType().name(),
                app.getTravelScope() == null ? null : app.getTravelScope().name(),
                app.getTaxCode(),
                app.getBusinessRegistrationInfo(),
                app.getOperationLicenseUrl(),
                app.getTravelLicenseUrl(),
                app.getSignatureDocumentUrl(),
                app.getBusinessRegistrationUrl(),
                app.getProvince(),
                app.getWard(),
                app.getAddressDetail(),
                app.getBusinessScope(),
                app.getSubmittedAt(),
                app.getCreatedAt(),
                app.getUpdatedAt()
        );
    }
}
