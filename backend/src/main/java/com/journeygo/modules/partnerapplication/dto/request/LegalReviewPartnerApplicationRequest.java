package com.journeygo.modules.partnerapplication.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;

@Schema(description = "Kết quả thẩm định pháp lý hồ sơ đối tác từ Kiểm duyệt viên")
public record LegalReviewPartnerApplicationRequest(
        @Schema(description = "true = giấy tờ hợp lệ; false = không hợp lệ (bắt buộc nhập lý do)", example = "true")
        @NotNull(message = "Vui lòng chọn kết quả thẩm định hợp lệ hay không hợp lệ")
        Boolean valid,

        @Schema(description = "Lý do không hợp lệ (bắt buộc nếu valid=false) hoặc ghi chú gửi Admin")
        String note
) {
}
