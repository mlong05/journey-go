import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCachedPrecheck,
  clearModeratorAiConfig,
  clearModeratorTourChat,
  loadCachedPrecheck,
  loadModeratorAiConfig,
  loadModeratorRubric,
  loadModeratorTourChat,
  resetModeratorRubric,
  resolveModActiveModel,
  saveCachedPrecheck,
  saveModeratorAiConfig,
  saveModeratorRubric,
  saveModeratorTourChat,
  validateRubricContent,
} from "./services/moderatorAiStorage";
import {
  buildModerationSystemPrompt,
  sanitizePrecheckResult,
  summarizeTourForModeration,
} from "./services/moderatorAiPrompts";
import { DEFAULT_MODERATION_RUBRIC } from "./constants";

describe("moderatorai — storage & rubric", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("lưu, đọc và xóa Gemini API Key riêng theo từng moderatorId", () => {
    saveModeratorAiConfig(10, { apiKey: "AIza-mod-10", model: "gemini-2.5-flash" });
    saveModeratorAiConfig(20, { apiKey: "AIza-mod-20", model: "__custom__", customModel: "gemini-3.5-flash-lite" });

    expect(loadModeratorAiConfig(10).apiKey).toBe("AIza-mod-10");
    expect(resolveModActiveModel(loadModeratorAiConfig(20))).toBe("gemini-3.5-flash-lite");

    clearModeratorAiConfig(10);
    expect(loadModeratorAiConfig(10).apiKey).toBe("");
    expect(loadModeratorAiConfig(20).apiKey).toBe("AIza-mod-20");
  });

  it("mặc định trả bộ quy tắc JourneyGo, hỗ trợ lưu file quy tắc riêng và khôi phục mặc định", () => {
    const initial = loadModeratorRubric(10);
    expect(initial.isCustom).toBe(false);
    expect(initial.content).toBe(DEFAULT_MODERATION_RUBRIC);

    const saved = saveModeratorRubric(10, {
      content: "# Quy tắc mới\n1. Kiểm tra kỹ giá vé.",
      fileName: "rubric-v2.md",
    });
    expect(saved.isCustom).toBe(true);
    expect(saved.fileName).toBe("rubric-v2.md");
    expect(loadModeratorRubric(10).content).toContain("Kiểm tra kỹ giá vé");

    const restored = resetModeratorRubric(10);
    expect(restored.isCustom).toBe(false);
    expect(restored.content).toBe(DEFAULT_MODERATION_RUBRIC);
  });

  it("cache kết quả tiền kiểm theo đúng signature và tự vô hiệu khi tour/rubric thay đổi", () => {
    saveCachedPrecheck(55, "sig-v1", { overallSummary: "OK" });
    expect(loadCachedPrecheck(55, "sig-v1")).toEqual({ overallSummary: "OK" });
    expect(loadCachedPrecheck(55, "sig-v2")).toBeNull();
    clearCachedPrecheck(55);
    expect(loadCachedPrecheck(55, "sig-v1")).toBeNull();
  });

  it("validate bộ quy tắc: chặn rỗng, quá ngắn, file nhị phân, quá dài và thiếu 5 tiêu chí bắt buộc", () => {
    expect(validateRubricContent("").valid).toBe(false);
    expect(validateRubricContent("test ngắn").valid).toBe(false);
    expect(validateRubricContent("abc\u0000binary-pdf-header").valid).toBe(false);
    expect(validateRubricContent("A".repeat(19000)).valid).toBe(false);

    const missingOne = validateRubricContent(
      "Quy tắc kiểm duyệt tour chi tiết gồm: tính tương tác thực hành, tính bản địa cùng nghệ nhân, tính câu chuyện sắc nét, tỷ trọng văn hóa trên 50%.",
    );
    expect(missingOne.valid).toBe(false);
    expect(missingOne.missingCriteria.map((c) => c.key)).toEqual(["authenticMedia"]);

    const ok = validateRubricContent(DEFAULT_MODERATION_RUBRIC);
    expect(ok.valid).toBe(true);
    expect(ok.missingCriteria).toHaveLength(0);
  });

  it("lưu và khôi phục lịch sử chat theo từng tourId qua F5", () => {
    saveModeratorTourChat(10, 901, [
      { id: "m1", role: "USER", content: "Kiểm tra ảnh", createdAt: "2026-12-23T13:00:00Z" },
      { id: "m2", role: "ASSISTANT", content: "Ảnh khớp địa danh", createdAt: "2026-12-23T13:00:05Z" },
    ]);
    expect(loadModeratorTourChat(10, 901)).toHaveLength(2);
    expect(loadModeratorTourChat(10, 902)).toHaveLength(0);

    clearModeratorTourChat(10, 901);
    expect(loadModeratorTourChat(10, 901)).toHaveLength(0);
  });
});

describe("moderatorai — prompts & precheck sanitizer", () => {
  const sampleTour = {
    tourId: 88,
    title: "Hành trình phố cổ Hội An",
    tourFormat: "MULTI_DAY",
    durationDays: 2,
    durationNights: 1,
    accommodationIncluded: true,
    accommodation: "Khách sạn 3 sao",
    region: { name: "Miền Trung" },
    theme: { name: "Di sản" },
    description: "Hành trình tìm hiểu phố cổ và nghề làm đèn lồng.",
    highlights: ["Làm đèn lồng", "Thăm Chùa Cầu"],
    prices: [{ guestType: "ADULT", label: "Người lớn", price: 1500000 }],
    stops: [
      {
        id: 501,
        name: "Chùa Cầu Hội An",
        shortDescription: "Biểu tượng kiến trúc phố cổ.",
        culturalContent: "Xây dựng từ thế kỷ 17.",
        latitude: 15.8772,
        longitude: 108.3261,
        quiz: [{ content: "Chùa Cầu xây thế kỷ nào?", answers: [{ content: "17", correct: true }] }],
        experiences: [{ activityName: "Vẽ mặt nạ", checkpointLatitude: 15.8775, checkpointLongitude: 108.3265 }],
      },
    ],
    itinerary: [{ title: "Ngày 1", mainActivity: "Phố cổ", content: "**08:00** Đón khách" }],
    departureTime: "08:00",
    meetingPoint: "Cổng Chùa Cầu",
    departureDates: ["2027-01-15"],
  };

  it("tóm tắt đủ 5 bước tour và nhúng bộ quy tắc vào System Prompt", () => {
    const summary = summarizeTourForModeration(sampleTour);
    expect(summary).toContain("BƯỚC 1: THÔNG TIN CƠ BẢN");
    expect(summary).toContain("Chùa Cầu Hội An");
    expect(summary).toContain("field=quiz[0]");
    expect(summary).toContain("field=experiences[0]");
    expect(summary).toContain("BƯỚC 5: LỊCH KHỞI HÀNH");

    const sys = buildModerationSystemPrompt("# Quy tắc riêng của team");
    expect(sys).toContain("# Quy tắc riêng của team");
  });

  it("chuẩn hóa đủ 5 tiêu chí, ánh xạ stopIndex -> stopId và lọc trường/lý do hợp lệ", () => {
    const longNote = "A".repeat(600);
    const cleaned = sanitizePrecheckResult(
      {
        overallSummary: "Cần bổ sung lịch trình ngày 2.",
        recommendedDecision: "REQUEST_CHANGES",
        criteriaAssessment: [
          { key: "interactive", status: "PASS", reason: "Có trải nghiệm vẽ mặt nạ.", evidence: "Điểm 1" },
          { key: "storytelling", status: "FAIL", reason: "Mô tả còn ngắn." },
        ],
        flaggedIssues: [
          {
            step: "STOPS",
            stopIndex: 0,
            field: "quiz[0]",
            severity: "HIGH",
            issueSummary: "Câu đố thiếu đáp án",
            suggestedNote: longNote,
          },
          {
            step: "STOPS",
            stopIndex: 0,
            field: "quiz[99]", // vượt số quiz hiện có -> fallback về info
            severity: "LOW",
            issueSummary: "Trường quiz không tồn tại",
            suggestedNote: "Kiểm tra lại thông tin điểm dừng.",
          },
          {
            step: "ITINERARY",
            stopIndex: -1,
            field: "invalid_field",
            severity: "HIGH",
            issueSummary: "Thiếu ngày 2",
            suggestedNote: "Tour 2 ngày 1 đêm nhưng mới có lịch trình ngày 1.",
          },
        ],
        suggestedGeneralNote: "B".repeat(550),
        suggestedRejectionReasons: ["INVALID_ITINERARY", "FAKE_CODE"],
      },
      sampleTour,
    );

    expect(cleaned.criteriaAssessment).toHaveLength(5);
    expect(cleaned.criteriaAssessment.find((c) => c.key === "interactive")?.status).toBe("PASS");
    expect(cleaned.criteriaAssessment.find((c) => c.key === "localExpertise")?.status).toBe("WARN");

    expect(cleaned.flaggedIssues).toHaveLength(3);
    expect(cleaned.flaggedIssues[0].stopId).toBe(501);
    expect(cleaned.flaggedIssues[0].field).toBe("quiz[0]");
    expect(cleaned.flaggedIssues[0].suggestedNote.length).toBe(500);
    expect(cleaned.flaggedIssues[1].field).toBe("info");
    expect(cleaned.flaggedIssues[2].field).toBe("itinerary");

    expect(cleaned.suggestedGeneralNote.length).toBe(500);
    expect(cleaned.suggestedRejectionReasons).toEqual(["INVALID_ITINERARY"]);
  });
});
