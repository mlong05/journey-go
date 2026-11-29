package com.journeygo.modules.export;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Batch 2.5 — Vô hiệu hoá FORMULA INJECTION khi xuất CSV / Excel.
 *
 * <p>Dữ liệu xuất chứa nội dung do người dùng nhập (tên tour, nội dung đánh giá,
 * lý do hoàn tiền…) ⇒ nếu không vô hiệu hoá, Excel sẽ hiểu ô bắt đầu bằng
 * {@code =}, {@code +}, {@code -}, {@code @} là CÔNG THỨC ⇒ kẻ tấn công có thể
 * chèn công thức để lộ dữ liệu (DDE / hyperlink exfil) khi Admin mở file.
 */
class ExportFileWriterFormulaInjectionTest {

    private final ExportFileWriter writer = new ExportFileWriter();

    private static ExportDataService.ExportTable tableOf(List<?>... rows) {
        List<List<Object>> data = new java.util.ArrayList<>();
        for (List<?> row : rows) {
            data.add(new java.util.ArrayList<>(row));
        }
        return new ExportDataService.ExportTable(List.of("Cột 1"), data);
    }

    @Test
    @DisplayName("Ô bắt đầu bằng '=' bị prefix dấu nháy đơn")
    void equalsPrefix_neutralized() {
        String value = ExportFileWriter.neutralizeFormula("=1+1");
        assertEquals("'=1+1", value);
    }

    @Test
    @DisplayName("Các ký tự nguy hiểm khác cũng bị vô hiệu hoá")
    void dangerousPrefixes_neutralized() {
        assertEquals("'+cmd", ExportFileWriter.neutralizeFormula("+cmd"));
        assertEquals("'-cmd", ExportFileWriter.neutralizeFormula("-cmd"));
        assertEquals("'@SUM(A1)", ExportFileWriter.neutralizeFormula("@SUM(A1)"));
        assertEquals("'\tvalue", ExportFileWriter.neutralizeFormula("\tvalue"));
        assertEquals("'\rvalue", ExportFileWriter.neutralizeFormula("\rvalue"));
    }

    @Test
    @DisplayName("Giá trị thường KHÔNG bị thay đổi")
    void normalValues_unchanged() {
        assertEquals("Bến Ninh Kiều", ExportFileWriter.neutralizeFormula("Bến Ninh Kiều"));
        assertEquals("", ExportFileWriter.neutralizeFormula(""));
        assertEquals("1000", ExportFileWriter.neutralizeFormula("1000"));
        // Dấu "-" ở giữa chuỗi (số âm trong văn bản) không phải công thức.
        assertEquals("Tour 1 - ngày 2", ExportFileWriter.neutralizeFormula("Tour 1 - ngày 2"));
    }

    @Test
    @DisplayName("CSV chứa payload công thức bị vô hiệu hoá")
    void csv_neutralizesFormula() {
        byte[] payload = writer.toCsv(tableOf(List.of("=HYPERLINK(\"http://evil\",\"x\")")));

        String csv = new String(payload, StandardCharsets.UTF_8);
        assertTrue(csv.contains("'=HYPERLINK"), "CSV phải prefix dấu nháy đơn: " + csv);
        assertFalse(csv.contains(";="), "CSV không được chứa ô bắt đầu bằng '='");
    }

    @Test
    @DisplayName("Excel chứa payload công thức bị vô hiệu hoá")
    void xlsx_neutralizesFormula() throws Exception {
        byte[] payload = writer.toXlsx(tableOf(List.of("=cmd|'/c calc'!A1")), "Test");

        // Đọc lại file bằng POI để kiểm tra GIÁ TRỊ THỰC của ô (xlsx nén,
        // không thể tìm chuỗi thô trong byte[]).
        try (org.apache.poi.xssf.usermodel.XSSFWorkbook workbook =
                     new org.apache.poi.xssf.usermodel.XSSFWorkbook(
                             new java.io.ByteArrayInputStream(payload))) {
            org.apache.poi.ss.usermodel.Sheet sheet = workbook.getSheetAt(0);
            org.apache.poi.ss.usermodel.Cell cell = sheet.getRow(1).getCell(0);

            assertEquals("'=cmd|'/c calc'!A1", cell.getStringCellValue(),
                    "Ô Excel phải prefix dấu nháy đơn để không bị hiểu là công thức");
            assertEquals(org.apache.poi.ss.usermodel.CellType.STRING, cell.getCellType(),
                    "Ô phải là chuỗi, KHÔNG phải công thức");
        }
    }

    @Test
    @DisplayName("Số & ngày KHÔNG bị vô hiệu hoá (giữ nguyên kiểu để Excel tính đúng)")
    void numbersAndDates_untouched() {
        byte[] payload = writer.toCsv(tableOf(
                List.of(new BigDecimal("1500000.00")),
                List.of(LocalDate.of(2026, 11, 28))));

        String csv = new String(payload, StandardCharsets.UTF_8);
        assertTrue(csv.contains("1500000"), "Số phải giữ nguyên: " + csv);
        assertTrue(csv.contains("2026-11-28"), "Ngày phải giữ nguyên: " + csv);
        assertFalse(csv.contains("'1500000"), "Số không được prefix dấu nháy");
    }
}
