/**
 * Hằng số & metadata cho Trợ lý AI Đối tác (BYOK — chạy phía client bằng Gemini API).
 */

export const AI_CONFIG_STORAGE_PREFIX = "jg_provider_ai_config_v1_";
export const AI_TOUR_IDS_STORAGE_PREFIX = "jg_provider_ai_tour_ids_v1_";
export const AI_DB_NAME = "jg_provider_ai_workspace_v1";
export const AI_DB_STORE = "workspaces";
export const AI_DB_VERSION = 1;

export const INTERNAL_MAX_BATCH_SAFETY = 20;
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/** Khớp chính xác 5 giá trị dropdown ACC_OPTIONS trong BasicInfoStep.jsx. */
export const ACCOMMODATION_OPTIONS = [
  "Khách sạn 3 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Khách sạn 4 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Khách sạn 5 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Homestay địa phương (phòng theo đoàn / 2–4 khách/phòng)",
  "Resort nghỉ dưỡng (2 khách/phòng)",
];

export const GEMINI_MODEL_OPTIONS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash Lite (Mặc định hệ thống)",
    description: "Nhanh, đồng bộ với cấu hình AI của JourneyGo và hỗ trợ tốt Free tier.",
  },
  {
    id: "gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    description: "Nhanh, hỗ trợ tốt JSON có cấu trúc.",
  },
  {
    id: "gemini-2.5-pro",
    label: "Gemini 2.5 Pro",
    description: "Nội dung văn hóa & kịch bản sâu hơn.",
  },
  {
    id: "__custom__",
    label: "Tự nhập tên model khác…",
    description: "Nhập chính xác mã model từ Google AI Studio hoặc bấm Tải danh sách model.",
  },
];

/** Các nút gợi ý nhanh trong thẻ chào của Chatbot Đối tác. */
export const PROVIDER_AI_QUICK_ACTIONS = [
  {
    id: "create-tour",
    label: "Tạo tour bằng AI",
    description: "Ra lệnh tạo nhiều bản nháp tour theo văn phong của bạn",
    action: "open_create_tour",
    accent: "emerald",
  },
  {
    id: "tours",
    label: "Quản lý Tour Du Lịch",
    description: "Xem danh sách bản nháp, chờ duyệt và tour đang bán",
    href: "/provider/tours",
    accent: "teal",
  },
  {
    id: "support",
    label: "Hỗ trợ khách hàng",
    description: "Phản hồi tin nhắn và yêu cầu hỗ trợ từ du khách",
    href: "/provider/support",
    accent: "sky",
  },
  {
    id: "finance",
    label: "Tài chính & Doanh thu",
    description: "Theo dõi ví đối tác, doanh thu và kỳ đối soát",
    href: "/provider/finance",
    accent: "amber",
  },
  {
    id: "requests",
    label: "Yêu cầu tour theo nhu cầu",
    description: "Nhận yêu cầu thiết kế tour riêng từ du khách",
    href: "/provider/requests",
    accent: "indigo",
  },
  {
    id: "ai-settings",
    label: "Cấu hình API Key AI",
    description: "Nhập hoặc kiểm tra Gemini API Key trên trình duyệt",
    href: "/provider/ai-settings",
    accent: "slate",
  },
];

/**
 * Danh sách các trường cho phép đối tác chọn nhanh để hỏi AI tối ưu & bấm "Áp dụng ngay"
 * khi đang review tour trong TourWizard.
 */
export const REVIEW_FIELD_OPTIONS = [
  { key: "title", step: "BASIC_INFO", label: "Tên tour", hint: "10–80 ký tự, không viết hoa toàn bộ, không từ cấm" },
  { key: "description", step: "BASIC_INFO", label: "Mô tả tour", hint: "Tối thiểu 30 ký tự, hấp dẫn & giàu câu chuyện" },
  { key: "highlights", step: "BASIC_INFO", label: "Điểm nổi bật (3–5 ý)", hint: "Danh sách 3–5 điểm nhấn khác biệt" },
  { key: "priceIncludes", step: "BASIC_INFO", label: "Giá tour bao gồm", hint: "Liệt kê rõ dịch vụ đã bao gồm" },
  { key: "priceExcludes", step: "BASIC_INFO", label: "Giá tour không bao gồm", hint: "Chi phí cá nhân, phụ thu…" },
  { key: "cancellationPolicy", step: "PRICING", label: "Chính sách hủy", hint: "Mốc hoàn tiền rõ ràng, minh bạch" },
  { key: "prices", step: "PRICING", label: "Giá vé theo loại khách", hint: "4 mức giá: Người lớn, Trẻ em, Trẻ nhỏ, Em bé (VNĐ)" },
  { key: "stop.shortDescription", step: "STOPS", label: "Mô tả ngắn điểm đến", needsStop: true, hint: "Tóm tắt sức hút của điểm dừng" },
  { key: "stop.culturalContent", step: "STOPS", label: "Câu chuyện văn hóa điểm đến", needsStop: true, hint: "Nội dung sâu mở sau khi check-in" },
  { key: "stop.funFact", step: "STOPS", label: "Điểm nhấn / Bạn có biết?", needsStop: true, hint: "Chi tiết thú vị ngắn gọn tại điểm dừng" },
  { key: "itinerary.day", step: "ITINERARY", label: "Nội dung lịch trình ngày", needsDay: true, hint: "Mốc giờ & hoạt động từng ngày" },
  { key: "meetingPoint", step: "SCHEDULE", label: "Địa điểm tập trung", hint: "Địa chỉ rõ ràng, dễ tìm" },
  { key: "transportation", step: "SCHEDULE", label: "Phương tiện di chuyển", hint: "Loại phương tiện & lưu ý di chuyển" },
];
