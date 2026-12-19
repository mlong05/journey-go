import { BANNED_TITLE_WORDS, CONTENT_EDITABLE, GUEST_TYPES, LIMITS, PRICING_EDITABLE } from "@/features/tourwizard/constants";
import { providerTourService } from "@/features/tourwizard/services/providerTourService";
import { ACCOMMODATION_OPTIONS } from "../constants";
import { findImagesForGeneratedTour, VERIFIED_TRAVEL_IMAGE_POOL } from "./tourImageFinder";

/** Ngày hôm nay theo múi giờ Việt Nam (Asia/Ho_Chi_Minh). */
function todayInVietnam() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = parts.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysIso(baseUtcDate, offsetDays) {
  const dt = new Date(baseUtcDate.getTime() + offsetDays * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function clamp(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

/**
 * Đọc giá VNĐ an toàn kể cả khi AI trả về chuỗi có dấu chấm/phẩy/đơn vị ("500.000 VNĐ") hoặc "miễn phí".
 * Không bao giờ trả về NaN.
 */
export function parseSafePrice(raw, fallback = 0) {
  const safeFallback = fallback === null ? null : Math.max(0, Math.round(Number(fallback) || 0));
  if (raw == null || raw === "") return safeFallback;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : safeFallback;
  }
  const str = String(raw).trim().toLowerCase();
  if (!str) return safeFallback;
  if (str.includes("miễn phí") || str.includes("mien phi") || str === "free") return 0;
  const direct = Number(str);
  if (Number.isFinite(direct)) return Math.max(0, Math.round(direct));
  // Loại bỏ dấu chấm/phẩy ngăn cách hàng nghìn và chữ "vnđ"/"đ"
  const digitsOnly = str.replace(/[^\d]/g, "");
  if (digitsOnly) {
    const parsed = Number(digitsOnly);
    if (Number.isFinite(parsed)) return Math.max(0, Math.round(parsed));
  }
  return safeFallback;
}

/** Kiểm tra trường này có được phép chỉnh sửa theo trạng thái hiện tại của tour không. */
export function isFieldEditableForTour(tour, fieldKey) {
  if (!tour) return false;
  const status = tour.status;
  if (!status) return true;
  // Khớp TourWizard.jsx: Bước Giá (PRICING) và Bước Lịch khởi hành (SCHEDULE) dùng PRICING_EDITABLE
  if (["prices", "cancellationPolicy", "meetingPoint", "transportation"].includes(fieldKey)) {
    return PRICING_EDITABLE.includes(status);
  }
  return CONTENT_EDITABLE.includes(status);
}

function trimMax(val, max) {
  const s = String(val || "").trim();
  if (!s) return "";
  return s.length <= max ? s : s.slice(0, max).trim();
}

/** Chuẩn hóa tên tour đảm bảo không bao giờ bị backend từ chối ở requireValidTitle. */
export function sanitizeTourTitle(rawTitle, fallback = "Hành trình trải nghiệm văn hóa địa phương") {
  let title = String(rawTitle || "").replace(/\s+/g, " ").trim();
  for (const banned of BANNED_TITLE_WORDS) {
    const re = new RegExp(banned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    title = title.replace(re, "").replace(/\s+/g, " ").trim();
  }
  const letters = (title.match(/\p{L}/gu) || []).length;
  if (letters >= 4 && title === title.toUpperCase() && title !== title.toLowerCase()) {
    title = title.charAt(0).toUpperCase() + title.slice(1).toLowerCase();
  }
  if (title.length < LIMITS.TITLE_MIN) {
    title = title ? `Hành trình ${title} bản địa` : fallback;
  }
  if (title.length > LIMITS.TITLE_MAX) {
    title = title.slice(0, LIMITS.TITLE_MAX).trim();
  }
  return title;
}

function resolveValidId(candidateId, list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const num = Number(candidateId);
  const found = list.find((item) => Number(item.id) === num);
  return found ? Number(found.id) : Number(list[0].id);
}

function validCoord(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  // Loại bỏ (0, 0) mặc định vô nghĩa
  if (Math.abs(la) < 0.01 && Math.abs(lo) < 0.01) return null;
  return { lat: Number(la.toFixed(6)), lng: Number(lo.toFixed(6)) };
}

function haversineMeters(aLat, aLng, bLat, bLng) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function sanitizeQuiz(rawQuiz = []) {
  const items = Array.isArray(rawQuiz) ? rawQuiz : [];
  const normalized = [];

  for (const q of items.slice(0, LIMITS.QUIZ_MAX)) {
    const content = trimMax(q?.content, LIMITS.TEXT.QUESTION);
    if (!content) continue;
    const rawAnswers = Array.isArray(q?.answers) ? q.answers : [];
    const answers = rawAnswers
      .map((a) => ({
        content: trimMax(a?.content, LIMITS.TEXT.ANSWER),
        correct: Boolean(a?.correct),
        imageUrl: null,
        matchText: null,
      }))
      .filter((a) => a.content)
      .slice(0, 4);

    while (answers.length < 4) {
      answers.push({
        content: `Phương án bổ sung ${answers.length + 1}`,
        correct: false,
        imageUrl: null,
        matchText: null,
      });
    }

    // Đảm bảo đúng 1 đáp án đúng
    let foundCorrect = false;
    answers.forEach((a) => {
      if (a.correct && !foundCorrect) {
        foundCorrect = true;
      } else {
        a.correct = false;
      }
    });
    if (!foundCorrect) answers[0].correct = true;

    normalized.push({
      type: "MULTIPLE_CHOICE",
      content,
      answers,
      referenceAnswer: null,
      explanation: trimMax(q?.explanation, LIMITS.TEXT.EXPLANATION) || null,
      numberMin: null,
      numberMax: null,
      numberCorrect: null,
      numberTolerance: null,
      referenceAnswerEn: null,
      referenceAnswerJa: null,
    });
  }

  if (normalized.length === 0) {
    normalized.push({
      type: "MULTIPLE_CHOICE",
      content: "Nét đặc trưng văn hóa nổi bật nhất tại điểm dừng này là gì?",
      answers: [
        { content: "Di sản kiến trúc và câu chuyện nghề truyền thống bản địa", correct: true, imageUrl: null, matchText: null },
        { content: "Khu trung tâm thương mại hiện đại mới xây", correct: false, imageUrl: null, matchText: null },
        { content: "Sân vận động thể thao tổng hợp", correct: false, imageUrl: null, matchText: null },
        { content: "Khu công nghiệp chế xuất", correct: false, imageUrl: null, matchText: null },
      ],
      referenceAnswer: null,
      explanation: "Đối tác có thể chỉnh lại câu hỏi này sát với câu chuyện thực tế tại điểm dừng.",
      numberMin: null,
      numberMax: null,
      numberCorrect: null,
      numberTolerance: null,
      referenceAnswerEn: null,
      referenceAnswerJa: null,
    });
  }

  return normalized;
}

function sanitizeExperiences(rawExperiences = [], stopCoord = null) {
  const items = Array.isArray(rawExperiences) ? rawExperiences : [];
  const normalized = [];

  for (const exp of items.slice(0, LIMITS.EXPERIENCES_MAX)) {
    const activityName = trimMax(exp?.activityName, LIMITS.TEXT.ACTIVITY_NAME);
    if (!activityName) continue;

    let cp = validCoord(exp?.checkpointLatitude, exp?.checkpointLongitude);
    // Đảm bảo checkpoint không cách điểm đến quá 1km để tránh cảnh báo/chặn ở backend
    if (stopCoord) {
      if (!cp || haversineMeters(stopCoord.lat, stopCoord.lng, cp.lat, cp.lng) > 900) {
        cp = { ...stopCoord };
      }
    }

    const qContent = trimMax(exp?.questionContent, LIMITS.TEXT.QUESTION)
      || `Bạn ấn tượng điều gì hoặc nhận thấy chi tiết nào đặc biệt khi tham gia "${activityName}"?`;
    const refVi = trimMax(exp?.referenceAnswer, LIMITS.TEXT.REFERENCE_ANSWER) || "truyền thống; bản địa";

    normalized.push({
      activityName,
      checkpointLatitude: cp?.lat ?? null,
      checkpointLongitude: cp?.lng ?? null,
      radiusMeters: clamp(exp?.radiusMeters, LIMITS.RADIUS_MIN, LIMITS.RADIUS_MAX, LIMITS.RADIUS_DEFAULT),
      durationSeconds: clamp(exp?.durationSeconds, 60, 14400, 1200),
      qrToken: null,
      question: {
        type: "TEXT",
        content: qContent,
        answers: [],
        referenceAnswer: refVi,
        explanation: trimMax(exp?.explanation, LIMITS.TEXT.EXPLANATION) || null,
        numberMin: null,
        numberMax: null,
        numberCorrect: null,
        numberTolerance: null,
        referenceAnswerEn: trimMax(exp?.referenceAnswerEn, LIMITS.TEXT.REFERENCE_ANSWER) || null,
        referenceAnswerJa: trimMax(exp?.referenceAnswerJa, LIMITS.TEXT.REFERENCE_ANSWER) || null,
      },
    });
  }

  if (normalized.length === 0) {
    normalized.push({
      activityName: "Trải nghiệm tương tác trực tiếp cùng người bản địa",
      checkpointLatitude: stopCoord?.lat ?? null,
      checkpointLongitude: stopCoord?.lng ?? null,
      radiusMeters: LIMITS.RADIUS_DEFAULT,
      durationSeconds: 1200,
      qrToken: null,
      question: {
        type: "TEXT",
        content: "Tên vật liệu hoặc dụng cụ chính bạn vừa sử dụng trong trải nghiệm này là gì?",
        answers: [],
        referenceAnswer: "thủ công; truyền thống",
        explanation: "Đối tác nên cập nhật đáp án chính xác theo hoạt động thực tế.",
        numberMin: null,
        numberMax: null,
        numberCorrect: null,
        numberTolerance: null,
        referenceAnswerEn: "handmade; traditional",
        referenceAnswerJa: "手作り; 伝統",
      },
    });
  }

  return normalized;
}

function sanitizeArtifacts(rawArtifacts = [], stopName = "", artifactImages = [], stopIndex = 0) {
  const items = Array.isArray(rawArtifacts) ? rawArtifacts : [];
  const normalized = [];

  for (let i = 0; i < Math.min(items.length, 6); i += 1) {
    const art = items[i];
    const name = trimMax(art?.name, LIMITS.TEXT.ARTIFACT_NAME);
    if (!name) continue;
    const fallbackUrl = VERIFIED_TRAVEL_IMAGE_POOL[(stopIndex * 3 + i + 12) % VERIFIED_TRAVEL_IMAGE_POOL.length];
    const imageUrl = (typeof artifactImages[i] === "string" && artifactImages[i].startsWith("https://"))
      ? artifactImages[i]
      : fallbackUrl;
    normalized.push({
      name,
      imageUrl,
      shortDescription: trimMax(art?.shortDescription, LIMITS.TEXT.ARTIFACT_DESC)
        || `Hiện vật văn hóa tiêu biểu gắn liền với lịch sử tại ${stopName || "điểm dừng này"}.`,
      videoUrl: null,
      videoSource: null,
    });
  }

  if (normalized.length === 0) {
    const fallbackUrl = VERIFIED_TRAVEL_IMAGE_POOL[(stopIndex * 3 + 12) % VERIFIED_TRAVEL_IMAGE_POOL.length];
    normalized.push({
      name: `Hiện vật di sản tại ${trimMax(stopName, 60) || "điểm dừng"}`,
      imageUrl: fallbackUrl,
      shortDescription: "Hiện vật truyền thống tiêu biểu phản ánh đời sống văn hóa và dấu ấn lịch sử bản địa.",
      videoUrl: null,
      videoSource: null,
    });
  }

  return normalized;
}

/** Ánh xạ mọi chuỗi lưu trú do AI sinh về ĐÚNG 1 trong 5 option dropdown của BasicInfoStep. */
export function normalizeAccommodation(raw) {
  const s = String(raw || "").trim();
  if (ACCOMMODATION_OPTIONS.includes(s)) return s;
  const lower = s.toLowerCase();
  if (lower.includes("5 sao") || lower.includes("5*")) return ACCOMMODATION_OPTIONS[2];
  if (lower.includes("4 sao") || lower.includes("4*")) return ACCOMMODATION_OPTIONS[1];
  if (lower.includes("resort") || lower.includes("nghỉ dưỡng")) return ACCOMMODATION_OPTIONS[4];
  if (lower.includes("homestay") || lower.includes("nhà dân") || lower.includes("bản làng")) return ACCOMMODATION_OPTIONS[3];
  return ACCOMMODATION_OPTIONS[0];
}

/** Tọa độ mặc định tại Việt Nam (Huế / trung tâm VN) nếu AI quên điền GPS cho điểm dừng. */
const DEFAULT_STOP_COORD = { lat: 16.4637, lng: 107.5909 };

/**
 * Chuẩn hóa dữ liệu JSON từ Gemini thành bộ 5 payload khớp chính xác TourWizardRequests.
 * Tự động điền đầy đủ ảnh bìa (1 ảnh riêng) + 5 ảnh tour + ảnh từng điểm đến và toàn bộ trường bắt buộc.
 */
export function sanitizeGeneratedTour(raw, { regions = [], themes = [], resolvedImages = null } = {}) {
  const b = raw?.basicInfo || {};
  const p = raw?.pricing || {};
  const s = raw?.schedule || {};

  const title = sanitizeTourTitle(b.title);
  const tourFormat = b.tourFormat === "MULTI_DAY" ? "MULTI_DAY" : "DAY_TRIP";

  let durationMinutes = null;
  let durationDays = 1;
  let durationNights = null;
  let accommodationIncluded = null;
  let accommodation = null;

  if (tourFormat === "DAY_TRIP") {
    durationMinutes = clamp(b.durationMinutes, LIMITS.DAY_TRIP_MIN_MINUTES, 1439, 360);
    durationDays = null;
    durationNights = null;
  } else {
    durationDays = clamp(b.durationDays, 2, 60, 2);
    const rawNights = Number(b.durationNights);
    durationNights = Number.isFinite(rawNights) && (rawNights === durationDays - 1 || rawNights === durationDays)
      ? rawNights
      : durationDays - 1;
    accommodationIncluded = b.accommodationIncluded !== false;
    accommodation = accommodationIncluded ? normalizeAccommodation(b.accommodation) : null;
  }

  let description = trimMax(b.description, LIMITS.TEXT.DESCRIPTION);
  if (description.length < LIMITS.DESCRIPTION_MIN) {
    description = `${title} — hành trình khám phá di sản, văn hóa bản địa và trải nghiệm tương tác thực tế cùng người địa phương.`;
  }

  const highlights = (Array.isArray(b.highlights) ? b.highlights : [])
    .map((h) => trimMax(h, LIMITS.TEXT.HIGHLIGHT))
    .filter(Boolean)
    .slice(0, LIMITS.HIGHLIGHTS_MAX);
  while (highlights.length < LIMITS.HIGHLIGHTS_MIN) {
    highlights.push(`Trải nghiệm văn hóa bản địa đặc sắc #${highlights.length + 1}`);
  }

  const regionId = resolveValidId(b.regionId, regions);
  const themeId = resolveValidId(b.themeId, themes);

  // Đảm bảo có 1 ảnh bìa + 5 ảnh tour không trùng lặp (đạt chuẩn TourSubmissionValidator ngay lập tức)
  const coverImageUrl = resolvedImages?.coverImageUrl || VERIFIED_TRAVEL_IMAGE_POOL[0];
  const candidateImages = Array.isArray(resolvedImages?.images) && resolvedImages.images.length > 0
    ? resolvedImages.images
    : VERIFIED_TRAVEL_IMAGE_POOL.slice(1, 6);
  const images = [];
  for (const url of [...candidateImages, ...VERIFIED_TRAVEL_IMAGE_POOL]) {
    if (!url || url === coverImageUrl || images.includes(url)) continue;
    images.push(url);
    if (images.length >= 5) break;
  }

  const basicInfo = {
    title,
    visibility: "ALL",
    specificUserEmail: null,
    tourRequestId: null,
    tourFormat,
    durationMinutes,
    durationDays,
    durationNights,
    accommodationIncluded,
    accommodation,
    regionId,
    themeId,
    description,
    highlights,
    images,
    coverImageUrl,
    priceIncludes: trimMax(b.priceIncludes, LIMITS.TEXT.NOTICE)
      || "Hướng dẫn viên bản địa am hiểu văn hóa, vé tham quan các điểm trong chương trình, nguyên vật liệu trải nghiệm thực hành và nước uống.",
    priceExcludes: trimMax(b.priceExcludes, LIMITS.TEXT.NOTICE)
      || "Chi phí cá nhân ngoài chương trình, đồ uống gọi thêm và tiền tip tùy tâm cho hướng dẫn viên/nghệ nhân.",
    forceMajeure: trimMax(b.forceMajeure, LIMITS.TEXT.NOTICE)
      || "Trong trường hợp thời tiết cực đoan hoặc di tích đóng cửa đột xuất, đối tác sẽ thông báo sớm để đổi ngày hoặc hoàn tiền theo quy định.",
    refundPolicy: trimMax(b.refundPolicy, LIMITS.TEXT.NOTICE)
      || "Hỗ trợ hoàn tiền minh bạch theo chính sách hủy của tour và quy định nền tảng JourneyGo.",
    contactInfo: trimMax(b.contactInfo, LIMITS.TEXT.CONTACT)
      || "Liên hệ trực tiếp qua mục Hỗ trợ khách hàng trên JourneyGo để được giải đáp nhanh nhất.",
  };

  const adultPrice = parseSafePrice(p.adultPrice, 850000);
  const childPrice = parseSafePrice(p.childPrice, Math.round(adultPrice * 0.75));
  const toddlerPrice = parseSafePrice(p.toddlerPrice, Math.round(adultPrice * 0.4));
  const infantPrice = parseSafePrice(p.infantPrice, 0);

  const priceMap = { ADULT: adultPrice, CHILD: childPrice, TODDLER: toddlerPrice, INFANT: infantPrice };
  const slotMap = { ADULT: true, CHILD: true, TODDLER: false, INFANT: false };

  const pricing = {
    prices: GUEST_TYPES.map((g) => ({
      guestType: g.key,
      price: priceMap[g.key],
      countsTowardSlot: slotMap[g.key],
    })),
    maxGuestsPerSlot: clamp(p.maxGuestsPerSlot, 1, LIMITS.MAX_GUESTS_MAX, 16),
    cancellationPolicy:
      trimMax(p.cancellationPolicy, LIMITS.TEXT.CANCELLATION) ||
      "Hủy trước 24 giờ hoàn 100%. Hủy trong vòng 24 giờ hoàn 50%. Không đến không hoàn. Tour hủy do thời tiết bất khả kháng hoàn 100%.",
  };

  const rawStops = Array.isArray(raw?.stops) ? raw.stops : [];
  const stopImages = Array.isArray(resolvedImages?.stopImages) ? resolvedImages.stopImages : [];
  const stopsList = rawStops.slice(0, 10).map((st, idx) => {
    const coord = validCoord(st?.latitude, st?.longitude) || DEFAULT_STOP_COORD;
    const resolvedStopMedia = stopImages[idx] || {};
    const fallbackStopImg = VERIFIED_TRAVEL_IMAGE_POOL[(idx + 7) % VERIFIED_TRAVEL_IMAGE_POOL.length];
    return {
      id: null,
      name: trimMax(st?.name, LIMITS.TEXT.STOP_NAME) || `Điểm dừng văn hóa ${idx + 1}`,
      shortDescription: trimMax(st?.shortDescription, LIMITS.TEXT.STOP_SHORT) || "Điểm dừng trải nghiệm văn hóa bản địa.",
      guestNote: trimMax(st?.guestNote, LIMITS.TEXT.STOP_NOTE)
        || "Nên mang trang phục lịch sự, giày đế mềm để thuận tiện di chuyển và tham gia hoạt động.",
      imageUrl: resolvedStopMedia.imageUrl || fallbackStopImg,
      videoUrl: null,
      videoSource: null,
      culturalContent: trimMax(st?.culturalContent, LIMITS.TEXT.CULTURE) || "Câu chuyện lịch sử và văn hóa bản địa tại điểm dừng.",
      culturalImages: Array.isArray(resolvedStopMedia.culturalImages) ? resolvedStopMedia.culturalImages : [],
      artifacts: sanitizeArtifacts(st?.artifacts, st?.name, resolvedStopMedia.artifactImages || [], idx),
      quiz: sanitizeQuiz(st?.quiz),
      experiences: sanitizeExperiences(st?.experiences, coord),
      latitude: coord.lat,
      longitude: coord.lng,
      checkInRadiusMeters: clamp(
        st?.checkInRadiusMeters,
        LIMITS.STOP_RADIUS_MIN,
        LIMITS.STOP_RADIUS_MAX,
        LIMITS.STOP_RADIUS_DEFAULT,
      ),
      qrToken: null,
      thenNow: [],
      funFact: trimMax(st?.funFact, 1000) || null,
      timeline: (Array.isArray(st?.timeline) ? st.timeline : [])
        .map((t) => ({ period: trimMax(t?.period, 80), event: trimMax(t?.event, 500) }))
        .filter((t) => t.period && t.event)
        .slice(0, 10),
      glossary: (Array.isArray(st?.glossary) ? st.glossary : [])
        .map((g) => ({ term: trimMax(g?.term, 100), meaning: trimMax(g?.meaning, 500) }))
        .filter((g) => g.term && g.meaning)
        .slice(0, 10),
    };
  });

  if (stopsList.length === 0) {
    stopsList.push({
      id: null,
      name: "Điểm dừng di sản trung tâm",
      shortDescription: "Điểm khởi đầu câu chuyện văn hóa bản địa của hành trình.",
      guestNote: "Mang trang phục thoải mái, lịch sự.",
      imageUrl: VERIFIED_TRAVEL_IMAGE_POOL[7],
      videoUrl: null,
      videoSource: null,
      culturalContent: "Đối tác có thể bổ sung thêm câu chuyện văn hóa đặc trưng tại đây.",
      culturalImages: [],
      artifacts: sanitizeArtifacts([], "Điểm dừng di sản trung tâm", [], 0),
      quiz: sanitizeQuiz([]),
      experiences: sanitizeExperiences([], DEFAULT_STOP_COORD),
      latitude: DEFAULT_STOP_COORD.lat,
      longitude: DEFAULT_STOP_COORD.lng,
      checkInRadiusMeters: LIMITS.STOP_RADIUS_DEFAULT,
      qrToken: null,
      thenNow: [],
      funFact: null,
      timeline: [],
      glossary: [],
    });
  }

  const expectedDays = tourFormat === "MULTI_DAY" ? durationDays : 1;
  const rawItinerary = Array.isArray(raw?.itinerary) ? raw.itinerary : [];
  const itineraryDays = Array.from({ length: expectedDays }, (_, idx) => {
    const item = rawItinerary[idx] || {};
    return {
      title: trimMax(item.title, LIMITS.TEXT.DAY_TITLE) || (expectedDays === 1 ? title : `Ngày ${idx + 1}`),
      mainActivity: trimMax(item.mainActivity, LIMITS.TEXT.DAY_ACTIVITY) || "Khám phá di sản & trải nghiệm tương tác bản địa",
      content: trimMax(item.content, LIMITS.TEXT.DAY_CONTENT) || "**08:00** Đón khách và khởi hành trải nghiệm.",
    };
  });

  const today = todayInVietnam();
  const offsets = Array.isArray(s.suggestedDayOffsets) && s.suggestedDayOffsets.length > 0
    ? s.suggestedDayOffsets.map((n) => clamp(n, 3, 180, 7))
    : [7, 10, 14, 17, 21, 28];
  const uniqueDates = [...new Set(offsets)].sort((a, b) => a - b).map((offset) => addDaysIso(today, offset));

  const schedule = {
    departureDates: uniqueDates,
    departureTime: trimMax(s.departureTime, LIMITS.TEXT.DEPARTURE_TIME) || "08:00",
    meetingPoint: trimMax(s.meetingPoint, LIMITS.TEXT.MEETING_POINT) || "Cổng chính điểm tập trung trung tâm (đối tác cập nhật địa chỉ chi tiết)",
    pickupInfo: trimMax(s.pickupInfo, LIMITS.TEXT.PICKUP_INFO) || null,
    transportation: trimMax(s.transportation, LIMITS.TEXT.TRANSPORTATION) || "Xe du lịch đời mới / đi bộ tham quan nội khu",
  };

  return {
    title,
    basicInfo,
    pricing,
    stops: { stops: stopsList },
    itinerary: { itinerary: itineraryDays },
    schedule,
  };
}

/**
 * Lưu 1 tour đã chuẩn hóa thành bản nháp DRAFT thật trên backend thông qua chuỗi API 5 bước có sẵn.
 * Tự động tìm ảnh thật (ảnh bìa + 5 ảnh tour + ảnh từng điểm dừng) trước khi lưu.
 */
export async function saveGeneratedTourAsDraft(generated, { regions = [], themes = [], signal, onProgress } = {}) {
  onProgress?.("Đang tìm ảnh phù hợp cho tour & các điểm dừng…");
  const resolvedImages = await findImagesForGeneratedTour(generated, { signal });
  const payload = sanitizeGeneratedTour(generated, { regions, themes, resolvedImages });

  onProgress?.("Đang lưu đầy đủ 5 bước bản nháp lên hệ thống…");
  const created = await providerTourService.create({ title: payload.title });
  const tourId = created?.tourId;
  if (!tourId) {
    throw new Error("Máy chủ không trả về mã bản nháp tour.");
  }

  try {
    await providerTourService.saveBasicInfo(tourId, payload.basicInfo);
    await providerTourService.savePricing(tourId, payload.pricing);
    await providerTourService.saveStops(tourId, payload.stops);
    await providerTourService.saveItinerary(tourId, payload.itinerary);
    const savedTour = await providerTourService.saveSchedule(tourId, payload.schedule);
    const issues = await providerTourService.validate(tourId).catch(() => []);
    return {
      tourId,
      tour: savedTour,
      issues,
      missingSummary: buildMissingChecklist(savedTour, issues),
    };
  } catch (err) {
    // Dọn bản nháp dở dang trong DB nếu lỗi xảy ra giữa chừng các bước lưu (tránh để lại bản nháp rỗng)
    let cleanedUp = false;
    try {
      await providerTourService.remove(tourId);
      cleanedUp = true;
    } catch {
      cleanedUp = false;
    }
    const wrapped = new Error(err?.message || "Lỗi khi lưu chi tiết bản nháp tour.");
    if (!cleanedUp) wrapped.tourId = tourId;
    throw wrapped;
  }
}

/** Rút gọn checklist các mục đối tác nên rà soát lại trước khi gửi duyệt. */
export function buildMissingChecklist(tour, issues = []) {
  const realIssues = (issues || []).filter((i) => i.step !== "REVIEW" || i.field !== "contentRightsConfirmed");
  if (realIssues.length === 0) {
    return [
      "AI đã điền đủ ảnh & toàn bộ 5 bước — bạn chỉ cần xem lại nội dung, ghim GPS và tích cam kết bản quyền để gửi duyệt.",
    ];
  }
  const checklist = realIssues.slice(0, 3).map((i) => i.message).filter(Boolean);
  if (realIssues.length > 3) {
    checklist.push(`Và ${realIssues.length - 3} mục nhỏ khác trong màn hình sửa tour.`);
  }
  return checklist;
}

/**
 * Xây dựng payload cập nhật 1 trường cụ thể của TourDetailResponse hiện có
 * để nút "Áp dụng ngay" lưu thẳng vào backend mà không làm mất dữ liệu các trường khác.
 */
export async function applyFieldSuggestionToTour({
  tour,
  fieldKey,
  suggestedValue,
  suggestedList = null,
  suggestedPrices = null,
  stopIndex = 0,
  dayIndex = 0,
}) {
  if (!tour?.tourId) throw new Error("Không tìm thấy tour đang mở để áp dụng.");

  if (fieldKey === "prices") {
    if (!suggestedPrices) throw new Error("AI chưa đề xuất bảng giá hợp lệ. Hãy hỏi lại AI.");
    const current = tour.prices || [];
    const body = {
      prices: GUEST_TYPES.map((g) => {
        const existing = current.find((p) => p.guestType === g.key);
        const proposed = suggestedPrices[g.key];
        return {
          guestType: g.key,
          price: proposed != null ? proposed : (existing?.price ?? 0),
          countsTowardSlot: existing ? Boolean(existing.countsTowardSlot) : (g.key === "ADULT" || g.key === "CHILD"),
        };
      }),
      maxGuestsPerSlot: tour.maxGuestsPerSlot ?? null,
      cancellationPolicy: tour.cancellationPolicy || "",
    };
    return providerTourService.savePricing(tour.tourId, body);
  }

  if (["title", "description", "highlights", "priceIncludes", "priceExcludes"].includes(fieldKey)) {
    const body = {
      title: fieldKey === "title" ? sanitizeTourTitle(suggestedValue, tour.title) : tour.title,
      visibility: tour.visibility || "ALL",
      specificUserEmail: tour.visibility === "SPECIFIC_USER" ? tour.specificUserEmail || null : null,
      tourRequestId: tour.tourRequestId ?? null,
      tourFormat: tour.tourFormat || "DAY_TRIP",
      durationMinutes: tour.tourFormat === "DAY_TRIP" ? (tour.durationMinutes ?? null) : null,
      durationDays: tour.tourFormat === "MULTI_DAY" ? (tour.durationDays ?? null) : null,
      durationNights: tour.tourFormat === "MULTI_DAY" ? (tour.durationNights ?? null) : null,
      accommodationIncluded: tour.tourFormat === "MULTI_DAY" ? (tour.accommodationIncluded ?? null) : null,
      accommodation: tour.tourFormat === "MULTI_DAY" ? (tour.accommodation || null) : null,
      regionId: tour.region?.id ?? null,
      themeId: tour.theme?.id ?? null,
      description: fieldKey === "description" ? trimMax(suggestedValue, LIMITS.TEXT.DESCRIPTION) : (tour.description || ""),
      highlights: fieldKey === "highlights"
        ? (
          Array.isArray(suggestedList) && suggestedList.length > 0
            ? suggestedList
            : String(suggestedValue || "").split(/\r?\n/).map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
        ).filter(Boolean).slice(0, LIMITS.HIGHLIGHTS_MAX)
        : (tour.highlights || []),
      images: (tour.images || []).filter((u) => u && u !== tour.coverImageUrl),
      coverImageUrl: tour.coverImageUrl || null,
      priceIncludes: fieldKey === "priceIncludes" ? trimMax(suggestedValue, LIMITS.TEXT.NOTICE) : (tour.priceIncludes || null),
      priceExcludes: fieldKey === "priceExcludes" ? trimMax(suggestedValue, LIMITS.TEXT.NOTICE) : (tour.priceExcludes || null),
      forceMajeure: tour.forceMajeure || null,
      refundPolicy: tour.refundPolicy || null,
      contactInfo: tour.contactInfo || null,
    };
    return providerTourService.saveBasicInfo(tour.tourId, body);
  }

  if (fieldKey === "cancellationPolicy") {
    const body = {
      prices: (tour.prices || []).map((pr) => ({
        guestType: pr.guestType,
        price: pr.price,
        countsTowardSlot: Boolean(pr.countsTowardSlot),
      })),
      maxGuestsPerSlot: tour.maxGuestsPerSlot ?? null,
      cancellationPolicy: trimMax(suggestedValue, LIMITS.TEXT.CANCELLATION),
    };
    return providerTourService.savePricing(tour.tourId, body);
  }

  if (fieldKey.startsWith("stop.")) {
    const subField = fieldKey.slice("stop.".length);
    const stops = (tour.stops || []).map((st, idx) => {
      const nextVal = idx === stopIndex ? String(suggestedValue || "").trim() : undefined;
      return {
        id: st.id || null,
        name: st.name || "",
        shortDescription: subField === "shortDescription" && nextVal !== undefined
          ? trimMax(nextVal, LIMITS.TEXT.STOP_SHORT)
          : (st.shortDescription || ""),
        guestNote: st.guestNote || "",
        imageUrl: st.imageUrl || null,
        videoUrl: st.videoUrl || null,
        videoSource: st.videoUrl ? (st.videoSource || "YOUTUBE") : null,
        culturalContent: subField === "culturalContent" && nextVal !== undefined
          ? trimMax(nextVal, LIMITS.TEXT.CULTURE)
          : (st.culturalContent || ""),
        culturalImages: st.culturalImages || [],
        artifacts: (st.artifacts || []).map((a) => ({
          name: a.name || "",
          imageUrl: a.imageUrl || "",
          shortDescription: a.shortDescription || "",
          videoUrl: a.videoUrl || null,
          videoSource: a.videoUrl ? (a.videoSource || "YOUTUBE") : null,
        })),
        quiz: (st.quiz || []).map((q) => ({
          type: q.type || "MULTIPLE_CHOICE",
          content: q.content || "",
          answers: (q.answers || []).map((a) => ({
            content: a.content || "",
            correct: Boolean(a.correct),
            imageUrl: a.imageUrl || null,
            matchText: a.matchText || null,
          })),
          referenceAnswer: q.referenceAnswer || null,
          explanation: q.explanation || null,
          numberMin: q.numberMin ?? null,
          numberMax: q.numberMax ?? null,
          numberCorrect: q.numberCorrect ?? null,
          numberTolerance: q.numberTolerance ?? null,
          referenceAnswerEn: q.referenceAnswerEn || null,
          referenceAnswerJa: q.referenceAnswerJa || null,
        })),
        experiences: (st.experiences || []).map((e) => ({
          activityName: e.activityName || "",
          checkpointLatitude: e.checkpointLatitude ?? null,
          checkpointLongitude: e.checkpointLongitude ?? null,
          radiusMeters: e.radiusMeters ?? LIMITS.RADIUS_DEFAULT,
          durationSeconds: e.durationSeconds ?? 1200,
          qrToken: e.qrToken || null,
          question: e.question ? {
            type: e.question.type || "TEXT",
            content: e.question.content || "",
            answers: Array.isArray(e.question.answers)
              ? e.question.answers.map((a) => ({
                content: a.content || "",
                correct: Boolean(a.correct),
                imageUrl: a.imageUrl || null,
                matchText: a.matchText || null,
              }))
              : [],
            referenceAnswer: e.question.referenceAnswer ?? "",
            explanation: e.question.explanation || null,
            numberMin: e.question.numberMin ?? null,
            numberMax: e.question.numberMax ?? null,
            numberCorrect: e.question.numberCorrect ?? null,
            numberTolerance: e.question.numberTolerance ?? null,
            referenceAnswerEn: e.question.referenceAnswerEn || null,
            referenceAnswerJa: e.question.referenceAnswerJa || null,
          } : null,
        })),
        latitude: st.latitude ?? null,
        longitude: st.longitude ?? null,
        checkInRadiusMeters: st.checkInRadiusMeters ?? LIMITS.STOP_RADIUS_DEFAULT,
        qrToken: st.qrToken || null,
        thenNow: (st.thenNow || []).map((t) => ({
          thenImageUrl: t.thenImageUrl || "",
          nowImageUrl: t.nowImageUrl || "",
          thenLabel: t.thenLabel || "",
          caption: t.caption || "",
          credit: t.credit || "",
        })),
        funFact: subField === "funFact" && nextVal !== undefined
          ? trimMax(nextVal, 1000)
          : (st.funFact || null),
        timeline: (st.timeline || []).map((t) => ({ period: t.period || "", event: t.event || "" })),
        glossary: (st.glossary || []).map((g) => ({ term: g.term || "", meaning: g.meaning || "" })),
      };
    });
    return providerTourService.saveStops(tour.tourId, { stops });
  }

  if (fieldKey === "itinerary.day") {
    const days = (tour.itinerary || []).map((d, idx) => ({
      title: d.title || null,
      mainActivity: d.mainActivity || null,
      content: idx === dayIndex ? trimMax(suggestedValue, LIMITS.TEXT.DAY_CONTENT) : (d.content || null),
    }));
    if (days.length === 0) {
      days.push({ title: tour.title || "Ngày 1", mainActivity: null, content: trimMax(suggestedValue, LIMITS.TEXT.DAY_CONTENT) });
    }
    return providerTourService.saveItinerary(tour.tourId, { itinerary: days });
  }

  if (fieldKey === "meetingPoint" || fieldKey === "transportation") {
    const body = {
      departureDates: tour.departureDates || [],
      departureTime: tour.departureTime || null,
      meetingPoint: fieldKey === "meetingPoint" ? trimMax(suggestedValue, LIMITS.TEXT.MEETING_POINT) : (tour.meetingPoint || null),
      pickupInfo: tour.pickupInfo || null,
      transportation: fieldKey === "transportation" ? trimMax(suggestedValue, LIMITS.TEXT.TRANSPORTATION) : (tour.transportation || null),
    };
    return providerTourService.saveSchedule(tour.tourId, body);
  }

  throw new Error(`Chưa hỗ trợ áp dụng nhanh cho trường "${fieldKey}".`);
}
