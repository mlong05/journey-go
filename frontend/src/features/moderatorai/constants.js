/**
 * Hằng số & bộ quy tắc kiểm duyệt mặc định cho Trợ lý AI Moderator (BYOK — Google Gemini API).
 */

export const MOD_AI_CONFIG_STORAGE_PREFIX = "jg_moderator_ai_config_v1_";
export const MOD_AI_RUBRIC_STORAGE_PREFIX = "jg_moderator_ai_rubric_v1_";
export const MOD_AI_PRECHECK_CACHE_PREFIX = "jg_moderator_ai_precheck_v1_";
export const MOD_AI_CHAT_STORAGE_PREFIX = "jg_moderator_ai_chat_v1_";

export const DEFAULT_MOD_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const MIN_RUBRIC_CHARS = 80;
export const MAX_RUBRIC_CHARS = 18000;
export const MAX_RUBRIC_FILE_BYTES = 200 * 1024; // 200 KB

export const MOD_GEMINI_MODEL_OPTIONS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash Lite (Mặc định hệ thống)",
    description: "Nhanh, phản hồi JSON ổn định và phù hợp Free tier.",
  },
  {
    id: "gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    description: "Cân bằng tốc độ và độ sâu phân tích nội dung.",
  },
  {
    id: "gemini-2.5-pro",
    label: "Gemini 2.5 Pro",
    description: "Phân tích kỹ mâu thuẫn lịch trình, kiến thức lịch sử & tiêu chuẩn văn hóa.",
  },
  {
    id: "__custom__",
    label: "Tự nhập tên model khác…",
    description: "Nhập chính xác mã model từ Google AI Studio hoặc bấm Tải model khả dụng.",
  },
];

/**
 * Bộ quy tắc kiểm duyệt mặc định của JourneyGo (Markdown).
 * Moderator có thể chỉnh sửa trực tiếp hoặc tải file .md / .txt riêng lên để thay thế.
 */
export const DEFAULT_MODERATION_RUBRIC = `# BỘ TIÊU CHUẨN KIỂM DUYỆT TOUR CHUYÊN SÂU — JOURNEYGO

> Tài liệu này là căn cứ chuẩn để đánh giá sơ bộ hồ sơ tour do Đối tác gửi duyệt. Mọi nhận xét và ghi chú phải bám sát dữ liệu thực tế trong hồ sơ, khách quan và có dẫn chứng cụ thể.

---

## I. 5 TIÊU CHÍ THẨM ĐỊNH BẮT BUỘC (Đạt đủ 5/5 mới đủ điều kiện Phê duyệt)

### 1. Tính tương tác (\`interactive\`)
- **Đạt (PASS)**: Khách được trực tiếp thực hành, chạm, thử nghiệm, trò chuyện cùng nghệ nhân/người bản địa hoặc hoàn thành thử thách thực tế tại điểm dừng; mỗi điểm dừng có câu đố trắc nghiệm hợp lý và trải nghiệm thực tế khả thi.
- **Cần xem kỹ (WARN)**: Có hoạt động tương tác nhưng mô tả còn chung chung (chưa rõ khách làm gì, trong bao lâu) hoặc câu hỏi trải nghiệm/câu đố còn quá đơn giản.
- **Chưa đạt (FAIL)**: Tour thuần tham quan chụp ảnh, chỉ ngồi xe/đứng nghe thuyết minh thụ động; thiếu trải nghiệm thực hành hoặc trải nghiệm mang tính đối phó/không khả thi.

### 2. Tính bản địa (\`localExpertise\`)
- **Đạt (PASS)**: Gắn chặt với nghệ nhân, người địa phương, làng nghề, di sản, ẩm thực hoặc phong tục bản địa thực thụ; thông tin lịch sử, địa lý, niên đại, tên di tích chính xác.
- **Cần xem kỹ (WARN)**: Có nhắc tới yếu tố địa phương nhưng chưa làm rõ vai trò người dẫn chuyện/nghệ nhân hoặc câu chuyện văn hóa còn sơ lược.
- **Chưa đạt (FAIL)**: Sai lệch kiến thức lịch sử/địa lý/văn hóa Việt Nam, bịa đặt sự kiện/địa danh, hoặc nội dung đại trà không mang bản sắc vùng miền.

### 3. Tính câu chuyện (\`storytelling\`)
- **Đạt (PASS)**: Tên tour, mô tả, điểm nổi bật và chuỗi điểm dừng kết nối thành một mạch chủ đề sắc nét, giàu cảm xúc bản địa. Tên tour 10–80 ký tự, tiếng Việt có dấu đầy đủ, không viết hoa toàn bộ, không chứa từ quảng cáo cấm ("rẻ nhất", "độc quyền", "tốt nhất", "số 1", "số một").
- **Cần xem kỹ (WARN)**: Nội dung đúng nhưng rời rạc giữa các điểm dừng, chưa có sợi dây kết nối chủ đề hoặc mô tả còn mang văn phong liệt kê khô khan.
- **Chưa đạt (FAIL)**: Tên tour chung chung ("Khám phá X", "Tour đi Y giá rẻ"), thiếu dấu tiếng Việt, chứa từ cấm/giật tít, hoặc mô tả quá ngắn/sáo rỗng.

### 4. Tỷ trọng văn hóa > 50% (\`culturalRatio\`)
- **Đạt (PASS)**: Hơn 50% thời lượng và số điểm dừng tập trung vào di sản, lịch sử, kiến trúc, làng nghề, nghệ thuật hoặc ẩm thực truyền thống.
- **Cần xem kỹ (WARN)**: Có xen kẽ hoạt động giải trí/nghỉ dưỡng khiến tỷ trọng văn hóa ở mức sát 50%, cần làm rõ chiều sâu văn hóa tại từng chặng.
- **Chưa đạt (FAIL)**: Nghiêng về nghỉ dưỡng thuần túy, check-in quán xá đại trà, hoặc lồng ghép điểm mua sắm thương mại không gắn với làng nghề truyền thống.

### 5. Hình ảnh / video trực quan (\`authenticMedia\`)
- **Đạt (PASS)**: Đủ ảnh bìa và bộ ảnh bổ sung, ảnh điểm dừng/hiện vật rõ ràng, khớp đúng địa danh & hoạt động trải nghiệm thực tế của tour, không trùng lặp bất thường.
- **Cần xem kỹ (WARN)**: Ảnh đúng địa phương nhưng còn thiên về phong cảnh chung, ít hình ảnh con người/hoạt động trải nghiệm hoặc có URL ảnh stock/ảnh mạng cần kiểm duyệt viên soi kỹ trực quan.
- **Chưa đạt (FAIL)**: Thiếu ảnh bắt buộc, ảnh không liên quan đến địa danh/chủ đề tour, ảnh bị lỗi đường dẫn hoặc lặp lại cùng một ảnh ở nhiều mục.

---

## II. RÀ SOÁT LOGIC, TÍNH ĐẦY ĐỦ & ĐỐI CHIẾU CHÉO 5 BƯỚC

### Bước 1 — Thông tin cơ bản & Lưu ý (\`BASIC_INFO\`)
- **Khớp danh mục**: \`region\` (Khu vực) và \`theme\` (Chủ đề) phải khớp đúng vị trí địa lý và nội dung tour (cảnh báo ngay nếu địa danh ở miền Trung nhưng chọn nhầm Miền Bắc/Nam).
- **Thời lượng & Lưu trú**: Hình thức (\`DAY_TRIP\` / \`MULTI_DAY\`), số phút hoặc số ngày/đêm phải khớp với mô tả và lịch trình. Tour nhiều ngày có bao gồm lưu trú bắt buộc ghi rõ loại hình lưu trú hợp lệ.
- **Điểm nổi bật & Lưu ý**: Có 3–5 điểm nổi bật sắc nét, không trùng lặp ý. Các mục \`priceIncludes\`, \`priceExcludes\`, \`forceMajeure\`, \`refundPolicy\`, \`contactInfo\` phải nhất quán, không mâu thuẫn nhau (VD: mục bao gồm ghi có ăn trưa nhưng mục không bao gồm lại ghi khách tự túc ăn trưa).

### Bước 2 — Giá vé & Chính sách hủy (\`PRICING\`)
- **Cấu trúc giá**: Đơn vị VNĐ hợp lý, tuân thủ trật tự tự nhiên giữa các nhóm khách (\`Người lớn >= Trẻ em >= Trẻ nhỏ >= Em bé >= 0\`). Cảnh báo nếu giá người lớn bất thường (quá thấp như 0đ/vài nghìn đồng hoặc cao bất hợp lý so với dịch vụ).
- **Quy mô đoàn**: \`maxGuestsPerSlot\` phù hợp với tính chất trải nghiệm di sản/làng nghề (tránh nhận đoàn quá đông làm giảm tính tương tác).
- **Chính sách hủy**: Minh bạch mốc thời gian hủy (trước 24h/48h/72h...), tỷ lệ hoàn tiền và trường hợp thời tiết bất khả kháng; khớp với mục "Chính sách hoàn tiền" ở Bước 1.

### Bước 3 — Điểm đến, Hiện vật, Câu đố, Trải nghiệm & GPS (\`STOPS\`)
- **Mật độ điểm dừng**: Số lượng điểm dừng phù hợp thời lượng (VD: tour trong ngày không nên nhồi nhét quá nhiều điểm cách xa nhau gây phi thực tế).
- **Tọa độ GPS & Bán kính**: Tọa độ nằm đúng khu vực thực tế của địa danh tại Việt Nam (không dùng tọa độ mặc định \`0,0\` hoặc lệch tỉnh). Khoảng cách checkpoint trải nghiệm tới điểm dừng: chuẩn \`<= 1 km\`, cảnh báo \`1–3 km\`, lỗi nặng \`> 3 km\`.
- **Câu chuyện văn hóa & Hiện vật**: Mỗi điểm dừng có câu chuyện đủ chiều sâu, không viết sơ sài 1–2 câu. Hiện vật có tên và mô tả gắn đúng với di tích/làng nghề tại điểm đó.
- **Câu đố (\`quiz\`)**: Đủ 4 đáp án hợp lý, đúng 1 đáp án chính xác, không sai kiến thức lịch sử, có lời giải thích rõ ràng.
- **Trải nghiệm (\`experiences\`)**: Tên hoạt động, thời lượng (\`durationSeconds\`) hợp lý; câu hỏi xác nhận rõ ràng, đáp án mẫu ngắn gọn, dễ đối chiếu khi du khách nhập.

### Bước 4 — Lịch trình chi tiết (\`ITINERARY\`)
- **Khớp số ngày**: Số ngày lịch trình bắt buộc bằng chính xác \`durationDays\` (tour trong ngày = 1 ngày; tour 2 ngày 1 đêm = 2 ngày).
- **Khớp điểm đến**: Mọi điểm dừng khai báo ở Bước 3 đều phải xuất hiện hợp lý trong lịch trình Bước 4 (không bị lệch tuyến hoặc bỏ sót điểm dừng).
- **Tính khả thi thời gian**: Các mốc giờ liên tục, hợp lý (không chồng chéo, có thời gian di chuyển, nghỉ trưa/ăn uống thực tế).

### Bước 5 — Lịch khởi hành & Vận chuyển (\`SCHEDULE\`)
- **Giờ & Điểm tập trung**: \`departureTime\` khớp với mốc giờ đầu tiên Ngày 1 trong lịch trình. \`meetingPoint\` có địa chỉ cụ thể, dễ tìm (gắn cờ ngay nếu ghi chung chung kiểu "trung tâm thành phố" hoặc còn chữ giữ chỗ như "đối tác cập nhật...").
- **Phương tiện & Ngày mở bán**: Phương tiện phù hợp địa hình và nhóm khách; các ngày khởi hành phải nằm trong tương lai hợp lệ.

---

## III. AN TOÀN, PHÁP LÝ, CHÍNH TẢ & NỘI DUNG GIỮ CHỖ
- **Tuyệt đối không duyệt** nếu phát hiện: nội dung xuyên tạc lịch sử/chủ quyền, ngôn từ phản cảm/phân biệt vùng miền, hoạt động mạo hiểm không có phương án đảm bảo an toàn, hoặc dấu hiệu lôi kéo giao dịch ngoài nền tảng.
- **Phát hiện nội dung giữ chỗ / sơ sài**: Gắn cờ ngay nếu còn chữ placeholder ("Lorem ipsum", "đang cập nhật", "tự điền", "TBD", "test"), viết tiếng Việt không dấu, lỗi chính tả nặng hoặc lặp đoạn copy-paste bất thường.

---

## IV. PHÂN LOẠI MỨC ĐỘ LỖI & TIÊU CHUẨN ĐỀ XUẤT QUYẾT ĐỊNH
- **Mức \`HIGH\` (Nghiêm trọng — bắt buộc sửa)**: Sai kiến thức lịch sử/địa lý, mâu thuẫn ngày/giá/khu vực, checkpoint > 3km, thiếu hoàn toàn tính tương tác, chứa từ cấm/placeholder, lịch trình thiếu ngày.
- **Mức \`MEDIUM\` (Cần sửa)**: Mô tả/câu chuyện còn mỏng, điểm tập trung chung chung, chính sách hủy thiếu mốc hoàn tiền, câu đố chưa có giải thích, tỷ trọng văn hóa chưa nổi bật.
- **Mức \`LOW\` (Lưu ý cải thiện)**: Gợi ý trau chuốt câu chữ, bổ sung lưu ý trang phục/thời tiết cho khách.

**Quy tắc đề xuất quyết định**:
- **\`APPROVE\`**: Đạt 5/5 tiêu chí và không có lỗi \`HIGH\` hoặc \`MEDIUM\` nào.
- **\`REQUEST_CHANGES\`**: Có lỗi \`HIGH\`/\`MEDIUM\` nhưng đối tác có thể chỉnh sửa được.
- **\`REJECT\`**: Chỉ đề xuất khi vi phạm nghiêm trọng không phù hợp nền tảng (\`INAPPROPRIATE_TOUR\`), sai sự thật nặng (\`INACCURATE_INFORMATION\`), hồ sơ rác/quá sơ sài (\`INCOMPLETE_INFORMATION\`), giá/ngày sai nghiêm trọng (\`INVALID_PRICE_OR_DATES\`), lịch trình phi thực tế (\`INVALID_ITINERARY\`) hoặc trùng lặp rõ rệt (\`DUPLICATE_TOUR\`).

---

## V. CHUẨN VIẾT GHI CHÚ PHẢN HỒI GỬI ĐỐI TÁC
- Viết bằng **tiếng Việt có dấu đầy đủ**, lịch sự, khách quan, mang tính đồng hành, tối đa **480 ký tự/ghi chú**.
- Mỗi ghi chú tuân theo công thức: **[Chỉ rõ điểm chưa đạt tại mục nào] + [Gợi ý cụ thể cách chỉnh sửa]** để đối tác khắc phục trọn vẹn chỉ trong 1 lần cập nhật.
`;

/** Tập các khóa `field` hợp lệ theo từng `step` — khớp chính xác anchorId trong TourContentView / FlaggableBlock. */
export const VALID_FIELDS_BY_STEP = {
  BASIC_INFO: ["title", "description", "notices", "images"],
  PRICING: ["prices", "cancellationPolicy"],
  STOPS: ["info", "culturalContent"], // cộng thêm quiz[i] và experiences[i]
  ITINERARY: ["itinerary"],
  SCHEDULE: ["departureInfo", "departureDates"],
};

export const VALID_STEPS = ["BASIC_INFO", "PRICING", "STOPS", "ITINERARY", "SCHEDULE"];
