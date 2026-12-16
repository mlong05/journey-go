package com.journeygo.modules.tour.importer;

import com.journeygo.modules.tour.entity.GuestType;

import java.util.List;
import java.util.Locale;

/**
 * Bố cục file Excel nhập tour — dùng chung cho file mẫu ({@link TourImportTemplateBuilder})
 * và bộ đọc ({@link TourExcelParser}) để hai bên luôn khớp tên sheet / cột.
 */
final class TourImportLayout {

    private TourImportLayout() {}

    static final String SHEET_GUIDE = "Hướng dẫn";
    static final String SHEET_GENERAL = "Thông tin chung";
    static final String SHEET_IMAGES = "Ảnh tour";
    static final String SHEET_PRICES = "Giá vé";
    static final String SHEET_ITINERARY = "Lịch trình";
    static final String SHEET_STOPS = "Điểm đến";
    static final String SHEET_QUIZ = "Quiz";
    static final String SHEET_EXPERIENCES = "Trải nghiệm";
    static final String SHEET_ARTIFACTS = "Hiện vật";
    /** Tên sheet cũ để vẫn nhập được các file Excel đã xuất trước đó. */
    static final String SHEET_ARTIFACTS_LEGACY = "Cổ vật";
    static final String SHEET_DATES = "Ngày khởi hành";
    static final String SHEET_LISTS = "Danh mục";

    /** Số dòng dữ liệu tối đa được đọc ở mỗi sheet dạng bảng. */
    static final int MAX_ROWS_PER_SHEET = 500;

    static final String YES = "Có";
    static final String NO = "Không";
    static final String VISIBILITY_ALL = "Công khai";
    static final String VISIBILITY_SPECIFIC = "Tour riêng";
    static final String FORMAT_DAY_TRIP = "Trong ngày";
    static final String FORMAT_MULTI_DAY = "Nhiều ngày";
    static final List<String> ANSWER_LETTERS = List.of("A", "B", "C", "D");
    static final String QUIZ_TYPE_MC = "Trắc nghiệm";
    static final String QUIZ_TYPE_ORDERING = "Sắp xếp";
    static final String QUIZ_TYPE_MATCHING = "Nối cột";

    // ── Sheet "Thông tin chung": cột A = trường, B = giá trị, C = ghi chú ──────

    enum Field {
        TITLE("Tên tour", "Tối đa 80 ký tự. Không dùng các từ: rẻ nhất, độc quyền, tốt nhất, số 1."),
        VISIBILITY("Quyền xem tour", "Chọn: Công khai / Tour riêng. Mặc định: Công khai."),
        SPECIFIC_USER_EMAIL("Email khách chỉ định", "Bắt buộc nếu chọn Tour riêng (trừ khi nhập Mã yêu cầu tour)."),
        TOUR_REQUEST_ID("Mã yêu cầu tour", "Không bắt buộc. Nhập ID yêu cầu đã nhận để gắn tour riêng cho khách."),
        FORMAT("Hình thức", "Chọn: Trong ngày / Nhiều ngày."),
        DURATION_HOURS("Thời lượng (giờ)", "Tour trong ngày: số giờ, ví dụ 4."),
        DURATION_MINUTES("Thời lượng (phút)", "Tour trong ngày: số phút lẻ, ví dụ 30 → 4 giờ 30 phút."),
        DAYS("Số ngày", "Tour nhiều ngày: từ 2 ngày trở lên."),
        NIGHTS("Số đêm", "Tour nhiều ngày: không lớn hơn số ngày."),
        ACCOMMODATION_INCLUDED("Bao gồm lưu trú", "Tour nhiều ngày: chọn Có / Không."),
        ACCOMMODATION("Loại hình lưu trú", "Bắt buộc khi Bao gồm lưu trú = Có. Ví dụ: Khách sạn 3 sao / 4 sao / 5 sao, Homestay địa phương, Resort nghỉ dưỡng."),
        REGION("Khu vực", "Chọn trong danh sách."),
        THEME("Chủ đề", "Chọn trong danh sách."),
        DESCRIPTION("Mô tả tour", "Giới thiệu tổng quan về tour."),
        HIGHLIGHT_1("Điểm nổi bật 1", "Cần 3–5 điểm nổi bật."),
        HIGHLIGHT_2("Điểm nổi bật 2", ""),
        HIGHLIGHT_3("Điểm nổi bật 3", ""),
        HIGHLIGHT_4("Điểm nổi bật 4", "Không bắt buộc."),
        HIGHLIGHT_5("Điểm nổi bật 5", "Không bắt buộc."),
        MAX_GUESTS("Số chỗ tối đa mỗi suất", "Số khách tối đa cho một ngày khởi hành."),
        CANCELLATION("Chính sách hủy", ""),
        PRICE_INCLUDES("Giá tour bao gồm", "Mỗi dòng một ý (Alt+Enter để xuống dòng trong ô)."),
        PRICE_EXCLUDES("Giá tour không bao gồm", ""),
        FORCE_MAJEURE("Trường hợp bất khả kháng", ""),
        REFUND_POLICY("Chính sách hỗ trợ hoàn tiền", ""),
        CONTACT("Liên hệ", "Số điện thoại / email hỗ trợ khách."),
        DEPARTURE_TIME("Giờ khởi hành", "Định dạng 24h (HH:mm), ví dụ \"08:00\". Áp dụng cho mọi ngày khởi hành."),
        MEETING_POINT("Địa điểm tập trung", "Địa chỉ cụ thể, nên ghi có mặt trước bao nhiêu phút."),
        PICKUP_INFO("Giờ đón và điểm đón", "Không bắt buộc. Để trống nếu không đón tận nơi."),
        TRANSPORTATION("Phương tiện di chuyển", "Bắt buộc. Ví dụ: Xe du lịch 29 chỗ máy lạnh / Đi bộ tham quan.");

        final String label;
        final String note;

        Field(String label, String note) {
            this.label = label;
            this.note = note;
        }

        static Field byLabel(String label) {
            if (label == null) return null;
            String key = normalize(label);
            if (key.equals(normalize("Số chỗ tối đa mỗi slot"))) return MAX_GUESTS;
            for (Field f : values()) {
                if (normalize(f.label).equals(key)) return f;
            }
            return null;
        }
    }

    static final int GENERAL_FIRST_ROW = 1;

    // ── Sheet dạng bảng: dòng 1 = tiêu đề ─────────────────────────────────────

    static final String[] IMAGE_COLUMNS = {"Đường dẫn ảnh (https)", "Ảnh bìa (Có / để trống)"};
    static final String[] PRICE_COLUMNS = {"Loại khách", "Giá (VNĐ)", "Tính vào số chỗ (Có / Không)"};
    static final String[] ITINERARY_COLUMNS = {"Ngày", "Chặng", "Hoạt động chính", "Nội dung"};
    static final String[] STOP_COLUMNS = {"Mã điểm đến", "Tên điểm đến", "Mô tả ngắn", "Lưu ý cho khách",
            "Ảnh (https)", "Video giới thiệu (YouTube / MP4)", "Nội dung văn hóa (câu chuyện)"};
    /** 7 cột mở rộng không bắt buộc ở cuối sheet Điểm đến (file cũ 7, 10 hoặc 11 cột vẫn hợp lệ). */
    static final String[] STOP_EXTRA_COLUMNS = {"Điểm nhấn / Bạn có biết?", "Dòng thời gian lịch sử",
            "Thuật ngữ văn hóa", "Ảnh điểm đến (mỗi dòng 1 link https)",
            "Vĩ độ check-in", "Kinh độ check-in", "Bán kính check-in (mét)"};
    static final String[] QUIZ_COLUMNS = {"Mã điểm đến", "Câu hỏi", "Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D",
            "Đáp án đúng (A–D)"};
    /** 3 cột mở rộng không bắt buộc ở cuối sheet Quiz (file cũ 7 hoặc 8 cột vẫn hợp lệ). */
    static final String[] QUIZ_EXTRA_COLUMNS = {"Loại câu hỏi (Trắc nghiệm / Sắp xếp / Nối cột)",
            "Đáp án E (Sắp xếp / Nối cột)", "Giải thích"};
    static final String[] EXPERIENCE_COLUMNS = {"Mã điểm đến", "Tên hoạt động", "Vĩ độ", "Kinh độ",
            "Bán kính (mét)", "Thời gian trải nghiệm (phút)", "Câu hỏi sau trải nghiệm",
            "Đáp án đúng (nhiều đáp án cách nhau bằng ;)"};
    /** 3 cột mở rộng không bắt buộc ở cuối sheet Trải nghiệm (file cũ 8 hoặc 10 cột vẫn hợp lệ). */
    static final String[] EXPERIENCE_EXTRA_COLUMNS = {"Đáp án tiếng Anh (EN)", "Đáp án tiếng Nhật (JA)", "Giải thích"};
    static final String[] ARTIFACT_COLUMNS = {"Mã điểm đến", "Tên hiện vật", "Ảnh (https)", "Mô tả ngắn",
            "Video (YouTube / MP4)"};
    static final String[] ARTIFACT_COLUMNS_LEGACY = {"Mã điểm đến", "Tên cổ vật", "Ảnh (https)", "Mô tả ngắn",
            "Video (YouTube / MP4)"};
    static final String[] DATE_COLUMNS = {"Ngày khởi hành (dd/mm/yyyy)"};

    static GuestType guestTypeByLabel(String value) {
        if (value == null) return null;
        String key = normalize(value);
        for (GuestType t : GuestType.values()) {
            if (normalize(t.getLabel()).equals(key) || normalize(t.getDefaultLabel()).equals(key)
                    || t.name().equalsIgnoreCase(value.trim())) return t;
        }
        return null;
    }

    /** So khớp không phân biệt hoa thường, khoảng trắng thừa và dấu * đánh dấu bắt buộc. */
    static String normalize(String value) {
        return value.replace("*", "").trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }
}
