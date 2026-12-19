package com.journeygo.modules.tour.importer;

import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.importer.TourImportLayout.Field;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;

import static com.journeygo.modules.tour.importer.TourImportLayout.*;

/**
 * Sinh file mẫu nhập tour (.xlsx): các sheet theo {@link TourImportLayout}, danh sách thả xuống
 * cho khu vực / chủ đề (lấy từ hệ thống lúc tải), loại khách, hình thức, đáp án đúng.
 * {@code sample = true} điền sẵn một tour ví dụ hợp lệ để đối tác tham khảo.
 */
final class TourImportTemplateBuilder {

    private static final int DROPDOWN_LAST_ROW = MAX_ROWS_PER_SHEET;

    private final List<String> regions;
    private final List<String> themes;
    private final boolean sample;
    private final LocalDate today;

    private XSSFWorkbook wb;
    private CellStyle headerStyle, labelStyle, noteStyle, wrapStyle, titleStyle, dateStyle;

    TourImportTemplateBuilder(List<String> regions, List<String> themes, boolean sample, LocalDate today) {
        this.regions = regions;
        this.themes = themes;
        this.sample = sample;
        this.today = today;
    }

    byte[] build() {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            this.wb = workbook;
            createStyles();
            guideSheet();
            Sheet lists = listsSheet();
            generalSheet();
            imagesSheet();
            pricesSheet();
            itinerarySheet();
            stopsSheet();
            quizSheet();
            experiencesSheet();
            artifactsSheet();
            datesSheet();
            // Sheet danh mục để cuối và ẩn đi (không được là sheet đang mở).
            wb.setSheetOrder(lists.getSheetName(), wb.getNumberOfSheets() - 1);
            wb.setSheetHidden(wb.getSheetIndex(lists), true);
            wb.setActiveSheet(wb.getSheetIndex(SHEET_GENERAL));
            wb.setFirstVisibleTab(0);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    // ── Styles ──────────────────────────────────────────────────────────────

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

        Font big = wb.createFont();
        big.setBold(true);
        big.setFontHeightInPoints((short) 14);
        titleStyle = wb.createCellStyle();
        titleStyle.setFont(big);

        dateStyle = wb.createCellStyle();
        dateStyle.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("dd/mm/yyyy"));
    }

    // ── Sheets ──────────────────────────────────────────────────────────────

    private void guideSheet() {
        Sheet sheet = wb.createSheet(SHEET_GUIDE);
        sheet.setColumnWidth(0, 120 * 256);
        String[] lines = {
                "HƯỚNG DẪN NHẬP TOUR TỪ FILE EXCEL",
                "",
                "1. Mỗi file là 1 tour. Sau khi nhập, hệ thống tạo một BẢN NHÁP — bạn mở lại trong màn hình tạo tour để kiểm tra, "
                        + "bổ sung ảnh (nếu thiếu) rồi bấm Gửi duyệt như bình thường.",
                "2. KHÔNG đổi tên sheet, KHÔNG đổi tên / thêm / xóa cột, KHÔNG xóa dòng tiêu đề. Dòng trống sẽ được bỏ qua.",
                "3. Các ô có danh sách thả xuống: Quyền xem tour, Hình thức, Bao gồm lưu trú, Khu vực, Chủ đề, Loại khách, Có / Không, Đáp án đúng, Loại câu hỏi.",
                "",
                "CÁC SHEET",
                "• " + SHEET_GENERAL + ": tên, quyền xem tour (Công khai / Tour riêng), email khách chỉ định, mã yêu cầu tour, hình thức, thời lượng, lưu trú (tour nhiều ngày), khu vực, chủ đề, mô tả, điểm nổi bật, số chỗ, các chính sách và thông tin khởi hành (giờ khởi hành, điểm tập trung, điểm đón, phương tiện di chuyển).",
                "• " + SHEET_IMAGES + ": mỗi dòng 1 đường dẫn ảnh https: 1 ảnh bìa (đánh \"Có\" ở cột Ảnh bìa; bỏ trống = dòng đầu tiên) + từ 3 đến 8 ảnh tour.",
                "• " + SHEET_PRICES + ": giá cho từng loại khách. Em bé luôn miễn phí.",
                "• " + SHEET_ITINERARY + ": mỗi dòng 1 ngày, theo thứ tự 1, 2, 3… Tour trong ngày chỉ cần 1 dòng.",
                "• " + SHEET_STOPS + ": mỗi dòng 1 điểm đến, thứ tự dòng = thứ tự tham quan. Tự đặt Mã điểm đến (D1, D2…). Các cột cuối không bắt buộc: Dòng thời gian (Thời kỳ | Sự kiện), Thuật ngữ (Thuật ngữ | Giải thích), Ảnh điểm đến (mỗi dòng 1 link), Vĩ độ / Kinh độ / Bán kính check-in (50–500m).",
                "• " + SHEET_QUIZ + ": gắn theo Mã điểm đến (1–10 câu). Nếu từ 3 câu trở lên, mỗi du khách nhận ngẫu nhiên 2 câu và xáo trộn đáp án A–D. Hỗ trợ 3 loại: Trắc nghiệm (A–D, 1 đáp án đúng), Sắp xếp (3–5 mục), Nối cột (3–5 cặp dạng \"Cột A | Cột B\"). Có thêm cột Đáp án E và Giải thích.",
                "• " + SHEET_EXPERIENCES + ", " + SHEET_ARTIFACTS
                        + ": mỗi dòng ghi Mã điểm đến. Mỗi điểm đến có 1 trải nghiệm thực tế kèm ngân hàng 1–5 câu hỏi (du khách quét QR nhận ngẫu nhiên 1 câu). Để thêm câu hỏi dự phòng, thêm dòng cùng Mã điểm đến và để trống Tên hoạt động/tọa độ.",
                "• " + SHEET_DATES + ": mỗi dòng 1 ngày khởi hành (dd/mm/yyyy).",
                "",
                "LƯU Ý",
                "• Ảnh / video: dán đường dẫn https (ảnh đã tải lên, link YouTube hoặc file MP4). Có thể để trống và tải lên sau trong màn hình tạo tour.",
                "• Mã QR xác nhận trải nghiệm do hệ thống tự sinh, không cần nhập.",
                "• Vĩ độ / kinh độ: lấy từ Google Maps (chuột phải vào địa điểm → dòng số đầu tiên), ví dụ 15.8771 và 108.3269. "
                        + "Nên kiểm tra lại vị trí trên bản đồ trong màn hình tạo tour.",
                "",
                "ĐIỀU KIỆN ĐỂ GỬI DUYỆT (thiếu vẫn nhập được, hệ thống sẽ liệt kê mục cần bổ sung)",
                "• 1 ảnh bìa + từ 3 đến 8 ảnh tour (https), 3–5 điểm nổi bật, đã chọn khu vực và chủ đề, có mô tả (tối thiểu 30 ký tự); tour nhiều ngày cần chọn Bao gồm lưu trú (và Loại hình lưu trú nếu Có).",
                "• Có giá cho cả 4 loại khách, ít nhất 1 loại khách tính vào số chỗ, có số chỗ tối đa và chính sách hủy.",
                "• Ít nhất 1 điểm đến; mỗi điểm đến có vị trí & bán kính check-in (50–500m), mô tả ngắn, nội dung văn hóa, 1–10 câu đố văn hóa (nếu ≥ 3 câu sẽ rút ngẫu nhiên 2 câu/khách) "
                        + "và 1 trải nghiệm thực tế (có tọa độ, bán kính 10–100m, thời gian, và ngân hàng 1–5 câu hỏi kèm đáp án).",
                "• Ít nhất 1 ngày khởi hành trong tương lai, có giờ khởi hành (HH:mm), địa điểm tập trung và phương tiện di chuyển.",
        };
        for (int i = 0; i < lines.length; i++) {
            Cell cell = sheet.createRow(i).createCell(0);
            cell.setCellValue(lines[i]);
            cell.setCellStyle(i == 0 ? titleStyle : wrapStyle);
        }
    }

    private Sheet listsSheet() {
        Sheet sheet = wb.createSheet(SHEET_LISTS);
        header(sheet, new String[]{"Khu vực", "Chủ đề"}, new int[]{40, 40});
        int rows = Math.max(regions.size(), themes.size());
        for (int i = 0; i < rows; i++) {
            Row row = sheet.createRow(i + 1);
            if (i < regions.size()) row.createCell(0).setCellValue(regions.get(i));
            if (i < themes.size()) row.createCell(1).setCellValue(themes.get(i));
        }
        return sheet;
    }

    private void generalSheet() {
        Sheet sheet = wb.createSheet(SHEET_GENERAL);
        header(sheet, new String[]{"Trường", "Giá trị", "Ghi chú"}, new int[]{30, 70, 60});
        Field[] fields = Field.values();
        for (int i = 0; i < fields.length; i++) {
            Field field = fields[i];
            Row row = sheet.createRow(GENERAL_FIRST_ROW + i);
            cell(row, 0, field.label, labelStyle);
            cell(row, 1, sample ? sampleValue(field) : null, wrapStyle);
            cell(row, 2, field.note, noteStyle);
            int r = row.getRowNum();
            switch (field) {
                case VISIBILITY -> explicitDropdown(sheet, r, r, 1, VISIBILITY_ALL, VISIBILITY_SPECIFIC);
                case FORMAT -> explicitDropdown(sheet, r, r, 1, FORMAT_DAY_TRIP, FORMAT_MULTI_DAY);
                case ACCOMMODATION_INCLUDED -> explicitDropdown(sheet, r, r, 1, YES, NO);
                case REGION -> listDropdown(sheet, r, 1, 0, regions.size());
                case THEME -> listDropdown(sheet, r, 1, 1, themes.size());
                default -> { }
            }
        }
    }

    private void imagesSheet() {
        Sheet sheet = wb.createSheet(SHEET_IMAGES);
        header(sheet, IMAGE_COLUMNS, new int[]{80, 24});
        explicitDropdown(sheet, 1, DROPDOWN_LAST_ROW, 1, YES);
        if (!sample) return;
        for (int i = 1; i <= 6; i++) { // dòng 1 = ảnh bìa, 5 dòng sau = ảnh tour
            rowOf(sheet, i, "https://picsum.photos/seed/journeygo-hoian-" + i + "/1200/800", i == 1 ? YES : null);
        }
    }

    private void pricesSheet() {
        Sheet sheet = wb.createSheet(SHEET_PRICES);
        header(sheet, PRICE_COLUMNS, new int[]{20, 18, 30});
        explicitDropdown(sheet, 1, DROPDOWN_LAST_ROW, 0,
                Arrays.stream(GuestType.values()).map(GuestType::getLabel).toArray(String[]::new));
        explicitDropdown(sheet, 1, DROPDOWN_LAST_ROW, 2, YES, NO);
        Object[][] defaults = {
                {GuestType.ADULT, sample ? 650000d : null, YES},
                {GuestType.CHILD, sample ? 450000d : null, YES},
                {GuestType.TODDLER, sample ? 150000d : null, NO},
                {GuestType.INFANT, 0d, NO},
        };
        for (int i = 0; i < defaults.length; i++) {
            Row row = sheet.createRow(i + 1);
            row.createCell(0).setCellValue(((GuestType) defaults[i][0]).getLabel());
            if (defaults[i][1] != null) row.createCell(1).setCellValue((Double) defaults[i][1]);
            row.createCell(2).setCellValue((String) defaults[i][2]);
        }
    }

    private void itinerarySheet() {
        Sheet sheet = wb.createSheet(SHEET_ITINERARY);
        header(sheet, ITINERARY_COLUMNS, new int[]{8, 30, 36, 80});
        if (sample) {
            rowOf(sheet, 1, 1d, "Phố cổ Hội An", "Đi bộ khám phá kiến trúc gỗ",
                    "**Sáng:** gặp hướng dẫn viên tại Chùa Cầu\nTham quan nhà cổ Tấn Ký\n**Trưa:** thưởng thức cao lầu");
        }
    }

    private void stopsSheet() {
        Sheet sheet = wb.createSheet(SHEET_STOPS);
        String[] allCols = new String[STOP_COLUMNS.length + STOP_EXTRA_COLUMNS.length];
        System.arraycopy(STOP_COLUMNS, 0, allCols, 0, STOP_COLUMNS.length);
        System.arraycopy(STOP_EXTRA_COLUMNS, 0, allCols, STOP_COLUMNS.length, STOP_EXTRA_COLUMNS.length);
        header(sheet, allCols, new int[]{14, 28, 40, 34, 40, 40, 70, 46, 52, 52, 52, 16, 16, 22});
        if (sample) {
            rowOf(sheet, 1, "D1", "Chùa Cầu", "Biểu tượng của phố cổ, xây dựng từ thế kỷ 17.",
                    "Giữ trật tự khi vào bên trong chùa.", "https://picsum.photos/seed/journeygo-chuacau/1200/800",
                    null,
                    "Chùa Cầu do các thương nhân Nhật Bản góp tiền xây dựng vào đầu thế kỷ XVII để nối hai khu phố người Nhật và người Hoa bên dòng sông Hoài.\n\nHai đầu cầu đặt tượng Thân (khỉ) và Tuất (chó), gắn với tích năm khởi công và năm hoàn thành công trình.",
                    "Hình ảnh Chùa Cầu Hội An được in trang trọng trên mặt sau tờ tiền polymer mệnh giá 20.000 đồng của Việt Nam.",
                    "Đầu thế kỷ XVII | Thương nhân Nhật Bản góp tiền dựng cầu có mái che nối hai khu phố.\n1719 | Chúa Nguyễn Phúc Chu tuần du Hội An và ban ba chữ vàng 'Lai Viễn Kiều'.",
                    "Lai Viễn Kiều | Nghĩa là 'chiếc cầu đón người bạn từ phương xa', do chúa Nguyễn Phúc Chu đặt năm 1719.\nThượng gia hạ kiều | Kiến trúc 'trên là nhà, dưới là cầu' đặc trưng ở Đông Á.",
                    "https://picsum.photos/seed/journeygo-chuacau-1/1200/800\nhttps://picsum.photos/seed/journeygo-chuacau-2/1200/800",
                    15.8771d, 108.3262d, 200d);
            rowOf(sheet, 2, "D2", "Nhà cổ Tấn Ký", "Ngôi nhà gỗ hơn 200 năm tuổi của một gia đình thương nhân.",
                    null, "https://picsum.photos/seed/journeygo-tanky/1200/800", null,
                    "Nhà cổ Tấn Ký được xây dựng năm 1741 mà không dùng một chiếc đinh sắt nào, kết nối khéo léo bằng hệ thống mộng gỗ truyền thống.\n\nNgôi nhà là sự giao thoa hài hòa giữa kiến trúc Việt, Nhật và Hoa qua 7 thế hệ gia tộc họ Lê.",
                    "Trên cột gỗ gian khách của Nhà cổ Tấn Ký vẫn lưu giữ các vạch đánh dấu mực nước của những trận đại hồng thủy lịch sử tại Hội An, trong đó cao nhất là trận lụt năm 1964.",
                    "1741 | Gia tộc họ Lê khởi dựng ngôi nhà bằng gỗ lim, gỗ mít và đá Thanh Hóa.\n1990 | Được công nhận là Di tích Lịch sử – Văn hóa cấp Quốc gia đầu tiên trong các nhà cổ Hội An.",
                    "Chồng rường giả thủ | Kiểu vì kèo gỗ xếp chồng kết hợp thanh chống chạm khắc tinh xảo mang ảnh hưởng Nhật – Việt.\nThiên tỉnh | Sân giếng trời giữa nhà giúp lấy sáng tự nhiên, thông gió và thoát nước mùa lụt.",
                    "https://picsum.photos/seed/journeygo-tanky-1/1200/800\nhttps://picsum.photos/seed/journeygo-tanky-2/1200/800",
                    15.8768d, 108.3291d, 200d);
        }
    }

    private void quizSheet() {
        Sheet sheet = wb.createSheet(SHEET_QUIZ);
        String[] allCols = new String[QUIZ_COLUMNS.length + QUIZ_EXTRA_COLUMNS.length];
        System.arraycopy(QUIZ_COLUMNS, 0, allCols, 0, QUIZ_COLUMNS.length);
        System.arraycopy(QUIZ_EXTRA_COLUMNS, 0, allCols, QUIZ_COLUMNS.length, QUIZ_EXTRA_COLUMNS.length);
        header(sheet, allCols, new int[]{14, 50, 28, 28, 28, 28, 18, 24, 28, 40});
        explicitDropdown(sheet, 1, DROPDOWN_LAST_ROW, 6, ANSWER_LETTERS.toArray(String[]::new));
        explicitDropdown(sheet, 1, DROPDOWN_LAST_ROW, 7, QUIZ_TYPE_MC, QUIZ_TYPE_ORDERING, QUIZ_TYPE_MATCHING);
        if (sample) {
            rowOf(sheet, 1, "D1", "Chùa Cầu được xây dựng bởi cộng đồng nào?", "Người Nhật", "Người Pháp",
                    "Người Hà Lan", "Người Bồ Đào Nha", "A", QUIZ_TYPE_MC, null,
                    "Thương nhân Nhật Bản góp tiền dựng Chùa Cầu vào đầu thế kỷ XVII để nối hai khu phố.");
            rowOf(sheet, 2, "D2", "Sắp xếp các không gian Nhà cổ Tấn Ký từ mặt phố Nguyễn Thái Học ra sông Hoài:",
                    "Mặt tiền gian buôn bán xưa", "Phòng khách trưng bày hiện vật",
                    "Sân giếng trời thiên tỉnh", "Hậu viên thông ra đường Bạch Đằng", null, QUIZ_TYPE_ORDERING, null,
                    "Nhà cổ Tấn Ký có cấu trúc nhà ống thông hai mặt phố từ Nguyễn Thái Học ra Bạch Đằng.");
            rowOf(sheet, 3, "D2", "Nối chi tiết kiến trúc tại Nhà cổ Tấn Ký với ý nghĩa tương ứng:",
                    "Mái ngói âm dương | Kiến trúc truyền thống Việt Nam",
                    "Hệ vì kèo chồng rường giả thủ | Ảnh hưởng kiến trúc Nhật Bản",
                    "Cửa vòm tròn & liễn Bách Điểu | Dấu ấn giao thoa văn hóa Hoa",
                    "Chén Khổng Tử | Triết lý sống trung dung, vừa đủ", null, QUIZ_TYPE_MATCHING, null,
                    "Ngôi nhà là sự giao thoa hài hòa giữa kiến trúc Việt, Nhật và Hoa.");
        }
    }

    private void experiencesSheet() {
        Sheet sheet = wb.createSheet(SHEET_EXPERIENCES);
        String[] allCols = new String[EXPERIENCE_COLUMNS.length + EXPERIENCE_EXTRA_COLUMNS.length];
        System.arraycopy(EXPERIENCE_COLUMNS, 0, allCols, 0, EXPERIENCE_COLUMNS.length);
        System.arraycopy(EXPERIENCE_EXTRA_COLUMNS, 0, allCols, EXPERIENCE_COLUMNS.length, EXPERIENCE_EXTRA_COLUMNS.length);
        header(sheet, allCols, new int[]{14, 30, 14, 14, 14, 18, 44, 36, 30, 30, 40});
        if (sample) {
            rowOf(sheet, 1, "D1", "Tìm linh vật ở hai đầu cầu", 15.8771d, 108.3262d, 50d, 10d,
                    "Hai đầu Chùa Cầu có tượng con vật gì?", "khỉ và chó;chó và khỉ",
                    "monkey and dog;dog and monkey", "猿と犬;犬と猿",
                    "Tượng Thân (khỉ) và Tuất (chó) gắn với tích năm khởi công và năm hoàn thành Chùa Cầu.");
            rowOf(sheet, 2, "D2", "Đếm số cột gỗ trong gian chính", 15.8768d, 108.3291d, 40d, 15d,
                    "Gian chính có bao nhiêu cột gỗ?", "12;mười hai",
                    "12;twelve", "12;十二",
                    "12 cột gỗ tròn đỡ phần mái theo lối kiến trúc nhà gỗ truyền thống Hội An.");
        }
    }

    private void artifactsSheet() {
        Sheet sheet = wb.createSheet(SHEET_ARTIFACTS);
        header(sheet, ARTIFACT_COLUMNS, new int[]{14, 30, 40, 44, 40});
        if (sample) {
            rowOf(sheet, 1, "D2", "Bộ bàn ghế khảm xà cừ", "https://picsum.photos/seed/journeygo-xacu/1200/800",
                    "Đồ gỗ khảm xà cừ được truyền qua 7 đời.", null);
        }
    }

    private void datesSheet() {
        Sheet sheet = wb.createSheet(SHEET_DATES);
        header(sheet, DATE_COLUMNS, new int[]{28});
        sheet.setDefaultColumnStyle(0, dateStyle);
        if (!sample) return;
        for (int i = 1; i <= 3; i++) {
            Cell cell = sheet.createRow(i).createCell(0);
            cell.setCellValue(today.plusWeeks(i));
            cell.setCellStyle(dateStyle);
        }
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    private void header(Sheet sheet, String[] columns, int[] widths) {
        Row row = sheet.createRow(0);
        row.setHeightInPoints(30);
        for (int c = 0; c < columns.length; c++) {
            cell(row, c, columns[c], headerStyle);
            sheet.setColumnWidth(c, widths[c] * 256);
        }
        sheet.createFreezePane(0, 1);
    }

    private static void cell(Row row, int col, String value, CellStyle style) {
        Cell cell = row.createCell(col);
        if (value != null) cell.setCellValue(value);
        if (style != null) cell.setCellStyle(style);
    }

    private void rowOf(Sheet sheet, int rowIndex, Object... values) {
        Row row = sheet.createRow(rowIndex);
        for (int c = 0; c < values.length; c++) {
            Object value = values[c];
            if (value == null) continue;
            Cell cell = row.createCell(c);
            if (value instanceof Double d) {
                cell.setCellValue(d);
            } else {
                cell.setCellValue(value.toString());
                cell.setCellStyle(wrapStyle);
            }
        }
    }

    private static void explicitDropdown(Sheet sheet, int firstRow, int lastRow, int col, String... values) {
        DataValidationHelper helper = sheet.getDataValidationHelper();
        addValidation(sheet, helper, helper.createExplicitListConstraint(values), firstRow, lastRow, col);
    }

    /** Danh sách lấy từ cột {@code listCol} của sheet danh mục (ẩn). */
    private static void listDropdown(Sheet sheet, int row, int col, int listCol, int count) {
        if (count == 0) return;
        char letter = (char) ('A' + listCol);
        String formula = "'" + SHEET_LISTS + "'!$" + letter + "$2:$" + letter + "$" + (count + 1);
        DataValidationHelper helper = sheet.getDataValidationHelper();
        addValidation(sheet, helper, helper.createFormulaListConstraint(formula), row, row, col);
    }

    private static void addValidation(Sheet sheet, DataValidationHelper helper, DataValidationConstraint constraint,
                                      int firstRow, int lastRow, int col) {
        DataValidation validation = helper.createValidation(constraint,
                new CellRangeAddressList(firstRow, lastRow, col, col));
        validation.setShowErrorBox(true);
        validation.setErrorStyle(DataValidation.ErrorStyle.STOP);
        validation.createErrorBox("Giá trị không hợp lệ", "Hãy chọn một giá trị trong danh sách thả xuống.");
        validation.setSuppressDropDownArrow(true); // XSSF: true = hiện mũi tên thả xuống
        sheet.addValidationData(validation);
    }

    private String sampleValue(Field field) {
        return switch (field) {
            case TITLE -> "Theo chân thợ mộc khám phá kiến trúc gỗ Hội An";
            case VISIBILITY -> VISIBILITY_ALL;
            case FORMAT -> FORMAT_DAY_TRIP;
            case DURATION_HOURS -> "4";
            case DURATION_MINUTES -> "30";
            case REGION -> regions.isEmpty() ? null : regions.get(0);
            case THEME -> themes.isEmpty() ? null : themes.get(0);
            case DESCRIPTION -> "Hành trình nửa ngày đi bộ qua phố cổ Hội An, nghe nghệ nhân kể chuyện về nghề mộc Kim Bồng.";
            case HIGHLIGHT_1 -> "Tham quan Chùa Cầu và nhà cổ Tấn Ký";
            case HIGHLIGHT_2 -> "Gặp nghệ nhân mộc Kim Bồng";
            case HIGHLIGHT_3 -> "Thưởng thức cao lầu chính gốc";
            case MAX_GUESTS -> "15";
            case CANCELLATION -> "Hủy trước 48 giờ: hoàn 100%. Hủy trong vòng 48 giờ: không hoàn tiền.";
            case PRICE_INCLUDES -> "Hướng dẫn viên\nVé tham quan\nNước uống";
            case PRICE_EXCLUDES -> "Chi phí cá nhân";
            case FORCE_MAJEURE -> "Tour có thể đổi lịch khi thời tiết xấu.";
            case REFUND_POLICY -> "Hoàn tiền trong 7 ngày làm việc.";
            case CONTACT -> "0900 000 000 — hotro@example.com";
            case DEPARTURE_TIME -> "08:00";
            case MEETING_POINT -> "Hội quán Phúc Kiến, 46 Trần Phú, Hội An. Có mặt trước 15 phút.";
            case PICKUP_INFO -> "07:15 – 07:40: đón tại khách sạn trong bán kính 3 km quanh phố cổ.";
            case TRANSPORTATION -> "Đi bộ tham quan phố cổ kết hợp xe điện nội khu";
            default -> null;
        };
    }
}
