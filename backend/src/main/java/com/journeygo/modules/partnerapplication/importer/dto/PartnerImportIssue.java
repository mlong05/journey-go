package com.journeygo.modules.partnerapplication.importer.dto;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Một lỗi hoặc cảnh báo gắn với vị trí cụ thể trong file Excel đăng ký đối tác.
 */
@Schema(description = "Chi tiết lỗi hoặc cảnh báo khi kiểm tra file Excel đăng ký đối tác")
public record PartnerImportIssue(
        String sheet,
        Integer row,
        String field,
        String message
) {
    public static PartnerImportIssue general(String message) {
        return new PartnerImportIssue(null, null, null, message);
    }

    public static PartnerImportIssue at(String sheet, int row, String field, String message) {
        return new PartnerImportIssue(sheet, row, field, message);
    }
}
