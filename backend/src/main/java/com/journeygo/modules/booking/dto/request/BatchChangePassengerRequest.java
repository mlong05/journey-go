package com.journeygo.modules.booking.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Yêu cầu đổi hành khách theo LÔ (1..N hành khách trong 1 lần gửi).
 *
 * <p>Ví dụ: Booking có A, B, C, D, E — người đặt muốn đổi E → F và D → G trong 1 lô.
 *
 * <p>⚠️ Chính sách giá (Hướng 1 — quyết định Q4):
 * <ul>
 *   <li>Tổng chênh lệch giá = TỔNG {@code priceDelta} của các item.</li>
 *   <li>Nếu tổng &gt; 0 (tăng giá) ⇒ TỪ CHỐI ngay lúc khách gửi yêu cầu.</li>
 *   <li>Nếu tổng &lt; 0 (giảm giá) ⇒ phần chênh lệch được hoàn qua {@code RefundRequest}
 *       khi đối tác duyệt ⇒ khách nên cung cấp thông tin tài khoản ngân hàng.</li>
 * </ul>
 */
@Schema(description = "Yêu cầu đổi nhiều hành khách trong 1 lô")
public record BatchChangePassengerRequest(

        @Schema(description = "Danh sách hành khách cần thay (1..N)")
        @NotEmpty(message = "Cần ít nhất một hành khách để đổi")
        @Valid
        List<PassengerChangeItemRequest> items,

        @Schema(description = "Lý do thay đổi")
        @Size(max = 1000, message = "Lý do không được vượt quá 1000 ký tự")
        String reason,

        @Schema(description = "Số tài khoản nhận tiền hoàn (bắt buộc nếu tổng chênh lệch giá < 0)",
                example = "0123456789")
        @Size(max = 50, message = "Số tài khoản không được vượt quá 50 ký tự")
        String bankAccountNumber,

        @Schema(description = "Tên chủ tài khoản nhận tiền hoàn", example = "NGUYEN VAN A")
        @Size(max = 150, message = "Tên chủ tài khoản không được vượt quá 150 ký tự")
        String bankAccountName,

        @Schema(description = "Tên ngân hàng", example = "Ngân hàng TMCP Ngoại thương Việt Nam")
        @Size(max = 150, message = "Tên ngân hàng không được vượt quá 150 ký tự")
        String bankName
) {
}
