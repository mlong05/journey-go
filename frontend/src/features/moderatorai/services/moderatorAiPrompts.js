import {
  REJECTION_REASONS,
  REVIEW_CRITERIA,
  checkpointDistanceLevel,
  formatDistance,
  formatReviewField,
} from "@/features/tourwizard/constants";
import { VALID_FIELDS_BY_STEP, VALID_STEPS } from "../constants";

const CRITERIA_KEYS = REVIEW_CRITERIA.map((c) => c.key);
const REJECTION_CODES = REJECTION_REASONS.map((r) => r.code);

const STEP_SHORT = {
  BASIC_INFO: "Thông tin cơ bản",
  PRICING: "Giá vé",
  STOPS: "Điểm đến",
  ITINERARY: "Lịch trình",
  SCHEDULE: "Lịch khởi hành",
};

/** JSON Schema ép Gemini trả về kết quả tiền kiểm chuẩn cấu trúc khớp TourReviewScreen. */
export const MODERATION_PRECHECK_SCHEMA = {
  type: "OBJECT",
  properties: {
    overallSummary: {
      type: "STRING",
      description: "Nhận xét tổng quan ngắn gọn 2–4 câu bằng tiếng Việt có dấu về chất lượng tour.",
    },
    recommendedDecision: {
      type: "STRING",
      enum: ["APPROVE", "REQUEST_CHANGES", "REJECT"],
      description: "Đề xuất hướng xử lý: APPROVE (đạt 5/5 tiêu chí, không có lỗi cần sửa), REQUEST_CHANGES (có lỗi khắc phục được), hoặc REJECT (vi phạm nghiêm trọng).",
    },
    criteriaAssessment: {
      type: "ARRAY",
      description: "Đánh giá đầy đủ đúng 5 tiêu chí kiểm duyệt của JourneyGo.",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING", enum: CRITERIA_KEYS },
          status: { type: "STRING", enum: ["PASS", "WARN", "FAIL"] },
          reason: { type: "STRING", description: "Giải thích ngắn gọn lý do chấm mức này (tiếng Việt có dấu)." },
          evidence: { type: "STRING", description: "Trích dẫn ngắn chi tiết cụ thể trong tour làm dẫn chứng." },
        },
        required: ["key", "status", "reason"],
      },
    },
    flaggedIssues: {
      type: "ARRAY",
      description: "Danh sách các trường/mục chưa đạt chuẩn cần gắn cờ nhắc đối tác chỉnh sửa (nếu tour đã đạt chuẩn hoàn toàn thì trả mảng rỗng).",
      items: {
        type: "OBJECT",
        properties: {
          step: { type: "STRING", enum: VALID_STEPS },
          stopIndex: {
            type: "INTEGER",
            description: "Chỉ dùng khi step=STOPS: chỉ số 0-based của điểm đến (0 cho Điểm 1, 1 cho Điểm 2…). Nếu không phải STOPS thì để -1.",
          },
          field: {
            type: "STRING",
            description: "Mã trường khớp FlaggableBlock: BASIC_INFO=[title,description,notices,images], PRICING=[prices,cancellationPolicy], STOPS=[info,culturalContent,quiz[0],experiences[0]], ITINERARY=[itinerary], SCHEDULE=[departureInfo,departureDates].",
          },
          severity: { type: "STRING", enum: ["HIGH", "MEDIUM", "LOW"] },
          issueSummary: { type: "STRING", description: "Tóm tắt ngắn lỗi cho kiểm duyệt viên (tối đa 120 ký tự)." },
          suggestedNote: {
            type: "STRING",
            description: "Nội dung ghi chú lịch sự, cụ thể gửi thẳng cho đối tác (tiếng Việt có dấu, tối đa 480 ký tự).",
          },
        },
        required: ["step", "field", "severity", "issueSummary", "suggestedNote"],
      },
    },
    suggestedGeneralNote: {
      type: "STRING",
      description: "Ghi chú tổng hợp gợi ý gửi đối tác (tiếng Việt có dấu, tối đa 480 ký tự).",
    },
    suggestedRejectionReasons: {
      type: "ARRAY",
      items: { type: "STRING", enum: REJECTION_CODES },
      description: "Chỉ điền khi recommendedDecision=REJECT; chọn các mã lý do từ chối phù hợp.",
    },
  },
  required: ["overallSummary", "recommendedDecision", "criteriaAssessment", "flaggedIssues", "suggestedGeneralNote"],
};

function truncate(text, max = 900) {
  const s = String(text || "").trim();
  if (!s) return "(trống)";
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Tóm tắt toàn bộ 5 bước của tour gửi duyệt để làm đầu vào cho Gemini tiền kiểm. */
export function summarizeTourForModeration(tour) {
  if (!tour) return "(Không có dữ liệu tour)";
  const lines = [];

  lines.push("=== BƯỚC 1: THÔNG TIN CƠ BẢN (step=BASIC_INFO) ===");
  lines.push(`- Tên tour (field=title): ${tour.title || "(trống)"}`);
  lines.push(`- Hình thức: ${tour.tourFormat || "—"} | Thời lượng: ${tour.tourFormat === "MULTI_DAY" ? `${tour.durationDays ?? "?"} ngày ${tour.durationNights ?? "?"} đêm` : `${tour.durationMinutes ?? "?"} phút`}`);
  if (tour.tourFormat === "MULTI_DAY") {
    lines.push(`- Lưu trú: ${tour.accommodationIncluded ? (tour.accommodation || "Đã bao gồm nhưng chưa chọn loại hình") : "Không bao gồm (tự túc)"}`);
  }
  lines.push(`- Khu vực: ${tour.region?.name || "—"} | Chủ đề: ${tour.theme?.name || "—"}`);
  lines.push(`- Mô tả (field=description): ${truncate(tour.description, 1200)}`);
  lines.push(`- Điểm nổi bật (field=description): ${(tour.highlights || []).length > 0 ? tour.highlights.map((h, i) => `${i + 1}) ${h}`).join(" | ") : "(trống)"}`);
  lines.push(`- Lưu ý (field=notices): Bao gồm="${truncate(tour.priceIncludes, 300)}" | Không bao gồm="${truncate(tour.priceExcludes, 300)}" | Bất khả kháng="${truncate(tour.forceMajeure, 250)}" | Hoàn tiền="${truncate(tour.refundPolicy, 250)}" | Liên hệ="${truncate(tour.contactInfo, 200)}"`);
  lines.push(`- Hình ảnh (field=images): Ảnh bìa=${tour.coverImageUrl || "(trống)"} | Số ảnh bổ sung=${(tour.images || []).length} (${(tour.images || []).slice(0, 6).join(", ") || "trống"})`);

  lines.push("\n=== BƯỚC 2: GIÁ VÉ & CHÍNH SÁCH HỦY (step=PRICING) ===");
  const priceStr = (tour.prices || []).length > 0
    ? tour.prices.map((p) => `${p.label || p.guestType}: ${p.price == null ? "chưa nhập" : `${Number(p.price).toLocaleString("vi-VN")} VNĐ`}`).join(" | ")
    : "(chưa có giá)";
  lines.push(`- Bảng giá (field=prices): ${priceStr} | Số khách tối đa/suất: ${tour.maxGuestsPerSlot ?? "—"}`);
  lines.push(`- Chính sách hủy (field=cancellationPolicy): ${truncate(tour.cancellationPolicy, 600)}`);

  const stops = tour.stops || [];
  lines.push(`\n=== BƯỚC 3: ĐIỂM ĐẾN (${stops.length} điểm, step=STOPS) ===`);
  stops.forEach((st, idx) => {
    lines.push(`--- Điểm đến stopIndex=${idx} (Tên: "${st.name || "Chưa đặt tên"}") ---`);
    lines.push(`  * Thông tin & vị trí (field=info): Mô tả ngắn="${truncate(st.shortDescription, 350)}" | Lưu ý khách="${truncate(st.guestNote, 250)}" | GPS=(${st.latitude ?? "?"}, ${st.longitude ?? "?"}) | Bán kính check-in=${st.checkInRadiusMeters ?? "?"}m | Ảnh=${st.imageUrl || "(trống)"}`);
    lines.push(`  * Câu chuyện văn hóa (field=culturalContent): ${truncate(st.culturalContent, 900)}`);
    if (st.funFact) lines.push(`  * Fun fact: ${truncate(st.funFact, 250)}`);
    const arts = st.artifacts || [];
    lines.push(`  * Hiện vật (${arts.length}): ${arts.length > 0 ? arts.map((a) => `${a.name} (${truncate(a.shortDescription, 140)})`).join(" ; ") : "(không có)"}`);
    (st.quiz || []).forEach((q, qIdx) => {
      const ans = (q.answers || []).map((a) => `${a.content}${a.correct ? " [ĐÚNG]" : ""}`).join(" / ");
      lines.push(`  * Câu đố (field=quiz[${qIdx}]): "${truncate(q.content, 200)}" -> Đáp án: ${ans || "(trống)"}`);
    });
    (st.experiences || []).forEach((e, eIdx) => {
      const dist = checkpointDistanceLevel(st, e);
      const distLabel = dist ? `${formatDistance(dist.meters)} (${dist.level})` : "chưa đủ GPS";
      lines.push(`  * Trải nghiệm (field=experiences[${eIdx}]): "${e.activityName || ""}" | Khoảng cách checkpoint=${distLabel} | Thời lượng=${e.durationSeconds ?? "?"}s | Câu hỏi="${truncate(e.question?.content, 200)}" | Đáp án mẫu="${truncate(e.question?.referenceAnswer, 120)}"`);
    });
  });

  const days = tour.itinerary || [];
  lines.push(`\n=== BƯỚC 4: LỊCH TRÌNH (${days.length} ngày, step=ITINERARY, field=itinerary) ===`);
  days.forEach((d, idx) => {
    lines.push(`- Ngày ${idx + 1}: Tiêu đề="${d.title || ""}" | Hoạt động chính="${d.mainActivity || ""}" | Chi tiết: ${truncate(d.content, 700)}`);
  });

  lines.push("\n=== BƯỚC 5: LỊCH KHỞI HÀNH (step=SCHEDULE) ===");
  lines.push(`- Thông tin khởi hành (field=departureInfo): Giờ=${tour.departureTime || "—"} | Điểm tập trung="${truncate(tour.meetingPoint, 250)}" | Đưa đón="${truncate(tour.pickupInfo, 200)}" | Phương tiện="${truncate(tour.transportation, 200)}"`);
  lines.push(`- Ngày khởi hành (field=departureDates): ${(tour.departureDates || []).length} ngày (${(tour.departureDates || []).slice(0, 10).join(", ") || "trống"})`);

  return lines.join("\n");
}

/** Xây dựng System Prompt cho AI Tiền kiểm dựa trên Bộ quy tắc do Moderator cấu hình. */
export function buildModerationSystemPrompt(rubricText) {
  return [
    "Bạn là Trợ lý Tiền kiểm Tour Du lịch cho Kiểm duyệt viên (Content Moderator) trên nền tảng JourneyGo (Việt Nam).",
    "Vai trò của bạn: Phân tích khách quan hồ sơ tour được gửi lên, đối chiếu chặt chẽ với BỘ QUY TẮC KIỂM DUYỆT dưới đây để chấm nháp 5 tiêu chí, phát hiện các điểm chưa đạt chuẩn và soạn sẵn ghi chú góp ý lịch sự gửi đối tác.",
    "Nguyên tắc bắt buộc:",
    "- Toàn bộ phản hồi BẮT BUỘC viết bằng tiếng Việt CÓ DẤU đầy đủ, súc tích, khách quan, mang tính xây dựng.",
    "- Không bịa ra lỗi không có thật trong dữ liệu tour; mỗi đánh giá phải bám sát đúng thông tin tour cung cấp.",
    "- Khi gắn cờ lỗi (`flaggedIssues`), phải chọn ĐÚNG `step`, `stopIndex` (nếu `step=STOPS`) và `field` theo danh sách mã trường hợp lệ để hệ thống gắn cờ chuẩn vị trí.",
    "- Nội dung `suggestedNote` viết theo giọng kiểm duyệt viên gửi trực tiếp cho đối tác (rõ lỗi + hướng sửa, tối đa 480 ký tự).",
    "",
    "=== BỘ QUY TẮC KIỂM DUYỆT ĐANG ÁP DỤNG ===",
    truncate(rubricText, 18000),
  ].join("\n");
}

export function buildModerationPrecheckUserPrompt(tour) {
  return [
    "Hãy thực hiện tiền kiểm toàn diện hồ sơ tour dưới đây theo đúng Bộ quy tắc kiểm duyệt và trả về JSON theo schema:",
    "",
    summarizeTourForModeration(tour),
  ].join("\n");
}

/** Xây dựng System Prompt cho khung chat hỏi đáp bổ sung khi Moderator đang thẩm định tour. */
export function buildModerationFollowupSystemPrompt({ tour, rubricText, precheckResult }) {
  const precheckSummary = precheckResult
    ? [
      `Kết quả AI Tiền kiểm trước đó: Đề xuất=${precheckResult.recommendedDecision}.`,
      `Tổng quan: ${precheckResult.overallSummary}`,
      precheckResult.flaggedIssues?.length > 0
        ? `Các lỗi đã phát hiện:\n${precheckResult.flaggedIssues.map((it, i) => `${i + 1}) [${it.label}] ${it.issueSummary} — Note: ${it.suggestedNote}`).join("\n")}`
        : "Không phát hiện lỗi cần gắn cờ.",
    ].join("\n")
    : "";

  return [
    "Bạn là Trợ lý Kiểm duyệt Tour của JourneyGo đang hỗ trợ Kiểm duyệt viên trao đổi sâu hơn về hồ sơ tour đang mở.",
    "Trả lời ngắn gọn, chính xác, tiếng Việt có dấu đầy đủ. Nếu kiểm duyệt viên nhờ viết lại ghi chú góp ý cho đối tác, hãy viết lịch sự, rõ ràng và dưới 480 ký tự.",
    "",
    "=== TÓM TẮT QUY TẮC KIỂM DUYỆT ===",
    truncate(rubricText, 6000),
    "",
    "=== HỒ SƠ TOUR ĐANG THẨM ĐỊNH ===",
    truncate(summarizeTourForModeration(tour), 9000),
    precheckSummary ? `\n=== KẾT QUẢ TIỀN KIỂM ===\n${precheckSummary}` : "",
  ].filter(Boolean).join("\n");
}

/** Chuẩn hóa trường `field` do AI trả về khớp chính xác FlaggableBlock anchor. */
function normalizeFlagField(step, rawField, stop) {
  const f = String(rawField || "").trim();
  if (step === "STOPS") {
    const qMatch = /^quiz\[(\d+)\]$/.exec(f);
    if (qMatch) {
      const idx = Number(qMatch[1]);
      if (idx >= 0 && idx < (stop?.quiz?.length || 0)) return `quiz[${idx}]`;
      return "info";
    }
    const eMatch = /^experiences\[(\d+)\]$/.exec(f);
    if (eMatch) {
      const idx = Number(eMatch[1]);
      if (idx >= 0 && idx < (stop?.experiences?.length || 0)) return `experiences[${idx}]`;
      return "info";
    }
    if (VALID_FIELDS_BY_STEP.STOPS.includes(f)) return f;
    return "info";
  }
  const allowed = VALID_FIELDS_BY_STEP[step] || [];
  return allowed.includes(f) ? f : (allowed[0] || "");
}

/**
 * Chuẩn hóa kết quả JSON từ Gemini thành dữ liệu sạch, an toàn cho TourReviewScreen:
 * - Đảm bảo đủ 5 tiêu chí REVIEW_CRITERIA
 * - Ánh xạ stopIndex → stopId thực tế trên tour
 * - Cắt độ dài suggestedNote / suggestedGeneralNote <= 500 ký tự khớp LimitedField
 */
export function sanitizePrecheckResult(raw, tour) {
  const stops = tour?.stops || [];

  const rawCriteria = Array.isArray(raw?.criteriaAssessment) ? raw.criteriaAssessment : [];
  const criteriaAssessment = REVIEW_CRITERIA.map((c) => {
    const found = rawCriteria.find((item) => item?.key === c.key);
    const status = ["PASS", "WARN", "FAIL"].includes(found?.status) ? found.status : "WARN";
    return {
      key: c.key,
      label: c.label,
      status,
      reason: String(found?.reason || "Cần kiểm duyệt viên rà soát thêm.").trim(),
      evidence: String(found?.evidence || "").trim(),
    };
  });

  const rawIssues = Array.isArray(raw?.flaggedIssues) ? raw.flaggedIssues : [];
  const seenKeys = new Set();
  const flaggedIssues = [];

  rawIssues.slice(0, 15).forEach((item, idx) => {
    const step = VALID_STEPS.includes(item?.step) ? item.step : "BASIC_INFO";
    let stopId = null;
    let stopObj = null;
    let stopName = "";

    if (step === "STOPS" && stops.length > 0) {
      const rawIdx = Number(item?.stopIndex);
      const validIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < stops.length ? rawIdx : 0;
      stopObj = stops[validIdx];
      stopId = stopObj?.id ?? null;
      stopName = stopObj?.name || `Điểm ${validIdx + 1}`;
    }

    const field = normalizeFlagField(step, item?.field, stopObj);
    const suggestedNote = String(item?.suggestedNote || item?.issueSummary || "").trim().slice(0, 500);
    if (!suggestedNote) return;

    const dedupeKey = `${step}|${stopId ?? "x"}|${field}|${suggestedNote.slice(0, 40).toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const stepText = STEP_SHORT[step] || step;
    const fieldText = formatReviewField(field);
    const labelParts = [stepText];
    if (stopName) labelParts.push(stopName);
    if (fieldText) labelParts.push(fieldText);

    flaggedIssues.push({
      id: `ai-flag-${idx}-${step}-${stopId ?? "x"}-${field}`,
      step,
      stopId,
      stopName,
      field,
      label: labelParts.join(" · "),
      severity: ["HIGH", "MEDIUM", "LOW"].includes(item?.severity) ? item.severity : "MEDIUM",
      issueSummary: String(item?.issueSummary || suggestedNote).trim().slice(0, 160),
      suggestedNote,
    });
  });

  const recommendedDecision = ["APPROVE", "REQUEST_CHANGES", "REJECT"].includes(raw?.recommendedDecision)
    ? raw.recommendedDecision
    : (flaggedIssues.length > 0 ? "REQUEST_CHANGES" : "APPROVE");

  const suggestedRejectionReasons = Array.isArray(raw?.suggestedRejectionReasons)
    ? [...new Set(raw.suggestedRejectionReasons.filter((code) => REJECTION_CODES.includes(code)))]
    : [];

  return {
    overallSummary: String(raw?.overallSummary || "Đã hoàn tất tiền kiểm sơ bộ hồ sơ tour.").trim(),
    recommendedDecision,
    criteriaAssessment,
    flaggedIssues,
    suggestedGeneralNote: String(raw?.suggestedGeneralNote || "").trim().slice(0, 500),
    suggestedRejectionReasons,
    checkedAt: new Date().toISOString(),
  };
}
