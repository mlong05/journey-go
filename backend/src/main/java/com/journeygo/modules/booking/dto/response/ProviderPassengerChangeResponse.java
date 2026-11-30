package com.journeygo.modules.booking.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * Một yêu cầu đổi hành khách từ góc nhìn ĐỐI TÁC (Content Provider).
 *
 * <p>Khác với {@link PassengerChangeResponse} (dùng cho luồng của du khách), DTO này
 * bổ sung ngữ cảnh của đơn để đối tác xét duyệt mà không phải mở từng đơn:
 * tên tour, mã đơn, ngày khởi hành, tên người đặt và tổng tiền đơn.
 *
 * @param priceDelta tổng chênh lệch giá của cả lô (âm = giảm giá ⇒ cần hoàn tiền)
 */
@Builder
@Schema(description = "Yêu cầu đổi hành khách (góc nhìn đối tác)")
public record ProviderPassengerChangeResponse(

        @Schema(description = "ID yêu cầu") Long id,
        @Schema(description = "ID booking") Long bookingId,
        @Schema(description = "Mã đơn") String bookingCode,
        @Schema(description = "Tên người đặt tour") String touristName,
        @Schema(description = "Email người đặt tour") String touristEmail,
        @Schema(description = "ID tour") Long tourId,
        @Schema(description = "Tên tour") String tourTitle,
        @Schema(description = "Ngày khởi hành") LocalDate experienceDate,
        @Schema(description = "Tổng tiền đơn đã chốt") BigDecimal bookingTotalAmount,
        @Schema(description = "Họ tên hành khách đại diện (hành khách đầu tiên trong lô)")
        String passengerName,
        @Schema(description = "Số lượng hành khách bị thay trong lô") Integer passengerCount,
        @Schema(description = "Tổng chênh lệch giá của cả lô (âm = giảm giá)") BigDecimal priceDelta,
        @Schema(description = "Lý do khách hàng yêu cầu thay đổi") String reason,
        @Schema(description = "Trạng thái: PENDING | APPROVED | REJECTED | CANCELLED") String status,
        @Schema(description = "Số tài khoản nhận tiền hoàn") String bankAccountNumber,
        @Schema(description = "Tên chủ tài khoản nhận tiền hoàn") String bankAccountName,
        @Schema(description = "Tên ngân hàng") String bankName,
        @Schema(description = "Chính sách hoàn tiền riêng của tour (do đối tác khai báo)")
        String tourRefundPolicy,
        @Schema(description = "⚠️ (BUG-REF-01) Chế độ áp chính sách hoàn: FULL — yêu cầu đổi hành "
                + "khách luôn hoàn 100% phần chênh lệch giá (không áp bậc thời gian "
                + "80%/50%/0% của nhóm 'Lỗi khách hàng' — khách vẫn đi tour)")
        String refundTier,
        @Schema(description = "Tỷ lệ hoàn áp dụng (luôn = 1.0 cho đổi hành khách)")
        BigDecimal refundRate,
        @Schema(description = "Số tiền hoàn dự kiến = |priceDelta| (hoàn 100% phần chênh lệch)")
        BigDecimal estimatedRefundAmount,
        @Schema(description = "⚠️ (SPAM-01) TỔNG số yêu cầu đổi hành khách khách đã gửi cho "
                + "đơn này (mọi trạng thái) — đối tác dùng để đánh giá yêu cầu là "
                + "spam / trục lợi hay hợp lệ trước khi duyệt")
        Integer totalChangeRequestCount,
        @Schema(description = "⚠️ (SPAM-01) Số yêu cầu đổi hành khách đang CHỜ xử lý của đơn này")
        Integer pendingChangeRequestCount,
        @Schema(description = "⚠️ (SPAM-01) Số yêu cầu đổi hành khách đã bị TỪ CHỐI của đơn này "
                + "— cao bất thường ⇒ khách đang lặp lại để ép giảm giá")
        Integer rejectedChangeRequestCount,
        @Schema(description = "Chi tiết từng hành khách bị thay") List<PassengerChangeItemResponse> items,
        @Schema(description = "Thời điểm gửi yêu cầu") Instant createdAt,
        @Schema(description = "Thời điểm xử lý") Instant processedAt
) {
}
