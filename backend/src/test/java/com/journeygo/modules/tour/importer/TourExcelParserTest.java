package com.journeygo.modules.tour.importer;

import com.journeygo.modules.tour.dto.wizard.TourWizardRequests;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.enums.TourVisibility;
import com.journeygo.modules.tour.importer.dto.TourImportIssue;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static com.journeygo.modules.tour.importer.TourImportLayout.*;
import static org.junit.jupiter.api.Assertions.*;

class TourExcelParserTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 10);
    private static final Map<String, Long> REGIONS = Map.of(normalize("Miền Trung"), 1L);
    private static final Map<String, Long> THEMES = Map.of(normalize("Kiến trúc"), 7L);

    private static XSSFWorkbook template(boolean sample) throws IOException {
        byte[] bytes = new TourImportTemplateBuilder(List.of("Miền Trung"), List.of("Kiến trúc"), sample, TODAY).build();
        return new XSSFWorkbook(new ByteArrayInputStream(bytes));
    }

    private static TourExcelParser.Result parse(XSSFWorkbook wb) {
        return new TourExcelParser(REGIONS, THEMES, TODAY).parse(wb);
    }

    private static void set(Sheet sheet, int rowIndex, int col, String value) {
        Row row = sheet.getRow(rowIndex) == null ? sheet.createRow(rowIndex) : sheet.getRow(rowIndex);
        row.createCell(col).setCellValue(value);
    }

    private static int generalRow(Field field) {
        return GENERAL_FIRST_ROW + field.ordinal();
    }

    @Test
    @DisplayName("File ví dụ đọc lại được đầy đủ, không có lỗi")
    void sampleRoundTrip() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            TourExcelParser.Result r = parse(wb);

            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            TourWizardRequests.BasicInfo basic = r.basicInfo;
            assertEquals("Theo chân thợ mộc khám phá kiến trúc gỗ Hội An", r.title);
            assertEquals(TourVisibility.ALL, basic.visibility());
            assertNull(basic.specificUserEmail());
            assertNull(basic.tourRequestId());
            assertEquals(TourFormat.DAY_TRIP, basic.tourFormat());
            assertEquals(270, basic.durationMinutes());
            assertEquals(1L, basic.regionId());
            assertEquals(7L, basic.themeId());
            assertEquals(3, basic.highlights().size());
            // Mẫu có 6 dòng: dòng đánh "Có" là ảnh bìa riêng, 5 dòng còn lại là ảnh tour.
            assertEquals(5, basic.images().size());
            assertNotNull(basic.coverImageUrl());
            assertFalse(basic.images().contains(basic.coverImageUrl()));
            assertEquals(1, basic.itinerary().size());

            assertEquals(4, r.pricing.prices().size());
            assertEquals(0, new BigDecimal("650000").compareTo(r.pricing.prices().get(0).price()));
            assertTrue(r.pricing.prices().get(0).countsTowardSlot());
            assertEquals(GuestType.INFANT, r.pricing.prices().get(3).guestType());
            assertEquals(15, r.pricing.maxGuestsPerSlot());

            List<TourWizardRequests.StopItem> stops = r.stops.stops();
            assertEquals(2, stops.size());
            assertEquals("Chùa Cầu", stops.get(0).name());
            assertEquals(0, new BigDecimal("15.8771").compareTo(stops.get(0).latitude()));
            assertEquals(0, new BigDecimal("108.3262").compareTo(stops.get(0).longitude()));
            assertEquals(200, stops.get(0).checkInRadiusMeters());
            TourWizardRequests.QuestionItem quiz = stops.get(0).quiz().get(0);
            assertEquals(4, quiz.answers().size());
            assertTrue(quiz.answers().get(0).correct());
            assertFalse(quiz.answers().get(1).correct());
            assertNotNull(quiz.explanation());
            TourWizardRequests.ExperienceItem exp = stops.get(0).experiences().get(0);
            assertEquals(600, exp.durationSeconds());
            assertEquals(50, exp.radiusMeters());
            assertEquals(0, new BigDecimal("15.8771").compareTo(exp.checkpointLatitude()));
            assertEquals("khỉ và chó;chó và khỉ", exp.question().referenceAnswer());
            assertNotNull(exp.question().explanation());
            assertNull(exp.qrToken());
            assertEquals(1, stops.get(1).artifacts().size());

            assertEquals("08:00", r.schedule.departureTime());
            assertEquals("Đi bộ tham quan phố cổ kết hợp xe điện nội khu", r.schedule.transportation());
            assertEquals(List.of(TODAY.plusWeeks(1), TODAY.plusWeeks(2), TODAY.plusWeeks(3)),
                    r.schedule.departureDates());
            assertEquals(2, r.summary().stops());
        }
    }

    @Test
    @DisplayName("File mẫu trống: không lỗi, tạo được bản nháp rỗng")
    void emptyTemplate() throws IOException {
        try (XSSFWorkbook wb = template(false)) {
            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            assertNull(r.title);
            assertEquals(TourFormat.DAY_TRIP, r.basicInfo.tourFormat());
            assertTrue(r.stops.stops().isEmpty());
            assertTrue(r.basicInfo.images().isEmpty());
            // 4 loại khách có sẵn trong mẫu, chưa có giá (trừ Em bé)
            assertEquals(4, r.pricing.prices().size());
            assertNull(r.pricing.prices().get(0).price());
        }
    }

    @Test
    @DisplayName("Lỗi dạng dữ liệu chỉ rõ sheet / dòng / cột")
    void cellErrors() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            set(wb.getSheet(SHEET_GENERAL), generalRow(Field.REGION), 1, "Sao Hỏa");
            set(wb.getSheet(SHEET_PRICES), 2, 1, "abc");
            set(wb.getSheet(SHEET_QUIZ), 1, 6, "E");
            set(wb.getSheet(SHEET_EXPERIENCES), 2, 0, "D9");
            set(wb.getSheet(SHEET_DATES), 4, 0, "31/02/2027");

            List<TourImportIssue> errors = parse(wb).errors;

            assertTrue(errors.contains(new TourImportIssue(SHEET_GENERAL, generalRow(Field.REGION) + 1, "Khu vực",
                    "Khu vực \"Sao Hỏa\" không có trong hệ thống — hãy chọn từ danh sách thả xuống")), errors::toString);
            assertTrue(errors.contains(new TourImportIssue(SHEET_PRICES, 3, "Giá (VNĐ)", "Phải là số (đang là \"abc\")")));
            assertTrue(errors.contains(new TourImportIssue(SHEET_QUIZ, 2, "Đáp án đúng (A–D)", "Đáp án đúng phải là A, B, C hoặc D")));
            assertTrue(errors.contains(new TourImportIssue(SHEET_EXPERIENCES, 3, "Mã điểm đến",
                    "Mã \"D9\" không có trong sheet \"Điểm đến\"")));
            assertTrue(errors.stream().anyMatch(e -> SHEET_DATES.equals(e.sheet()) && e.row() == 5));
            assertEquals(5, errors.size(), errors::toString);
        }
    }

    @Test
    @DisplayName("Đổi tên cột hoặc thiếu sheet chính → báo không đúng mẫu")
    void wrongLayout() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            set(wb.getSheet(SHEET_STOPS), 0, 1, "Tên");
            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.stream().anyMatch(e -> SHEET_STOPS.equals(e.sheet()) && e.row() == 1
                    && e.message().startsWith("Sheet không đúng mẫu")));
            // Không đọc được sheet điểm đến → quiz / trải nghiệm / cổ vật trỏ tới mã không tồn tại
            assertTrue(r.stops.stops().isEmpty());
        }
        try (XSSFWorkbook wb = new XSSFWorkbook()) {
            wb.createSheet("Sheet1");
            TourExcelParser.Result r = parse(wb);
            assertNull(r.basicInfo);
            assertEquals(1, r.errors.size());
            assertNull(r.errors.get(0).sheet());
        }
    }

    @Test
    @DisplayName("Tour nhiều ngày: số đêm lớn hơn số ngày bị chặn; giá dạng chữ có dấu chấm nghìn")
    void multiDayAndMoneyText() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            set(general, generalRow(Field.FORMAT), 1, FORMAT_MULTI_DAY);
            set(general, generalRow(Field.DAYS), 1, "2");
            set(general, generalRow(Field.NIGHTS), 1, "3");
            set(wb.getSheet(SHEET_PRICES), 1, 1, "1.250.000đ");

            TourExcelParser.Result r = parse(wb);
            assertEquals(TourFormat.MULTI_DAY, r.basicInfo.tourFormat());
            assertNull(r.basicInfo.durationMinutes());
            assertEquals(0, new BigDecimal("1250000").compareTo(r.pricing.prices().get(0).price()));
            assertEquals(List.of(new TourImportIssue(SHEET_GENERAL, generalRow(Field.NIGHTS) + 1, "Số đêm",
                    "Số đêm không được lớn hơn số ngày")), r.errors);
            // Tour nhiều ngày giữ toàn bộ lịch trình, không cảnh báo
            assertTrue(r.warnings.isEmpty());
        }

        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            set(general, generalRow(Field.FORMAT), 1, FORMAT_MULTI_DAY);
            set(general, generalRow(Field.DAYS), 1, "2");
            set(general, generalRow(Field.NIGHTS), 1, "1");
            set(general, generalRow(Field.ACCOMMODATION_INCLUDED), 1, YES);
            set(general, generalRow(Field.ACCOMMODATION), 1, "Khách sạn 3 sao");

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            assertEquals(Boolean.TRUE, r.basicInfo.accommodationIncluded());
            assertEquals("Khách sạn 3 sao", r.basicInfo.accommodation());
        }
    }

    @Test
    @DisplayName("Tour riêng theo yêu cầu: đọc quyền xem, email khách chỉ định và mã yêu cầu")
    void customizeTourFields() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            set(general, generalRow(Field.VISIBILITY), 1, VISIBILITY_SPECIFIC);
            set(general, generalRow(Field.SPECIFIC_USER_EMAIL), 1, "guest@example.com");
            set(general, generalRow(Field.TOUR_REQUEST_ID), 1, "123");

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            assertEquals(TourVisibility.SPECIFIC_USER, r.basicInfo.visibility());
            assertEquals("guest@example.com", r.basicInfo.specificUserEmail());
            assertEquals(123L, r.basicInfo.tourRequestId());
            assertEquals("SPECIFIC_USER", r.summary().visibility());
            assertEquals("guest@example.com", r.summary().specificUserEmail());
            assertEquals(123L, r.summary().tourRequestId());
        }

        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            set(general, generalRow(Field.VISIBILITY), 1, VISIBILITY_SPECIFIC);

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.contains(new TourImportIssue(SHEET_GENERAL,
                    generalRow(Field.SPECIFIC_USER_EMAIL) + 1,
                    Field.SPECIFIC_USER_EMAIL.label,
                    "Vui lòng nhập email khách chỉ định khi chọn \"" + VISIBILITY_SPECIFIC + "\"")), r.errors::toString);
        }

        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            set(general, generalRow(Field.VISIBILITY), 1, VISIBILITY_ALL);
            set(general, generalRow(Field.TOUR_REQUEST_ID), 1, "55");

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.contains(new TourImportIssue(SHEET_GENERAL,
                    generalRow(Field.VISIBILITY) + 1,
                    Field.VISIBILITY.label,
                    "Tour tạo từ yêu cầu riêng của khách bắt buộc giữ chế độ \"" + VISIBILITY_SPECIFIC + "\"")), r.errors::toString);
        }
    }

    @Test
    @DisplayName("Đọc ảnh điểm đến bổ sung và các dạng quiz Sắp xếp / Nối cột")
    void stopGalleryImagesAndRichQuizTypes() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            assertEquals(2, r.stops.stops().get(0).culturalImages().size());
            assertEquals(2, r.stops.stops().get(1).culturalImages().size());

            var stop2Quiz = r.stops.stops().get(1).quiz();
            assertEquals(2, stop2Quiz.size());
            assertEquals(com.journeygo.modules.tour.entity.QuestionType.ORDERING, stop2Quiz.get(0).type());
            assertEquals(4, stop2Quiz.get(0).answers().size());
            assertEquals(com.journeygo.modules.tour.entity.QuestionType.MATCHING, stop2Quiz.get(1).type());
            assertEquals(4, stop2Quiz.get(1).answers().size());
            assertTrue(stop2Quiz.get(1).answers().stream()
                    .allMatch(a -> a.content() != null && !a.content().isBlank()
                            && a.matchText() != null && !a.matchText().isBlank()));
        }
    }

    @Test
    @DisplayName("Tất cả 8 file Excel mẫu đều parse sạch lỗi và tương thích ngược")
    void allSampleTourExcelsParseCleanly() throws IOException {
        java.nio.file.Path dir = java.nio.file.Path.of("..", "docs", "du-lieu-mau");
        if (!java.nio.file.Files.isDirectory(dir)) return;
        Map<String, Long> regions = new java.util.HashMap<>(Map.ofEntries(
                Map.entry(normalize("Miền Bắc"), 1L),
                Map.entry(normalize("Miền Trung"), 2L),
                Map.entry(normalize("Miền Nam"), 3L),
                Map.entry(normalize("Miền Tây Nam Bộ"), 4L),
                Map.entry(normalize("Tây Nguyên"), 5L),
                Map.entry(normalize("Đồng bằng sông Hồng"), 6L),
                Map.entry(normalize("Đông Nam Bộ"), 7L)
        ));
        Map<String, Long> themes = new java.util.HashMap<>(Map.ofEntries(
                Map.entry(normalize("Lịch sử"), 1L),
                Map.entry(normalize("Lễ hội"), 2L),
                Map.entry(normalize("Nghề truyền thống"), 3L),
                Map.entry(normalize("Làng nghề"), 4L),
                Map.entry(normalize("Văn hóa bản địa"), 5L),
                Map.entry(normalize("Kiến trúc"), 6L),
                Map.entry(normalize("Tâm linh"), 7L),
                Map.entry(normalize("Ẩm thực"), 8L),
                Map.entry(normalize("Nghệ thuật"), 9L),
                Map.entry(normalize("Thiên nhiên & Văn hóa"), 10L)
        ));
        List<java.nio.file.Path> files;
        try (var s = java.nio.file.Files.list(dir)) {
            files = s.filter(p -> p.getFileName().toString().startsWith("import-tour-")
                    && p.toString().endsWith(".xlsx")).sorted().toList();
        }
        assertEquals(8, files.size());
        for (java.nio.file.Path file : files) {
            try (var in = java.nio.file.Files.newInputStream(file); XSSFWorkbook wb = new XSSFWorkbook(in)) {
                Sheet lists = wb.getSheet(SHEET_LISTS);
                if (lists != null) {
                    for (int rowIdx = 1; rowIdx <= lists.getLastRowNum(); rowIdx++) {
                        Row listRow = lists.getRow(rowIdx);
                        if (listRow == null) continue;
                        String reg = TourExcelParser.cellText(listRow.getCell(0));
                        String thm = TourExcelParser.cellText(listRow.getCell(1));
                        if (reg != null) regions.putIfAbsent(normalize(reg), regions.size() + 1L);
                        if (thm != null) themes.putIfAbsent(normalize(thm), themes.size() + 1L);
                    }
                }
                TourExcelParser.Result r = new TourExcelParser(regions, themes, TODAY).parse(wb);
                assertTrue(r.errors.isEmpty(), () -> file.getFileName() + " có lỗi: " + r.errors);
                assertFalse(r.stops.stops().isEmpty(), () -> file.getFileName() + " thiếu điểm đến");
                for (var stop : r.stops.stops()) {
                    assertTrue(stop.quiz().size() <= 4,
                            () -> file.getFileName() + " / " + stop.name() + " vượt quá 4 câu quiz");
                }
            }
        }
    }

    @Test
    @DisplayName("Quiz Sắp xếp / Nối cột hỗ trợ 5 mục/cặp qua cột Đáp án E và Giải thích")
    void fiveItemOrderingAndMatchingQuizWithExplanation() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            Sheet quiz = wb.getSheet(SHEET_QUIZ);
            set(quiz, 2, 8, "Bờ sông Hoài");
            set(quiz, 2, 9, "Giải thích sắp xếp");
            set(quiz, 3, 8, "Sân giếng trời | Lấy sáng và thoát nước");
            set(quiz, 3, 9, "Giải thích nối cột");

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "Không mong có lỗi: " + r.errors);
            var stop2Quiz = r.stops.stops().get(1).quiz();
            assertEquals(5, stop2Quiz.get(0).answers().size());
            assertEquals("Bờ sông Hoài", stop2Quiz.get(0).answers().get(4).content());
            assertEquals("Giải thích sắp xếp", stop2Quiz.get(0).explanation());
            assertEquals(5, stop2Quiz.get(1).answers().size());
            assertEquals("Sân giếng trời", stop2Quiz.get(1).answers().get(4).content());
            assertEquals("Lấy sáng và thoát nước", stop2Quiz.get(1).answers().get(4).matchText());
            assertEquals("Giải thích nối cột", stop2Quiz.get(1).explanation());
        }
    }

    @Test
    @DisplayName("Tương thích ngược với file Excel cũ thiếu các cột/dòng mới")
    void backwardCompatibleWithLegacyExcelFiles() throws IOException {
        try (XSSFWorkbook wb = template(true)) {
            Sheet general = wb.getSheet(SHEET_GENERAL);
            for (Field f : List.of(Field.TRANSPORTATION, Field.ACCOMMODATION_INCLUDED, Field.ACCOMMODATION)) {
                Row row = general.getRow(generalRow(f));
                if (row != null && row.getCell(1) != null) row.removeCell(row.getCell(1));
            }
            stripColumnsFrom(wb.getSheet(SHEET_STOPS), STOP_COLUMNS.length);
            stripColumnsFrom(wb.getSheet(SHEET_QUIZ), QUIZ_COLUMNS.length);
            stripColumnsFrom(wb.getSheet(SHEET_EXPERIENCES), EXPERIENCE_COLUMNS.length);

            TourExcelParser.Result r = parse(wb);
            assertTrue(r.errors.isEmpty(), () -> "File cũ không được báo lỗi cấu trúc: " + r.errors);
            assertNull(r.schedule.transportation());
            assertNull(r.stops.stops().get(0).latitude());
            assertNull(r.stops.stops().get(0).longitude());
            assertNull(r.stops.stops().get(0).checkInRadiusMeters());
            assertNull(r.stops.stops().get(0).quiz().get(0).explanation());
            assertNull(r.stops.stops().get(0).experiences().get(0).question().explanation());
        }
    }

    private static void stripColumnsFrom(Sheet sheet, int keepColumns) {
        for (int r = 0; r <= sheet.getLastRowNum(); r++) {
            Row row = sheet.getRow(r);
            if (row == null) continue;
            for (int c = keepColumns; c < row.getLastCellNum(); c++) {
                var cell = row.getCell(c);
                if (cell != null) row.removeCell(cell);
            }
        }
    }

    @Test
    void locatorFallsBackToParentPath() {
        CellLocator locator = new CellLocator();
        locator.put("stops.stops[1].quiz[0]", SHEET_QUIZ, 2, null);
        assertEquals(new CellLocator.Location(SHEET_QUIZ, 3, null), locator.find("stops.stops[1].quiz[0].answers[2].content"));
        assertNull(locator.find("stops.stops[0].name"));
    }
}
