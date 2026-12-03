package com.journeygo.modules.refund.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;

/**
 * Tổng hợp số liệu hoàn tiền cho tab "Yêu cầu hoàn tiền" (ADMIN).
 *
 * <p>Gồm 3 ô chỉ số:
 * <ul>
 *   <li><b>Tổng số đơn hoàn</b> — tổng số yêu cầu hoàn tiền đã gửi (mọi trạng thái).</li>
 *   <li><b>Hoàn thành công / Từ chối</b> — số yêu cầu đã hoàn tiền thành công và số
 *       yêu cầu bị từ chối.</li>
 *   <li><b>Tổng số tiền đã hoàn</b> — tổng tiền thực đã trả lại cho khách.</li>
 * </ul>
 *
 * <p>⚠️ Số liệu là TOÀN HỆ THỐNG — không phụ thuộc bộ lọc/phân trang đang xem.
 */
@Builder
@Schema(description = "Tổng hợp số liệu hoàn tiền (ADMIN)")
public record RefundStatsResponse(

        @Schema(description = "Tổng số yêu cầu hoàn tiền (mọi trạng thái)")
        long totalCount,

        @Schema(description = "Số yêu cầu đã hoàn tiền thành công")
        long refundedCount,

        @Schema(description = "Số yêu cầu bị từ chối")
        long rejectedCount,

        @Schema(description = "Số yêu cầu đang chờ xử lý (chờ duyệt / đang hoàn tiền)")
        long pendingCount,

        @Schema(description = "Tổng số tiền đã hoàn thành thành công")
        BigDecimal totalRefundedAmount
) {
}
