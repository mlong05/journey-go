package com.journeygo.modules.partnerapplication.importer;

import com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.Field;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportData;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportResult;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;

import static com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.SHEET_DATA;
import static com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.SHEET_GUIDE;
import static org.junit.jupiter.api.Assertions.*;

class PartnerImportTest {

    @Test
    @DisplayName("Sinh file mẫu trống và file ví dụ gồm 2 sheet và đúng 9 dòng trường văn bản")
    void generatesValidTemplateWorkbooks() throws Exception {
        byte[] emptyBytes = new PartnerImportTemplateBuilder(false).build();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(emptyBytes))) {
            assertEquals(2, wb.getNumberOfSheets());
            assertNotNull(wb.getSheet(SHEET_GUIDE));
            assertNotNull(wb.getSheet(SHEET_DATA));
            assertEquals(9, Field.values().length);
            assertEquals(Field.values().length + 1, wb.getSheet(SHEET_DATA).getPhysicalNumberOfRows());
        }

        byte[] sampleBytes = new PartnerImportTemplateBuilder(true).build();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(sampleBytes))) {
            PartnerImportResult result = new PartnerExcelParser().parse(wb);
            assertTrue(result.valid(), "File ví dụ phải hợp lệ, lỗi: " + result.errors());
            assertTrue(result.errors().isEmpty());
            assertFalse(result.warnings().isEmpty());

            PartnerImportData data = result.data();
            assertNotNull(data);
            assertEquals("Nguyễn Văn An", data.representativeName());
            assertEquals("0901234567", data.phone());
            assertEquals("Công ty TNHH Du lịch Di sản Việt", data.businessName());
            assertEquals("0101234567", data.taxCode());
            assertEquals("Số 0101234567, cấp ngày 15/03/2020 tại Sở KH&ĐT TP Hà Nội", data.businessRegistrationInfo());
            assertEquals("Số 12 Phố Tràng Tiền", data.addressDetail());
            assertEquals("Tổ chức tour du lịch di sản văn hóa và trải nghiệm làng nghề truyền thống.", data.businessScope());
            assertEquals("0123456789", data.bankAccountNumber());
            assertEquals("CONG TY TNHH DU LICH DI SAN VIET", data.bankAccountHolder());
        }
    }

    @Test
    @DisplayName("File mẫu trống chưa điền dữ liệu phải báo lỗi không có dữ liệu")
    void rejectsBlankTemplate() throws Exception {
        byte[] emptyBytes = new PartnerImportTemplateBuilder(false).build();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(emptyBytes))) {
            PartnerImportResult result = new PartnerExcelParser().parse(wb);
            assertFalse(result.valid());
            assertFalse(result.errors().isEmpty());
        }
    }

    @Test
    @DisplayName("Ô số điện thoại kiểu số trong Excel tự khôi phục số 0 ở đầu")
    void normalizesNumericPhoneCell() throws Exception {
        byte[] sampleBytes = new PartnerImportTemplateBuilder(true).build();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(sampleBytes))) {
            Sheet sheet = wb.getSheet(SHEET_DATA);
            for (int r = 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row != null && Field.PHONE.label.equals(row.getCell(0).getStringCellValue())) {
                    row.getCell(1).setCellValue(901234567d);
                }
            }
            PartnerImportResult result = new PartnerExcelParser().parse(wb);
            assertTrue(result.valid());
            assertEquals("0901234567", result.data().phone());
        }
    }

    @Test
    @DisplayName("Báo lỗi đúng trường khi dữ liệu văn bản không hợp lệ (tên, SĐT, MST, số tài khoản)")
    void rejectsInvalidFieldValues() throws Exception {
        byte[] sampleBytes = new PartnerImportTemplateBuilder(true).build();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(sampleBytes))) {
            Sheet sheet = wb.getSheet(SHEET_DATA);
            for (int r = 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) continue;
                String label = row.getCell(0).getStringCellValue();
                if (Field.REPRESENTATIVE_NAME.label.equals(label)) row.getCell(1).setCellValue("Nguyen 123");
                if (Field.PHONE.label.equals(label)) row.getCell(1).setCellValue("12345");
                if (Field.TAX_CODE.label.equals(label)) row.getCell(1).setCellValue("999");
                if (Field.BANK_ACCOUNT_NUMBER.label.equals(label)) row.getCell(1).setCellValue("12");
            }
            PartnerImportResult result = new PartnerExcelParser().parse(wb);
            assertFalse(result.valid());
            assertEquals(4, result.errors().size());
        }
    }
}
