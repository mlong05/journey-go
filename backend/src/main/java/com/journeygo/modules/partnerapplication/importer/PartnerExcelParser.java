package com.journeygo.modules.partnerapplication.importer;

import com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.Field;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportData;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportIssue;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportResult;
import com.journeygo.modules.partnerapplication.support.PartnerValidationRules;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.*;

/**
 * Đọc và kiểm tra file Excel (.xlsx) hồ sơ đăng ký đối tác (9 trường nhập văn bản) theo {@link PartnerImportLayout}.
 */
public final class PartnerExcelParser {

    private static final int MAX_SCAN_ROWS = 100;

    public PartnerImportResult parse(XSSFWorkbook workbook) {
        Sheet sheet = findDataSheet(workbook);
        if (sheet == null) {
            return new PartnerImportResult(
                    false,
                    null,
                    List.of(PartnerImportIssue.general(
                            "Không tìm thấy sheet \"" + SHEET_DATA + "\". Vui lòng dùng file mẫu tải từ hệ thống.")),
                    List.of()
            );
        }

        FormulaEvaluator evaluator = workbook.getCreationHelper().createFormulaEvaluator();
        Map<String, Field> fieldByLabel = buildFieldLabelIndex();

        Map<Field, String> rawValues = new EnumMap<>(Field.class);
        Map<Field, Integer> rowNumbers = new EnumMap<>(Field.class);
        Map<Field, Boolean> numericCells = new EnumMap<>(Field.class);

        int lastRow = Math.min(sheet.getLastRowNum(), MAX_SCAN_ROWS);
        for (int r = 0; r <= lastRow; r++) {
            Row row = sheet.getRow(r);
            if (row == null) continue;
            String label = readCellString(row.getCell(0), evaluator);
            if (label == null || label.isBlank()) continue;

            Field field = fieldByLabel.get(normalizeKey(label));
            if (field == null) continue;

            Cell valCell = row.getCell(1);
            String val = readCellString(valCell, evaluator);
            rawValues.put(field, val == null ? "" : val.trim());
            rowNumbers.put(field, r + 1);
            numericCells.put(field, valCell != null && valCell.getCellType() == CellType.NUMERIC);
        }

        boolean anyNonBlank = rawValues.values().stream().anyMatch(v -> v != null && !v.isBlank());
        if (!anyNonBlank) {
            return new PartnerImportResult(
                    false,
                    null,
                    List.of(PartnerImportIssue.general(
                            "File chưa có dữ liệu nào để nhập. Vui lòng điền thông tin vào cột \"Giá trị\" của sheet \"" + SHEET_DATA + "\".")),
                    List.of()
            );
        }

        List<PartnerImportIssue> errors = new ArrayList<>();
        List<PartnerImportIssue> warnings = new ArrayList<>();

        String representativeName = parseRepresentativeName(rawValues, rowNumbers, errors);
        String phone = parsePhone(rawValues, rowNumbers, numericCells, errors);
        String businessName = parseTextWithMax(Field.BUSINESS_NAME, 200, "Tên doanh nghiệp / cơ sở", rawValues, rowNumbers, errors);
        String taxCode = parseTaxCode(rawValues, rowNumbers, errors);
        String businessRegistrationInfo = parseTextWithMax(Field.BUSINESS_REGISTRATION_INFO, 500, "Thông tin đăng ký kinh doanh", rawValues, rowNumbers, errors);
        String addressDetail = parseTextWithMax(Field.ADDRESS_DETAIL, 255, "Chi tiết địa chỉ trụ sở", rawValues, rowNumbers, errors);
        String businessScope = parseTextWithMax(Field.BUSINESS_SCOPE, 1000, "Phạm vi hoạt động", rawValues, rowNumbers, errors);
        String bankAccountNumber = parseBankAccountNumber(rawValues, rowNumbers, errors);
        String bankAccountHolder = parseBankAccountHolder(rawValues, rowNumbers, errors);

        PartnerImportData data = new PartnerImportData(
                representativeName,
                phone,
                businessName,
                taxCode,
                businessRegistrationInfo,
                addressDetail,
                businessScope,
                bankAccountNumber,
                bankAccountHolder
        );

        appendCompletenessWarnings(data, warnings);

        return new PartnerImportResult(errors.isEmpty(), data, errors, warnings);
    }

    private Sheet findDataSheet(XSSFWorkbook workbook) {
        Sheet exact = workbook.getSheet(SHEET_DATA);
        if (exact != null) return exact;
        String target = normalizeKey(SHEET_DATA);
        for (int i = 0; i < workbook.getNumberOfSheets(); i++) {
            Sheet s = workbook.getSheetAt(i);
            if (normalizeKey(s.getSheetName()).equals(target)) {
                return s;
            }
        }
        return null;
    }

    private Map<String, Field> buildFieldLabelIndex() {
        Map<String, Field> map = new HashMap<>();
        for (Field f : Field.values()) {
            map.put(normalizeKey(f.label), f);
        }
        return map;
    }

    private String parseRepresentativeName(Map<Field, String> raw, Map<Field, Integer> rows, List<PartnerImportIssue> errors) {
        String val = raw.get(Field.REPRESENTATIVE_NAME);
        if (val == null || val.isBlank()) return null;
        String normalized = PartnerValidationRules.normalizeRepresentativeName(val);
        if (!PartnerValidationRules.isValidRepresentativeName(normalized)) {
            errors.add(issue(rows, Field.REPRESENTATIVE_NAME, PartnerValidationRules.REPRESENTATIVE_NAME_INVALID_MESSAGE));
            return null;
        }
        return normalized;
    }

    private String parsePhone(Map<Field, String> raw, Map<Field, Integer> rows,
                              Map<Field, Boolean> numericCells, List<PartnerImportIssue> errors) {
        String val = raw.get(Field.PHONE);
        if (val == null || val.isBlank()) return null;
        String cleaned = val.replaceAll("[\\s.\\-]", "");
        if (Boolean.TRUE.equals(numericCells.get(Field.PHONE)) && cleaned.matches("^[1-9]\\d{8,9}$")) {
            cleaned = "0" + cleaned;
        }
        if (!cleaned.matches("^0\\d{9,10}$")) {
            errors.add(issue(rows, Field.PHONE, "Số điện thoại không hợp lệ (phải bắt đầu bằng 0 và gồm 10–11 chữ số)."));
            return null;
        }
        return cleaned;
    }

    private String parseTaxCode(Map<Field, String> raw, Map<Field, Integer> rows, List<PartnerImportIssue> errors) {
        String val = raw.get(Field.TAX_CODE);
        if (val == null || val.isBlank()) return null;
        String cleaned = val.replaceAll("\\s+", "");
        if (!cleaned.matches("^\\d{10}$")) {
            errors.add(issue(rows, Field.TAX_CODE, "Mã số thuế phải gồm đúng 10 chữ số."));
            return null;
        }
        return cleaned;
    }

    private String parseBankAccountNumber(Map<Field, String> raw, Map<Field, Integer> rows, List<PartnerImportIssue> errors) {
        String val = raw.get(Field.BANK_ACCOUNT_NUMBER);
        if (val == null || val.isBlank()) return null;
        String cleaned = val.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
        if (!cleaned.matches("^[0-9A-Z]{6,20}$")) {
            errors.add(issue(rows, Field.BANK_ACCOUNT_NUMBER,
                    "Số tài khoản không hợp lệ (6–20 ký tự gồm chữ số hoặc chữ cái in hoa)."));
            return null;
        }
        return cleaned;
    }

    private String parseBankAccountHolder(Map<Field, String> raw, Map<Field, Integer> rows, List<PartnerImportIssue> errors) {
        String val = raw.get(Field.BANK_ACCOUNT_HOLDER);
        if (val == null || val.isBlank()) return null;
        String normalized = val.trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
        if (normalized.length() > 150) {
            errors.add(issue(rows, Field.BANK_ACCOUNT_HOLDER, "Tên chủ tài khoản không được vượt quá 150 ký tự."));
            return null;
        }
        return normalized;
    }

    private String parseTextWithMax(Field field, int maxLen, String label,
                                    Map<Field, String> raw, Map<Field, Integer> rows, List<PartnerImportIssue> errors) {
        String val = raw.get(field);
        if (val == null || val.isBlank()) return null;
        String trimmed = val.trim();
        if (trimmed.length() > maxLen) {
            errors.add(issue(rows, field, label + " không được vượt quá " + maxLen + " ký tự."));
            return null;
        }
        return trimmed;
    }

    private void appendCompletenessWarnings(PartnerImportData data, List<PartnerImportIssue> warnings) {
        List<String> missing = new ArrayList<>();
        if (isBlank(data.representativeName())) missing.add(Field.REPRESENTATIVE_NAME.label);
        if (isBlank(data.phone())) missing.add(Field.PHONE.label);
        if (isBlank(data.businessName())) missing.add(Field.BUSINESS_NAME.label);
        if (isBlank(data.taxCode())) missing.add(Field.TAX_CODE.label);
        if (isBlank(data.businessRegistrationInfo())) missing.add(Field.BUSINESS_REGISTRATION_INFO.label);
        if (isBlank(data.addressDetail())) missing.add(Field.ADDRESS_DETAIL.label);
        if (isBlank(data.businessScope())) missing.add(Field.BUSINESS_SCOPE.label);
        if (isBlank(data.bankAccountNumber())) missing.add(Field.BANK_ACCOUNT_NUMBER.label);
        if (isBlank(data.bankAccountHolder())) missing.add(Field.BANK_ACCOUNT_HOLDER.label);

        if (!missing.isEmpty()) {
            warnings.add(PartnerImportIssue.general(
                    "Còn thiếu " + missing.size() + " trường văn bản có thể bổ sung trực tiếp trên biểu mẫu: "
                            + String.join(", ", missing) + "."));
        }

        warnings.add(PartnerImportIssue.general(
                "Trên biểu mẫu web, vui lòng chọn thêm các mục danh sách (Chức vụ, Loại hình đối tác, Tỉnh/Thành phố, Phường/Xã, Ngân hàng thụ hưởng), tải lên giấy tờ pháp lý ở Giai đoạn 2 và xác nhận 3 cam kết ở Giai đoạn 4."));
    }

    private PartnerImportIssue issue(Map<Field, Integer> rows, Field field, String message) {
        Integer row = rows.get(field);
        return new PartnerImportIssue(SHEET_DATA, row, field.label, message);
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String readCellString(Cell cell, FormulaEvaluator evaluator) {
        if (cell == null) return null;
        CellType type = cell.getCellType();
        if (type == CellType.FORMULA) {
            try {
                type = evaluator.evaluateFormulaCell(cell);
            } catch (RuntimeException ex) {
                type = cell.getCachedFormulaResultType();
            }
        }
        return switch (type) {
            case STRING -> cell.getStringCellValue();
            case NUMERIC -> BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros().toPlainString();
            case BOOLEAN -> String.valueOf(cell.getBooleanCellValue());
            default -> null;
        };
    }

    static String normalizeKey(String input) {
        if (input == null) return "";
        String decomposed = Normalizer.normalize(input, Normalizer.Form.NFD);
        return decomposed
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim()
                .replaceAll("\\s+", " ");
    }
}
