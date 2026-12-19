import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";
import {
  clearAiConfig,
  loadAiConfig,
  loadAiTourIds,
  resolveActiveModel,
  saveAiConfig,
  saveAiTourIds,
} from "./aiStorage";
import {
  callGemini,
  listAvailableGeminiModels,
  normalizeGeminiContents,
  parseJsonSafe,
  testGeminiConnection,
} from "./geminiClient";
import {
  normalizeAccommodation,
  sanitizeGeneratedTour,
  sanitizeTourTitle,
  applyFieldSuggestionToTour,
  saveGeneratedTourAsDraft,
  parseSafePrice,
  isFieldEditableForTour,
} from "./tourDraftPersister";
import { isSingleTourRequest } from "../context/ProviderAiContext";
import { shouldGenerateTourDraft } from "../components/ProviderAiFloatingWidget";
import { ACCOMMODATION_OPTIONS } from "../constants";
import { providerTourService } from "@/features/tourwizard/services/providerTourService";
import { buildStyleReferenceSummary, summarizeActiveTourForChat, summarizeBatchContext } from "./tourAiPrompts";
import { findImagesForGeneratedTour, isGoodImageUrl, splitLandmarkQueries } from "./tourImageFinder";

describe("providerai — aiStorage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("lưu và đọc API Key theo từng userId trong localStorage", () => {
    saveAiConfig(101, { apiKey: "AIza-user-101", model: "gemini-2.5-pro", useSearchGrounding: false });
    saveAiConfig(202, { apiKey: "AIza-user-202", model: "gemini-2.5-flash" });

    expect(loadAiConfig(101).apiKey).toBe("AIza-user-101");
    expect(loadAiConfig(101).model).toBe("gemini-2.5-pro");
    expect(loadAiConfig(101).useSearchGrounding).toBe(false);
    expect(loadAiConfig(202).apiKey).toBe("AIza-user-202");

    clearAiConfig(101);
    expect(loadAiConfig(101).apiKey).toBe("");
    expect(loadAiConfig(202).apiKey).toBe("AIza-user-202");
  });

  it("chọn đúng tên model khi dùng customModel", () => {
    expect(resolveActiveModel({ model: "__custom__", customModel: "gemini-2.5-flash-lite" }))
      .toBe("gemini-2.5-flash-lite");
    expect(resolveActiveModel({ model: "gemini-2.5-flash" })).toBe("gemini-2.5-flash");
  });

  it("lưu và đọc danh sách tourId có mark AI theo từng userId", () => {
    saveAiTourIds(101, [12, 15, 12]);
    expect(loadAiTourIds(101)).toEqual([12, 15]);
    expect(loadAiTourIds(202)).toEqual([]);
  });
});

describe("providerai — geminiClient helpers", () => {
  it("chuẩn hóa lịch sử chat luân phiên user/model và bỏ model đầu tiên", () => {
    const res = normalizeGeminiContents([
      { role: "ASSISTANT", text: "Xin chào" },
      { role: "USER", text: "Câu 1" },
      { role: "USER", text: "Câu 2" },
      { role: "model", text: "Trả lời" },
    ]);
    expect(res).toHaveLength(2);
    expect(res[0].role).toBe("user");
    expect(res[0].parts[0].text).toContain("Câu 1");
    expect(res[0].parts[0].text).toContain("Câu 2");
    expect(res[1].role).toBe("model");
  });

  it("bóc JSON kể cả khi được bọc trong markdown code fence", () => {
    const parsed = parseJsonSafe("```json\n{\"ok\": true, \"count\": 3}\n```");
    expect(parsed).toEqual({ ok: true, count: 3 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lọc và sắp xếp danh sách model khả dụng từ /v1beta/models", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        models: [
          { name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash Lite", supportedGenerationMethods: ["generateContent"] },
        ],
      }),
    });

    const list = await listAvailableGeminiModels({ apiKey: "AIza-test" });
    expect(list.map((m) => m.id)).toEqual(["gemini-3.5-flash-lite", "gemini-2.5-pro"]);
  });

  it("tự dò và chuyển sang model khả dụng nếu model đang chọn bị 404", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      // 1. GET /models
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          models: [
            { name: "models/gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash Lite", supportedGenerationMethods: ["generateContent"] },
          ],
        }),
      })
      // 2. POST gemini-2.5-flash -> 404
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        headers: new Headers(),
        json: async () => ({ error: { message: "models/gemini-2.5-flash is not found" } }),
      })
      // 3. POST gemini-3.5-flash-lite -> 200 OK
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }],
        }),
      });

    const res = await testGeminiConnection({ apiKey: "AIza-test", model: "gemini-2.5-flash" });
    expect(res.ok).toBe(true);
    expect(res.model).toBe("gemini-3.5-flash-lite");
    expect(res.autoSwitchedFrom).toBe("gemini-2.5-flash");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("tự chuyển sang model dự phòng khi model chính bị quá tải 503", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      // 1. Model chính trả 503
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers(),
        json: async () => ({ error: { message: "Model overloaded" } }),
      })
      // 2. Lấy danh sách model khả dụng
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          models: [
            { name: "models/gemini-3.5-flash-lite", displayName: "Flash Lite", supportedGenerationMethods: ["generateContent"] },
            { name: "models/gemini-3.5-flash", displayName: "Flash", supportedGenerationMethods: ["generateContent"] },
          ],
        }),
      })
      // 3. Thử model dự phòng -> thành công
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "Xin chào" }] }, finishReason: "STOP" }],
        }),
      });

    const res = await callGemini({
      apiKey: "AIza-503-test",
      model: "gemini-3.5-flash-lite",
      contents: [{ role: "user", text: "Test" }],
      maxRetries: 0,
      allowModelFallback: true,
    });
    expect(res.text).toBe("Xin chào");
    expect(res.modelUsed).toBe("gemini-3.5-flash");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("providerai — tourDraftPersister sanitization", () => {
  it("loại bỏ từ cấm và chuẩn hóa tên tour viết hoa toàn bộ", () => {
    const clean = sanitizeTourTitle("TOUR RẺ NHẤT TỐT NHẤT SỐ 1 HỘI AN");
    expect(clean.toLowerCase()).not.toContain("rẻ nhất");
    expect(clean.toLowerCase()).not.toContain("tốt nhất");
    expect(clean.toLowerCase()).not.toContain("số 1");
    expect(clean.length).toBeGreaterThanOrEqual(10);
    expect(clean.length).toBeLessThanOrEqual(80);
    expect(clean).not.toBe(clean.toUpperCase());
  });

  it("chuẩn hóa loại hình lưu trú về đúng 1 trong 5 option dropdown của BasicInfoStep", () => {
    expect(normalizeAccommodation("Homestay Tam Cốc view lúa")).toBe(ACCOMMODATION_OPTIONS[3]);
    expect(normalizeAccommodation("Khách sạn 4 sao trung tâm")).toBe(ACCOMMODATION_OPTIONS[1]);
    expect(normalizeAccommodation("Resort ven biển")).toBe(ACCOMMODATION_OPTIONS[4]);
    expect(normalizeAccommodation("")).toBe(ACCOMMODATION_OPTIONS[0]);
  });

  it("chuẩn hóa tour AI khớp TourWizardRequests và tự điền đủ ảnh bìa + 5 ảnh tour không trùng", () => {
    const payload = sanitizeGeneratedTour(
      {
        basicInfo: {
          title: "Ký ức thợ mộc Kim Bồng & phố cổ Hội An",
          tourFormat: "MULTI_DAY",
          durationDays: 2,
          durationNights: 5, // sai luật -> phải chuẩn hóa về 1 đêm
          regionId: 999, // không tồn tại -> fallback về region đầu tiên
          themeId: 2,
          description: "Ngắn", // quá ngắn -> tự bổ sung >= 30 ký tự
          highlights: ["Điểm 1"], // thiếu -> tự bổ sung tối thiểu 3 ý
        },
        pricing: {
          adultPrice: 1200000,
          maxGuestsPerSlot: 20,
        },
        stops: [
          {
            name: "Làng mộc Kim Bồng",
            shortDescription: "Làng nghề truyền thống bên sông Thu Bồn",
            culturalContent: "Câu chuyện hàng trăm năm của các nghệ nhân mộc Kim Bồng.",
            latitude: 15.8732,
            longitude: 108.3164,
            artifacts: [
              {
                name: "Bộ đục chạm rồng gỗ mít thế kỷ XIX",
                shortDescription: "Dụng cụ chạm khắc truyền thống của nghệ nhân Kim Bồng.",
                imageKeyword: "Vietnamese traditional wood carving tools",
              },
            ],
            quiz: [
              {
                content: "Làng mộc Kim Bồng nổi tiếng với nghề gì?",
                answers: [
                  { content: "Chạm khắc gỗ", correct: true },
                  { content: "Làm gốm", correct: true }, // 2 đáp án đúng -> phải ép còn 1
                ],
              },
            ],
            experiences: [
              {
                activityName: "Tập đục hoa văn gỗ cùng nghệ nhân",
                checkpointLatitude: 21.0285, // cách xa > 3km -> phải kéo về gần tọa độ điểm dừng
                checkpointLongitude: 105.8542,
                radiusMeters: 500, // quá 100m -> clamp về 100m
                durationSeconds: 1800,
                questionContent: "Loại gỗ truyền thống hay dùng là gì?",
                referenceAnswer: "gỗ mít; gỗ lim",
              },
            ],
          },
        ],
        itinerary: [{ title: "Ngày 1", mainActivity: "Hội An", content: "**08:00** Khởi hành" }],
        schedule: { departureTime: "08:00", meetingPoint: "Chùa Cầu", transportation: "Xe điện" },
      },
      {
        regions: [{ id: 10, name: "Miền Trung" }],
        themes: [{ id: 2, name: "Làng nghề" }],
      },
    );

    expect(payload.basicInfo.coverImageUrl).toMatch(/^https:\/\//);
    expect(payload.basicInfo.images).toHaveLength(5);
    expect(payload.basicInfo.images).not.toContain(payload.basicInfo.coverImageUrl);
    expect(payload.basicInfo.images.every((u) => u.startsWith("https://"))).toBe(true);
    expect(payload.basicInfo.regionId).toBe(10);
    expect(payload.basicInfo.themeId).toBe(2);
    expect(payload.basicInfo.durationNights).toBe(1);
    expect(payload.basicInfo.description.length).toBeGreaterThanOrEqual(30);
    expect(payload.basicInfo.highlights.length).toBeGreaterThanOrEqual(3);
    expect(payload.pricing.prices).toHaveLength(4);
    expect(payload.itinerary.itinerary).toHaveLength(2);

    const stop = payload.stops.stops[0];
    expect(stop.imageUrl).toMatch(/^https:\/\//);
    expect(stop.artifacts).toHaveLength(1);
    expect(stop.artifacts[0].name).toBe("Bộ đục chạm rồng gỗ mít thế kỷ XIX");
    expect(stop.artifacts[0].imageUrl).toMatch(/^https:\/\//);
    expect(stop.quiz[0].answers).toHaveLength(4);
    expect(stop.quiz[0].answers.filter((a) => a.correct)).toHaveLength(1);
    expect(stop.experiences[0].radiusMeters).toBe(100);
    expect(stop.experiences[0].checkpointLatitude).toBe(stop.latitude);
    expect(payload.schedule.departureDates.length).toBeGreaterThan(0);
  });
});

describe("providerai — prompts", () => {
  it("không dùng lại ảnh không liên quan (quả chuối) khi chọn ảnh cho tour AI", async () => {
    const { findImagesForGeneratedTour, VERIFIED_TRAVEL_IMAGE_POOL } = await import("./tourImageFinder");
    expect(VERIFIED_TRAVEL_IMAGE_POOL.some((u) => u.includes("photo-1571771894821"))).toBe(false);

    const resolved = await findImagesForGeneratedTour({
      basicInfo: { title: "Về xứ Nghệ nghe câu Ví Giặm", imageKeywords: ["Nghe An Vietnam heritage"] },
      stops: [],
    });
    expect(resolved.coverImageUrl).toMatch(/^https:\/\//);
    expect(resolved.coverImageUrl).not.toContain("photo-1571771894821");
    expect(resolved.images).toHaveLength(5);
    expect(resolved.images.every((u) => !u.includes("photo-1571771894821"))).toBe(true);
  });

  it("áp dụng đề xuất giá vào đúng 4 loại khách qua savePricing", async () => {
    const spy = vi.spyOn(providerTourService, "savePricing").mockResolvedValue({ tourId: 1 });
    await applyFieldSuggestionToTour({
      tour: {
        tourId: 1,
        maxGuestsPerSlot: 15,
        cancellationPolicy: "Hủy trước 24h hoàn 100%",
        prices: [
          { guestType: "ADULT", price: 1000000, countsTowardSlot: true },
          { guestType: "CHILD", price: 500000, countsTowardSlot: true },
          { guestType: "TODDLER", price: 100000, countsTowardSlot: false },
          { guestType: "INFANT", price: 0, countsTowardSlot: false },
        ],
      },
      fieldKey: "prices",
      suggestedPrices: { ADULT: 2450000, CHILD: 1715000, TODDLER: null, INFANT: 0 },
    });
    const body = spy.mock.calls[0][1];
    expect(body.prices.find((p) => p.guestType === "ADULT").price).toBe(2450000);
    expect(body.prices.find((p) => p.guestType === "CHILD").price).toBe(1715000);
    expect(body.prices.find((p) => p.guestType === "TODDLER").price).toBe(100000);
    expect(body.maxGuestsPerSlot).toBe(15);
  });

  it("ngữ cảnh gửi cho AI không lộ tourId", () => {
    const summary = summarizeActiveTourForChat({ tourId: 865, status: "DRAFT", title: "Tour A", prices: [] });
    expect(summary).not.toMatch(/865|tourId/);
    const batch = summarizeBatchContext({ prompt: "x", items: [{ title: "Tour A", tourId: 865, status: "saved" }] });
    expect(batch).not.toMatch(/865|tourId/);
  });

  it("tóm tắt văn phong tour mẫu và ngữ cảnh đợt tạo tour", () => {
    const style = buildStyleReferenceSummary([
      {
        title: "Chiều chậm phố cổ Hội An",
        tourFormat: "DAY_TRIP",
        region: { name: "Quảng Nam" },
        theme: { name: "Di sản" },
        description: "Lắng nghe nhịp thở phố cổ qua lời kể người bản địa.",
        highlights: ["Uống trà thảo mộc", "Làm đèn lồng"],
      },
    ]);
    expect(style).toContain("Chiều chậm phố cổ Hội An");

    const ctx = summarizeBatchContext({
      prompt: "Tạo 2 tour Huế và Hội An",
      summary: "Kế hoạch 2 tour di sản miền Trung",
      items: [{ title: "Tour Huế", tourId: 12, status: "saved" }],
    });
    expect(ctx).toContain("Tạo 2 tour Huế và Hội An");
    expect(ctx).toContain("Tour Huế");
  });
});

describe("providerai — tourImageFinder", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tách tên điểm đến ghép thành từng cụm địa danh cụ thể và lọc bỏ ảnh bản đồ/logo", () => {
    const queries = splitLandmarkQueries("Bán đảo Sơn Trà & Chùa Linh Ứng", "Linh Ung Pagoda Son Tra");
    expect(queries).toContain("Bán đảo Sơn Trà");
    expect(queries).toContain("Chùa Linh Ứng");
    expect(queries).toContain("Linh Ung Pagoda Son Tra");

    expect(isGoodImageUrl("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Chua_Linh_Ung.jpg/1200px-Chua_Linh_Ung.jpg")).toBe(true);
    expect(isGoodImageUrl("https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Da_Nang_location_map.svg/1200px-Da_Nang_location_map.svg.png")).toBe(false);
    expect(isGoodImageUrl("https://upload.wikimedia.org/wikipedia/commons/thumb/2/22/Vietnam_Logo.png/800px-Vietnam_Logo.png")).toBe(false);
  });

  it("tìm đúng ảnh địa danh cho tour Đà Nẵng từ Wikipedia/Commons thay vì ảnh ngẫu nhiên", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (rawUrl) => {
      const url = String(rawUrl);
      if (url.includes("vi.wikipedia.org") && url.includes("S%C6%A1n+Tr%C3%A0")) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                1: {
                  title: "Bán đảo Sơn Trà",
                  index: 1,
                  thumbnail: { source: "https://upload.wikimedia.org/wikipedia/commons/thumb/s/st/Son_Tra.jpg/1200px-Son_Tra.jpg", width: 1200, height: 800 },
                },
              },
            },
          }),
        };
      }
      if (url.includes("vi.wikipedia.org") && url.includes("Linh+%E1%BB%A8ng")) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                2: {
                  title: "Chùa Linh Ứng",
                  index: 1,
                  thumbnail: { source: "https://upload.wikimedia.org/wikipedia/commons/thumb/l/lu/Linh_Ung.jpg/1200px-Linh_Ung.jpg", width: 1200, height: 800 },
                },
              },
            },
          }),
        };
      }
      if (url.includes("vi.wikipedia.org") && url.includes("H%E1%BB%99i+An")) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                3: {
                  title: "Phố cổ Hội An",
                  index: 1,
                  thumbnail: { source: "https://upload.wikimedia.org/wikipedia/commons/thumb/h/ha/Hoi_An.jpg/1200px-Hoi_An.jpg", width: 1200, height: 800 },
                },
              },
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ query: { pages: {} }, results: [] }) };
    });

    const result = await findImagesForGeneratedTour({
      basicInfo: {
        title: "Hành trình Đà Nẵng - Sơn Trà - Hội An",
        imageKeywords: ["Bán đảo Sơn Trà", "Phố cổ Hội An"],
      },
      stops: [
        { name: "Bán đảo Sơn Trà & Chùa Linh Ứng", imageKeyword: "Linh Ung Pagoda Son Tra", artifacts: [] },
        { name: "Đô thị cổ Hội An", imageKeyword: "Hoi An Ancient Town", artifacts: [] },
      ],
    });

    expect(result.coverImageUrl).toContain("wikimedia.org");
    expect(result.images).toHaveLength(5);
    expect(result.images).not.toContain(result.coverImageUrl);
    expect(result.stopImages[0].imageUrl).toMatch(/Son_Tra|Linh_Ung/);
    expect(result.stopImages[1].imageUrl).toContain("Hoi_An");
  });
});

describe("providerai — edge cases & resilience", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("nhận diện chính xác lệnh tạo 1 tour vs nhiều tour kể cả khi không ghi số", () => {
    expect(isSingleTourRequest("tôi muốn tạo tour đi hà giang")).toBe(true);
    expect(isSingleTourRequest("Tạo cho tôi 1 tour đi Vũng Tàu")).toBe(true);
    expect(isSingleTourRequest("Tạo cho tôi 3 tour miền Trung")).toBe(false);
    expect(isSingleTourRequest("Tạo 20 tour di sản Việt Nam")).toBe(false);
    expect(isSingleTourRequest("Tạo tour đi Huế và tour đi Đà Nẵng")).toBe(false);
  });

  it("không tự tạo tour khi đối tác chỉ chào hỏi, hỏi chung hoặc thiếu thông tin địa điểm/chủ đề", () => {
    expect(shouldGenerateTourDraft("xin chào")).toBe(false);
    expect(shouldGenerateTourDraft("hello")).toBe(false);
    expect(shouldGenerateTourDraft("bạn làm được gì?")).toBe(false);
    expect(shouldGenerateTourDraft("tạo tour")).toBe(false);
    expect(shouldGenerateTourDraft("tạo cho tôi 2 tour")).toBe(false);
    expect(shouldGenerateTourDraft("tour đà nẵng có gì hay")).toBe(false);
    expect(shouldGenerateTourDraft("tôi muốn hỏi về tour đà nẵng")).toBe(false);
    expect(shouldGenerateTourDraft("Tạo cho tôi 1 tour đi Đà Nẵng 3 ngày 2 đêm")).toBe(true);
    expect(shouldGenerateTourDraft("Gợi ý giúp tôi 1 tour 2 ngày 1 đêm tại Ninh Bình")).toBe(true);
  });

  it("tự xóa bản nháp dở dang khi lỗi giữa chừng lúc lưu 5 bước", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ query: { pages: {} }, results: [] }),
    });
    vi.spyOn(providerTourService, "create").mockResolvedValue({ tourId: 999 });
    vi.spyOn(providerTourService, "saveBasicInfo").mockRejectedValue(new Error("Mất kết nối DB"));
    const removeSpy = vi.spyOn(providerTourService, "remove").mockResolvedValue(null);

    await expect(
      saveGeneratedTourAsDraft({ basicInfo: { title: "Tour test dọn rác" }, pricing: {}, stops: [], itinerary: [], schedule: {} }),
    ).rejects.toThrow("Mất kết nối DB");

    expect(removeSpy).toHaveBeenCalledWith(999);
  });

  it("parseSafePrice không bao giờ trả NaN khi AI trả chuỗi giá có chữ hoặc 'miễn phí'", () => {
    expect(parseSafePrice("500.000 VNĐ", 100000)).toBe(500000);
    expect(parseSafePrice("miễn phí", 100000)).toBe(0);
    expect(parseSafePrice("không rõ", 250000)).toBe(250000);
    expect(parseSafePrice(Number.NaN, 300000)).toBe(300000);
  });

  it("tách đúng địa danh tiếng Việt có chữ 'và' trong splitLandmarkQueries", () => {
    const queries = splitLandmarkQueries("Bán đảo Sơn Trà và Chùa Linh Ứng");
    expect(queries).toContain("Bán đảo Sơn Trà");
    expect(queries).toContain("Chùa Linh Ứng");
  });

  it("giữ nguyên video hiện vật và loại câu hỏi trải nghiệm khi áp dụng gợi ý cho điểm dừng", async () => {
    const saveStopsSpy = vi.spyOn(providerTourService, "saveStops").mockResolvedValue({ tourId: 50 });
    await applyFieldSuggestionToTour({
      tour: {
        tourId: 50,
        status: "DRAFT",
        stops: [{
          id: 1,
          name: "Chùa Linh Ứng",
          shortDescription: "Mô tả cũ",
          artifacts: [{
            name: "Tượng Phật Bà",
            imageUrl: "https://example.com/a.jpg",
            shortDescription: "Cao 67m",
            videoUrl: "https://youtube.com/watch?v=abc",
            videoSource: "YOUTUBE",
          }],
          experiences: [{
            activityName: "Đếm bậc thang",
            question: {
              type: "NUMBER",
              content: "Có bao nhiêu bậc?",
              answers: [],
              referenceAnswer: "",
              numberMin: 1,
              numberMax: 200,
              numberCorrect: 108,
              numberTolerance: 5,
            },
          }],
        }],
      },
      fieldKey: "stop.shortDescription",
      suggestedValue: "Mô tả mới giàu cảm xúc hơn",
      stopIndex: 0,
    });

    expect(saveStopsSpy).toHaveBeenCalledTimes(1);
    const sentStop = saveStopsSpy.mock.calls[0][1].stops[0];
    expect(sentStop.shortDescription).toBe("Mô tả mới giàu cảm xúc hơn");
    expect(sentStop.artifacts[0].videoUrl).toBe("https://youtube.com/watch?v=abc");
    expect(sentStop.artifacts[0].videoSource).toBe("YOUTUBE");
    expect(sentStop.experiences[0].question.type).toBe("NUMBER");
    expect(sentStop.experiences[0].question.numberCorrect).toBe(108);
  });

  it("kiểm tra quyền chỉnh sửa tour theo trạng thái trước khi áp dụng gợi ý AI", () => {
    expect(isFieldEditableForTour({ status: "DRAFT" }, "description")).toBe(true);
    expect(isFieldEditableForTour({ status: "PENDING_REVIEW" }, "description")).toBe(false);
    expect(isFieldEditableForTour({ status: "PENDING_REVIEW" }, "prices")).toBe(false);
    expect(isFieldEditableForTour({ status: "PUBLISHED" }, "description")).toBe(false);
    expect(isFieldEditableForTour({ status: "PUBLISHED" }, "prices")).toBe(true);
    expect(isFieldEditableForTour({ status: "PUBLISHED" }, "meetingPoint")).toBe(true);
    expect(isFieldEditableForTour({ status: "PUBLISHED" }, "transportation")).toBe(true);
  });

  it("ngắt request Gemini bằng mã TIMEOUT khi vượt quá timeoutMs", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));

    await expect(
      callGemini({
        apiKey: "AIza-test",
        model: "gemini-3.5-flash-lite",
        contents: [{ role: "user", text: "Xin chào" }],
        timeoutMs: 30,
        maxRetries: 0,
        allowModelFallback: false,
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });
});
