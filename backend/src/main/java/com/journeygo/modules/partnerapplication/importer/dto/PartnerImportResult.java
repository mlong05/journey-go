package com.journeygo.modules.partnerapplication.importer.dto;

import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;

/**
 * Kết quả kiểm tra / nhập hồ sơ đối tác từ file Excel.
 */
@Schema(description = "Kết quả kiểm tra hoặc nhập file Excel đăng ký đối tác")
public record PartnerImportResult(
        boolean valid,
        PartnerImportData data,
        List<PartnerImportIssue> errors,
        List<PartnerImportIssue> warnings
) {
}
