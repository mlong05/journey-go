"use client";

import {
  DEFAULT_MOD_GEMINI_MODEL,
  DEFAULT_MODERATION_RUBRIC,
  MAX_RUBRIC_CHARS,
  MIN_RUBRIC_CHARS,
  MOD_AI_CHAT_STORAGE_PREFIX,
  MOD_AI_CONFIG_STORAGE_PREFIX,
  MOD_AI_PRECHECK_CACHE_PREFIX,
  MOD_AI_RUBRIC_STORAGE_PREFIX,
} from "../constants";

const REQUIRED_CRITERIA_MATCHERS = [
  { key: "interactive", label: "Tính tương tác", pattern: /(tương tác|tuong tac|interactive|thực hành|thuc hanh)/i },
  { key: "localExpertise", label: "Tính bản địa", pattern: /(bản địa|ban dia|localexpertise|nghệ nhân|nghe nhan|địa phương|dia phuong)/i },
  { key: "storytelling", label: "Tính câu chuyện", pattern: /(câu chuyện|cau chuyen|storytelling|chủ đề|chu de)/i },
  { key: "culturalRatio", label: "Tỷ trọng văn hóa > 50%", pattern: /(tỷ trọng văn hóa|ty trong van hoa|culturalratio|văn hóa|van hoa)/i },
  { key: "authenticMedia", label: "Hình ảnh / video trực quan", pattern: /(hình ảnh|hinh anh|video|authenticmedia|trực quan|truc quan)/i },
];

/**
 * Kiểm tra tính hợp lệ của bộ quy tắc kiểm duyệt (Rubric) trước khi lưu/nạp file:
 * 1) Không rỗng, không chứa dữ liệu nhị phân / lỗi mã hóa UTF-8 (file giả đuôi .txt/.md)
 * 2) Độ dài hợp lý: từ MIN_RUBRIC_CHARS (80) đến MAX_RUBRIC_CHARS (18.000) ký tự
 * 3) Bao phủ đủ 5 tiêu chí kiểm duyệt bắt buộc của JourneyGo
 */
export function validateRubricContent(rawText) {
  const raw = typeof rawText === "string" ? rawText : "";
  const trimmed = raw.trim();
  const errors = [];

  if (!trimmed) {
    return {
      valid: false,
      errors: ["Nội dung bộ quy tắc không được để trống."],
      missingCriteria: REQUIRED_CRITERIA_MATCHERS.map(({ key, label }) => ({ key, label })),
      charCount: 0,
    };
  }

  // Phát hiện file nhị phân (PDF/DOCX/ảnh đổi đuôi thành .txt/.md)
  const hasNullByte = raw.includes("\u0000");
  const replacementCount = (raw.match(/\uFFFD/g) || []).length;
  if (hasNullByte || replacementCount >= 3) {
    return {
      valid: false,
      errors: ["File chứa dữ liệu nhị phân hoặc sai bảng mã UTF-8. Vui lòng dùng file văn bản thuần .md hoặc .txt."],
      missingCriteria: [],
      charCount: trimmed.length,
    };
  }

  if (trimmed.length < MIN_RUBRIC_CHARS) {
    errors.push(`Bộ quy tắc quá ngắn (hiện có ${trimmed.length} ký tự, cần tối thiểu ${MIN_RUBRIC_CHARS} ký tự).`);
  }

  if (trimmed.length > MAX_RUBRIC_CHARS) {
    errors.push(`Bộ quy tắc vượt quá giới hạn ${MAX_RUBRIC_CHARS.toLocaleString("vi-VN")} ký tự — hãy rút gọn để AI đọc trọn vẹn.`);
  }

  const missingCriteria = REQUIRED_CRITERIA_MATCHERS
    .filter((c) => !c.pattern.test(trimmed))
    .map(({ key, label }) => ({ key, label }));

  if (missingCriteria.length > 0) {
    errors.push(
      `Bộ quy tắc đang thiếu ${missingCriteria.length}/5 tiêu chí bắt buộc của JourneyGo: ${missingCriteria.map((c) => c.label).join(", ")}.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    missingCriteria,
    charCount: trimmed.length,
  };
}

const DEFAULT_CONFIG = {
  apiKey: "",
  model: DEFAULT_MOD_GEMINI_MODEL,
  customModel: "",
  updatedAt: null,
};

const DEFAULT_RUBRIC_RECORD = {
  content: DEFAULT_MODERATION_RUBRIC,
  fileName: "tieu-chuan-kiem-duyet-journeygo.md",
  isCustom: false,
  updatedAt: null,
};

function normalizeUserKey(userId) {
  return userId != null && String(userId).trim() !== "" ? String(userId).trim() : "anonymous";
}

/** Lấy tên model thực tế cần gọi lên Gemini API. */
export function resolveModActiveModel(config) {
  if (!config) return DEFAULT_MOD_GEMINI_MODEL;
  if (config.model === "__custom__") {
    return (config.customModel || "").trim() || DEFAULT_MOD_GEMINI_MODEL;
  }
  return (config.model || "").trim() || DEFAULT_MOD_GEMINI_MODEL;
}

/** Đọc cấu hình Gemini API Key của Moderator từ localStorage. */
export function loadModeratorAiConfig(userId) {
  if (typeof window === "undefined") return { ...DEFAULT_CONFIG };
  const key = `${MOD_AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" && parsed.model ? parsed.model : DEFAULT_MOD_GEMINI_MODEL,
      customModel: typeof parsed.customModel === "string" ? parsed.customModel : "",
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** Lưu cấu hình Gemini API Key của Moderator vào localStorage. */
export function saveModeratorAiConfig(userId, nextConfig) {
  const merged = {
    ...DEFAULT_CONFIG,
    ...nextConfig,
    apiKey: String(nextConfig?.apiKey || "").trim(),
    customModel: String(nextConfig?.customModel || "").trim(),
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const key = `${MOD_AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // Bỏ qua lỗi quota / private mode
    }
  }
  return merged;
}

/** Xóa API Key của Moderator khỏi localStorage. */
export function clearModeratorAiConfig(userId) {
  if (typeof window !== "undefined") {
    const key = `${MOD_AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Bỏ qua
    }
  }
  return { ...DEFAULT_CONFIG };
}

/** Đọc bộ quy tắc kiểm duyệt (Rubric) từ localStorage (mặc định trả bộ tiêu chuẩn JourneyGo). */
export function loadModeratorRubric(userId) {
  if (typeof window === "undefined") return { ...DEFAULT_RUBRIC_RECORD };
  const key = `${MOD_AI_RUBRIC_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...DEFAULT_RUBRIC_RECORD };
    const parsed = JSON.parse(raw);
    const content = typeof parsed.content === "string" && parsed.content.trim()
      ? parsed.content.slice(0, MAX_RUBRIC_CHARS)
      : DEFAULT_MODERATION_RUBRIC;
    return {
      content,
      fileName: typeof parsed.fileName === "string" && parsed.fileName.trim()
        ? parsed.fileName.trim()
        : DEFAULT_RUBRIC_RECORD.fileName,
      isCustom: Boolean(parsed.isCustom),
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { ...DEFAULT_RUBRIC_RECORD };
  }
}

/** Lưu bộ quy tắc kiểm duyệt vào localStorage. */
export function saveModeratorRubric(userId, { content, fileName = "" } = {}) {
  const trimmed = String(content || "").trim().slice(0, MAX_RUBRIC_CHARS);
  const effectiveContent = trimmed || DEFAULT_MODERATION_RUBRIC;
  const isCustom = effectiveContent !== DEFAULT_MODERATION_RUBRIC.trim();
  const record = {
    content: effectiveContent,
    fileName: String(fileName || "").trim() || (isCustom ? "bo-quy-tac-kiem-duyet.md" : DEFAULT_RUBRIC_RECORD.fileName),
    isCustom,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const key = `${MOD_AI_RUBRIC_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.setItem(key, JSON.stringify(record));
    } catch {
      // Bỏ qua
    }
  }
  return record;
}

/** Khôi phục bộ quy tắc kiểm duyệt về chuẩn mặc định của JourneyGo. */
export function resetModeratorRubric(userId) {
  if (typeof window !== "undefined") {
    const key = `${MOD_AI_RUBRIC_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Bỏ qua
    }
  }
  return { ...DEFAULT_RUBRIC_RECORD };
}

/** Cache nhẹ kết quả tiền kiểm trong sessionStorage theo tourId + signature (tránh gọi lại Gemini khi đóng/mở ngăn kéo). */
export function loadCachedPrecheck(tourId, signature) {
  if (typeof window === "undefined" || !tourId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${MOD_AI_PRECHECK_CACHE_PREFIX}${tourId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (signature && parsed.signature !== signature) return null;
    return parsed.result || null;
  } catch {
    return null;
  }
}

export function saveCachedPrecheck(tourId, signature, result) {
  if (typeof window === "undefined" || !tourId || !result) return;
  try {
    window.sessionStorage.setItem(
      `${MOD_AI_PRECHECK_CACHE_PREFIX}${tourId}`,
      JSON.stringify({ signature: signature || "", result, cachedAt: new Date().toISOString() }),
    );
  } catch {
    // Bỏ qua lỗi quota sessionStorage
  }
}

export function clearCachedPrecheck(tourId) {
  if (typeof window === "undefined" || !tourId) return;
  try {
    window.sessionStorage.removeItem(`${MOD_AI_PRECHECK_CACHE_PREFIX}${tourId}`);
  } catch {
    // Bỏ qua
  }
}

const MAX_CHAT_TOURS = 30;
const MAX_CHAT_MESSAGES_PER_TOUR = 50;

function readChatMap(userId) {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${MOD_AI_CHAT_STORAGE_PREFIX}${normalizeUserKey(userId)}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeChatMap(userId, map) {
  if (typeof window === "undefined") return;
  try {
    // Giữ tối đa MAX_CHAT_TOURS tour mới tương tác nhất (LRU) để không phình localStorage
    const entries = Object.entries(map || {})
      .sort((a, b) => String(b[1]?.updatedAt || "").localeCompare(String(a[1]?.updatedAt || "")))
      .slice(0, MAX_CHAT_TOURS);
    window.localStorage.setItem(
      `${MOD_AI_CHAT_STORAGE_PREFIX}${normalizeUserKey(userId)}`,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Bỏ qua lỗi quota / private mode
  }
}

/** Đọc lịch sử chat hỏi đáp của Moderator cho 1 tour cụ thể (giữ nguyên qua F5). */
export function loadModeratorTourChat(userId, tourId) {
  if (!tourId) return [];
  const map = readChatMap(userId);
  const entry = map[String(tourId)];
  return Array.isArray(entry?.messages) ? entry.messages : [];
}

/** Lưu lịch sử chat hỏi đáp của Moderator cho 1 tour cụ thể vào localStorage. */
export function saveModeratorTourChat(userId, tourId, messages = []) {
  if (!tourId) return [];
  const trimmed = (Array.isArray(messages) ? messages : []).slice(-MAX_CHAT_MESSAGES_PER_TOUR);
  const map = readChatMap(userId);
  map[String(tourId)] = {
    updatedAt: new Date().toISOString(),
    messages: trimmed,
  };
  writeChatMap(userId, map);
  return trimmed;
}

/** Xóa lịch sử chat của 1 tour cụ thể. */
export function clearModeratorTourChat(userId, tourId) {
  if (!tourId) return;
  const map = readChatMap(userId);
  delete map[String(tourId)];
  writeChatMap(userId, map);
}
