/**
 * Client gọi trực tiếp Google Gemini REST API từ trình duyệt (BYOK).
 * API Key nằm hoàn toàn ở phía client, không gửi qua backend JourneyGo.
 */

import { DEFAULT_GEMINI_MODEL } from "../constants";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const MODEL_LIST_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_GENERATE_TIMEOUT_MS = 90 * 1000;
const DEFAULT_MODELS_TIMEOUT_MS = 15 * 1000;
const modelListCache = new Map(); // apiKey -> { ts, models }

export class GeminiApiError extends Error {
  constructor(message, { status = 0, code = "GEMINI_ERROR", raw = null } = {}) {
    super(message);
    this.name = "GeminiApiError";
    this.status = status;
    this.code = code;
    this.raw = raw;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Đã hủy yêu cầu.", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Đã hủy yêu cầu.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Gọi fetch kèm timeout độc lập nhưng vẫn tôn trọng nút Dừng (outerSignal) của người dùng. */
async function fetchWithTimeout(url, options, { timeoutMs, signal, networkErrorMessage } = {}) {
  if (signal?.aborted) {
    throw new DOMException("Đã hủy yêu cầu.", "AbortError");
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0
    ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs)
    : null;
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new GeminiApiError(
        "Yêu cầu tới Google Gemini quá thời gian chờ. Vui lòng kiểm tra mạng hoặc bấm Thử lại.",
        { code: "TIMEOUT" },
      );
    }
    if (err?.name === "AbortError" || signal?.aborted) {
      throw new DOMException("Đã hủy yêu cầu.", "AbortError");
    }
    throw new GeminiApiError(
      networkErrorMessage || "Không kết nối được tới Google Gemini API. Hãy kiểm tra mạng internet hoặc tường lửa trình duyệt.",
      { code: "NETWORK_ERROR" },
    );
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

/** Chuẩn hóa danh sách lượt chat luân phiên user/model hợp lệ cho Gemini. */
export function normalizeGeminiContents(turns) {
  const normalized = [];
  for (const turn of turns || []) {
    const text = String(turn?.text || "").trim();
    if (!text) continue;
    const role = turn.role === "model" || turn.role === "ASSISTANT" || turn.role === "assistant"
      ? "model"
      : "user";
    if (normalized.length === 0) {
      if (role === "model") continue;
      normalized.push({ role, parts: [{ text }] });
      continue;
    }
    const prev = normalized[normalized.length - 1];
    if (prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${text}`;
    } else {
      normalized.push({ role, parts: [{ text }] });
    }
  }
  return normalized;
}

/** Bóc JSON từ phản hồi văn bản (kể cả khi model vô tình bọc trong ```json ... ```). */
export function parseJsonSafe(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    throw new GeminiApiError("AI trả về nội dung rỗng, không thể đọc dữ liệu JSON.", { code: "EMPTY_JSON" });
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    // Thử cắt từ dấu { hoặc [ đầu tiên tới } hoặc ] cuối cùng
    const firstObj = candidate.indexOf("{");
    const firstArr = candidate.indexOf("[");
    const start = firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr);
    const lastObj = candidate.lastIndexOf("}");
    const lastArr = candidate.lastIndexOf("]");
    const end = Math.max(lastObj, lastArr);
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // Rơi xuống throw bên dưới
      }
    }
    throw new GeminiApiError(
      "AI trả về dữ liệu chưa đúng định dạng JSON. Bạn hãy thử tạo lại tour này.",
      { code: "INVALID_JSON", raw: trimmed.slice(0, 400) },
    );
  }
}

function mapHttpError(status, detail) {
  const lower = String(detail || "").toLowerCase();
  if (status === 400) {
    if (lower.includes("api key") || lower.includes("api_key_invalid")) {
      return new GeminiApiError("API Key không hợp lệ. Vui lòng kiểm tra lại key Google AI Studio.", { status, code: "INVALID_KEY" });
    }
    return new GeminiApiError(
      detail ? `Yêu cầu tới Gemini không hợp lệ: ${detail}` : "Yêu cầu tới Gemini không hợp lệ (HTTP 400).",
      { status, code: "BAD_REQUEST" },
    );
  }
  if (status === 401 || status === 403) {
    return new GeminiApiError(
      "API Key không có quyền truy cập hoặc đã bị vô hiệu hóa. Hãy kiểm tra lại trong Google AI Studio.",
      { status, code: "UNAUTHORIZED" },
    );
  }
  if (status === 404) {
    return new GeminiApiError(
      detail
        ? `Không tìm thấy model đã chọn (${detail}). Hãy bấm "Tải model khả dụng" để chọn đúng model đang mở trên API Key của bạn.`
        : "Không tìm thấy model Gemini đã chọn. Hãy bấm \"Tải model khả dụng\" để lấy danh sách model đang hoạt động.",
      { status, code: "MODEL_NOT_FOUND" },
    );
  }
  if (status === 429) {
    if (/limit:\s*0\b/i.test(lower)) {
      return new GeminiApiError(
        `Model này đang có hạn mức 0 trên gói Free tier (${detail}). Hãy vào Cấu hình AI → bấm "Tải model khả dụng" và thử đổi sang model khác.`,
        { status, code: "QUOTA_ZERO" },
      );
    }
    const shortDetail = detail ? ` (${detail.slice(0, 180)})` : "";
    return new GeminiApiError(
      `API Key đang chạm giới hạn tốc độ / hạn mức miễn phí (429). Vui lòng đợi khoảng 30–60 giây rồi thử lại.${shortDetail}`,
      { status, code: "RATE_LIMIT" },
    );
  }
  if (status >= 500) {
    const shortDetail = detail ? ` (${detail.slice(0, 160)})` : "";
    return new GeminiApiError(
      `Dịch vụ Google Gemini đang tạm quá tải (HTTP ${status}). Vui lòng thử lại sau giây lát hoặc đổi sang model khác trong Cấu hình AI.${shortDetail}`,
      { status, code: "SERVER_ERROR" },
    );
  }
  return new GeminiApiError(detail || `Không thể gọi Gemini API (HTTP ${status}).`, { status });
}

function parseRetryDelayMs(response, data, attempt) {
  const headerSec = Number(response?.headers?.get?.("retry-after"));
  if (Number.isFinite(headerSec) && headerSec > 0) {
    return Math.min(Math.ceil(headerSec * 1000) + 500, 45000);
  }
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];
  for (const d of details) {
    const rawDelay = typeof d?.retryDelay === "string" ? d.retryDelay : "";
    const match = rawDelay.match(/^(\d+(?:\.\d+)?)s$/i);
    if (match) {
      return Math.min(Math.ceil(Number(match[1]) * 1000) + 500, 45000);
    }
  }
  const msg = String(data?.error?.message || "");
  const msgMatch = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (msgMatch) {
    return Math.min(Math.ceil(Number(msgMatch[1]) * 1000) + 500, 45000);
  }
  return Math.min(6000 * (attempt + 1), 30000);
}
function extractGroundingSources(candidate) {
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set();
  const sources = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ uri, title: title || uri });
  }
  return sources.slice(0, 6);
}

/**
 * Gọi Gemini generateContent trực tiếp từ trình duyệt.
 *
 * Lưu ý quan trọng: Không bật đồng thời `useGoogleSearch` và `responseSchema`
 * trong cùng 1 request để tránh lỗi 400 trên một số phiên bản Gemini.
 */
export async function callGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  systemInstruction = "",
  contents = [],
  responseSchema = null,
  expectJson = false,
  useGoogleSearch = false,
  maxOutputTokens = 4096,
  temperature = 0.7,
  signal = undefined,
  timeoutMs = DEFAULT_GENERATE_TIMEOUT_MS,
  maxRetries = 2,
  allowModelFallback = true,
  onRetry = null,
}) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    throw new GeminiApiError("Chưa cấu hình Gemini API Key. Hãy vào mục Cấu hình AI ở cuối thanh bên để nhập key.", {
      code: "MISSING_KEY",
    });
  }

  const primaryModel = String(model || DEFAULT_GEMINI_MODEL).trim().replace(/^models\//, "");
  const normalizedContents = normalizeGeminiContents(contents);
  if (normalizedContents.length === 0) {
    throw new GeminiApiError("Nội dung gửi lên AI đang trống.", { code: "EMPTY_PROMPT" });
  }

  const buildRequestBody = (targetModel, enableSearch) => {
    const reqBody = {
      contents: normalizedContents,
      generationConfig: {
        maxOutputTokens,
      },
    };
    if (systemInstruction && systemInstruction.trim()) {
      reqBody.systemInstruction = { parts: [{ text: systemInstruction.trim() }] };
    }
    const isGemini3OrNewer = /^gemini-[3-9]/i.test(targetModel);
    if (!isGemini3OrNewer && temperature != null) {
      reqBody.generationConfig.temperature = temperature;
    }
    if (responseSchema || expectJson) {
      reqBody.generationConfig.responseMimeType = "application/json";
      if (responseSchema) {
        reqBody.generationConfig.responseSchema = responseSchema;
      }
    } else if (enableSearch) {
      reqBody.tools = [{ google_search: {} }];
    }
    return reqBody;
  };

  const executeOnModel = async (targetModel, retriesForModel) => {
    let searchEnabled = Boolean(useGoogleSearch && !responseSchema && !expectJson);
    const url = `${GEMINI_BASE_URL}/models/${encodeURIComponent(targetModel)}:generateContent`;

    for (let attempt = 0; attempt <= retriesForModel; attempt += 1) {
      const body = buildRequestBody(targetModel, searchEnabled);
      let response;
      try {
        response = await fetchWithTimeout(
          url,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": cleanKey,
            },
            body: JSON.stringify(body),
          },
          { timeoutMs, signal },
        );
      } catch (err) {
        if (err?.code === "TIMEOUT" && attempt < retriesForModel) {
          const delayMs = 2000 * (attempt + 1);
          onRetry?.({ attempt: attempt + 1, delayMs, reason: "timeout", model: targetModel });
          await sleep(delayMs, signal);
          continue;
        }
        throw err;
      }

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = data?.error?.message || "";

        // Nếu bật google_search bị từ chối (400) hoặc hết hạn mức grounding trên Free tier (429) -> tắt search và thử lại ngay
        if (searchEnabled && (response.status === 400 || response.status === 429)) {
          searchEnabled = false;
          onRetry?.({ attempt: attempt + 1, delayMs: 1000, reason: "disable_search", model: targetModel });
          await sleep(1000, signal);
          continue;
        }

        // Lỗi tạm thời phía Google (500/502/503/504) -> tự thử lại với giãn cách tăng dần
        if ((response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504) && attempt < retriesForModel) {
          const delayMs = 3000 * (attempt + 1);
          onRetry?.({ attempt: attempt + 1, delayMs, reason: "server_busy", status: response.status, model: targetModel });
          await sleep(delayMs, signal);
          continue;
        }

        if (response.status === 429 && attempt < retriesForModel && !/limit:\s*0\b/i.test(detail)) {
          const delayMs = parseRetryDelayMs(response, data, attempt);
          onRetry?.({ attempt: attempt + 1, delayMs, reason: "rate_limit", model: targetModel });
          await sleep(delayMs, signal);
          continue;
        }

        throw mapHttpError(response.status, detail);
      }

      const candidate = data?.candidates?.[0];
      const finishReason = candidate?.finishReason || "";
      if (finishReason === "SAFETY") {
        throw new GeminiApiError(
          "Nội dung bị bộ lọc an toàn của Gemini từ chối. Hãy điều chỉnh lại câu lệnh rõ ràng và phù hợp hơn.",
          { code: "SAFETY" },
        );
      }

      const parts = candidate?.content?.parts || [];
      const text = parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("").trim();
      if (!text) {
        throw new GeminiApiError("Gemini không trả về nội dung phản hồi. Vui lòng thử lại.", { code: "EMPTY_RESPONSE" });
      }

      const sources = extractGroundingSources(candidate);
      let json = null;
      if (responseSchema || expectJson) {
        try {
          json = parseJsonSafe(text);
        } catch (jsonErr) {
          if (attempt < retriesForModel) {
            onRetry?.({ attempt: attempt + 1, delayMs: 1500, reason: "invalid_json", model: targetModel });
            await sleep(1500, signal);
            continue;
          }
          throw jsonErr;
        }
      }
      return {
        text,
        json,
        sources,
        modelUsed: targetModel,
        finishReason,
        usage: data?.usageMetadata || null,
      };
    }

    throw new GeminiApiError("Vượt số lần thử lại kết nối Gemini API.", { status: 503, code: "SERVER_ERROR" });
  };

  try {
    return await executeOnModel(primaryModel, maxRetries);
  } catch (primaryErr) {
    const canFallback = allowModelFallback
      && (primaryErr?.code === "SERVER_ERROR" || primaryErr?.code === "QUOTA_ZERO" || primaryErr?.code === "MODEL_NOT_FOUND");
    if (!canFallback || signal?.aborted) {
      throw primaryErr;
    }

    // Tự tìm tối đa 2 model dự phòng khác đang mở trên cùng API Key khi model chính bị quá tải 503 / 404 / hết hạn mức 0
    let fallbackCandidates = [];
    try {
      const available = await listAvailableGeminiModels({ apiKey: cleanKey, signal });
      fallbackCandidates = available
        .map((m) => m.id)
        .filter((id) => id !== primaryModel)
        .slice(0, 2);
    } catch {
      throw primaryErr;
    }

    let lastErr = primaryErr;
    for (const fallbackModel of fallbackCandidates) {
      if (signal?.aborted) throw primaryErr;
      try {
        onRetry?.({ attempt: 1, delayMs: 1500, reason: "fallback_model", fallbackModel, model: primaryModel });
        await sleep(1500, signal);
        return await executeOnModel(fallbackModel, 1);
      } catch (fbErr) {
        if (fbErr?.name === "AbortError") throw fbErr;
        lastErr = fbErr;
      }
    }

    throw lastErr;
  }
}

/**
 * Lấy danh sách model Gemini thực tế đang khả dụng với API Key hiện tại (hỗ trợ generateContent).
 * Tránh tình trạng hardcode tên model cũ bị Google ngừng hỗ trợ (404).
 */
export async function listAvailableGeminiModels({ apiKey, signal, forceRefresh = false } = {}) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    throw new GeminiApiError("Vui lòng nhập Gemini API Key trước khi tải danh sách model.", { code: "MISSING_KEY" });
  }

  const cached = modelListCache.get(cleanKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < MODEL_LIST_CACHE_TTL_MS) {
    return cached.models;
  }

  const response = await fetchWithTimeout(
    `${GEMINI_BASE_URL}/models?pageSize=100`,
    {
      method: "GET",
      headers: {
        "x-goog-api-key": cleanKey,
      },
    },
    {
      timeoutMs: DEFAULT_MODELS_TIMEOUT_MS,
      signal,
      networkErrorMessage: "Không kết nối được tới Google Gemini API để lấy danh sách model.",
    },
  );

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw mapHttpError(response.status, data?.error?.message || "");
  }

  const rawModels = Array.isArray(data?.models) ? data.models : [];
  const filtered = rawModels
    .filter((m) => {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (!methods.includes("generateContent")) return false;
      const id = String(m?.name || "").replace(/^models\//, "");
      if (!id.toLowerCase().startsWith("gemini-")) return false;
      // Loại các model chuyên biệt không dùng sinh text/JSON (imagen, tts, robotics, embedding...)
      if (/(embedding|imagen|veo|tts|audio|live|robotics|computer-use|aqa)/i.test(id)) return false;
      return true;
    })
    .map((m) => {
      const id = String(m.name || "").replace(/^models\//, "");
      return {
        id,
        label: m.displayName ? `${m.displayName} (${id})` : id,
        description: m.description || "Model khả dụng trực tiếp từ API Key của bạn.",
      };
    });

  // Ưu tiên đưa model flash mới nhất lên đầu (nhanh & hạn mức Free tier tốt)
  const score = (id) => {
    const low = id.toLowerCase();
    let s = 0;
    const verMatch = low.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (verMatch) s += Number(verMatch[1]) * 100 + Number(verMatch[2] || 0) * 10;
    if (low.includes("flash-lite")) s += 35;
    else if (low.includes("flash")) s += 30;
    else if (low.includes("pro")) s += 15;
    if (low.includes("preview") || low.includes("exp")) s -= 8;
    if (low.includes("latest")) s += 5;
    return s;
  };

  filtered.sort((a, b) => score(b.id) - score(a.id));
  modelListCache.set(cleanKey, { ts: Date.now(), models: filtered });
  return filtered;
}

/**
 * Kiểm tra API Key và model bằng 1 request siêu nhẹ.
 * Nếu model đang chọn trả 404, tự dò danh sách model khả dụng trên chính API Key đó và thử kết nối.
 */
export async function testGeminiConnection({ apiKey, model }) {
  const started = Date.now();
  let availableModels = [];

  try {
    availableModels = await listAvailableGeminiModels({ apiKey, forceRefresh: true });
  } catch (err) {
    // Nếu lỗi sai key / không có quyền (400/401/403) thì báo ngay
    if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
      throw err;
    }
  }

  const cleanModel = String(model || "").trim().replace(/^models\//, "");
  const tryOrder = [];
  if (cleanModel) tryOrder.push(cleanModel);
  for (const m of availableModels) {
    if (!tryOrder.includes(m.id)) tryOrder.push(m.id);
  }

  let lastError = null;
  // Thử tối đa 3 ứng viên: model đang chọn + tối đa 2 model khả dụng đứng đầu
  for (const candidateModel of tryOrder.slice(0, 3)) {
    try {
      const res = await callGemini({
        apiKey,
        model: candidateModel,
        contents: [{ role: "user", text: "Chỉ trả lời đúng 1 chữ: OK" }],
        maxOutputTokens: 16,
        temperature: 0,
        maxRetries: 0,
        allowModelFallback: false,
      });
      return {
        ok: true,
        model: candidateModel,
        autoSwitchedFrom: candidateModel !== cleanModel ? cleanModel : null,
        availableModels,
        reply: res.text,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      lastError = err;
      // Chỉ fallback sang model khác khi model cũ không tồn tại (404)
      if (err?.code !== "MODEL_NOT_FOUND") {
        throw err;
      }
    }
  }

  throw lastError || new GeminiApiError("Không tìm thấy model Gemini khả dụng cho API Key này.", { status: 404, code: "MODEL_NOT_FOUND" });
}
