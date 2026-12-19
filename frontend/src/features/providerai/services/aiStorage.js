"use client";

import {
  AI_CONFIG_STORAGE_PREFIX,
  AI_TOUR_IDS_STORAGE_PREFIX,
  AI_DB_NAME,
  AI_DB_STORE,
  AI_DB_VERSION,
  DEFAULT_GEMINI_MODEL,
} from "../constants";

const DEFAULT_CONFIG = {
  apiKey: "",
  model: DEFAULT_GEMINI_MODEL,
  customModel: "",
  useSearchGrounding: false,
  updatedAt: null,
};

const EMPTY_WORKSPACE = {
  messages: [],
  sessions: [],
  activeSessionId: null,
  batches: [],
  activeBatchId: null,
  styleSampleIds: [],
  pendingJob: null,
  updatedAt: null,
};

const memoryFallback = new Map();

function normalizeUserKey(userId) {
  return userId != null && String(userId).trim() !== "" ? String(userId).trim() : "anonymous";
}

/** Lấy tên model thực tế cần gọi lên Gemini API. */
export function resolveActiveModel(config) {
  if (!config) return DEFAULT_GEMINI_MODEL;
  if (config.model === "__custom__") {
    return (config.customModel || "").trim() || DEFAULT_GEMINI_MODEL;
  }
  return (config.model || "").trim() || DEFAULT_GEMINI_MODEL;
}

/** Đọc cấu hình API Key từ localStorage (namespace theo userId). */
export function loadAiConfig(userId) {
  if (typeof window === "undefined") return { ...DEFAULT_CONFIG };
  const key = `${AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" && parsed.model ? parsed.model : DEFAULT_GEMINI_MODEL,
      customModel: typeof parsed.customModel === "string" ? parsed.customModel : "",
      useSearchGrounding: Boolean(parsed.useSearchGrounding),
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** Lưu cấu hình API Key vào localStorage trên máy người dùng (không gửi về server). */
export function saveAiConfig(userId, nextConfig) {
  const merged = {
    ...DEFAULT_CONFIG,
    ...nextConfig,
    apiKey: String(nextConfig?.apiKey || "").trim(),
    customModel: String(nextConfig?.customModel || "").trim(),
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    const key = `${AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // Bỏ qua lỗi quota / private mode
    }
  }
  return merged;
}

/** Xóa API Key khỏi localStorage. */
export function clearAiConfig(userId) {
  if (typeof window !== "undefined") {
    const key = `${AI_CONFIG_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Bỏ qua
    }
  }
  return { ...DEFAULT_CONFIG };
}

/** Đọc danh sách tourId do AI tạo từ localStorage (đồng bộ tức thì để gắn nhãn AI trên danh sách & wizard). */
export function loadAiTourIds(userId) {
  if (typeof window === "undefined") return [];
  const key = `${AI_TOUR_IDS_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(Number).filter(Number.isFinite) : [];
  } catch {
    return [];
  }
}

/** Ghi thêm một hoặc nhiều tourId do AI tạo vào localStorage. */
export function saveAiTourIds(userId, ids = []) {
  const unique = [...new Set((ids || []).map(Number).filter(Number.isFinite))];
  if (typeof window !== "undefined") {
    const key = `${AI_TOUR_IDS_STORAGE_PREFIX}${normalizeUserKey(userId)}`;
    try {
      window.localStorage.setItem(key, JSON.stringify(unique));
    } catch {
      // Bỏ qua
    }
  }
  return unique;
}

// ── IndexedDB cho phiên làm việc (lịch sử chat + danh sách lô tour AI) ───────

function openDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(AI_DB_NAME, AI_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AI_DB_STORE)) {
          db.createObjectStore(AI_DB_STORE, { keyPath: "userKey" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAiWorkspace(userId) {
  const userKey = normalizeUserKey(userId);
  const db = await openDb();
  if (!db) {
    return memoryFallback.get(userKey) || { ...EMPTY_WORKSPACE };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AI_DB_STORE, "readonly");
      const store = tx.objectStore(AI_DB_STORE);
      const req = store.get(userKey);
      req.onsuccess = () => {
        const record = req.result;
        db.close();
        if (!record) {
          resolve({ ...EMPTY_WORKSPACE });
          return;
        }
        const rawSessions = Array.isArray(record.sessions) ? record.sessions : [];
        const legacyMessages = Array.isArray(record.messages) ? record.messages : [];
        let sessions = rawSessions;
        let activeSessionId = record.activeSessionId || null;

        // Tự động chuyển dữ liệu hội thoại cũ (chỉ có mảng messages) thành 1 phiên để không mất lịch sử
        if (sessions.length === 0 && legacyMessages.length > 0) {
          const firstUser = legacyMessages.find((m) => m?.role === "USER" && m?.content);
          const legacyId = "session-migrated";
          sessions = [{
            id: legacyId,
            title: firstUser ? String(firstUser.content).slice(0, 60) : "Phiên trò chuyện trước",
            createdAt: legacyMessages[0]?.createdAt || record.updatedAt || new Date().toISOString(),
            updatedAt: record.updatedAt || new Date().toISOString(),
            messages: legacyMessages,
          }];
          activeSessionId = legacyId;
        }

        const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
        resolve({
          messages: activeSession ? (activeSession.messages || []) : [],
          sessions,
          activeSessionId,
          batches: Array.isArray(record.batches) ? record.batches : [],
          activeBatchId: record.activeBatchId || null,
          styleSampleIds: Array.isArray(record.styleSampleIds) ? record.styleSampleIds : [],
          pendingJob: record.pendingJob && typeof record.pendingJob === "object" ? record.pendingJob : null,
          updatedAt: record.updatedAt || null,
        });
      };
      req.onerror = () => {
        db.close();
        resolve({ ...EMPTY_WORKSPACE });
      };
    } catch {
      db.close();
      resolve({ ...EMPTY_WORKSPACE });
    }
  });
}

export async function saveAiWorkspace(userId, workspace) {
  const userKey = normalizeUserKey(userId);
  const sessions = (Array.isArray(workspace?.sessions) ? workspace.sessions : [])
    .slice(0, 25)
    .map((s) => ({
      ...s,
      messages: Array.isArray(s?.messages) ? s.messages.slice(-80) : [],
    }));
  const activeSessionId = workspace?.activeSessionId || null;
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const payload = {
    userKey,
    messages: activeSession ? activeSession.messages : [],
    sessions,
    activeSessionId,
    batches: Array.isArray(workspace?.batches) ? workspace.batches.slice(0, 15) : [],
    activeBatchId: workspace?.activeBatchId || null,
    styleSampleIds: Array.isArray(workspace?.styleSampleIds) ? workspace.styleSampleIds : [],
    pendingJob: workspace?.pendingJob && typeof workspace.pendingJob === "object" ? workspace.pendingJob : null,
    updatedAt: new Date().toISOString(),
  };

  const db = await openDb();
  if (!db) {
    memoryFallback.set(userKey, payload);
    return payload;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AI_DB_STORE, "readwrite");
      const store = tx.objectStore(AI_DB_STORE);
      store.put(payload);
      tx.oncomplete = () => {
        db.close();
        resolve(payload);
      };
      tx.onerror = () => {
        db.close();
        memoryFallback.set(userKey, payload);
        resolve(payload);
      };
    } catch {
      db.close();
      memoryFallback.set(userKey, payload);
      resolve(payload);
    }
  });
}

export async function clearAiWorkspace(userId) {
  return saveAiWorkspace(userId, EMPTY_WORKSPACE);
}
