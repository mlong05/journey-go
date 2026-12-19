/**
 * Hằng số luồng tạo tour theo bước — khớp enum backend
 * (TourStatus, GuestType, TourFormat, VideoSource, TourReviewStep).
 */

export const WIZARD_STEPS = [
  { key: "BASIC_INFO", label: "Thông tin cơ bản", short: "Cơ bản" },
  { key: "PRICING", label: "Giá vé", short: "Giá vé" },
  { key: "STOPS", label: "Điểm đến", short: "Điểm đến" },
  { key: "ITINERARY", label: "Lịch trình", short: "Lịch trình" },
  { key: "SCHEDULE", label: "Lịch khởi hành", short: "Khởi hành" },
  { key: "REVIEW", label: "Xem lại và gửi duyệt", short: "Gửi duyệt" },
];

/** Trạng thái tour + nhãn + màu badge. */
export const TOUR_STATUS = {
  DRAFT: { label: "Bản nháp", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  PENDING_REVIEW: { label: "Chờ duyệt", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  CHANGES_REQUESTED: { label: "Cần chỉnh sửa", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  REJECTED: { label: "Bị từ chối", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  PUBLISHED: { label: "Đang bán", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

export const TOUR_STATUS_ORDER = ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "PUBLISHED", "REJECTED"];

/** Đối tác được sửa nội dung (bước 1, 3) ở các trạng thái này. */
export const CONTENT_EDITABLE = ["DRAFT", "CHANGES_REQUESTED"];
/** Đối tác được sửa giá / lịch (bước 2, 4) ở các trạng thái này (BR-05). */
export const PRICING_EDITABLE = ["DRAFT", "CHANGES_REQUESTED", "PUBLISHED"];

/** Mã loại khách + giá trị mặc định. Tên / độ tuổi do Admin cấu hình — hiển thị dùng useGuestTypes(). */
export const GUEST_TYPES = [
  { key: "ADULT", label: "Người lớn", age: "12 tuổi trở lên" },
  { key: "CHILD", label: "Trẻ em", age: "5 – 11 tuổi" },
  { key: "TODDLER", label: "Trẻ nhỏ", age: "2 – 4 tuổi" },
  { key: "INFANT", label: "Em bé", age: "Dưới 2 tuổi" },
];

export const VIDEO_SOURCES = [
  { key: "YOUTUBE", label: "Link YouTube" },
  { key: "MP4_LINK", label: "Link MP4" },
  { key: "UPLOAD", label: "Tải video lên" },
];

/** Giới hạn — khớp TourSubmissionValidator ở backend. */
export const LIMITS = {
  TITLE_MIN: 10,
  TITLE_MAX: 80,
  DESCRIPTION_MIN: 30,
  DAY_TRIP_MIN_MINUTES: 30,
  MAX_GUESTS_MAX: 500,
  HIGHLIGHTS_MIN: 3,
  HIGHLIGHTS_MAX: 5,
  /** Ảnh tour (ngoài ảnh bìa): từ 3 đến 8 ảnh. */
  IMAGES_MIN: 3,
  IMAGES_MAX: 8,
  QUIZ_MIN: 1,
  QUIZ_MAX: 10,
  QUIZ_DRAW_COUNT: 2,
  EXPERIENCES_MIN: 1,
  EXPERIENCES_MAX: 1,
  EXPERIENCE_QUESTIONS_MIN: 1,
  EXPERIENCE_QUESTIONS_MAX: 5,
  RADIUS_MIN: 10,
  RADIUS_MAX: 100,
  RADIUS_DEFAULT: 50,
  /** Bán kính check-in trạm (đối tác tự nhập) — khớp STOP_RADIUS_* ở backend. */
  STOP_RADIUS_MIN: 50,
  STOP_RADIUS_MAX: 500,
  STOP_RADIUS_DEFAULT: 300,
  /** Checkpoint hoạt động cách vị trí điểm đến: trên 1 km cảnh báo, trên 3 km backend chặn gửi duyệt. */
  CHECKPOINT_WARN_METERS: 1000,
  CHECKPOINT_MAX_METERS: 3000,
  IMAGE_MAX_BYTES: 10 * 1024 * 1024,
  VIDEO_MAX_BYTES: 100 * 1024 * 1024,
  /** Số ký tự tối đa của từng ô chữ (giao diện). Backend cho phép dài hơn để tour cũ vẫn lưu được. */
  TEXT: {
    TITLE: 80,
    DESCRIPTION: 1000,
    HIGHLIGHT: 150,
    NOTICE: 1000,          // Giá bao gồm / không bao gồm / bất khả kháng / hoàn tiền
    CONTACT: 300,
    CANCELLATION: 1000,
    DAY_TITLE: 100,
    DAY_ACTIVITY: 200,
    DAY_CONTENT: 1500,
    STOP_NAME: 100,
    STOP_SHORT: 500,
    STOP_NOTE: 500,
    CULTURE: 5000,
    ARTIFACT_NAME: 100,
    ARTIFACT_DESC: 500,
    QUESTION: 300,
    ANSWER: 200,
    REFERENCE_ANSWER: 500,
    EXPLANATION: 500,
    ACTIVITY_NAME: 150,
    DEPARTURE_TIME: 100,
    MEETING_POINT: 300,
    PICKUP_INFO: 500,
    TRANSPORTATION: 300,
  },
};

export const BANNED_TITLE_WORDS = ["rẻ nhất", "độc quyền", "tốt nhất", "số 1", "số một"];

/** 5 tiêu chí kiểm duyệt; cần đạt đủ 5/5 để duyệt. */
export const REVIEW_CRITERIA = [
  { key: "interactive", label: "Tính tương tác", hint: "Khách được thực hành, chạm, thử nghiệm — không chỉ đứng nhìn hay nghe thuyết minh." },
  { key: "localExpertise", label: "Tính bản địa", hint: "Người dẫn / người chia sẻ có chuyên môn hoặc là người địa phương am hiểu sâu sắc." },
  { key: "storytelling", label: "Tính câu chuyện", hint: "Lịch trình có chủ đề rõ ràng, không chung chung kiểu \"Khám phá Hội An\"." },
  { key: "culturalRatio", label: "Tỷ trọng văn hóa > 50%", hint: "Hoạt động văn hóa chiếm đa số, không lồng điểm mua sắm đại trà (trừ làng nghề)." },
  { key: "authenticMedia", label: "Hình ảnh / video trực quan", hint: "Tập trung vào con người, hoạt động trải nghiệm; không dùng ảnh mạng, phong cảnh chung chung." },
];
export const CRITERIA_MIN_TO_APPROVE = 5;

/** Lý do từ chối dạng mã — khớp TourRejectionReason. */
export const REJECTION_REASONS = [
  { code: "INACCURATE_INFORMATION", label: "Thông tin tour chưa chính xác" },
  { code: "INCOMPLETE_INFORMATION", label: "Thông tin tour chưa đầy đủ" },
  { code: "INAPPROPRIATE_TOUR", label: "Tour không phù hợp với nền tảng" },
  { code: "INVALID_PRICE_OR_DATES", label: "Giá hoặc ngày khởi hành không hợp lệ" },
  { code: "INVALID_ITINERARY", label: "Lịch trình hoặc điểm đến chưa hợp lệ" },
  { code: "DUPLICATE_TOUR", label: "Tour bị trùng lặp" },
  { code: "OTHER", label: "Lý do khác" },
];

export const STEP_LABEL = {
  BASIC_INFO: "Bước 1 – Thông tin cơ bản",
  PRICING: "Bước 2 – Giá vé",
  STOPS: "Bước 3 – Điểm đến",
  ITINERARY: "Bước 4 – Lịch trình",
  SCHEDULE: "Bước 5 – Lịch khởi hành",
  REVIEW: "Bước 6 – Xem lại",
  ACCOUNT: "Tài khoản đối tác",
};

/** Nhãn tiếng Việt cho mã trường trong ghi chú kiểm duyệt (khớp anchor của TourContentView). */
export const REVIEW_FIELD_LABEL = {
  title: "Tên, hình thức, khu vực, chủ đề",
  description: "Mô tả & điểm nổi bật",
  notices: "Những thông tin cần lưu ý",
  images: "Hình ảnh",
  prices: "Bảng giá & số chỗ",
  cancellationPolicy: "Chính sách hủy",
  info: "Thông tin & vị trí",
  culturalContent: "Câu chuyện văn hóa",
  itinerary: "Lịch trình",
  departureInfo: "Thông tin khởi hành",
  departureDates: "Ngày khởi hành",
};

export function formatReviewField(field) {
  if (!field) return "";
  if (REVIEW_FIELD_LABEL[field]) return REVIEW_FIELD_LABEL[field];
  const quizMatch = /^quiz\[(\d+)\]$/.exec(field);
  if (quizMatch) return `Câu đố ${Number(quizMatch[1]) + 1}`;
  const expMatch = /^experiences\[(\d+)\]$/.exec(field);
  if (expMatch) return `Trải nghiệm ${Number(expMatch[1]) + 1}`;
  return field;
}

/** Bước 1 — "Những thông tin cần lưu ý" (không bắt buộc), hiển thị dạng mục xổ xuống cho khách. */
export const NOTICE_SECTIONS = [
  { key: "priceIncludes", label: "Giá tour bao gồm", max: 1000 },
  { key: "priceExcludes", label: "Giá tour không bao gồm", max: 1000 },
  { key: "forceMajeure", label: "Trường hợp bất khả kháng", max: 1000 },
  { key: "refundPolicy", label: "Chính sách hỗ trợ hoàn tiền", max: 1000 },
  { key: "contactInfo", label: "Liên hệ", max: 300 },
];

/** Khoảng cách (mét) giữa hai toạ độ — công thức haversine, cùng cách tính với GeoUtils ở backend. */
export function distanceMeters(lat1, lng1, lat2, lng2) {
  const values = [lat1, lng1, lat2, lng2].map(Number);
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined || v === "") || values.some((v) => !Number.isFinite(v))) {
    return null;
  }
  const [aLat, aLng, bLat, bLng] = values;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/**
 * Mức độ xa của checkpoint so với vị trí điểm đến:
 * null = chưa đủ toạ độ để so · "ok" ≤ 1 km · "warn" 1–3 km · "block" > 3 km (backend chặn gửi duyệt).
 */
export function checkpointDistanceLevel(stop, experience) {
  const d = distanceMeters(stop?.latitude, stop?.longitude, experience?.checkpointLatitude, experience?.checkpointLongitude);
  if (d === null) return null;
  const level = d > LIMITS.CHECKPOINT_MAX_METERS ? "block" : d > LIMITS.CHECKPOINT_WARN_METERS ? "warn" : "ok";
  return { meters: d, level };
}

/** "350 m" / "2,4 km". */
export function formatDistance(meters) {
  if (meters == null) return "";
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}
