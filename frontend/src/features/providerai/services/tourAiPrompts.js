import { BANNED_TITLE_WORDS, LIMITS } from "@/features/tourwizard/constants";
import { ACCOMMODATION_OPTIONS, INTERNAL_MAX_BATCH_SAFETY } from "../constants";

/** JSON Schema cho Pha 1b: chốt danh sách kế hoạch N tour để tạo tuần tự. */
export const TOUR_PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: {
      type: "STRING",
      description: "Tóm tắt ngắn kế hoạch tạo các tour cho đối tác (tiếng Việt).",
    },
    tours: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "Tên tour 10–80 ký tự, BẮT BUỘC tiếng Việt CÓ DẤU đầy đủ (tuyệt đối không viết không dấu), không viết hoa toàn bộ, không dùng từ cấm." },
          tourFormat: { type: "STRING", enum: ["DAY_TRIP", "MULTI_DAY"] },
          durationMinutes: { type: "INTEGER", description: "Chỉ dùng khi DAY_TRIP (30–1439 phút)." },
          durationDays: { type: "INTEGER", description: "Số ngày (DAY_TRIP = 1, MULTI_DAY >= 2)." },
          durationNights: { type: "INTEGER", description: "Số đêm (MULTI_DAY = durationDays - 1 hoặc durationDays)." },
          regionId: { type: "INTEGER", description: "ID khu vực khớp chính xác danh sách regions của hệ thống." },
          themeId: { type: "INTEGER", description: "ID chủ đề khớp chính xác danh sách themes của hệ thống." },
          targetAngle: { type: "STRING", description: "Góc tiếp cận câu chuyện bản địa & trải nghiệm tương tác của tour." },
          plannedStops: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "2–3 tên điểm đến văn hóa thực tế sẽ có trong tour.",
          },
        },
        required: ["title", "tourFormat", "durationDays", "regionId", "themeId", "targetAngle", "plannedStops"],
      },
    },
  },
  required: ["summary", "tours"],
};

/** JSON Schema cho Pha 2: sinh đầy đủ 1 tour khớp TourWizardRequests ở backend. */
export const SINGLE_TOUR_SCHEMA = {
  type: "OBJECT",
  properties: {
    basicInfo: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Tên tour 10–80 ký tự, BẮT BUỘC viết bằng tiếng Việt CÓ DẤU đầy đủ (ví dụ: 'Bạch Đằng Giang – Ký ức nghìn năm sóng cuộn'), tuyệt đối không viết tiếng Việt không dấu." },
        tourFormat: { type: "STRING", enum: ["DAY_TRIP", "MULTI_DAY"] },
        durationMinutes: { type: "INTEGER" },
        durationDays: { type: "INTEGER" },
        durationNights: { type: "INTEGER" },
        accommodationIncluded: { type: "BOOLEAN" },
        accommodation: {
          type: "STRING",
          enum: ACCOMMODATION_OPTIONS,
          description: "Khi tour nhiều ngày có lưu trú, chọn ĐÚNG 1 trong 5 giá trị của hệ thống.",
        },
        regionId: { type: "INTEGER" },
        themeId: { type: "INTEGER" },
        description: { type: "STRING" },
        highlights: { type: "ARRAY", items: { type: "STRING" } },
        imageKeywords: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "2–4 tên ĐỊA DANH CỤ THỂ (ưu tiên tên địa danh nổi tiếng bằng tiếng Việt hoặc tiếng Anh, vd: 'Bán đảo Sơn Trà', 'Chùa Linh Ứng Đà Nẵng', 'Phố cổ Hội An') để hệ thống tự tìm ảnh thật đúng nơi.",
        },
        priceIncludes: { type: "STRING" },
        priceExcludes: { type: "STRING" },
        forceMajeure: { type: "STRING" },
        refundPolicy: { type: "STRING" },
        contactInfo: { type: "STRING" },
      },
      required: ["title", "tourFormat", "regionId", "themeId", "description", "highlights"],
    },
    pricing: {
      type: "OBJECT",
      properties: {
        adultPrice: { type: "INTEGER" },
        childPrice: { type: "INTEGER" },
        toddlerPrice: { type: "INTEGER" },
        infantPrice: { type: "INTEGER" },
        maxGuestsPerSlot: { type: "INTEGER" },
        cancellationPolicy: { type: "STRING" },
      },
      required: ["adultPrice", "childPrice", "toddlerPrice", "infantPrice", "maxGuestsPerSlot", "cancellationPolicy"],
    },
    stops: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          shortDescription: { type: "STRING" },
          guestNote: { type: "STRING" },
          imageKeyword: {
            type: "STRING",
            description: "Tên địa danh thực tế ngắn gọn của điểm dừng (vd: 'Linh Ung Pagoda Son Tra', 'Non Nuoc Marble Mountains', 'Hoi An Ancient Town') để tìm ảnh thật đúng địa điểm.",
          },
          culturalContent: { type: "STRING" },
          funFact: { type: "STRING" },
          latitude: { type: "NUMBER" },
          longitude: { type: "NUMBER" },
          checkInRadiusMeters: { type: "INTEGER" },
          timeline: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                period: { type: "STRING" },
                event: { type: "STRING" },
              },
              required: ["period", "event"],
            },
          },
          glossary: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                term: { type: "STRING" },
                meaning: { type: "STRING" },
              },
              required: ["term", "meaning"],
            },
          },
          artifacts: {
            type: "ARRAY",
            description: "1–2 hiện vật lịch sử / văn hóa tiêu biểu gắn với điểm đến này.",
            items: {
              type: "OBJECT",
              properties: {
                name: { type: "STRING", description: "Tên hiện vật (tối đa 100 ký tự)." },
                shortDescription: { type: "STRING", description: "Mô tả nguồn gốc, ý nghĩa văn hóa của hiện vật (tối đa 500 ký tự)." },
                imageKeyword: { type: "STRING", description: "Từ khóa tiếng Anh ngắn để tìm ảnh hiện vật (vd: 'Vietnamese antique ceramic vase', 'Hue royal bronze cauldron')." },
              },
              required: ["name", "shortDescription", "imageKeyword"],
            },
          },
          quiz: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                content: { type: "STRING" },
                explanation: { type: "STRING" },
                answers: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      content: { type: "STRING" },
                      correct: { type: "BOOLEAN" },
                    },
                    required: ["content", "correct"],
                  },
                },
              },
              required: ["content", "answers"],
            },
          },
          experiences: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                activityName: { type: "STRING" },
                checkpointLatitude: { type: "NUMBER" },
                checkpointLongitude: { type: "NUMBER" },
                radiusMeters: { type: "INTEGER" },
                durationSeconds: { type: "INTEGER" },
                questionContent: { type: "STRING" },
                referenceAnswer: { type: "STRING" },
                referenceAnswerEn: { type: "STRING" },
                referenceAnswerJa: { type: "STRING" },
                explanation: { type: "STRING" },
              },
              required: ["activityName", "durationSeconds", "questionContent", "referenceAnswer"],
            },
          },
        },
        required: ["name", "shortDescription", "culturalContent", "artifacts", "quiz", "experiences"],
      },
    },
    itinerary: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "Tên tour 10–80 ký tự, BẮT BUỘC viết bằng tiếng Việt CÓ DẤU đầy đủ (ví dụ: 'Bạch Đằng Giang – Ký ức nghìn năm sóng cuộn'), tuyệt đối không viết tiếng Việt không dấu." },
          mainActivity: { type: "STRING" },
          content: { type: "STRING" },
        },
        required: ["title", "mainActivity", "content"],
      },
    },
    schedule: {
      type: "OBJECT",
      properties: {
        departureTime: { type: "STRING" },
        meetingPoint: { type: "STRING" },
        pickupInfo: { type: "STRING" },
        transportation: { type: "STRING" },
        suggestedDayOffsets: {
          type: "ARRAY",
          items: { type: "INTEGER" },
          description: "Số ngày kể từ hôm nay để mở bán (vd: [7, 10, 14, 21]).",
        },
      },
      required: ["departureTime", "meetingPoint", "transportation"],
    },
  },
  required: ["basicInfo", "pricing", "stops", "itinerary", "schedule"],
};

/** JSON Schema cho câu trả lời tư vấn & gợi ý sửa 1 trường trong lúc review. */
export const FIELD_REWRITE_SCHEMA = {
  type: "OBJECT",
  properties: {
    advice: {
      type: "STRING",
      description: "Giải thích ngắn vì sao chỉnh sửa như vậy sẽ hay hơn, đạt chuẩn kiểm duyệt JourneyGo hơn.",
    },
    suggestedValue: {
      type: "STRING",
      description: "Nội dung mới hoàn chỉnh để đối tác bấm Áp dụng ngay (nếu là highlights thì mỗi dòng 1 ý).",
    },
    suggestedList: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Chỉ điền khi trường đang sửa là highlights (3–5 ý).",
    },
    suggestedPrices: {
      type: "OBJECT",
      description: "Chỉ điền khi trường đang sửa là bảng giá theo loại khách. Đơn vị VNĐ, số nguyên.",
      properties: {
        adultPrice: { type: "INTEGER" },
        childPrice: { type: "INTEGER" },
        toddlerPrice: { type: "INTEGER" },
        infantPrice: { type: "INTEGER" },
      },
    },
  },
  required: ["advice", "suggestedValue"],
};

function truncateText(text, max) {
  const s = String(text || "").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

/** Rút gọn văn phong từ 2–3 tour sẵn có của đối tác để nhét vào prompt mà không tốn token. */
export function buildStyleReferenceSummary(sampleTours = []) {
  if (!Array.isArray(sampleTours) || sampleTours.length === 0) {
    return "Đối tác chưa có tour mẫu nào trước đó. Hãy viết theo giọng văn du lịch di sản Việt Nam ấm áp, giàu tính bản địa, kể chuyện cuốn hút, không quảng cáo sáo rỗng.";
  }

  return sampleTours
    .slice(0, 3)
    .map((tour, idx) => {
      const firstStop = tour.stops?.[0];
      const firstDay = tour.itinerary?.[0];
      const parts = [
        `Tour mẫu ${idx + 1}: "${tour.title || "Chưa đặt tên"}" (${tour.tourFormat || "DAY_TRIP"}, khu vực: ${tour.region?.name || "?"}, chủ đề: ${tour.theme?.name || "?"})`,
        tour.description ? `- Mô tả: ${truncateText(tour.description, 320)}` : null,
        tour.highlights?.length ? `- Điểm nổi bật: ${tour.highlights.slice(0, 4).join(" | ")}` : null,
        firstStop?.culturalContent
          ? `- Cách kể chuyện văn hóa (${firstStop.name}): ${truncateText(firstStop.culturalContent, 380)}`
          : null,
        firstDay?.content
          ? `- Cách viết lịch trình (${firstDay.title || "Ngày 1"}): ${truncateText(firstDay.content, 260)}`
          : null,
      ].filter(Boolean);
      return parts.join("\n");
    })
    .join("\n\n");
}

function formatCatalogList(items, label) {
  if (!Array.isArray(items) || items.length === 0) return `${label}: (chưa có dữ liệu)`;
  return `${label}:\n${items.map((x) => `- id=${x.id}: ${x.name}`).join("\n")}`;
}

/** System prompt dùng chung cho AI thiết kế tour JourneyGo. */
export function buildTourDesignerSystemPrompt({ styleSummary, regions, themes }) {
  return [
    "Bạn là Trợ lý Thiết kế Tour Du lịch Di sản & Trải nghiệm dành riêng cho Đối tác trên nền tảng JourneyGo (Việt Nam).",
    "Mục tiêu: Giúp đối tác tạo ra các bản nháp tour giàu tính bản địa, có câu chuyện, có hoạt động tương tác thực tế và vượt qua 5 tiêu chí kiểm duyệt của JourneyGo:",
    "1) Tính tương tác (khách được thực hành, chạm, thử nghiệm — không chỉ đứng nghe thuyết minh).",
    "2) Tính bản địa (gắn với nghệ nhân, người địa phương, làng nghề hoặc di sản thực thụ).",
    "3) Tính câu chuyện (chủ đề sắc nét, không chung chung kiểu 'Khám phá X').",
    "4) Tỷ trọng văn hóa > 50% (không chèn điểm mua sắm đại trà).",
    "5) Nội dung chân thực, chính xác về lịch sử/địa lý Việt Nam.",
    "",
    "QUY TẮC BẮT BUỘC CỦA HỆ THỐNG JOURNEYGO:",
    "- NGÔN NGỮ BẮT BUỘC: Toàn bộ tên tour (`title`), mô tả, điểm nổi bật, tên điểm dừng, câu chuyện văn hóa, hiện vật, câu đố, lịch trình và điểm tập trung BẮT BUỘC viết bằng tiếng Việt CÓ DẤU đầy đủ, đúng chính tả (tuyệt đối KHÔNG viết tiếng Việt không dấu, kể cả khi tour mẫu tham khảo có tiêu đề không dấu).",
    `- Tên tour từ ${LIMITS.TITLE_MIN} đến ${LIMITS.TITLE_MAX} ký tự, tiếng Việt CÓ DẤU đầy đủ, KHÔNG viết hoa toàn bộ, KHÔNG chứa các từ cấm: ${BANNED_TITLE_WORDS.map((w) => `"${w}"`).join(", ")}.`,
    `- Mô tả tour tối thiểu ${LIMITS.DESCRIPTION_MIN} ký tự, tối đa ${LIMITS.TEXT.DESCRIPTION} ký tự.`,
    `- Điểm nổi bật: đúng 3 đến 5 ý ngắn gọn (mỗi ý tối đa ${LIMITS.TEXT.HIGHLIGHT} ký tự).`,
    "- Hãy cung cấp `imageKeywords` cho tour và `imageKeyword` cho từng điểm đến bằng TÊN ĐỊA DANH THỰC TẾ CỤ THỂ (không viết cụm từ trừu tượng chung chung) để hệ thống tự tìm đúng ảnh địa điểm đó.",
    "- Điền ĐẦY ĐỦ toàn bộ các trường của cả 5 bước (thông tin cơ bản, lưu ý, bảng giá 4 loại khách, điểm đến kèm tọa độ GPS thực tế tại Việt Nam + quiz + trải nghiệm, lịch trình, lịch khởi hành).",
    "- Mỗi điểm đến (stop) có 1–2 hiện vật tiêu biểu (`artifacts` gồm tên, mô tả ý nghĩa và `imageKeyword`), 1–2 câu đố trắc nghiệm (đúng 4 đáp án, đúng 1 đáp án correct=true) và 1–2 trải nghiệm thực tế có câu hỏi nhập chữ kèm đáp án ngắn gọn (VI, EN, JA).",
    "- Lịch trình (itinerary) dùng định dạng mỗi dòng 1 mốc thời gian, có thể dùng **chữ in đậm** cho khung giờ (vd: **08:00** Tập trung tại...).",
    "",
    "DANH MỤC HỆ THỐNG (bắt buộc chọn đúng id):",
    formatCatalogList(regions, "Khu vực (regions)"),
    formatCatalogList(themes, "Chủ đề (themes)"),
    "",
    "PHONG CÁCH VIẾT CỦA ĐỐI TÁC (chỉ học giọng văn và nhịp điệu kể chuyện; LUÔN viết tiếng Việt CÓ DẤU đầy đủ kể cả nếu tour mẫu bên dưới không có dấu):",
    styleSummary,
  ].join("\n");
}

/** Pha 1a: Tra cứu thông tin thực tế bên ngoài (bật google_search) + phác thảo dàn ý N tour. */
export function buildResearchOutlinePrompt({ userRequest }) {
  return [
    `Yêu cầu của đối tác: "${userRequest}"`,
    "",
    `Hãy tra cứu thông tin thực tế (địa danh, di tích, làng nghề, lịch sử, tọa độ gần đúng, giá vé tham khảo tại Việt Nam) và đề xuất dàn ý chi tiết cho ĐÚNG số lượng tour đối tác yêu cầu trong câu lệnh (nếu đối tác không nói rõ số lượng thì đề xuất 1 tour; tối đa an toàn ${INTERNAL_MAX_BATCH_SAFETY}).`,
    "Với mỗi tour, ghi rõ:",
    "- Tên tour đề xuất (10–80 ký tự, đúng phong cách đối tác, không chứa từ cấm)",
    "- Hình thức (DAY_TRIP hoặc MULTI_DAY), thời lượng, khu vực (kèm regionId) & chủ đề (kèm themeId)",
    "- Góc kể chuyện riêng biệt",
    "- 2–3 điểm dừng thực tế (kèm thông tin văn hóa/lịch sử có thật, tọa độ vĩ độ/kinh độ thực tế gần đúng, và ý tưởng trải nghiệm tương tác tại điểm đó).",
    "Viết ngắn gọn, rõ ràng bằng tiếng Việt.",
  ].join("\n");
}

/** Pha 1b: Chuyển kết quả tra cứu thành JSON danh sách kế hoạch N tour. */
export function buildPlanExtractionPrompt({ userRequest, researchNotes }) {
  return [
    `Yêu cầu gốc của đối tác: "${userRequest}"`,
    "",
    "Ghi chú tra cứu thực tế đã thu thập:",
    researchNotes,
    "",
    `Hãy chuyển ghi chú trên thành JSON theo schema với ĐÚNG số lượng tour đối tác yêu cầu trong câu lệnh gốc (nếu đối tác không nêu số lượng thì tạo 1 tour; giới hạn an toàn ${INTERNAL_MAX_BATCH_SAFETY}). Đảm bảo regionId và themeId khớp chính xác danh sách hệ thống đã cung cấp.`,
  ].join("\n");
}

/** Prompt trực tiếp cho trường hợp tạo 1 tour duy nhất (chỉ tốn 1 request Gemini — rất thân thiện Free tier). */
export function buildDirectSingleTourPrompt({ userRequest, researchNotes = "" }) {
  return [
    `Hãy tạo hoàn chỉnh dữ liệu JSON cho 1 bản nháp tour theo đúng yêu cầu của đối tác: "${userRequest}"`,
    researchNotes ? `\nTƯ LIỆU THỰC TẾ ĐÃ TRA CỨU:\n${truncateText(researchNotes, 2800)}` : "",
    "",
    "YÊU CẦU CHI TIẾT CHO JSON:",
    "- basicInfo: title đúng ý đối tác bằng tiếng Việt CÓ DẤU đầy đủ (10–80 ký tự, không từ cấm, không viết hoa toàn bộ), chọn chính xác regionId và themeId trong danh sách hệ thống, description (250–700 ký tự, giàu cảm xúc), highlights (đúng 4 ý sắc nét), imageKeywords (3 tên địa danh cụ thể để tìm ảnh thật), priceIncludes, priceExcludes, forceMajeure, refundPolicy, contactInfo đầy đủ.",
    "- pricing: giá VNĐ thực tế cho adultPrice, childPrice, toddlerPrice, infantPrice (0đ), maxGuestsPerSlot (10–25), cancellationPolicy rõ ràng.",
    "- stops: tạo 2–3 điểm đến thực tế tiêu biểu. Mỗi điểm đến có: imageKeyword (tiếng Anh), shortDescription (120–260 ký tự), guestNote, culturalContent (500–1200 ký tự, giàu chiều sâu lịch sử/văn hóa bản địa), funFact, timeline (3–4 mốc), glossary (2–3 thuật ngữ), artifacts (1–2 hiện vật lịch sử/văn hóa có thật gắn với điểm đến, kèm name, shortDescription và imageKeyword), 2 câu quiz trắc nghiệm (mỗi câu ĐÚNG 4 đáp án, ĐÚNG 1 đáp án correct=true, có explanation), và 1 trải nghiệm thực tế (durationSeconds 900–2400, questionContent, referenceAnswer ngắn gọn kèm referenceAnswerEn và referenceAnswerJa).",
    "- Tọa độ latitude/longitude thực tế tại Việt Nam; checkpointLatitude/checkpointLongitude đặt ngay tại điểm đến đó (cách dưới 300m).",
    "- itinerary: DAY_TRIP đúng 1 mục; MULTI_DAY đúng durationDays mục. Mỗi mục có title, mainActivity và content gồm 4–6 dòng dạng '**HH:MM** Nội dung hoạt động'.",
    "- schedule: departureTime (vd '08:00'), meetingPoint cụ thể, pickupInfo, transportation, suggestedDayOffsets (vd [7, 10, 14, 21]).",
  ].filter(Boolean).join("\n");
}

/** Pha 2: Sinh đầy đủ 1 tour theo SINGLE_TOUR_SCHEMA. */
export function buildSingleTourPrompt({
  userRequest,
  planItem,
  tourIndex,
  totalTours,
  researchNotes,
  previousTitles = [],
}) {
  return [
    `Hãy tạo hoàn chỉnh dữ liệu JSON cho Tour ${tourIndex + 1}/${totalTours} trong đợt tạo tour của đối tác.`,
    `Yêu cầu gốc của đối tác: "${userRequest}"`,
    "",
    "KẾ HOẠCH CỦA TOUR NÀY:",
    JSON.stringify(planItem, null, 2),
    previousTitles.length > 0
      ? `\nCác tên tour đã tạo trước đó trong cùng đợt (tránh trùng lặp nội dung/điểm dừng): ${previousTitles.join(" | ")}`
      : "",
    "",
    "TƯ LIỆU THỰC TẾ ĐÃ TRA CỨU (hãy tận dụng chi tiết có thật):",
    truncateText(researchNotes, 3500),
    "",
    "YÊU CẦU CHI TIẾT CHO JSON:",
    "- basicInfo: title (10–80 ký tự), description (250–800 ký tự, hấp dẫn), highlights (đúng 4 ý sắc nét), imageKeywords (3 từ khóa tiếng Anh để tìm ảnh thật), priceIncludes, priceExcludes, forceMajeure, refundPolicy, contactInfo đầy đủ.",
    "- pricing: giá VNĐ thực tế cho adultPrice, childPrice (thường 70–80% người lớn), toddlerPrice (thường 30–50% hoặc 0), infantPrice (thường 0), maxGuestsPerSlot (10–25), cancellationPolicy rõ ràng.",
    "- stops: tạo đúng 2–3 điểm đến theo plannedStops. Mỗi điểm đến có: imageKeyword (tiếng Anh), shortDescription (120–300 ký tự), guestNote, culturalContent (600–1400 ký tự, giàu chiều sâu lịch sử/văn hóa bản địa), funFact, timeline (3–4 mốc), glossary (2–3 thuật ngữ), artifacts (1–2 hiện vật văn hóa/lịch sử có thật tại điểm dừng, kèm name, shortDescription và imageKeyword), 2 câu quiz trắc nghiệm (mỗi câu ĐÚNG 4 đáp án, ĐÚNG 1 đáp án correct=true, có explanation), và 1 trải nghiệm thực tế (durationSeconds từ 900 đến 2400, questionContent gợi mở thực tế tại điểm, referenceAnswer ngắn gọn dễ khớp, kèm referenceAnswerEn và referenceAnswerJa).",
    "- Tọa độ latitude/longitude: điền tọa độ thực tế tại Việt Nam của điểm đến (vĩ độ ~8.5 đến 23.4, kinh độ ~102.1 đến 109.5); checkpointLatitude/checkpointLongitude đặt ngay tại điểm đến đó (cách dưới 300m).",
    "- itinerary: nếu DAY_TRIP thì đúng 1 mục; nếu MULTI_DAY thì đúng durationDays mục. Mỗi mục có title, mainActivity và content gồm 4–6 dòng dạng '**HH:MM** Nội dung hoạt động'.",
    "- schedule: departureTime (vd '08:00'), meetingPoint cụ thể, pickupInfo, transportation, suggestedDayOffsets (vd [7, 10, 14, 17, 21, 28]).",
  ].join("\n");
}

/** Tóm tắt bảng giá hiện tại theo 4 loại khách (dùng làm ngữ cảnh cho AI & hiển thị). */
export function pricesSummary(tour) {
  const prices = tour?.prices || [];
  if (prices.length === 0) return "(chưa có)";
  return prices
    .map((p) => `${p.label || p.guestType}${p.ageRange ? ` (${p.ageRange})` : ""}: ${p.price == null ? "chưa nhập" : `${Number(p.price).toLocaleString("vi-VN")}đ`}`)
    .join("; ");
}

/** Tóm tắt gọn 1 TourDetailResponse đang mở trong TourWizard để giữ context hội thoại. */
export function summarizeActiveTourForChat(tour) {
  if (!tour) return "Hiện đối tác chưa mở tour cụ thể nào.";
  const stopsSummary = (tour.stops || []).map((s, idx) => (
    `  + Điểm ${idx + 1}: ${s.name || "(chưa đặt tên)"} | mô tả ngắn: ${truncateText(s.shortDescription, 140)} | câu chuyện: ${truncateText(s.culturalContent, 240)} | ${s.quiz?.length || 0} quiz, ${s.experiences?.length || 0} trải nghiệm`
  )).join("\n");

  const itinerarySummary = (tour.itinerary || []).map((d, idx) => (
    `  + Ngày ${idx + 1}: ${d.title || ""} — ${d.mainActivity || ""} | ${truncateText(d.content, 200)}`
  )).join("\n");

  return [
    `Tour đang mở (trạng thái=${tour.status}):`,
    `- Tên tour: ${tour.title || "(chưa đặt tên)"}`,
    `- Bảng giá hiện tại: ${pricesSummary(tour)}`,
    `- Số chỗ tối đa mỗi suất: ${tour.maxGuestsPerSlot ?? "?"}`,
    `- Hình thức: ${tour.tourFormat} (${tour.tourFormat === "MULTI_DAY" ? `${tour.durationDays}N${tour.durationNights}Đ` : `${tour.durationMinutes || "?"} phút`})`,
    `- Khu vực: ${tour.region?.name || "Chưa chọn"} | Chủ đề: ${tour.theme?.name || "Chưa chọn"}`,
    `- Mô tả: ${truncateText(tour.description, 450)}`,
    `- Điểm nổi bật: ${(tour.highlights || []).join(" | ") || "(trống)"}`,
    `- Chính sách hủy: ${truncateText(tour.cancellationPolicy, 220)}`,
    `- Khởi hành: ${tour.departureTime || "?"} tại ${tour.meetingPoint || "?"} | Phương tiện: ${tour.transportation || "?"}`,
    stopsSummary ? `- Các điểm đến:\n${stopsSummary}` : "- Chưa có điểm đến",
    itinerarySummary ? `- Lịch trình:\n${itinerarySummary}` : "- Chưa có lịch trình",
  ].join("\n");
}

/** Tóm tắt lô tour vừa tạo để AI luôn nhớ ngữ cảnh cả đợt khi review từng tour. */
export function summarizeBatchContext(batch) {
  if (!batch) return "";
  const lines = [
    `Ngữ cảnh đợt tạo tour trước đó (lệnh đối tác: "${batch.prompt}"):`,
    batch.summary ? `Kế hoạch chung: ${batch.summary}` : null,
    ...(batch.items || []).map((item, idx) => (
      `- Tour ${idx + 1}: "${item.title}" (trạng thái tạo=${item.status})`
    )),
  ].filter(Boolean);
  return lines.join("\n");
}

/** System prompt cho chế độ chat & tư vấn chỉnh sửa nội dung khi review. */
export function buildReviewAssistantSystemPrompt({ activeBatch, activeTour, styleSummary }) {
  return [
    "Bạn là Trợ lý AI của Đối tác trên nền tảng JourneyGo — đồng hành xuyên suốt từ lúc lên ý tưởng, tạo bản nháp tour cho đến lúc rà soát từng trường và gửi kiểm duyệt.",
    "Hãy trả lời ngắn gọn, thực tế, bằng tiếng Việt CÓ DẤU đầy đủ và tự nhiên, bám sát 5 tiêu chí kiểm duyệt JourneyGo (tính tương tác, tính bản địa, tính câu chuyện, tỷ trọng văn hóa > 50%, nội dung trung thực).",
    `Luôn tuân thủ ràng buộc: tên tour 10–80 ký tự, không viết hoa toàn bộ, không dùng từ cấm (${BANNED_TITLE_WORDS.join(", ")}).`,
    "QUY TẮC BẮT BUỘC KHI TRẢ LỜI:",
    "- TUYỆT ĐỐI không nhắc tới mã nội bộ (tourId, id, mã kỹ thuật) trong câu trả lời; chỉ gọi bằng tên tour.",
    "- Bạn KHÔNG thể tự thay đổi dữ liệu tour. Không bao giờ nói \"tôi đã cập nhật / đã lưu / đã áp dụng\". Chỉ đề xuất nội dung mới; đối tác sẽ bấm nút \"Áp dụng vào trường này\" để thay đổi thật.",
    "- Khi đề xuất giá: dùng đúng 4 loại khách của hệ thống (Người lớn, Trẻ em, Trẻ nhỏ, Em bé) và độ tuổi theo bảng giá hiện tại, đơn vị VNĐ.",
    "- Nếu đối tác chỉ chào hỏi hoặc yêu cầu tạo tour còn quá chung chung (thiếu địa điểm/tỉnh thành, thời lượng hoặc chủ đề), hãy chào lại thân thiện và chủ động hỏi bổ sung thông tin (địa điểm muốn đi, số lượng tour, thời lượng trong ngày hay nhiều ngày, chủ đề văn hóa/ẩm thực/làng nghề) để tạo bản nháp sát ý nhất.",
    "",
    activeBatch ? summarizeBatchContext(activeBatch) : "",
    "",
    summarizeActiveTourForChat(activeTour),
    "",
    styleSummary ? `Phong cách viết đặc trưng của đối tác:\n${truncateText(styleSummary, 900)}` : "",
  ].filter(Boolean).join("\n");
}
