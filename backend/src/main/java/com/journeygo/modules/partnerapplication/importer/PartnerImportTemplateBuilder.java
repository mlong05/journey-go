package com.journeygo.modules.partnerapplication.importer;

import com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.Field;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;

import static com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.*;

/**
 * Sinh file mẫu Excel (.xlsx) gọn nhẹ gồm 2 sheet ({@code Hướng dẫn} và {@code Hồ sơ đối tác}),
 * chỉ chứa 9 trường nhập văn bản ở Giai đoạn 1–3. Các trường chọn trên dropdown
 * (Chức vụ, Loại hình đối tác, Loại giấy phép lữ hành, Tỉnh/Thành phố, Phường/Xã, Ngân hàng)
 * được chọn trực tiếp trên biểu mẫu web.
 */
public final class PartnerImportTemplateBuilder {

    private final boolean sample;
    private XSSFWorkbook wb;
    private CellStyle headerStyle;
    private CellStyle labelStyle;
    private CellStyle noteStyle;
    private CellStyle wrapStyle;
    private CellStyle textValueStyle;
    private CellStyle titleStyle;

    public PartnerImportTemplateBuilder(boolean sample) {
        this.sample = sample;
    }

    public byte[] build() {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            this.wb = workbook;
            createStyles();
            guideSheet();
            Sheet data = dataSheet();

            wb.setActiveSheet(wb.getSheetIndex(data));
            wb.setFirstVisibleTab(0);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private void createStyles() {
        Font white = wb.createFont();
        white.setBold(true);
        white.setColor(IndexedColors.WHITE.getIndex());
        XSSFCellStyle header = wb.createCellStyle();
        header.setFont(white);
        header.setFillForegroundColor(new XSSFColor(new byte[]{(byte) 0x05, (byte) 0x96, (byte) 0x69}, null));
        header.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        header.setWrapText(true);
        header.setVerticalAlignment(VerticalAlignment.CENTER);
        headerStyle = header;

        Font bold = wb.createFont();
        bold.setBold(true);
        XSSFCellStyle label = wb.createCellStyle();
        label.setFont(bold);
        label.setFillForegroundColor(new XSSFColor(new byte[]{(byte) 0xF1, (byte) 0xF5, (byte) 0xF9}, null));
        label.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        label.setWrapText(true);
        label.setVerticalAlignment(VerticalAlignment.TOP);
        labelStyle = label;

        Font grey = wb.createFont();
        grey.setItalic(true);
        grey.setColor(IndexedColors.GREY_50_PERCENT.getIndex());
        noteStyle = wb.createCellStyle();
        noteStyle.setFont(grey);
        noteStyle.setWrapText(true);
        noteStyle.setVerticalAlignment(VerticalAlignment.TOP);

        wrapStyle = wb.createCellStyle();
        wrapStyle.setWrapText(true);
        wrapStyle.setVerticalAlignment(VerticalAlignment.TOP);

        short textFmt = wb.getCreationHelper().createDataFormat().getFormat("@");
        textValueStyle = wb.createCellStyle();
        textValueStyle.setDataFormat(textFmt);
        textValueStyle.setWrapText(true);
        textValueStyle.setVerticalAlignment(VerticalAlignment.TOP);

        Font big = wb.createFont();
        big.setBold(true);
        big.setFontHeightInPoints((short) 14);
        titleStyle = wb.createCellStyle();
        titleStyle.setFont(big);
    }

    private void guideSheet() {
        Sheet sheet = wb.createSheet(SHEET_GUIDE);
        sheet.setColumnWidth(0, 120 * 256);
        String[] lines = {
                "HƯỚNG DẪN NHẬP HỒ SƠ ĐĂNG KÝ ĐỐI TÁC TỪ FILE EXCEL",
                "",
                "1. Xác minh email trước khi nhập file:",
                "   • Bạn có thể tải file mẫu bất kỳ lúc nào, nhưng nút \"Nhập từ Excel\" trên trang đăng ký chỉ mở khóa sau khi bạn xác minh email công việc bằng mã OTP.",
                "   • Email không nằm trong file này để tránh sai lệch với email đã xác minh OTP.",
                "",
                "2. Quy tắc điền sheet \"" + SHEET_DATA + "\" (9 trường văn bản):",
                "   • KHÔNG đổi tên sheet, KHÔNG đổi tên trường ở cột A, KHÔNG xóa dòng tiêu đề.",
                "   • Các ô Số điện thoại, Mã số thuế, Số tài khoản đã được định dạng Text (@) để giữ nguyên số 0 ở đầu.",
                "   • Có thể bỏ trống một số trường để điền bổ sung sau khi nhập vào biểu mẫu web.",
                "",
                "3. Các mục chọn và hoàn tất trực tiếp trên biểu mẫu web:",
                "   • Các mục chọn từ danh sách (Chức vụ, Loại hình đối tác, Loại giấy phép lữ hành, Tỉnh/Thành phố, Phường/Xã, Ngân hàng thụ hưởng) được chọn trực tiếp trên web để đảm bảo khớp 100%.",
                "   • Tải lên bản chụp/PDF các giấy tờ pháp lý ở Giai đoạn 2 và tích chọn 3 cam kết pháp lý ở Giai đoạn 4 trước khi gửi đơn.",
        };
        for (int i = 0; i < lines.length; i++) {
            Cell cell = sheet.createRow(i).createCell(0);
            cell.setCellValue(lines[i]);
            cell.setCellStyle(i == 0 ? titleStyle : wrapStyle);
        }
    }

    private Sheet dataSheet() {
        Sheet sheet = wb.createSheet(SHEET_DATA);
        Row headerRow = sheet.createRow(0);
        headerRow.setHeightInPoints(24);
        String[] headers = {"Trường", "Giá trị", "Ghi chú"};
        int[] widths = {36, 62, 68};
        for (int i = 0; i < headers.length; i++) {
            Cell c = headerRow.createCell(i);
            c.setCellValue(headers[i]);
            c.setCellStyle(headerStyle);
            sheet.setColumnWidth(i, widths[i] * 256);
        }

        Field[] fields = Field.values();
        for (int i = 0; i < fields.length; i++) {
            Field field = fields[i];
            int rowIdx = i + 1;
            Row row = sheet.createRow(rowIdx);
            Cell labelCell = row.createCell(0);
            labelCell.setCellValue(field.label);
            labelCell.setCellStyle(labelStyle);

            Cell valueCell = row.createCell(1);
            valueCell.setCellStyle(field.textFormat ? textValueStyle : wrapStyle);
            if (sample) {
                String v = sampleValue(field);
                if (v != null && !v.isEmpty()) {
                    valueCell.setCellValue(v);
                }
            }

            Cell noteCell = row.createCell(2);
            noteCell.setCellValue(field.note);
            noteCell.setCellStyle(noteStyle);
        }
        return sheet;
    }

    private String sampleValue(Field field) {
        return switch (field) {
            case REPRESENTATIVE_NAME -> "Nguyễn Văn An";
            case PHONE -> "0901234567";
            case BUSINESS_NAME -> "Công ty TNHH Du lịch Di sản Việt";
            case TAX_CODE -> "0101234567";
            case BUSINESS_REGISTRATION_INFO -> "Số 0101234567, cấp ngày 15/03/2020 tại Sở KH&ĐT TP Hà Nội";
            case ADDRESS_DETAIL -> "Số 12 Phố Tràng Tiền";
            case BUSINESS_SCOPE -> "Tổ chức tour du lịch di sản văn hóa và trải nghiệm làng nghề truyền thống.";
            case BANK_ACCOUNT_NUMBER -> "0123456789";
            case BANK_ACCOUNT_HOLDER -> "CONG TY TNHH DU LICH DI SAN VIET";
        };
    }
}
