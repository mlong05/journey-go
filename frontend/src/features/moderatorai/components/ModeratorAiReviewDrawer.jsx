"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  X,
  Sparkles,
  Loader2,
  Square,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Flag,
  Crosshair,
  Check,
  RotateCw,
  KeyRound,
  Send,
  Copy,
  FileText,
  Wand2,
  CheckCheck,
  AlertCircle,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/features/auth";
import { REJECTION_REASONS } from "@/features/tourwizard/constants";
import { callGemini } from "@/features/providerai/services/geminiClient";
import {
  buildModerationFollowupSystemPrompt,
  buildModerationPrecheckUserPrompt,
  buildModerationSystemPrompt,
  MODERATION_PRECHECK_SCHEMA,
  sanitizePrecheckResult,
} from "../services/moderatorAiPrompts";
import {
  DEFAULT_MOD_GEMINI_MODEL,
  DEFAULT_MODERATION_RUBRIC,
} from "../constants";
import {
  clearCachedPrecheck,
  clearModeratorTourChat,
  loadCachedPrecheck,
  loadModeratorAiConfig,
  loadModeratorRubric,
  loadModeratorTourChat,
  resolveModActiveModel,
  saveCachedPrecheck,
  saveModeratorTourChat,
} from "../services/moderatorAiStorage";

const DECISION_META = {
  APPROVE: {
    label: "Đề xuất: Đủ điều kiện duyệt",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    Icon: CheckCircle2,
  },
  REQUEST_CHANGES: {
    label: "Đề xuất: Yêu cầu chỉnh sửa",
    cls: "bg-amber-50 text-amber-900 border-amber-200",
    Icon: AlertTriangle,
  },
  REJECT: {
    label: "Đề xuất: Từ chối tour",
    cls: "bg-rose-50 text-rose-800 border-rose-200",
    Icon: XCircle,
  },
};

const CRITERIA_STATUS_META = {
  PASS: { label: "Đạt", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle2 },
  WARN: { label: "Cần xem kỹ", cls: "bg-amber-50 text-amber-800 border-amber-200", Icon: AlertTriangle },
  FAIL: { label: "Chưa đạt", cls: "bg-rose-50 text-rose-700 border-rose-200", Icon: XCircle },
};

const SEVERITY_META = {
  HIGH: { label: "Nghiêm trọng", cls: "bg-rose-100 text-rose-800" },
  MEDIUM: { label: "Cần sửa", cls: "bg-amber-100 text-amber-800" },
  LOW: { label: "Lưu ý", cls: "bg-slate-100 text-slate-700" },
};

function makeChatId() {
  return `mchat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatChatTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const time = dt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const now = new Date();
  const isToday = dt.getFullYear() === now.getFullYear()
    && dt.getMonth() === now.getMonth()
    && dt.getDate() === now.getDate();
  if (isToday) return time;
  const date = dt.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  return `${time} · ${date}`;
}

/** Render văn bản hỗ trợ **in đậm** và xuống dòng an toàn (không hiện thô ký tự **). */
function FormattedChatText({ text }) {
  const lines = String(text || "").split(/\r?\n/);
  return (
    <div className="space-y-1 whitespace-pre-wrap break-words">
      {lines.map((line, lineIdx) => {
        const parts = line.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={lineIdx} className="leading-relaxed">
            {parts.map((p, idx) => (
              p.startsWith("**") && p.endsWith("**") && p.length > 4
                ? <strong key={idx} className="font-bold">{p.slice(2, -2)}</strong>
                : <React.Fragment key={idx}>{p}</React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Ngăn kéo AI Tiền kiểm trượt bên phải trên màn hình TourReviewScreen.
 * Không che nội dung bên trái để Moderator có thể nhảy tới từng vị trí và đối chiếu trực tiếp.
 */
export default function ModeratorAiReviewDrawer({
  open,
  onClose,
  tour,
  canEdit = false,
  existingNotes = [],
  onApplyCriteria,
  onAddFlagNote,
  onJumpToIssue,
  onApplyGeneralNote,
  onApplyRejectionReasons,
}) {
  const { user } = useAuth();
  const userId = user?.id ?? user?.userId ?? user?.email ?? null;

  const [config, setConfig] = useState(() => ({
    apiKey: "",
    model: DEFAULT_MOD_GEMINI_MODEL,
    customModel: "",
    updatedAt: null,
  }));
  const [rubric, setRubric] = useState(() => ({
    content: DEFAULT_MODERATION_RUBRIC,
    fileName: "tieu-chuan-kiem-duyet-journeygo.md",
    isCustom: false,
    updatedAt: null,
  }));
  const [running, setRunning] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [editedNotes, setEditedNotes] = useState({});
  const [appliedCriteria, setAppliedCriteria] = useState(false);
  const [appliedGeneral, setAppliedGeneral] = useState(false);
  const [appliedReject, setAppliedReject] = useState(false);

  // Chat hỏi đáp bổ sung theo ngữ cảnh tour đang thẩm định
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  const abortRef = useRef(null);
  const chatAbortRef = useRef(null);
  const scrollBodyRef = useRef(null);
  const chatListRef = useRef(null);
  const chatTextareaRef = useRef(null);

  // Nạp lại cấu hình, kết quả cache & lịch sử chat đã lưu của tour mỗi khi mở ngăn kéo hoặc đổi tour
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      const latestCfg = loadModeratorAiConfig(userId);
      const latestRub = loadModeratorRubric(userId);
      setConfig(latestCfg);
      setRubric(latestRub);
      const sig = tour?.tourId
        ? `${tour.tourId}|${tour.updatedAt || ""}|${tour.status || ""}|${latestRub.updatedAt || "default"}`
        : "";
      const cached = loadCachedPrecheck(tour?.tourId, sig);
      setResult(cached || null);
      setEditedNotes({});
      setAppliedCriteria(false);
      setAppliedGeneral(false);
      setAppliedReject(false);
      setConfirmClearChat(false);
      if (cached) setError("");
      setChatMessages(loadModeratorTourChat(userId, tour?.tourId));
    });
    return () => { alive = false; };
  }, [open, userId, tour?.tourId, tour?.updatedAt, tour?.status]);

  // Hủy request nếu đóng component
  useEffect(() => () => {
    abortRef.current?.abort();
    chatAbortRef.current?.abort();
  }, []);

  // Tự động cuộn xuống cuối khung chat mỗi khi có tin nhắn mới hoặc AI đang trả lời
  useEffect(() => {
    if (!open || (chatMessages.length === 0 && !chatSending)) return undefined;
    const scrollToBottom = () => {
      if (chatListRef.current) {
        chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
      }
      if (scrollBodyRef.current) {
        scrollBodyRef.current.scrollTop = scrollBodyRef.current.scrollHeight;
      }
    };
    const rafId = typeof window !== "undefined" && window.requestAnimationFrame
      ? window.requestAnimationFrame(scrollToBottom)
      : null;
    if (rafId == null) scrollToBottom();
    return () => {
      if (rafId != null && typeof window !== "undefined" && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [open, chatMessages.length, chatSending]);

  // Tự giãn chiều cao ô nhập chat hỏi đáp (36px -> 96px) để không bị cắt chữ khi gõ nhiều dòng
  useEffect(() => {
    const el = chatTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 36), 96)}px`;
  }, [chatInput, open]);

  // Đóng bằng phím Escape
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const hasApiKey = Boolean(config?.apiKey?.trim());
  const activeModel = resolveModActiveModel(config);

  const isIssueFlagged = (issue) => {
    const noteText = (editedNotes[issue.id] ?? issue.suggestedNote ?? "").trim();
    return existingNotes.some(
      (n) => n.step === issue.step
        && (n.stopId ?? null) === (issue.stopId ?? null)
        && (n.field || "") === (issue.field || "")
        && (n.note || "").trim() === noteText,
    );
  };

  const handleStopPrecheck = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setStatusText("");
  };

  const handleRunPrecheck = async ({ forceFresh = false } = {}) => {
    if (!tour?.tourId || running) return;
    const latestCfg = loadModeratorAiConfig(userId);
    const latestRub = loadModeratorRubric(userId);
    setConfig(latestCfg);
    setRubric(latestRub);

    if (!latestCfg.apiKey?.trim()) {
      setError("Chưa cấu hình Gemini API Key. Hãy vào mục Cấu hình AI để nhập khóa.");
      return;
    }

    if (forceFresh) {
      clearCachedPrecheck(tour.tourId);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError("");
    setAppliedCriteria(false);
    setAppliedGeneral(false);
    setAppliedReject(false);
    setStatusText("Đang đọc toàn bộ 5 bước tour và đối chiếu bộ quy tắc kiểm duyệt…");

    try {
      const systemInstruction = buildModerationSystemPrompt(latestRub.content);
      const userPrompt = buildModerationPrecheckUserPrompt(tour);
      const res = await callGemini({
        apiKey: latestCfg.apiKey,
        model: resolveModActiveModel(latestCfg),
        systemInstruction,
        contents: [{ role: "user", text: userPrompt }],
        responseSchema: MODERATION_PRECHECK_SCHEMA,
        maxOutputTokens: 6144,
        temperature: 0.25,
        signal: controller.signal,
        onRetry: ({ delayMs, reason, fallbackModel }) => {
          if (reason === "fallback_model") {
            setStatusText(`Model chính đang bận — tự chuyển sang "${fallbackModel}"…`);
          } else if (reason === "timeout") {
            setStatusText(`Kết nối Gemini chậm — tự thử lại sau ${Math.ceil(delayMs / 1000)}s…`);
          } else {
            setStatusText(`Gemini đang bận, tự thử lại sau ${Math.ceil(delayMs / 1000)}s…`);
          }
        },
      });

      const sanitized = sanitizePrecheckResult(res.json, tour);
      const freshSignature = `${tour.tourId}|${tour.updatedAt || ""}|${tour.status || ""}|${latestRub.updatedAt || "default"}`;
      setResult(sanitized);
      setEditedNotes({});
      saveCachedPrecheck(tour.tourId, freshSignature, sanitized);
    } catch (err) {
      if (err?.name !== "AbortError") {
        setError(err?.message || "Không thể hoàn tất tiền kiểm bằng Gemini API.");
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
      setStatusText("");
    }
  };

  const handleApplyAllCriteria = () => {
    if (!result || !canEdit) return;
    const nextCriteria = {};
    for (const item of result.criteriaAssessment || []) {
      nextCriteria[item.key] = item.status === "PASS";
    }
    onApplyCriteria?.(nextCriteria);
    setAppliedCriteria(true);
  };

  const handleFlagOne = (issue) => {
    if (!canEdit) return;
    const noteText = (editedNotes[issue.id] ?? issue.suggestedNote ?? "").trim().slice(0, 500);
    if (!noteText || isIssueFlagged(issue)) return;
    onAddFlagNote?.({
      step: issue.step,
      stopId: issue.stopId ?? null,
      field: issue.field || "",
      label: issue.label,
      note: noteText,
    });
    // TourReviewScreen tự xóa criteria nếu cả 5 tiêu chí đang Đạt khi gắn cờ → đồng bộ lại trạng thái nút
    setAppliedCriteria(false);
  };

  const handleFlagAll = () => {
    if (!result || !canEdit) return;
    for (const issue of result.flaggedIssues || []) {
      if (!isIssueFlagged(issue)) {
        handleFlagOne(issue);
      }
    }
  };

  const handleApplyGeneral = () => {
    if (!result?.suggestedGeneralNote || !canEdit) return;
    onApplyGeneralNote?.(result.suggestedGeneralNote);
    setAppliedGeneral(true);
  };

  const handleApplyReject = () => {
    if (!result?.suggestedRejectionReasons?.length || !canEdit) return;
    onApplyRejectionReasons?.(result.suggestedRejectionReasons);
    setAppliedReject(true);
  };

  const handleStopChat = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setChatSending(false);
  };

  const submitChatText = async (rawText, { skipUserMessage = false, baseMessages = null } = {}) => {
    const text = String(rawText || "").trim();
    if (!text || chatSending || !tour) return;

    const latestCfg = loadModeratorAiConfig(userId);
    const latestRub = loadModeratorRubric(userId);
    if (!latestCfg.apiKey?.trim()) {
      setError("Vui lòng nhập Gemini API Key trong Cấu hình AI trước khi trò chuyện.");
      return;
    }

    const currentList = Array.isArray(baseMessages) ? baseMessages : chatMessages;
    let nextWithUser = currentList;
    if (!skipUserMessage) {
      const userMsg = { id: makeChatId(), role: "USER", content: text, createdAt: new Date().toISOString() };
      nextWithUser = saveModeratorTourChat(userId, tour.tourId, [...currentList, userMsg]);
      setChatMessages(nextWithUser);
    }
    setChatInput("");
    setChatSending(true);

    const controller = new AbortController();
    chatAbortRef.current = controller;

    try {
      const history = currentList
        .filter((m) => !m.isError)
        .slice(-6)
        .map((m) => ({
          role: m.role === "USER" ? "user" : "model",
          text: m.content,
        }));
      const res = await callGemini({
        apiKey: latestCfg.apiKey,
        model: resolveModActiveModel(latestCfg),
        systemInstruction: buildModerationFollowupSystemPrompt({
          tour,
          rubricText: latestRub.content,
          precheckResult: result,
        }),
        contents: [...history, { role: "user", text }],
        maxOutputTokens: 1536,
        temperature: 0.45,
        signal: controller.signal,
      });
      const truncatedSuffix = res.finishReason === "MAX_TOKENS"
        ? "\n\n*(Phản hồi bị cắt ngắn do chạm giới hạn độ dài — bạn có thể nhắn \"viết tiếp\" để xem phần còn lại.)*"
        : "";
      const aiMsg = {
        id: makeChatId(),
        role: "ASSISTANT",
        content: `${res.text}${truncatedSuffix}`,
        createdAt: new Date().toISOString(),
      };
      const nextWithAi = saveModeratorTourChat(userId, tour.tourId, [...nextWithUser, aiMsg]);
      setChatMessages(nextWithAi);
    } catch (err) {
      if (err?.name !== "AbortError") {
        const errMsg = {
          id: makeChatId(),
          role: "ASSISTANT",
          content: err?.message || "Lỗi khi hỏi AI.",
          isError: true,
          retryText: text,
          createdAt: new Date().toISOString(),
        };
        const nextWithErr = saveModeratorTourChat(userId, tour.tourId, [...nextWithUser, errMsg]);
        setChatMessages(nextWithErr);
      }
    } finally {
      chatAbortRef.current = null;
      setChatSending(false);
    }
  };

  const handleSendChat = async (e) => {
    e?.preventDefault();
    await submitChatText(chatInput);
  };

  const handleRetryChatError = async (errMsg) => {
    if (!errMsg?.retryText || chatSending || !tour) return;
    const withoutErr = saveModeratorTourChat(
      userId,
      tour.tourId,
      chatMessages.filter((m) => m.id !== errMsg.id),
    );
    setChatMessages(withoutErr);
    await submitChatText(errMsg.retryText, { skipUserMessage: true, baseMessages: withoutErr });
  };

  const handleClearChat = () => {
    if (!tour?.tourId || chatSending) return;
    clearModeratorTourChat(userId, tour.tourId);
    setChatMessages([]);
    setConfirmClearChat(false);
  };

  const handleCopy = async (id, text) => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Bỏ qua
    }
  };

  if (!open) return null;

  const decisionMeta = result ? (DECISION_META[result.recommendedDecision] || DECISION_META.REQUEST_CHANGES) : null;
  const unflaggedCount = result ? (result.flaggedIssues || []).filter((it) => !isIssueFlagged(it)).length : 0;

  return (
    <aside
      aria-label="Trợ lý AI kiểm duyệt tour"
      className="fixed top-0 right-0 z-[260] flex h-full w-full max-w-[440px] flex-col border-l border-indigo-200/80 bg-white shadow-2xl"
    >
      {/* Header */}
      <div className="shrink-0 bg-indigo-700 px-4 py-3 text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/15">
            <Sparkles size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight truncate">Trợ lý AI kiểm duyệt</p>
            <p className="text-[11px] text-indigo-100 truncate">
              {hasApiKey ? `Gemini · ${activeModel}` : "Chưa cấu hình API Key"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/moderator/ai-settings"
            title="Cấu hình API Key & Bộ quy tắc"
            className="p-1.5 rounded-lg text-indigo-100 hover:bg-white/15 hover:text-white"
          >
            <KeyRound size={15} />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Trợ lý AI kiểm duyệt"
            className="p-1.5 rounded-lg text-indigo-100 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Banner bộ quy tắc & thiếu API Key */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 text-slate-600 min-w-0 truncate">
          <FileText size={13} className="shrink-0 text-indigo-600" />
          <span className="truncate">
            Quy tắc: <b className="text-slate-800">{rubric.fileName}</b>
          </span>
        </span>
        <Link href="/moderator/ai-settings" className="shrink-0 font-bold text-indigo-700 hover:underline">
          Đổi quy tắc
        </Link>
      </div>

      {!hasApiKey && (
        <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between gap-2">
          <p className="text-[11px] text-amber-900 leading-snug">
            <b>Cần nhập Gemini API Key</b> trong phần Cấu hình AI để bắt đầu tiền kiểm.
          </p>
          <Link
            href="/moderator/ai-settings"
            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
          >
            Cấu hình
          </Link>
        </div>
      )}

      {/* Nội dung cuộn */}
      <div ref={scrollBodyRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-slate-50/40 [scrollbar-width:thin]">
        {/* Thanh hành động chạy tiền kiểm */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={running || !hasApiKey}
            onClick={() => handleRunPrecheck({ forceFresh: Boolean(result) })}
            className="flex-1 h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 transition active:scale-[0.98]"
          >
            {running ? <Loader2 size={14} className="animate-spin" /> : result ? <RotateCw size={14} /> : <Sparkles size={14} />}
            {running ? "Đang phân tích hồ sơ…" : result ? "Kiểm duyệt lại theo quy tắc hiện tại" : "Bắt đầu kiểm duyệt bằng AI"}
          </button>
          {running && (
            <button
              type="button"
              onClick={handleStopPrecheck}
              className="h-9 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Square size={11} /> Dừng
            </button>
          )}
        </div>

        {running && statusText && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2.5 text-xs font-semibold text-indigo-900 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin shrink-0 text-indigo-600" />
            <span>{statusText}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!result && !running && !error && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs text-slate-600 leading-relaxed">
            <p className="font-bold text-slate-900">Hỗ trợ rà soát &amp; đánh giá sơ bộ</p>
            <p>
              Trợ lý AI sẽ đối chiếu hồ sơ tour với <b>bộ quy tắc kiểm duyệt đã thiết lập</b> để đánh giá sơ bộ, khoanh vùng các nội dung chưa phù hợp và gợi ý ghi chú phản hồi cho đối tác.
            </p>
            <p className="text-[11px] text-slate-500">
              Kết quả chỉ mang tính tham khảo — kiểm duyệt viên luôn là người rà soát và đưa ra quyết định cuối cùng.
            </p>
            {!canEdit && (
              <p className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100">
                Tour này không còn ở trạng thái Chờ duyệt nên chế độ chỉ đọc được bật (vẫn xem được phân tích AI).
              </p>
            )}
          </div>
        )}

        {result && (
          <>
            {/* 1. Tổng quan & Đề xuất quyết định */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
              {decisionMeta && (
                <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${decisionMeta.cls}`}>
                  <decisionMeta.Icon size={14} />
                  {decisionMeta.label}
                </div>
              )}
              <p className="text-xs text-slate-700 leading-relaxed">{result.overallSummary}</p>

              {result.suggestedGeneralNote && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5 space-y-1.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                    Ghi chú chung gợi ý gửi đối tác
                  </p>
                  <p className="text-xs text-slate-800 leading-relaxed">{result.suggestedGeneralNote}</p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleApplyGeneral}
                      className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {appliedGeneral ? <Check size={12} /> : <Wand2 size={12} />}
                      {appliedGeneral ? "Đã điền ghi chú chung" : "Điền vào Ghi chú chung"}
                    </button>
                  )}
                </div>
              )}

              {result.recommendedDecision === "REJECT" && result.suggestedRejectionReasons?.length > 0 && (
                <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-2.5 space-y-1.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700">
                    Lý do từ chối đề xuất
                  </p>
                  <ul className="text-xs text-rose-900 list-disc pl-4 space-y-0.5">
                    {result.suggestedRejectionReasons.map((code) => (
                      <li key={code}>{REJECTION_REASONS.find((r) => r.code === code)?.label || code}</li>
                    ))}
                  </ul>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleApplyReject}
                      className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {appliedReject ? <Check size={12} /> : <Wand2 size={12} />}
                      {appliedReject ? "Đã chọn lý do từ chối" : "Chọn sẵn lý do từ chối"}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 2. Đánh giá 5 tiêu chí */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Đánh giá 5 tiêu chí
                </h3>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleApplyAllCriteria}
                    className="h-7 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {appliedCriteria ? <CheckCheck size={12} /> : <Check size={12} />}
                    {appliedCriteria ? "Đã áp dụng tiêu chí" : "Áp dụng tích tiêu chí"}
                  </button>
                )}
              </div>

              <ul className="space-y-2">
                {(result.criteriaAssessment || []).map((c) => {
                  const st = CRITERIA_STATUS_META[c.status] || CRITERIA_STATUS_META.WARN;
                  return (
                    <li key={c.key} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{c.label}</span>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.cls}`}>
                          <st.Icon size={11} /> {st.label}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-700 leading-relaxed">{c.reason}</p>
                      {c.evidence && (
                        <p className="text-[11px] text-slate-500 italic">Dẫn chứng: {c.evidence}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* 3. Danh sách lỗi & Gắn cờ 1 chạm */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Flag size={13} className="text-orange-500" />
                  Điểm cần lưu ý / Gắn cờ ({result.flaggedIssues?.length || 0})
                </h3>
                {canEdit && unflaggedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleFlagAll}
                    className="h-7 px-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Flag size={11} /> Gắn tất cả ({unflaggedCount})
                  </button>
                )}
              </div>

              {(result.flaggedIssues || []).length === 0 ? (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 font-medium">
                  Không phát hiện lỗi nghiêm trọng nào theo bộ quy tắc hiện tại.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {result.flaggedIssues.map((issue) => {
                    const sev = SEVERITY_META[issue.severity] || SEVERITY_META.MEDIUM;
                    const flagged = isIssueFlagged(issue);
                    const currentNote = editedNotes[issue.id] ?? issue.suggestedNote;

                    return (
                      <li
                        key={issue.id}
                        className={`rounded-xl border p-2.5 space-y-2 ${
                          flagged ? "border-orange-300 bg-orange-50/40" : "border-slate-200 bg-slate-50/60"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-indigo-800 truncate">{issue.label}</p>
                            <p className="text-xs font-semibold text-slate-900 mt-0.5">{issue.issueSummary}</p>
                          </div>
                          <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${sev.cls}`}>
                            {sev.label}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Ghi chú gửi đối tác (có thể sửa trước khi gắn)
                          </label>
                          <textarea
                            rows={2}
                            maxLength={500}
                            disabled={flagged || !canEdit}
                            value={currentNote}
                            onChange={(e) => setEditedNotes((prev) => ({ ...prev, [issue.id]: e.target.value }))}
                            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-slate-800 outline-none focus:border-orange-400 disabled:bg-slate-50 disabled:text-slate-600"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onJumpToIssue?.(issue)}
                            className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Crosshair size={12} /> Nhảy tới vị trí
                          </button>

                          {canEdit && (
                            flagged ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-700">
                                <Check size={13} /> Đã gắn cờ
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={!currentNote.trim()}
                                onClick={() => handleFlagOne(issue)}
                                className="h-7 px-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                              >
                                <Flag size={11} /> Gắn cờ &amp; thêm note
                              </button>
                            )
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}

        {/* 4. Hỏi đáp nhanh với AI về tour đang thẩm định */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Hỏi thêm AI về hồ sơ tour này
            </h3>
            {chatMessages.length > 0 && (
              confirmClearChat ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={chatSending}
                    onClick={handleClearChat}
                    className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-40"
                  >
                    Xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[10px] font-bold cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={chatSending}
                  onClick={() => setConfirmClearChat(true)}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-40"
                  title="Xóa lịch sử chat của tour này"
                >
                  <Trash2 size={11} /> Xóa chat
                </button>
              )
            )}
          </div>
          {chatMessages.length > 0 && (
            <div ref={chatListRef} className="space-y-2 max-h-60 overflow-y-auto pr-1 [scrollbar-width:thin]">
              {chatMessages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.role === "USER" ? "items-end" : "items-start"} gap-1`}>
                  <div
                    className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      m.role === "USER"
                        ? "bg-indigo-600 text-white whitespace-pre-wrap break-words"
                        : m.isError
                          ? "bg-rose-50 border border-rose-200 text-rose-700 whitespace-pre-wrap break-words"
                          : "bg-slate-100 text-slate-800"
                    }`}
                  >
                    {m.role === "ASSISTANT" && !m.isError ? <FormattedChatText text={m.content} /> : m.content}
                    {m.isError && m.retryText && (
                      <div className="mt-1.5">
                        <button
                          type="button"
                          disabled={chatSending}
                          onClick={() => handleRetryChatError(m)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white hover:bg-rose-100/70 px-2 py-0.5 text-[10.5px] font-bold text-rose-700 cursor-pointer disabled:opacity-45"
                        >
                          <RotateCw size={10} /> Thử lại
                        </button>
                      </div>
                    )}
                  </div>
                  {m.createdAt && formatChatTime(m.createdAt) && (
                    <span className={`text-[10px] font-medium text-slate-400 tabular-nums ${m.role === "USER" ? "pr-1" : "pl-1"}`}>
                      {formatChatTime(m.createdAt)}
                    </span>
                  )}
                  {m.role === "ASSISTANT" && !m.isError && (
                    <button
                      type="button"
                      onClick={() => handleCopy(m.id, m.content)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 hover:text-slate-800 px-1 cursor-pointer"
                    >
                      {copiedId === m.id ? <Check size={10} /> : <Copy size={10} />}
                      {copiedId === m.id ? "Đã chép" : "Copy"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {chatSending && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 size={12} className="animate-spin" /> AI đang phân tích…
              </span>
              <button type="button" onClick={handleStopChat} className="text-rose-700 font-bold hover:underline cursor-pointer">
                Dừng
              </button>
            </div>
          )}

          <form onSubmit={handleSendChat} className="flex items-end gap-1.5">
            <textarea
              ref={chatTextareaRef}
              rows={1}
              value={chatInput}
              disabled={!hasApiKey || chatSending}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  handleSendChat();
                }
              }}
              placeholder="VD: Viết lại ghi chú Điểm 1 cho mềm mỏng hơn…"
              className="flex-1 min-h-[36px] max-h-[96px] resize-none overflow-y-auto [scrollbar-width:thin] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-indigo-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() || !hasApiKey || chatSending}
              aria-label="Gửi câu hỏi cho AI"
              className="h-9 w-9 shrink-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
