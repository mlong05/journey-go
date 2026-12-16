package com.journeygo.modules.partnerapplication.importer.dto;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Dữ liệu đọc được từ file Excel đăng ký đối tác (chỉ gồm 9 trường nhập chữ ở Giai đoạn 1–3).
 *
 * <p>Email được xác minh qua OTP trên trang đăng ký; các mục chọn sẵn (Chức vụ, Loại hình,
 * Tỉnh/Thành phố, Phường/Xã, Ngân hàng), tải giấy tờ và 3 cam kết được chọn trực tiếp trên web.
 */
@Schema(description = "Dữ liệu hồ sơ đối tác trích xuất từ file Excel")
public record PartnerImportData(
        String representativeName,
        String phone,
        String businessName,
        String taxCode,
        String businessRegistrationInfo,
        String addressDetail,
        String businessScope,
        String bankAccountNumber,
        String bankAccountHolder
) {
}
