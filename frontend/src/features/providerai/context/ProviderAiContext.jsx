"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { catalogService, providerTourService } from "@/features/tourwizard/services/providerTourService";
import { INTERNAL_MAX_BATCH_SAFETY, REVIEW_FIELD_OPTIONS } from "../constants";
import {
  clearAiConfig,
  clearAiWorkspace,
  loadAiConfig,
  loadAiTourIds,
  loadAiWorkspace,
  resolveActiveModel,
  saveAiConfig,
  saveAiTourIds,
  saveAiWorkspace,
} from "../services/aiStorage";
import { callGemini } from "../services/geminiClient";
import {
  buildDirectSingleTourPrompt,
  buildPlanExtractionPrompt,
  buildResearchOutlinePrompt,
  buildReviewAssistantSystemPrompt,
  buildSingleTourPrompt,
  buildStyleReferenceSummary,
  buildTourDesignerSystemPrompt,
  FIELD_REWRITE_SCHEMA,
  SINGLE_TOUR_SCHEMA,
  TOUR_PLAN_SCHEMA,
} from "../services/tourAiPrompts";
import {
  applyFieldSuggestionToTour,
  isFieldEditableForTour,
  parseSafePrice,
  saveGeneratedTourAsDraft,
} from "../services/tourDraftPersister";

const ProviderAiContext = createContext(null);
const AI_BROADCAST_CHANNEL_NAME = "jg_provider_ai_channel_v1";
const TAB_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const PENDING_JOB_TTL_MS = 15 * 60 * 1000;

function isFreshPendingJob(job) {
  if (!job || typeof job !== "object" || !String(job.prompt || "").trim()) return false;
  const started = Date.parse(job.startedAt || "");
  if (!Number.isFinite(started)) return false;
  return Date.now() - started < PENDING_JOB_TTL_MS;
}

/** Gộp danh sách theo id (ưu tiên bản mới hơn trong primary, giữ lại toàn bộ mục cũ từ secondary). */
function mergeById(primary = [], secondary = []) {
  const seen = new Set();
  const merged = [];
  for (const item of [...(primary || []), ...(secondary || [])]) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

function notifyOtherTabs(userId, kind = "workspace") {
  if (typeof window === "undefined" || typeof window.BroadcastChannel !== "function") return;
  try {
    const ch = new window.BroadcastChannel(AI_BROADCAST_CHANNEL_NAME);
    ch.postMessage({ senderId: TAB_INSTANCE_ID, userId: String(userId ?? "anonymous"), kind });
    ch.close();
  } catch {
    // Trình duyệt không hỗ trợ hoặc hạn chế BroadcastChannel
  }
}

function makeId(prefix = "id") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Nhận diện nhanh lệnh chỉ yêu cầu tạo 1 tour để tối ưu còn đúng 1 lượt gọi Gemini API (tránh 429 trên Free tier). */
export function isSingleTourRequest(promptText) {
  const text = String(promptText || "").trim();
  // Nếu có số lượng >= 2 (vd: "3 tour", "20 tour", "hai tour", "2)") -> đa tour
  if (/(?:^|[\s,(:])([2-9]|[1-9]\d+|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|nhiều|các|vài)\s+tour(?=$|[\s,.;:!?])/i.test(text)) return false;
  if (/(?:^|[\s,(])2\s*[).:-]/.test(text)) return false;
  // Nếu liệt kê từ 2 cụm "tour" trở lên nối bằng "và" / "," / ";" / "+" (vd: "tạo tour đi Huế và tour đi Đà Nẵng") -> đa tour
  const tourMentions = text.match(/\btour\b/gi) || [];
  if (tourMentions.length >= 2 && /(?:(?:^|\s)và(?:\s|$)|,|;|\+)/i.test(text)) return false;
  // Mặc định nếu không yêu cầu nhiều tour (vd: "tạo tour đi hà giang", "1 tour...") -> 1 tour
  return true;
}

/** Ngủ có hỗ trợ hủy tức thì qua AbortSignal (tránh bấm Dừng vẫn phải đợi hết 4 giây). */
function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Đã dừng tạo tour.", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Đã dừng tạo tour.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Đọc giá trị hiện tại của một trường trên TourDetailResponse để gửi làm context sửa nội dung.
 */
export function getTourFieldCurrentValue(tour, fieldKey, stopIndex = 0, dayIndex = 0) {
  if (!tour || !fieldKey) return "";
  switch (fieldKey) {
    case "title":
      return tour.title || "";
    case "description":
      return tour.description || "";
    case "highlights":
      return (tour.highlights || []).join("\n");
    case "priceIncludes":
      return tour.priceIncludes || "";
    case "priceExcludes":
      return tour.priceExcludes || "";
    case "cancellationPolicy":
      return tour.cancellationPolicy || "";
    case "prices":
      return (tour.prices || [])
        .map((p) => `${p.label || p.guestType}${p.ageRange ? ` (${p.ageRange})` : ""}: ${p.price == null ? "chưa nhập" : `${Number(p.price).toLocaleString("vi-VN")}đ`}`)
        .join("\n");
    case "stop.shortDescription":
      return tour.stops?.[stopIndex]?.shortDescription || "";
    case "stop.culturalContent":
      return tour.stops?.[stopIndex]?.culturalContent || "";
    case "stop.funFact":
      return tour.stops?.[stopIndex]?.funFact || "";
    case "itinerary.day":
      return tour.itinerary?.[dayIndex]?.content || "";
    case "meetingPoint":
      return tour.meetingPoint || "";
    case "transportation":
      return tour.transportation || "";
    default:
      return "";
  }
}

export function ProviderAiProvider({ userId, userName, children }) {
  const [config, setConfig] = useState(() => loadAiConfig(userId));
  const [storedAiTourIds, setStoredAiTourIds] = useState(() => loadAiTourIds(userId));
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [batches, setBatches] = useState([]);
  const [activeBatchId, setActiveBatchId] = useState(null);
  const [styleSampleIds, setStyleSampleIds] = useState([]);

  // UI state dùng chung trong toàn bộ /provider/*
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState("chat"); // "chat" | "batches"
  const [draftPrompt, setDraftPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [runningBatchId, setRunningBatchId] = useState(null);
  const [statusText, setStatusText] = useState("");
  const [resumedNotice, setResumedNotice] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [applyingId, setApplyingId] = useState(null);

  // Ngữ cảnh tour đang mở trong TourWizard
  const [activeTour, setActiveTour] = useState(null);
  const [activeStep, setActiveStep] = useState(null);
  const onActiveTourPatchedRef = useRef(null);
  const flushActiveTourRef = useRef(null);
  const abortRef = useRef(null);
  const styleSummaryCacheRef = useRef({ key: "", text: "" });
  const providerInstanceIdRef = useRef(makeId("provider"));
  const workspaceVersionRef = useRef(0);
  const loadSeqRef = useRef(0);
  const activeUserIdRef = useRef(userId);
  const initialLoadDoneRef = useRef(false);
  const saveQueueRef = useRef(Promise.resolve());
  const resumedJobRef = useRef(false);
  const workspaceRef = useRef({
    sessions: [],
    activeSessionId: null,
    batches: [],
    activeBatchId: null,
    styleSampleIds: [],
    pendingJob: null,
  });

  const messages = useMemo(() => {
    const current = sessions.find((s) => s.id === activeSessionId);
    return current?.messages || [];
  }, [sessions, activeSessionId]);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const reloadFromLocalStores = useCallback(async () => {
    // Chờ auth nạp xong userId thật của đối tác — không nạp/ghi đè bằng "anonymous" gây race condition mất lịch sử khi F5
    if (userId == null || String(userId).trim() === "") {
      return;
    }
    const seq = ++loadSeqRef.current;
    const targetUserId = userId;
    setStoredAiTourIds(loadAiTourIds(targetUserId));
    const versionBefore = workspaceVersionRef.current;
    const ws = await loadAiWorkspace(targetUserId);
    // Bỏ qua kết quả đọc cũ nếu userId vừa đổi hoặc đã có lần nạp mới hơn
    if (seq !== loadSeqRef.current || activeUserIdRef.current !== targetUserId) {
      return;
    }
    let loadedBatches = ws.batches || [];
    const loadedSessions = ws.sessions || [];
    const rawPendingJob = ws.pendingJob || null;
    const validPendingJob = isFreshPendingJob(rawPendingJob) && Boolean(loadAiConfig(userId)?.apiKey?.trim())
      ? rawPendingJob
      : null;

    // Nếu trong lúc đang đọc IndexedDB mà tab này vừa có thay đổi mới hơn (workspaceVersion tăng)
    // → GỘP dữ liệu cũ từ IndexedDB vào bộ nhớ hiện tại (tuyệt đối không bỏ qua hay ghi đè mất các phiên cũ!)
    if (workspaceVersionRef.current !== versionBefore) {
      const current = workspaceRef.current;
      const mergedWs = {
        ...current,
        sessions: mergeById(current.sessions, loadedSessions),
        batches: mergeById(current.batches, loadedBatches),
        activeSessionId: current.activeSessionId || ws.activeSessionId || null,
        activeBatchId: current.activeBatchId || ws.activeBatchId || loadedBatches?.[0]?.id || null,
        styleSampleIds: current.styleSampleIds?.length ? current.styleSampleIds : (ws.styleSampleIds || []),
      };
      initialLoadDoneRef.current = true;
      workspaceRef.current = mergedWs;
      setSessions(mergedWs.sessions);
      setActiveSessionId(mergedWs.activeSessionId);
      setBatches(mergedWs.batches);
      setActiveBatchId(mergedWs.activeBatchId);
      setStyleSampleIds(mergedWs.styleSampleIds);
      saveQueueRef.current = saveQueueRef.current
        .catch(() => {})
        .then(() => saveAiWorkspace(userId, mergedWs));
      setWorkspaceLoaded(true);
      return;
    }

    // Nếu không có tiến trình đang chạy và cũng không có pendingJob hợp lệ để tự chạy tiếp
    // mà IndexedDB còn item bị kẹt "generating" → tự chuyển sang "error" để hiện nút Thử lại.
    let repairedStuck = Boolean(rawPendingJob && !validPendingJob);
    if (!abortRef.current) {
      loadedBatches = loadedBatches.map((b) => {
        if (validPendingJob?.batchId && b.id === validPendingJob.batchId) {
          return b;
        }
        const hasStuck = (b.items || []).some((it) => it.status === "generating");
        if (!hasStuck) return b;
        repairedStuck = true;
        return {
          ...b,
          items: (b.items || []).map((it) => (
            it.status === "generating" || it.status === "pending"
              ? { ...it, status: "error", error: "Quá trình tạo tour bị gián đoạn (tải lại trang). Bấm Thử lại để tiếp tục." }
              : it
          )),
        };
      });
    }

    const nextWs = {
      sessions: loadedSessions,
      activeSessionId: ws.activeSessionId || null,
      batches: loadedBatches,
      activeBatchId: ws.activeBatchId || loadedBatches?.[0]?.id || null,
      styleSampleIds: ws.styleSampleIds || [],
      pendingJob: validPendingJob,
    };
    initialLoadDoneRef.current = true;
    workspaceRef.current = nextWs;
    setSessions(nextWs.sessions);
    setActiveSessionId(nextWs.activeSessionId);
    setBatches(nextWs.batches);
    setActiveBatchId(nextWs.activeBatchId);
    setStyleSampleIds(nextWs.styleSampleIds);
    if (repairedStuck) {
      saveAiWorkspace(userId, nextWs);
    }

    const batchTourIds = loadedBatches
      .flatMap((b) => b.items || [])
      .map((it) => Number(it.tourId))
      .filter(Number.isFinite);
    if (batchTourIds.length > 0) {
      const merged = saveAiTourIds(userId, [...loadAiTourIds(userId), ...batchTourIds]);
      setStoredAiTourIds(merged);
    }
    setWorkspaceLoaded(true);
  }, [userId]);

  // Nạp lại config & workspace khi userId thay đổi (chờ userId thật từ auth)
  useEffect(() => {
    activeUserIdRef.current = userId;
    if (userId == null || String(userId).trim() === "") {
      return undefined;
    }
    setConfig(loadAiConfig(userId));
    initialLoadDoneRef.current = false;
    resumedJobRef.current = false;
    setWorkspaceLoaded(false);
    reloadFromLocalStores();
    return undefined;
  }, [userId, reloadFromLocalStores]);

  // Đồng bộ tức thì trong cùng tab (khi HMR remount) và giữa nhiều tab mở song song (BroadcastChannel + localStorage event)
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onSync = (e) => {
      const detail = e?.detail;
      // Bỏ qua sự kiện do chính instance Provider này vừa phát ra (tránh tự đọc lại bản IndexedDB cũ ghi đè state mới)
      if (detail?.originId && detail.originId === providerInstanceIdRef.current) return;
      if (detail?.kind === "tour_ids") {
        setStoredAiTourIds(loadAiTourIds(userId));
        return;
      }
      if (!abortRef.current) {
        reloadFromLocalStores();
      }
    };
    window.addEventListener("jg-provider-ai-sync", onSync);

    const onStorage = (e) => {
      if (!e?.key) return;
      if (e.key.startsWith("jg_provider_ai_config_v1_")) {
        setConfig(loadAiConfig(userId));
      } else if (e.key.startsWith("jg_provider_ai_tour_ids_v1_")) {
        setStoredAiTourIds(loadAiTourIds(userId));
      }
    };
    window.addEventListener("storage", onStorage);

    let channel = null;
    if (typeof window.BroadcastChannel === "function") {
      try {
        channel = new window.BroadcastChannel(AI_BROADCAST_CHANNEL_NAME);
        channel.onmessage = (event) => {
          const msg = event?.data;
          if (!msg || msg.senderId === TAB_INSTANCE_ID) return;
          if (msg.userId !== String(userId ?? "anonymous")) return;
          if (msg.kind === "config") {
            setConfig(loadAiConfig(userId));
            return;
          }
          if (msg.kind === "tour_ids") {
            setStoredAiTourIds(loadAiTourIds(userId));
            return;
          }
          // Chỉ nạp lại workspace từ tab khác khi tab này không đang chạy sinh tour
          if (!abortRef.current) {
            reloadFromLocalStores();
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("jg-provider-ai-sync", onSync);
      window.removeEventListener("storage", onStorage);
      try {
        channel?.close();
      } catch {
        // Bỏ qua
      }
    };
  }, [userId, reloadFromLocalStores]);

  const activeModel = useMemo(() => resolveActiveModel(config), [config]);
  const hasApiKey = Boolean(config?.apiKey?.trim());

  /** Ghi đồng bộ tourId AI vào localStorage NGAY LẬP TỨC (không đặt trong setState updater để tránh bị React bỏ qua khi remount). */
  const markAiTourId = useCallback((tourId) => {
    const id = Number(tourId);
    if (!Number.isFinite(id)) return;
    const latest = loadAiTourIds(userId);
    const next = latest.includes(id) ? latest : saveAiTourIds(userId, [...latest, id]);
    setStoredAiTourIds(next);
    notifyOtherTabs(userId, "tour_ids");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("jg-provider-ai-sync", {
        detail: { originId: providerInstanceIdRef.current, kind: "tour_ids" },
      }));
    }
  }, [userId]);

  /** Cập nhật workspace và xếp hàng ghi tuần tự xuống IndexedDB (tránh ghi đè lẫn nhau khi cập nhật liên tiếp). */
  const commitWorkspace = useCallback((updater, { broadcast = false } = {}) => {
    const prev = workspaceRef.current;
    const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
    workspaceVersionRef.current += 1;
    workspaceRef.current = next;
    setSessions(next.sessions);
    setActiveSessionId(next.activeSessionId);
    setBatches(next.batches);
    setActiveBatchId(next.activeBatchId);
    setStyleSampleIds(next.styleSampleIds);
    if (userId == null || String(userId).trim() === "") {
      return next;
    }
    saveQueueRef.current = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        // Nếu người dùng thao tác trước khi lần nạp IndexedDB đầu tiên hoàn tất → gộp với dữ liệu cũ trước khi lưu để không bao giờ mất lịch sử
        let toSave = next;
        if (!initialLoadDoneRef.current) {
          const existing = await loadAiWorkspace(userId).catch(() => null);
          if (existing) {
            toSave = {
              ...next,
              sessions: mergeById(next.sessions, existing.sessions),
              batches: mergeById(next.batches, existing.batches),
            };
            workspaceRef.current = toSave;
            setSessions(toSave.sessions);
            setBatches(toSave.batches);
          }
        }
        return saveAiWorkspace(userId, toSave);
      })
      .then(() => {
        notifyOtherTabs(userId, "workspace");
        if (broadcast && typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("jg-provider-ai-sync", {
            detail: { originId: providerInstanceIdRef.current, kind: "workspace" },
          }));
        }
      });
    return next;
  }, [userId]);

  const aiTourIdSet = useMemo(() => {
    const set = new Set(storedAiTourIds);
    for (const b of batches) {
      for (const it of b.items || []) {
        const id = Number(it.tourId);
        if (Number.isFinite(id)) set.add(id);
      }
    }
    return set;
  }, [storedAiTourIds, batches]);

  const isAiTour = useCallback((tourId) => {
    const id = Number(tourId);
    return Number.isFinite(id) && aiTourIdSet.has(id);
  }, [aiTourIdSet]);

  const updateConfig = useCallback((nextConfig) => {
    const saved = saveAiConfig(userId, nextConfig);
    setConfig(saved);
    notifyOtherTabs(userId, "config");
    return saved;
  }, [userId]);

  const removeConfig = useCallback(() => {
    const cleared = clearAiConfig(userId);
    setConfig(cleared);
    notifyOtherTabs(userId, "config");
    return cleared;
  }, [userId]);

  /** Tạo phiên trò chuyện mới mà VẪN GIỮ nguyên các phiên cũ trong lịch sử. */
  const startNewSession = useCallback(() => {
    setStatusText("");
    commitWorkspace((prev) => ({ ...prev, activeSessionId: null }));
  }, [commitWorkspace]);

  /** Quay lại một phiên trò chuyện cũ trong lịch sử. */
  const switchSession = useCallback((sessionId) => {
    setStatusText("");
    commitWorkspace((prev) => ({
      ...prev,
      activeSessionId: prev.sessions.some((s) => s.id === sessionId) ? sessionId : prev.activeSessionId,
    }));
  }, [commitWorkspace]);

  /** Xóa 1 phiên trò chuyện cụ thể khỏi lịch sử cục bộ. */
  const deleteSession = useCallback((sessionId) => {
    commitWorkspace((prev) => {
      const remaining = prev.sessions.filter((s) => s.id !== sessionId);
      const nextActive = prev.activeSessionId === sessionId ? (remaining[0]?.id || null) : prev.activeSessionId;
      return { ...prev, sessions: remaining, activeSessionId: nextActive };
    });
  }, [commitWorkspace]);

  const clearAllWorkspace = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setChatSending(false);
    setRunningBatchId(null);
    setStatusText("");
    setResumedNotice("");
    workspaceVersionRef.current += 1;
    const emptyWs = {
      sessions: [],
      activeSessionId: null,
      batches: [],
      activeBatchId: null,
      styleSampleIds: [],
      pendingJob: null,
    };
    workspaceRef.current = emptyWs;
    setSessions([]);
    setActiveSessionId(null);
    setBatches([]);
    setActiveBatchId(null);
    setStyleSampleIds([]);
    if (userId != null && String(userId).trim() !== "") {
      saveQueueRef.current = saveQueueRef.current
        .catch(() => {})
        .then(() => clearAiWorkspace(userId))
        .then(() => {
          notifyOtherTabs(userId, "workspace");
        });
      await saveQueueRef.current;
    }
  }, [userId]);

  const registerActiveTour = useCallback((tour, stepKey, onPatched, onFlush = null) => {
    setActiveTour(tour || null);
    setActiveStep(stepKey || null);
    onActiveTourPatchedRef.current = typeof onPatched === "function" ? onPatched : null;
    flushActiveTourRef.current = typeof onFlush === "function" ? onFlush : null;
  }, []);

  const unregisterActiveTour = useCallback(() => {
    setActiveTour(null);
    setActiveStep(null);
    onActiveTourPatchedRef.current = null;
    flushActiveTourRef.current = null;
  }, []);

  // Tìm batch chứa tour đang mở (ưu tiên hơn activeBatchId) để luôn giữ đúng context đợt tạo tour
  const currentContextBatch = useMemo(() => {
    if (activeTour?.tourId) {
      const matched = batches.find((b) =>
        (b.items || []).some((it) => Number(it.tourId) === Number(activeTour.tourId)),
      );
      if (matched) return matched;
    }
    return batches.find((b) => b.id === activeBatchId) || batches[0] || null;
  }, [activeTour, batches, activeBatchId]);

  /** Tải catalog (regions, themes) & mẫu văn phong từ 2–3 tour sẵn có của đối tác. */
  const loadDesignContext = useCallback(async (preferredIds = null) => {
    const [regions, themes] = await Promise.all([
      catalogService.regions().catch(() => []),
      catalogService.themes().catch(() => []),
    ]);

    const idsToUse = Array.isArray(preferredIds) && preferredIds.length > 0
      ? preferredIds
      : styleSampleIds;

    let sampleTours = [];
    try {
      let candidateIds = idsToUse.slice(0, 3);
      if (candidateIds.length === 0) {
        const pubPage = await providerTourService.list({ status: "PUBLISHED", size: 3 });
        const pubItems = pubPage?.content || pubPage?.items || [];
        if (pubItems.length > 0) {
          candidateIds = pubItems.map((t) => t.tourId);
        } else {
          const allPage = await providerTourService.list({ size: 3 });
          const allItems = allPage?.content || allPage?.items || [];
          candidateIds = allItems.map((t) => t.tourId);
        }
      }
      if (candidateIds.length > 0) {
        const details = await Promise.all(
          candidateIds.map((id) => providerTourService.get(id).catch(() => null)),
        );
        sampleTours = details.filter(Boolean);
      }
    } catch {
      // Không chặn tạo tour nếu tải tour mẫu lỗi
    }

    const styleSummary = buildStyleReferenceSummary(sampleTours);
    styleSummaryCacheRef.current = {
      key: sampleTours.map((t) => t.tourId).join(","),
      text: styleSummary,
    };

    return {
      regions,
      themes,
      sampleTours,
      styleSummary,
    };
  }, [styleSampleIds]);

  const appendMessage = useCallback((msg, { broadcast = false } = {}) => {
    const now = new Date().toISOString();
    const entry = { id: makeId("msg"), createdAt: now, ...msg };
    commitWorkspace((prev) => {
      const existing = prev.sessions.find((s) => s.id === prev.activeSessionId);
      if (existing) {
        const nextTitle = existing.title && existing.title !== "Phiên trò chuyện mới"
          ? existing.title
          : (entry.role === "USER" && entry.content ? String(entry.content).slice(0, 60) : existing.title);
        const updatedSession = {
          ...existing,
          title: nextTitle || "Phiên trò chuyện mới",
          updatedAt: now,
          messages: [...(existing.messages || []), entry],
        };
        const others = prev.sessions.filter((s) => s.id !== existing.id);
        return {
          ...prev,
          sessions: [updatedSession, ...others],
          activeSessionId: existing.id,
        };
      }

      const newSessionId = makeId("session");
      const newSession = {
        id: newSessionId,
        title: entry.role === "USER" && entry.content
          ? String(entry.content).slice(0, 60)
          : "Phiên trò chuyện mới",
        createdAt: now,
        updatedAt: now,
        messages: [entry],
      };
      return {
        ...prev,
        sessions: [newSession, ...prev.sessions],
        activeSessionId: newSessionId,
      };
    }, { broadcast });
    return entry;
  }, [commitWorkspace]);

  const removeMessage = useCallback((messageId) => {
    if (!messageId) return;
    commitWorkspace((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => (
        s.id === prev.activeSessionId
          ? { ...s, messages: (s.messages || []).filter((m) => m.id !== messageId) }
          : s
      )),
    }));
  }, [commitWorkspace]);

  const openDrawer = useCallback((tab = "chat", prefill = "") => {
    setDrawerTab(tab);
    if (prefill) setDraftPrompt(prefill);
    setDrawerOpen(true);
  }, []);

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setChatSending(false);
    setRunningBatchId(null);
    setStatusText("");
    setResumedNotice("");
    if (workspaceRef.current.pendingJob) {
      commitWorkspace((prev) => ({ ...prev, pendingJob: null }));
    }
  }, [commitWorkspace]);

  /**
   * Luồng tạo N tour hàng loạt thành bản nháp DRAFT (số lượng do đối tác tự ghi trong câu lệnh).
   * Hỗ trợ tự tiếp tục sau khi F5 (resumeBatchId) mà không nhân đôi tin nhắn hay tour đã lưu.
   */
  const generateTourBatch = useCallback(async (
    rawPrompt,
    {
      preferredSampleIds = null,
      skipUserMessage = false,
      resumeBatchId = null,
      resumedFromReload = false,
      savedResearchNotes = "",
      savedSources = [],
    } = {},
  ) => {
    const promptText = String(rawPrompt || "").trim();
    if (!promptText || generating) return null;

    if (!hasApiKey) {
      appendMessage({
        role: "ASSISTANT",
        content: "Bạn chưa nhập Gemini API Key. Hãy vào mục **Cấu hình AI** ở cuối thanh bên để dán API Key trước khi tạo tour.",
        needsApiKey: true,
      });
      return null;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setRunningBatchId(resumeBatchId || null);
    setResumedNotice(resumedFromReload ? "Đã khôi phục tiến trình sau khi tải lại trang — đang tự động tiếp tục." : "");
    setDrawerOpen(true);
    setDrawerTab("chat");

    const activeSess = workspaceRef.current.sessions.find((s) => s.id === workspaceRef.current.activeSessionId);
    const alreadyHasPromptMsg = Boolean(
      activeSess?.messages?.some((m) => m.role === "USER" && String(m.content || "").trim() === promptText),
    );
    if (!skipUserMessage || !alreadyHasPromptMsg) {
      appendMessage({ role: "USER", content: promptText, kind: "batch_request" });
    }

    commitWorkspace((prev) => ({
      ...prev,
      pendingJob: {
        prompt: promptText,
        sessionId: prev.activeSessionId,
        batchId: resumeBatchId || null,
        researchNotes: savedResearchNotes || prev.pendingJob?.researchNotes || "",
        sources: savedSources?.length ? savedSources : (prev.pendingJob?.sources || []),
        startedAt: new Date().toISOString(),
      },
    }));

    try {
      setStatusText("Đang đọc văn phong từ các tour sẵn có & danh mục hệ thống…");
      const { regions, themes, sampleTours, styleSummary } = await loadDesignContext(preferredSampleIds);
      const systemInstruction = buildTourDesignerSystemPrompt({ styleSummary, regions, themes });

      const retryLabel = (prefix) => ({ delayMs, reason, fallbackModel }) => {
        if (reason === "disable_search") {
          setStatusText(`${prefix} Gói miễn phí hạn chế Google Search — đang tự chuyển sang chế độ trực tiếp…`);
        } else if (reason === "fallback_model") {
          setStatusText(`${prefix} Model chính đang quá tải — tự chuyển sang "${fallbackModel}"…`);
        } else if (reason === "invalid_json") {
          setStatusText(`${prefix} Định dạng JSON chưa tròn — đang tự tạo lại…`);
        } else if (reason === "timeout") {
          setStatusText(`${prefix} Kết nối Gemini hơi chậm — đang tự thử lại sau ${Math.ceil(delayMs / 1000)}s…`);
        } else if (reason === "server_busy") {
          setStatusText(`${prefix} Google Gemini tạm quá tải (503), tự thử lại sau ${Math.ceil(delayMs / 1000)}s…`);
        } else {
          setStatusText(`${prefix} Gemini báo giới hạn tốc độ, tự thử lại sau ${Math.ceil(delayMs / 1000)}s…`);
        }
      };

      const existingResumeBatch = resumeBatchId
        ? workspaceRef.current.batches.find((b) => b.id === resumeBatchId) || null
        : null;
      const canResumeMultiPhase2 = Boolean(
        existingResumeBatch
        && (existingResumeBatch.items || []).length > 1
        && existingResumeBatch.items.every((it) => it?.plan),
      );

      // ── Đường nhanh 1 request khi đối tác chỉ yêu cầu tạo 1 tour (rất thân thiện Free tier) ──
      if (!canResumeMultiPhase2 && isSingleTourRequest(promptText)) {
        let researchNotes = savedResearchNotes || existingResumeBatch?.researchNotes || "";
        let groundingSources = savedSources?.length ? savedSources : (existingResumeBatch?.sources || []);
        // Nếu đã tra cứu xong trước khi F5 (đã có researchNotes hoặc batch) → bỏ qua tra cứu lại, vào thẳng bước sinh tour
        if (config.useSearchGrounding && !researchNotes && !existingResumeBatch) {
          try {
            setStatusText("Đang tra cứu thêm thông tin thực tế bên ngoài…");
            const researchRes = await callGemini({
              apiKey: config.apiKey,
              model: activeModel,
              systemInstruction,
              contents: [{ role: "user", text: buildResearchOutlinePrompt({ userRequest: promptText }) }],
              useGoogleSearch: true,
              maxOutputTokens: 2048,
              temperature: 0.6,
              maxRetries: 0,
              signal: controller.signal,
            });
            researchNotes = researchRes.text;
            groundingSources = researchRes.sources || [];
            commitWorkspace((prev) => ({
              ...prev,
              pendingJob: prev.pendingJob
                ? { ...prev.pendingJob, researchNotes, sources: groundingSources }
                : null,
            }));
            await abortableSleep(3500, controller.signal);
          } catch (err) {
            if (err?.name === "AbortError") throw err;
          }
        }

        const batchId = existingResumeBatch?.id || makeId("batch");
        const singleBatch = {
          id: batchId,
          prompt: promptText,
          summary: "Đang tạo 1 bản nháp tour theo yêu cầu của bạn.",
          researchNotes,
          sources: groundingSources,
          sampleTourNames: sampleTours.map((t) => t.title).filter(Boolean),
          createdAt: existingResumeBatch?.createdAt || new Date().toISOString(),
          items: [{
            index: 0,
            plan: { title: promptText.slice(0, 75), tourFormat: "DAY_TRIP", durationDays: 1 },
            title: "Đang tạo bản nháp tour…",
            tourId: null,
            status: "generating",
            error: "",
            missingSummary: [],
            stopCount: 0,
          }],
        };

        commitWorkspace((prev) => ({
          ...prev,
          batches: existingResumeBatch
            ? prev.batches.map((b) => (b.id === batchId ? singleBatch : b))
            : [singleBatch, ...prev.batches],
          activeBatchId: batchId,
          pendingJob: prev.pendingJob ? { ...prev.pendingJob, batchId } : null,
        }));
        setRunningBatchId(batchId);
        setStatusText("Đang sinh nội dung chi tiết cho bản nháp tour…");

        const tourRes = await callGemini({
          apiKey: config.apiKey,
          model: activeModel,
          systemInstruction,
          contents: [{ role: "user", text: buildDirectSingleTourPrompt({ userRequest: promptText, researchNotes }) }],
          responseSchema: SINGLE_TOUR_SCHEMA,
          maxOutputTokens: 12288,
          temperature: 0.55,
          signal: controller.signal,
          onRetry: retryLabel("Đang tạo tour:"),
        });

        const persisted = await saveGeneratedTourAsDraft(tourRes.json, {
          regions,
          themes,
          signal: controller.signal,
          onProgress: (msg) => setStatusText(msg),
        });
        markAiTourId(persisted.tourId);

        commitWorkspace((prev) => ({
          ...prev,
          batches: prev.batches.map((b) => (b.id !== batchId ? b : {
            ...b,
            summary: `Đã tạo bản nháp tour "${persisted.tour?.title || ""}".`,
            items: [{
              ...b.items[0],
              plan: {
                ...b.items[0].plan,
                title: persisted.tour?.title || b.items[0].plan?.title,
                tourFormat: persisted.tour?.tourFormat || b.items[0].plan?.tourFormat,
                durationDays: persisted.tour?.durationDays ?? b.items[0].plan?.durationDays,
                durationNights: persisted.tour?.durationNights ?? b.items[0].plan?.durationNights,
              },
              title: persisted.tour?.title || "Bản nháp tour",
              tourId: persisted.tourId,
              status: "saved",
              error: "",
              missingSummary: persisted.missingSummary || [],
              stopCount: persisted.tour?.stops?.length || 0,
            }],
          })),
        }));

        appendMessage({
          role: "ASSISTANT",
          content: [
            `Đã tạo xong bản nháp **"${persisted.tour?.title || "Tour mới"}"** với đầy đủ ảnh và toàn bộ 5 bước.`,
            sampleTours.length > 0
              ? `Đã tham khảo văn phong từ ${sampleTours.length} tour sẵn có của bạn.`
              : null,
            "Hãy bấm **Xem** hoặc **Sửa** để rà soát lại nội dung, hỏi mình chỉnh sửa bất kỳ trường nào rồi tích cam kết bản quyền để gửi duyệt.",
          ].filter(Boolean).join("\n\n"),
          batchId,
          sources: groundingSources,
          kind: "batch_result",
        }, { broadcast: true });

        return batchId;
      }

      // ── Luồng tạo nhiều tour (số lượng theo câu lệnh đối tác): Pha 1 lập dàn ý → Pha 2 sinh tuần tự từng tour ──
      let researchNotes = existingResumeBatch?.researchNotes || "";
      let groundingSources = existingResumeBatch?.sources || [];
      let plannedTours = [];
      let batchId = existingResumeBatch?.id || "";

      if (canResumeMultiPhase2) {
        plannedTours = existingResumeBatch.items.map((it) => it.plan);
        setRunningBatchId(batchId);
        setStatusText("Đang tiếp tục tạo các bản nháp còn lại sau khi tải lại trang…");
      } else {
        if (config.useSearchGrounding) {
          try {
            setStatusText("Pha 1/2: Đang tra cứu thông tin thực tế bên ngoài…");
            const researchRes = await callGemini({
              apiKey: config.apiKey,
              model: activeModel,
              systemInstruction,
              contents: [{ role: "user", text: buildResearchOutlinePrompt({ userRequest: promptText }) }],
              useGoogleSearch: true,
              maxOutputTokens: 2560,
              temperature: 0.6,
              maxRetries: 0,
              signal: controller.signal,
            });
            researchNotes = researchRes.text;
            groundingSources = researchRes.sources || [];
            await abortableSleep(3500, controller.signal);
          } catch (err) {
            if (err?.name === "AbortError") throw err;
            researchNotes = "";
          }
        }

        // Pha 1b: Chốt danh sách kế hoạch N tour dạng JSON có cấu trúc
        setStatusText("Pha 1/2: Đang lập danh sách kế hoạch từng tour…");
        const planRes = await callGemini({
          apiKey: config.apiKey,
          model: activeModel,
          systemInstruction,
          contents: [{
            role: "user",
            text: buildPlanExtractionPrompt({
              userRequest: promptText,
              researchNotes: researchNotes || `Đối tác yêu cầu: ${promptText}. Hãy lập kế hoạch chi tiết dựa trên kiến thức du lịch di sản Việt Nam.`,
            }),
          }],
          responseSchema: TOUR_PLAN_SCHEMA,
          maxOutputTokens: 2048,
          temperature: 0.4,
          signal: controller.signal,
          onRetry: retryLabel("Lập kế hoạch:"),
        });

        plannedTours = (planRes.json?.tours || []).slice(0, INTERNAL_MAX_BATCH_SAFETY);
        if (plannedTours.length === 0) {
          throw new Error("AI chưa xác định được tour nào từ yêu cầu của bạn. Hãy ghi rõ tên hoặc địa điểm tour muốn tạo.");
        }

        batchId = makeId("batch");
        const initialBatch = {
          id: batchId,
          prompt: promptText,
          summary: planRes.json?.summary || `Đã lập kế hoạch tạo ${plannedTours.length} bản nháp tour.`,
          researchNotes,
          sources: groundingSources,
          sampleTourNames: sampleTours.map((t) => t.title).filter(Boolean),
          createdAt: new Date().toISOString(),
          items: plannedTours.map((planItem, idx) => ({
            index: idx,
            plan: planItem,
            title: planItem.title || `Tour ${idx + 1}`,
            tourId: null,
            status: "pending", // pending | generating | saved | error
            error: "",
            missingSummary: [],
            stopCount: 0,
          })),
        };

        commitWorkspace((prev) => ({
          ...prev,
          batches: [initialBatch, ...prev.batches],
          activeBatchId: batchId,
          pendingJob: prev.pendingJob ? { ...prev.pendingJob, batchId } : null,
        }));
        setRunningBatchId(batchId);

        // Giãn cách nhẹ sau Pha 1 trước khi sinh Tour 1 (tránh dính RPM của key Free)
        await abortableSleep(4000, controller.signal);
      }

      // Pha 2: Sinh chi tiết tuần tự từng tour và lưu thành bản nháp thật (bỏ qua tour đã lưu xong trước khi F5)
      const previousTitles = canResumeMultiPhase2
        ? existingResumeBatch.items.filter((it) => it.status === "saved" && it.title).map((it) => it.title)
        : [];
      let savedCount = canResumeMultiPhase2
        ? existingResumeBatch.items.filter((it) => it.status === "saved").length
        : 0;

      for (let i = 0; i < plannedTours.length; i += 1) {
        if (controller.signal.aborted) break;
        if (canResumeMultiPhase2 && existingResumeBatch.items[i]?.status === "saved") {
          continue;
        }
        const planItem = plannedTours[i];

        commitWorkspace((prev) => ({
          ...prev,
          batches: prev.batches.map((b) => (b.id !== batchId ? b : {
            ...b,
            items: b.items.map((it, idx) => (idx === i ? { ...it, status: "generating", error: "" } : it)),
          })),
        }));

        try {
          setStatusText(`Pha 2/2: Đang tạo nội dung Tour ${i + 1}/${plannedTours.length} — "${planItem.title}"…`);
          const tourRes = await callGemini({
            apiKey: config.apiKey,
            model: activeModel,
            systemInstruction,
            contents: [{
              role: "user",
              text: buildSingleTourPrompt({
                userRequest: promptText,
                planItem,
                tourIndex: i,
                totalTours: plannedTours.length,
                researchNotes,
                previousTitles,
              }),
            }],
            responseSchema: SINGLE_TOUR_SCHEMA,
            maxOutputTokens: 12288,
            temperature: 0.55,
            signal: controller.signal,
            onRetry: retryLabel(`Tour ${i + 1}/${plannedTours.length}:`),
          });

          const persisted = await saveGeneratedTourAsDraft(tourRes.json, {
            regions,
            themes,
            signal: controller.signal,
            onProgress: (msg) => setStatusText(`Tour ${i + 1}/${plannedTours.length}: ${msg}`),
          });
          markAiTourId(persisted.tourId);
          savedCount += 1;
          previousTitles.push(persisted.tour?.title || planItem.title);

          commitWorkspace((prev) => ({
            ...prev,
            batches: prev.batches.map((b) => (b.id !== batchId ? b : {
              ...b,
              items: b.items.map((it, idx) => (idx === i ? {
                ...it,
                plan: {
                  ...it.plan,
                  title: persisted.tour?.title || it.plan?.title,
                  tourFormat: persisted.tour?.tourFormat || it.plan?.tourFormat,
                  durationDays: persisted.tour?.durationDays ?? it.plan?.durationDays,
                  durationNights: persisted.tour?.durationNights ?? it.plan?.durationNights,
                },
                title: persisted.tour?.title || it.title,
                tourId: persisted.tourId,
                status: "saved",
                error: "",
                missingSummary: persisted.missingSummary || [],
                stopCount: persisted.tour?.stops?.length || 0,
              } : it)),
            })),
          }), { broadcast: true });
        } catch (err) {
          if (err?.name === "AbortError") break;
          if (err?.tourId) markAiTourId(err.tourId);
          commitWorkspace((prev) => ({
            ...prev,
            batches: prev.batches.map((b) => (b.id !== batchId ? b : {
              ...b,
              items: b.items.map((it, idx) => (idx === i ? {
                ...it,
                tourId: err?.tourId || it.tourId,
                status: "error",
                error: err?.message || "Không tạo được tour này.",
              } : it)),
            })),
          }));
        }

        // Giãn cách 4 giây giữa các tour để hạn chế 429 trên key miễn phí Google AI Studio
        if (i < plannedTours.length - 1 && !controller.signal.aborted) {
          setStatusText(`Hoàn tất Tour ${i + 1}/${plannedTours.length}. Chờ 4s trước khi tạo tour tiếp theo…`);
          await abortableSleep(4000, controller.signal);
        }
      }

      if (!controller.signal.aborted) {
        appendMessage({
          role: "ASSISTANT",
          content: savedCount > 0
            ? `Đã tạo xong **${savedCount}/${plannedTours.length} bản nháp** với đầy đủ ảnh và toàn bộ 5 bước. Hãy bấm mở từng tour ở danh sách bên dưới để xem lại, kiểm tra ghim bản đồ và hỏi mình chỉnh sửa bất kỳ trường nào trước khi gửi duyệt.`
            : "Chưa lưu thành công bản nháp nào. Bạn hãy xem lỗi ở từng tour bên dưới và bấm **Thử lại**.",
          batchId,
          kind: "batch_result",
        }, { broadcast: true });
      }
      return batchId;
    } catch (err) {
      if (err?.name === "AbortError") {
        commitWorkspace((prev) => ({
          ...prev,
          batches: prev.batches.map((b) => (
            b.items.some((it) => it.status === "generating")
              ? {
                ...b,
                items: b.items.map((it) => (it.status === "generating" ? { ...it, status: "error", error: "Đã dừng tạo tour theo yêu cầu." } : it)),
              }
              : b
          )),
        }));
      } else {
        // Nếu đợt single-tour bị lỗi ngay trong quá trình sinh -> đánh dấu error trong batch để không bị kẹt generating
        commitWorkspace((prev) => ({
          ...prev,
          batches: prev.batches.map((b) => (
            b.items.some((it) => it.status === "generating")
              ? {
                ...b,
                items: b.items.map((it) => (it.status === "generating" ? { ...it, status: "error", error: err?.message || "Lỗi tạo tour." } : it)),
              }
              : b
          )),
        }));
        appendMessage({
          role: "ASSISTANT",
          content: `Không thể hoàn tất yêu cầu tạo tour: ${err?.message || "Lỗi không xác định."}`,
          isError: true,
          retryPayload: { type: "batch", prompt: promptText },
        }, { broadcast: true });
      }
      return null;
    } finally {
      abortRef.current = null;
      setGenerating(false);
      setRunningBatchId(null);
      setStatusText("");
      setResumedNotice("");
      if (workspaceRef.current.pendingJob) {
        commitWorkspace((prev) => ({ ...prev, pendingJob: null }));
      }
    }
  }, [generating, hasApiKey, appendMessage, commitWorkspace, loadDesignContext, config, activeModel, markAiTourId]);

  // Tự động chạy tiếp công việc tạo tour bị gián đoạn khi người dùng F5 (giữ đúng phiên & không nhân đôi tin nhắn/tour)
  useEffect(() => {
    if (!workspaceLoaded || !hasApiKey || generating || resumedJobRef.current) return;
    const job = workspaceRef.current.pendingJob;
    if (!isFreshPendingJob(job)) return;
    resumedJobRef.current = true;
    if (job.sessionId && workspaceRef.current.sessions.some((s) => s.id === job.sessionId)) {
      workspaceRef.current = { ...workspaceRef.current, activeSessionId: job.sessionId };
      setActiveSessionId(job.sessionId);
    }
    setDrawerOpen(true);
    generateTourBatch(job.prompt, {
      skipUserMessage: true,
      resumeBatchId: job.batchId || null,
      resumedFromReload: true,
      savedResearchNotes: job.researchNotes || "",
      savedSources: job.sources || [],
    });
  }, [workspaceLoaded, hasApiKey, generating, generateTourBatch]);

  /** Tạo lại duy nhất 1 tour bị lỗi trong một đợt đã lập kế hoạch. */
  const retryBatchTour = useCallback(async (batchId, itemIndex) => {
    const batch = batches.find((b) => b.id === batchId);
    const item = batch?.items?.[itemIndex];
    if (!batch || !item || generating) return;
    if (!hasApiKey) {
      appendMessage({ role: "ASSISTANT", content: "Vui lòng cấu hình Gemini API Key trước khi thử lại.", needsApiKey: true });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setRunningBatchId(batchId);
    commitWorkspace((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id !== batchId ? b : {
        ...b,
        items: b.items.map((it, idx) => (idx === itemIndex ? { ...it, status: "generating", error: "" } : it)),
      })),
    }));

    try {
      setStatusText(`Đang tạo lại "${item.title}"…`);
      const { regions, themes, styleSummary } = await loadDesignContext();
      const systemInstruction = buildTourDesignerSystemPrompt({ styleSummary, regions, themes });
      const otherTitles = batch.items
        .filter((_, idx) => idx !== itemIndex)
        .map((it) => it.title)
        .filter(Boolean);

      const tourRes = await callGemini({
        apiKey: config.apiKey,
        model: activeModel,
        systemInstruction,
        contents: [{
          role: "user",
          text: buildSingleTourPrompt({
            userRequest: batch.prompt,
            planItem: item.plan,
            tourIndex: itemIndex,
            totalTours: batch.items.length,
            researchNotes: batch.researchNotes || "",
            previousTitles: otherTitles,
          }),
        }],
        responseSchema: SINGLE_TOUR_SCHEMA,
        maxOutputTokens: 12288,
        temperature: 0.55,
        signal: controller.signal,
      });

      const persisted = await saveGeneratedTourAsDraft(tourRes.json, {
        regions,
        themes,
        signal: controller.signal,
        onProgress: (msg) => setStatusText(msg),
      });
      markAiTourId(persisted.tourId);

      commitWorkspace((prev) => ({
        ...prev,
        batches: prev.batches.map((b) => (b.id !== batchId ? b : {
          ...b,
          items: b.items.map((it, idx) => (idx === itemIndex ? {
            ...it,
            plan: {
              ...it.plan,
              title: persisted.tour?.title || it.plan?.title,
              tourFormat: persisted.tour?.tourFormat || it.plan?.tourFormat,
              durationDays: persisted.tour?.durationDays ?? it.plan?.durationDays,
              durationNights: persisted.tour?.durationNights ?? it.plan?.durationNights,
            },
            title: persisted.tour?.title || it.title,
            tourId: persisted.tourId,
            status: "saved",
            error: "",
            missingSummary: persisted.missingSummary || [],
            stopCount: persisted.tour?.stops?.length || 0,
          } : it)),
        })),
      }), { broadcast: true });
    } catch (err) {
      const errorMsg = err?.name === "AbortError"
        ? "Đã dừng tạo tour theo yêu cầu."
        : (err?.message || "Thử lại chưa thành công.");
      commitWorkspace((prev) => ({
        ...prev,
        batches: prev.batches.map((b) => (b.id !== batchId ? b : {
          ...b,
          items: b.items.map((it, idx) => (idx === itemIndex ? {
            ...it,
            status: "error",
            error: errorMsg,
          } : it)),
        })),
      }));
    } finally {
      abortRef.current = null;
      setGenerating(false);
      setRunningBatchId(null);
      setStatusText("");
    }
  }, [batches, generating, hasApiKey, appendMessage, commitWorkspace, loadDesignContext, config, activeModel, markAiTourId]);

  /**
   * Chat hỏi đáp / chỉnh sửa nội dung giữ nguyên context tạo tour trước đó.
   * Nếu có targetField (khi đang review tour), AI trả thêm đề xuất chuẩn để bấm "Áp dụng ngay".
   */
  const sendChatMessage = useCallback(async (rawText, { targetField = "", stopIndex = 0, dayIndex = 0, skipUserMessage = false } = {}) => {
    const text = String(rawText || "").trim();
    if (!text || chatSending || generating) return;

    if (!hasApiKey) {
      if (!skipUserMessage) appendMessage({ role: "USER", content: text });
      appendMessage({
        role: "ASSISTANT",
        content: "Bạn chưa cấu hình Gemini API Key. Hãy vào mục **Cấu hình AI** ở cuối thanh bên để nhập key của bạn.",
        needsApiKey: true,
      });
      return;
    }

    const fieldMeta = (() => {
      if (targetField) return REVIEW_FIELD_OPTIONS.find((f) => f.key === targetField) || null;
      // Tự nhận diện khi đối tác hỏi về giá vé mà chưa chọn trường → để AI trả bảng giá có nút Áp dụng
      if (activeTour && /(giá vé|giá tour|bảng giá|giá theo|giá (người lớn|trẻ em|trẻ nhỏ|em bé)|điều chỉnh giá)/i.test(text)) {
        return REVIEW_FIELD_OPTIONS.find((f) => f.key === "prices") || null;
      }
      return null;
    })();
    const labelPrefix = fieldMeta && activeTour
      ? `[Chỉnh sửa: ${fieldMeta.label}${fieldMeta.needsStop ? ` · Điểm ${stopIndex + 1}` : ""}${fieldMeta.needsDay ? ` · Ngày ${dayIndex + 1}` : ""}] `
      : "";

    if (!skipUserMessage) {
      appendMessage({
        role: "USER",
        content: `${labelPrefix}${text}`,
      });
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setChatSending(true);

    try {
      const styleSummary = styleSummaryCacheRef.current.text || "";
      const systemInstruction = buildReviewAssistantSystemPrompt({
        activeBatch: currentContextBatch,
        activeTour,
        styleSummary,
      });

      const recentHistory = messages
        .filter((m) => !m.isError && !m.needsApiKey)
        .slice(-8)
        .map((m) => ({
          role: m.role === "USER" ? "user" : "model",
          text: m.content,
        }));

      if (fieldMeta && activeTour) {
        const currentVal = getTourFieldCurrentValue(activeTour, fieldMeta.key, stopIndex, dayIndex);
        const promptForField = [
          `Đối tác đang review tour "${activeTour.title || "Chưa đặt tên"}" và muốn tối ưu trường "${fieldMeta.label}" (${fieldMeta.hint}).`,
          fieldMeta.needsStop ? `Điểm đến đang chọn: #${stopIndex + 1} — "${activeTour.stops?.[stopIndex]?.name || ""}".` : "",
          fieldMeta.needsDay ? `Ngày lịch trình đang chọn: Ngày ${dayIndex + 1} — "${activeTour.itinerary?.[dayIndex]?.title || ""}".` : "",
          `Nội dung hiện tại của trường này:\n"""\n${currentVal || "(đang trống)"}\n"""`,
          `Yêu cầu của đối tác: "${text}"`,
          fieldMeta.key === "prices"
            ? "Hãy đề xuất bảng giá mới điền đầy đủ vào `suggestedPrices` (adultPrice, childPrice, toddlerPrice, infantPrice — VNĐ, số nguyên) để đối tác bấm 'Áp dụng'. Phần `advice` chỉ giải thích ngắn gọn lý do, TUYỆT ĐỐI không nói 'đã cập nhật', không nhắc mã tour, không rủ gửi duyệt."
            : "Hãy phân tích ngắn gọn và viết lại nội dung mới thật cuốn hút, bám sát ngữ cảnh tour và đúng quy tắc kiểm duyệt JourneyGo. Không nói 'đã cập nhật', không nhắc mã tour.",
        ].filter(Boolean).join("\n\n");

        const res = await callGemini({
          apiKey: config.apiKey,
          model: activeModel,
          systemInstruction,
          contents: [...recentHistory, { role: "user", text: promptForField }],
          responseSchema: FIELD_REWRITE_SCHEMA,
          maxOutputTokens: 2048,
          temperature: 0.65,
          signal: controller.signal,
        });

        const parsed = res.json || {};
        const sp = parsed.suggestedPrices;
        const toPrice = (v) => (v != null && v !== "" ? parseSafePrice(v, null) : null);
        const suggestedPrices = fieldMeta.key === "prices" && sp
          ? {
            ADULT: toPrice(sp.adultPrice),
            CHILD: toPrice(sp.childPrice),
            TODDLER: toPrice(sp.toddlerPrice),
            INFANT: toPrice(sp.infantPrice),
          }
          : null;
        appendMessage({
          role: "ASSISTANT",
          content: parsed.advice || "Mình đã soạn đề xuất mới cho trường bạn chọn. Bấm Áp dụng nếu bạn đồng ý:",
          suggestion: {
            id: makeId("sug"),
            tourId: activeTour.tourId,
            fieldKey: fieldMeta.key,
            fieldLabel: fieldMeta.label,
            stopIndex,
            dayIndex,
            stopName: fieldMeta.needsStop ? (activeTour.stops?.[stopIndex]?.name || `Điểm ${stopIndex + 1}`) : null,
            previousValue: currentVal,
            suggestedValue: parsed.suggestedValue || "",
            suggestedList: Array.isArray(parsed.suggestedList) ? parsed.suggestedList : null,
            suggestedPrices,
            applied: false,
          },
        });
      } else {
        const res = await callGemini({
          apiKey: config.apiKey,
          model: activeModel,
          systemInstruction,
          contents: [...recentHistory, { role: "user", text }],
          useGoogleSearch: config.useSearchGrounding,
          maxOutputTokens: 2048,
          temperature: 0.65,
          signal: controller.signal,
        });

        const truncatedSuffix = res.finishReason === "MAX_TOKENS"
          ? "\n\n*(Nội dung bị cắt ngắn do chạm giới hạn độ dài — bạn có thể nhắn \"viết tiếp\" để xem phần còn lại.)*"
          : "";
        appendMessage({
          role: "ASSISTANT",
          content: `${res.text}${truncatedSuffix}`,
          sources: res.sources || [],
        });
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        appendMessage({
          role: "ASSISTANT",
          content: err?.message || "Không thể nhận phản hồi từ Gemini API.",
          isError: true,
          retryPayload: { type: "chat", text, targetField, stopIndex, dayIndex },
        });
      }
    } finally {
      abortRef.current = null;
      setChatSending(false);
    }
  }, [chatSending, generating, hasApiKey, activeTour, currentContextBatch, messages, config, activeModel, appendMessage]);

  /** Thử lại trực tiếp từ 1 bong bóng báo lỗi (xóa bong bóng lỗi cũ và chạy lại đúng lệnh trước đó). */
  const retryFailedMessage = useCallback(async (errorMessageId, fallbackPayload = null) => {
    if (generating || chatSending) return;
    const idx = messages.findIndex((m) => m.id === errorMessageId);
    const errMsg = idx >= 0 ? messages[idx] : null;
    let payload = errMsg?.retryPayload || fallbackPayload;

    // Tương thích các bong bóng lỗi cũ đã lưu trước khi có retryPayload: tìm tin nhắn USER gần nhất trước đó
    if (!payload && idx > 0) {
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === "USER" && messages[i]?.content) {
          payload = messages[i].kind === "batch_request"
            ? { type: "batch", prompt: messages[i].content }
            : { type: "chat", text: messages[i].content };
          break;
        }
      }
    }
    if (!payload) return;

    removeMessage(errorMessageId);
    if (payload.type === "batch") {
      await generateTourBatch(payload.prompt, { skipUserMessage: true });
    } else {
      await sendChatMessage(payload.text, {
        targetField: payload.targetField || "",
        stopIndex: payload.stopIndex || 0,
        dayIndex: payload.dayIndex || 0,
        skipUserMessage: true,
      });
    }
  }, [generating, chatSending, messages, removeMessage, generateTourBatch, sendChatMessage]);

  /**
   * Ghi nhận yêu cầu tạo tour mới khi đối tác đang mở chi tiết tour:
   * lưu cả tin nhắn người dùng lẫn thẻ xác nhận của AI xuống IndexedDB để không mất khi F5.
   */
  const proposeCreateTourFromReview = useCallback((rawText) => {
    const text = String(rawText || "").trim();
    if (!text) return;
    appendMessage({ role: "USER", content: text });
    appendMessage({
      role: "ASSISTANT",
      kind: "create_tour_confirm",
      content: "Câu lệnh này giống yêu cầu **tạo tour mới** hơn là sửa tour đang mở. Hệ thống sẽ quay về Quản lý Tour Du Lịch, mở phiên trò chuyện mới và tiến hành tạo bản nháp tour; tour đang mở vẫn được lưu nháp an toàn.",
      createIntentPrompt: text,
      createIntentStatus: "pending", // pending | confirmed | cancelled
    });
  }, [appendMessage]);

  /** Đánh dấu thẻ xác nhận tạo tour mới là đã xác nhận hoặc đã hủy (lưu bền trong IndexedDB). */
  const resolveCreateTourConfirm = useCallback((messageId, status) => {
    if (!messageId) return;
    commitWorkspace((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => (
        s.id === prev.activeSessionId
          ? {
            ...s,
            messages: (s.messages || []).map((m) => (
              m.id === messageId ? { ...m, createIntentStatus: status } : m
            )),
          }
          : s
      )),
    }));
  }, [commitWorkspace]);

  /** Áp dụng ngay 1 gợi ý của AI vào tour đang mở trong TourWizard. */
  const applySuggestionToActiveTour = useCallback(async (messageId, suggestion) => {
    if (!suggestion || !activeTour || Number(activeTour.tourId) !== Number(suggestion.tourId)) {
      throw new Error("Hãy mở đúng tour tương ứng trong màn hình chỉnh sửa để áp dụng.");
    }
    setApplyingId(suggestion.id);
    try {
      // Flush mọi chỉnh sửa đang chờ debounce trong TourWizard trước khi áp dụng để không ghi đè mất chữ vừa gõ
      if (flushActiveTourRef.current) {
        await flushActiveTourRef.current();
      }
      const latestTour = await providerTourService.get(activeTour.tourId).catch(() => activeTour);
      if (!isFieldEditableForTour(latestTour, suggestion.fieldKey)) {
        throw new Error("Tour này đang ở chế độ chỉ đọc (đã gửi duyệt hoặc đã xuất bản) nên không thể tự động áp dụng thay đổi.");
      }
      const updatedTour = await applyFieldSuggestionToTour({
        tour: latestTour || activeTour,
        fieldKey: suggestion.fieldKey,
        suggestedValue: suggestion.suggestedValue,
        suggestedList: suggestion.suggestedList,
        suggestedPrices: suggestion.suggestedPrices,
        stopIndex: suggestion.stopIndex,
        dayIndex: suggestion.dayIndex,
      });
      setActiveTour(updatedTour);
      onActiveTourPatchedRef.current?.(updatedTour);
      commitWorkspace((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => (
          s.id === prev.activeSessionId
            ? {
              ...s,
              messages: (s.messages || []).map((m) => (
                m.id === messageId && m.suggestion
                  ? { ...m, suggestion: { ...m.suggestion, applied: true } }
                  : m
              )),
            }
            : s
        )),
      }));
      return updatedTour;
    } finally {
      setApplyingId(null);
    }
  }, [activeTour, commitWorkspace]);

  const value = useMemo(() => ({
    userId,
    userName,
    config,
    activeModel,
    hasApiKey,
    aiTourIdSet,
    isAiTour,
    updateConfig,
    removeConfig,
    workspaceLoaded,
    messages,
    sessions,
    activeSessionId,
    batches,
    activeBatchId,
    setActiveBatchId,
    currentContextBatch,
    styleSampleIds,
    setStyleSampleIds,
    drawerOpen,
    setDrawerOpen,
    drawerTab,
    setDrawerTab,
    draftPrompt,
    setDraftPrompt,
    openDrawer,
    generating,
    runningBatchId,
    statusText,
    resumedNotice,
    chatSending,
    applyingId,
    activeTour,
    activeStep,
    registerActiveTour,
    unregisterActiveTour,
    generateTourBatch,
    retryBatchTour,
    stopGeneration,
    sendChatMessage,
    retryFailedMessage,
    proposeCreateTourFromReview,
    resolveCreateTourConfirm,
    applySuggestionToActiveTour,
    startNewSession,
    switchSession,
    deleteSession,
    resetConversation: startNewSession,
    clearAllWorkspace,
  }), [
    userId,
    userName,
    config,
    activeModel,
    hasApiKey,
    aiTourIdSet,
    isAiTour,
    updateConfig,
    removeConfig,
    workspaceLoaded,
    messages,
    sessions,
    activeSessionId,
    batches,
    activeBatchId,
    currentContextBatch,
    styleSampleIds,
    drawerOpen,
    drawerTab,
    draftPrompt,
    openDrawer,
    generating,
    runningBatchId,
    statusText,
    resumedNotice,
    chatSending,
    applyingId,
    activeTour,
    activeStep,
    registerActiveTour,
    unregisterActiveTour,
    generateTourBatch,
    retryBatchTour,
    stopGeneration,
    sendChatMessage,
    retryFailedMessage,
    proposeCreateTourFromReview,
    resolveCreateTourConfirm,
    applySuggestionToActiveTour,
    startNewSession,
    switchSession,
    deleteSession,
    clearAllWorkspace,
  ]);

  return (
    <ProviderAiContext.Provider value={value}>
      {children}
    </ProviderAiContext.Provider>
  );
}

export function useProviderAi() {
  return useContext(ProviderAiContext);
}
