package com.journeygo.modules.payment.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;

@Builder
@Schema(description = "Kết quả xác minh/thanh toán trả về cho người dùng")
public record PaymentVerificationResponse(

        @Schema(description = "ID giao dịch thanh toán (để frontend tra cứu tiếp)")
        Long paymentId,
        @Schema(description = "ID booking liên quan") Long bookingId,
        @Schema(description = "Mã đơn (mã người dùng thấy)") String bookingCode,
        @Schema(description = "Trạng thái thanh toán cuối cùng") String status,
        @Schema(description = "Mã tham chiếu giao dịch") String txnRef,
        @Schema(description = "Số tiền (VND)") BigDecimal amount,
        @Schema(description = "Mã giao dịch VNPay") String vnpTransactionNo,
        @Schema(description = "Trạng thái booking sau khi xử lý") String bookingStatus,
        @Schema(description = "Giao dịch trùng lặp (booking đã được thanh toán bởi giao dịch khác)")
        Boolean duplicatePayment,
        @Schema(description = "Tiền đã nhận nhưng cần chuyển sang quy trình hoàn tiền/đối soát (hết chỗ hoặc thanh toán trùng)")
        Boolean requiresRefund,
        @Schema(description = "Thông điệp") String message
) {}
