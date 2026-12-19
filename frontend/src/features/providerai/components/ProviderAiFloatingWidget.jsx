"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  Sparkles,
  X,
  Send,
  ChevronRight,
  ChevronLeft,
  Route,
  Headphones,
  Wallet,
  ClipboardList,
  KeyRound,
  Loader2,
  Square,
  Check,
  Wand2,
  Plus,
  ExternalLink,
  AlertCircle,
  Maximize2,
  Minimize2,
  Minus,
  RotateCw,
  History,
  Trash2,
  Copy,
} from "lucide-react";
import {
  PROVIDER_AI_QUICK_ACTIONS,
  REVIEW_FIELD_OPTIONS,
} from "../constants";
import { useProviderAi } from "../context/ProviderAiContext";
import { isFieldEditableForTour } from "../services/tourDraftPersister";
import ProviderAiBatchPanel from "./ProviderAiBatchPanel";
import TourQuickPreviewModal from "./TourQuickPreviewModal";

const QUICK_ICONS = {
  "create-tour": Sparkles,
  tours: Route,
  support: Headphones,
  finance: Wallet,
  requests: ClipboardList,
  "ai-settings": KeyRound,
};

const QUICK_ACCENTS = {
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  teal: "bg-teal-50 text-teal-700 ring-teal-200/70",
  sky: "bg-sky-50 text-sky-700 ring-sky-200/70",
  amber: "bg-amber-50 text-amber-700 ring-amber-200/70",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200/70",
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
};

const STARTER_PROMPTS = [
  "Tạo cho tôi 3 tour trải nghiệm di sản: 1) Theo chân nghệ nhân gốm Bát Tràng, 2) Chiều phố cổ Hội An & nghề đèn lồng, 3) Ký ức kinh thành Huế & trà cung đình",
  "Tạo cho tôi 2 tour trong ngày về ẩm thực và làng nghề truyền thống Hà Nội",
  "Gợi ý giúp tôi 1 tour 2 ngày 1 đêm tại Ninh Bình giàu tính tương tác văn hóa",
];

const REVIEW_STARTER_PROMPTS = [
  "Kiểm tra xem tour đang mở đã đạt đủ 5 tiêu chí kiểm duyệt của JourneyGo chưa và cần cải thiện điểm nào?",
  "Gợi ý viết lại mô tả và điểm nổi bật giàu cảm xúc bản địa, súc tích hơn",
  "Đánh giá bảng giá hiện tại theo 4 loại hành khách và đề xuất mức giá hợp lý",
];

function formatSessionTime(iso) {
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

const TOUR_BOILERPLATE_TOKENS = new Set([
  "tao", "goi", "y", "thiet", "ke", "len", "hoach", "lich", "trinh", "lap", "dung",
  "xay", "viet", "soan", "lam", "giup", "cho", "toi", "minh", "em", "anh", "chi", "ban",
  "nhap", "tour", "du", "hanh", "chuyen", "di", "tuyen", "mot", "hai", "ba", "bon", "nam",
  "sau", "bay", "tam", "chin", "muoi", "nhieu", "vai", "cac", "nhe", "nha", "a", "duoc",
  "khong", "hay", "muon", "can", "moi", "thu", "xem", "voi", "ve", "cua", "tai", "o",
]);

function extractSpecificTokens(text) {
  const normalized = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
  return normalized
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !TOUR_BOILERPLATE_TOKENS.has(w));
}

function isGreetingOrQuestionOnly(s) {
  if (/^(xin\s*chào|chào(\s*(bạn|ai|bot|em|anh|chị|shop|ad))?|hello|hi|hey|alo|cảm\s*ơn|thank(s|\s*you)?|ok(e|ay)?|ừ|uh|test|thử|bạn\s+là\s+ai|bạn\s+(có\s+thể\s+)?làm\s+(được\s+)?gì|hướng\s+dẫn|help)[!?.…\s]*$/i.test(s)) {
    return true;
  }
  return false;
}

/** Nhận diện câu lệnh yêu cầu tạo tour nhưng còn thiếu địa điểm/chủ đề (VD: "tạo tour", "tạo cho tôi 2 tour"). */
export function isBareTourRequest(text) {
  const s = String(text || "").trim().toLowerCase();
  if (!s || isGreetingOrQuestionOnly(s)) return false;
  const hasTourTopic = /(tour|hành trình|lịch trình|chuyến đi|tuyến|bản nháp)/i.test(s);
  const hasCreateVerb = /(^|[\s,.(])(tạo|gợi ý|thiết kế|lên kế hoạch|lên lịch|lập|dựng|xây dựng|viết|soạn|làm giúp)([\s,]|$)/i.test(s);
  return hasTourTopic && hasCreateVerb && extractSpecificTokens(s).length === 0;
}

/**
 * Phân biệt câu lệnh ĐỦ THÔNG TIN để tạo bản nháp tour với câu chào hỏi / câu hỏi chung / câu lệnh quá chung chung.
 * Tránh trường hợp đối tác chỉ nhắn "xin chào", "tour đà nẵng có gì hay" hoặc "tạo tour" mà AI tự bịa tour.
 */
export function shouldGenerateTourDraft(text) {
  const s = String(text || "").trim().toLowerCase();
  if (!s || isGreetingOrQuestionOnly(s)) return false;

  const hasTourTopic = /(tour|hành trình|lịch trình|chuyến đi|tuyến|bản nháp|điểm đến|địa điểm|\d+\s*ngày|\d+\s*đêm|trong ngày)/i.test(s);
  const hasCreateVerb = /(^|[\s,.(])(tạo|gợi ý|thiết kế|lên kế hoạch|lên lịch|lập|dựng|xây dựng|viết|soạn|làm giúp)([\s,]|$)/i.test(s);
  const looksLikeQuestion = /\?$/.test(s)
    || /(hỏi về|có gì hay|như thế nào|là gì|bao nhiêu tiền|giải thích|cho hỏi|tại sao|vì sao)/i.test(s);

  if (!hasTourTopic) return false;
  if (looksLikeQuestion && !hasCreateVerb) return false;
  if (!hasCreateVerb && (s.length < 12 || /^(bạn|hệ thống|ai|trợ lý)\s/i.test(s))) {
    return false;
  }

  return extractSpecificTokens(s).length >= 1;
}

/**
 * Nhận diện câu lệnh muốn TẠO tour mới (khác với yêu cầu sửa nội dung tour đang mở).
 * Chỉ dùng khi đang ở trong chi tiết tour để hỏi lại trước khi chạy luồng tạo bản nháp.
 * Lưu ý: không dùng \b vì JavaScript coi ký tự có dấu tiếng Việt là non-word.
 */
export function looksLikeCreateTourRequest(text) {
  const s = String(text || "").trim().toLowerCase();
  if (!s) return false;
  if (!/(tour|hành trình|tuyến|chương trình|kế hoạch)/.test(s)) return false;

  // Câu sửa tour đang mở → không phải tạo mới
  if (/(sửa|chỉnh|cập nhật|viết lại|đổi |đổi$|đổi giá|tối ưu|rút gọn|cải thiện|điều chỉnh|bổ sung|thêm vào|gợi ý sửa|tour này|tour đang|của tour)/.test(s)) {
    return false;
  }

  // Động từ tạo mới: tạo / thiết kế / lên kế hoạch / dựng / xây dựng / làm giúp…
  return /(^|[\s,.(])(tạo|thiết kế|lên kế hoạch|lên lịch|dựng|xây dựng|làm)([\s,]|$)/.test(s);
}

/** Render văn bản hỗ trợ **in đậm** và xuống dòng an toàn (không dùng dangerouslySetInnerHTML). */
function SafeFormattedText({ text }) {
  const lines = String(text || "").split(/\r?\n/);
  return (
    <div className="space-y-1.5 whitespace-pre-wrap break-words">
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
 * Widget & Drawer Trợ lý AI dành cho Đối tác (đặt ở ProviderLayout).
 * - Bấm lần 1: hiện thẻ gợi ý nhanh (Tạo tour bằng AI, Quản lý Tour, Hỗ trợ KH, Tài chính, Cấu hình Key...)
 * - Mở Drawer: hỗ trợ 2 chế độ: (1) Tạo N bản nháp tour, (2) Chat & Sửa từng trường giữ nguyên context
 */
export default function ProviderAiFloatingWidget() {
  const router = useRouter();
  const pathname = usePathname();
  const ai = useProviderAi();

  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState(null);
  const [composerMode, setComposerMode] = useState("create"); // "create" | "chat"
  const [targetField, setTargetField] = useState("");
  const [targetStopIndex, setTargetStopIndex] = useState(0);
  const [targetDayIndex, setTargetDayIndex] = useState(0);
  const [previewTourId, setPreviewTourId] = useState(null);
  const [applyError, setApplyError] = useState("");
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);
  const fieldMenuRef = useRef(null);
  const menuContainerRef = useRef(null);

  const messagesContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const activeTour = ai?.activeTour;
  const activeTourId = activeTour?.tourId ?? null;
  const contextBatch = ai?.currentContextBatch ?? null;
  const editableFieldOptions = useMemo(
    () => (activeTour ? REVIEW_FIELD_OPTIONS.filter((opt) => isFieldEditableForTour(activeTour, opt.key)) : []),
    [activeTour],
  );
  const activeTourEditable = editableFieldOptions.length > 0;
  const lastMsgId = ai?.messages?.[ai.messages.length - 1]?.id ?? null;

  // Khi mở lại khung chat từ nút ngoài (VD "Tạo tour bằng AI"), tự đóng bảng Lịch sử để vào thẳng cuộc trò chuyện
  const [seenDrawerOpen, setSeenDrawerOpen] = useState(Boolean(ai?.drawerOpen));
  if (Boolean(ai?.drawerOpen) !== seenDrawerOpen) {
    setSeenDrawerOpen(Boolean(ai?.drawerOpen));
    if (ai?.drawerOpen && historyOpen) {
      setHistoryOpen(false);
      setConfirmDeleteSessionId(null);
    }
  }

  // Tự chuyển sang chế độ hỏi & sửa nội dung và reset trường/chỉ số/lỗi khi đối tác mở tour khác
  const [seenTourId, setSeenTourId] = useState(activeTourId);
  if (activeTourId !== seenTourId) {
    setSeenTourId(activeTourId);
    setTargetField("");
    setTargetStopIndex(0);
    setTargetDayIndex(0);
    setFieldMenuOpen(false);
    setApplyError("");
    if (activeTourId) {
      setComposerMode("chat");
    }
  }

  // Luôn cuộn xuống cuối khung chat khi mở khung chat, chuyển phiên hoặc có tin nhắn / trạng thái mới
  useEffect(() => {
    if (!ai?.drawerOpen || historyOpen) return undefined;
    const scrollToEnd = () => {
      const container = messagesContainerRef.current;
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
      messagesEndRef.current?.scrollIntoView?.({ behavior: "auto", block: "end" });
    };
    const rafId = typeof window !== "undefined" && window.requestAnimationFrame
      ? window.requestAnimationFrame(scrollToEnd)
      : null;
    if (rafId == null) scrollToEnd();
    return () => {
      if (rafId != null && typeof window !== "undefined" && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    ai?.drawerOpen,
    ai?.activeSessionId,
    historyOpen,
    ai?.messages?.length,
    lastMsgId,
    ai?.statusText,
    ai?.generating,
    ai?.chatSending,
    applyError,
  ]);

  // Tự giãn chiều cao ô nhập lệnh theo nội dung (tối đa 120px) để không bị cắt chữ hay hiện thanh cuộn thô
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 120)}px`;
  }, [ai?.draftPrompt, ai?.drawerOpen, historyOpen]);

  // Đóng dropdown chọn trường khi bấm ra ngoài
  useEffect(() => {
    if (!fieldMenuOpen) return undefined;
    const handlePointerDown = (e) => {
      if (fieldMenuRef.current && !fieldMenuRef.current.contains(e.target)) {
        setFieldMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [fieldMenuOpen]);

  // Đóng menu gợi ý nhanh khi bấm ra ngoài hoặc nhấn phím Escape
  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  // Xác định vị trí tour đang mở trong đợt tạo AI để hiện thanh "Tour X/N ← →"
  const batchNav = useMemo(() => {
    if (!contextBatch || !activeTourId) return null;
    const savedItems = (contextBatch.items || []).filter((it) => it.status === "saved" && it.tourId);
    const idx = savedItems.findIndex((it) => Number(it.tourId) === Number(activeTourId));
    if (idx < 0) return null;
    return {
      batch: contextBatch,
      savedItems,
      currentIndex: idx,
      prevTourId: idx > 0 ? savedItems[idx - 1].tourId : null,
      nextTourId: idx < savedItems.length - 1 ? savedItems[idx + 1].tourId : null,
    };
  }, [contextBatch, activeTourId]);

  const selectedFieldMeta = useMemo(
    () => REVIEW_FIELD_OPTIONS.find((f) => f.key === targetField) || null,
    [targetField],
  );

  if (!ai) return null;

  const {
    userName,
    hasApiKey,
    activeModel,
    messages,
    sessions,
    activeSessionId,
    batches,
    drawerOpen,
    setDrawerOpen,
    draftPrompt,
    setDraftPrompt,
    generating,
    runningBatchId,
    statusText,
    resumedNotice,
    chatSending,
    applyingId,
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
  } = ai;

  // Trong chi tiết tour chỉ hỗ trợ "Hỏi & Sửa nội dung"; ở ngoài (danh sách tour, trang khác)
  // chỉ hỗ trợ "Tạo bản nháp tour".
  const inTourDetail = Boolean(activeTour?.tourId);
  const effectiveComposerMode = inTourDetail ? "chat" : "create";
  const runningBatch = runningBatchId ? batches.find((b) => b.id === runningBatchId) || null : null;

  const handleToggleFab = () => {
    if (drawerOpen) {
      setDrawerOpen(false);
      setMinimized(false);
      return;
    }
    // Đã thu nhỏ trước đó: mở lại thẳng vào phiên chat, bỏ qua menu gợi ý
    if (minimized) {
      setMinimized(false);
      setMenuOpen(false);
      setDrawerOpen(true);
      return;
    }
    if (!menuOpen) {
      setMenuOpen(true);
      return;
    }
    setMenuOpen(false);
    setDrawerOpen(true);
  };

  const handleMinimize = () => {
    setDrawerOpen(false);
    setMinimized(true);
  };

  const handleCloseDrawer = () => {
    setDrawerOpen(false);
    setMinimized(false);
  };

  const handleQuickAction = (item) => {
    setMenuOpen(false);
    if (item.action === "open_create_tour") {
      setComposerMode("create");
      setDrawerOpen(true);
      // Chỉ chuyển sang tab Quản lý tour khi chưa ở trong khu vực tour
      // (đang ở danh sách tour hoặc chi tiết tour thì giữ nguyên trang hiện tại).
      if (!/^\/provider\/tours(\/|$)/.test(pathname || "")) {
        router.push("/provider/tours");
      }
      return;
    }
    if (item.href) {
      router.push(item.href);
    }
  };

  const handleOpenEditTour = (tourId) => {
    setPreviewTourId(null);
    router.push(`/provider/tours/${tourId}/edit`);
  };

  /** Sao chép nội dung 1 tin nhắn vào clipboard. */
  const handleCopyMessage = async (msg) => {
    const text = String(msg?.content || "");
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedMsgId(msg.id);
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === msg.id ? null : prev)), 1500);
    } catch {
      // Bỏ qua khi trình duyệt chặn clipboard
    }
  };

  /** Gửi lại đúng câu lệnh của 1 tin nhắn người dùng trong phiên hiện tại. */
  const handleResendMessage = async (msg) => {
    const text = String(msg?.content || "").trim();
    if (!text || generating || chatSending) return;
    setApplyError("");
    // Đang ở chi tiết tour mà gửi lại lệnh tạo tour mới → đi qua luồng xác nhận & mở phiên mới
    if (inTourDetail && (msg.kind === "batch_request" || looksLikeCreateTourRequest(text))) {
      proposeCreateTourFromReview(text);
      return;
    }
    if (!activeTourId && effectiveComposerMode === "create" && shouldGenerateTourDraft(text)) {
      setComposerMode("create");
      await generateTourBatch(text);
    } else {
      setComposerMode("chat");
      await sendChatMessage(text, {
        targetField: activeTourEditable ? targetField : "",
        stopIndex: targetStopIndex,
        dayIndex: targetDayIndex,
      });
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const text = String(draftPrompt || "").trim();
    if (!text || generating || chatSending) return;
    setDraftPrompt("");
    setApplyError("");

    // Đang trong chi tiết tour nhưng đối tác muốn tạo tour mới → lưu câu chat + thẻ xác nhận vào lịch sử (không mất khi F5)
    if (inTourDetail && looksLikeCreateTourRequest(text)) {
      proposeCreateTourFromReview(text);
      return;
    }

    if (effectiveComposerMode === "create") {
      if (shouldGenerateTourDraft(text)) {
        await generateTourBatch(text);
      } else {
        // Nếu lượt trước đối tác vừa nhắn câu tạo tour thiếu thông tin (VD: "tạo tour") và AI vừa hỏi bổ sung,
        // nay đối tác trả lời địa điểm/chủ đề (VD: "đà nẵng 2 ngày, ẩm thực") → ghép ngữ cảnh tạo tour luôn!
        const lastUserMsg = [...messages].reverse().find((m) => m.role === "USER" && m.content);
        const lastMsg = messages[messages.length - 1];
        if (
          lastMsg?.role === "ASSISTANT"
          && lastUserMsg
          && isBareTourRequest(lastUserMsg.content)
          && !isGreetingOrQuestionOnly(text.toLowerCase())
          && extractSpecificTokens(text).length >= 1
        ) {
          await generateTourBatch(`${lastUserMsg.content} — ${text}`);
        } else {
          await sendChatMessage(text);
        }
      }
    } else {
      await sendChatMessage(text, {
        targetField: activeTourEditable ? targetField : "",
        stopIndex: targetStopIndex,
        dayIndex: targetDayIndex,
      });
    }
  };

  const handleApplySuggestion = async (msgId, suggestion) => {
    setApplyError("");
    try {
      await applySuggestionToActiveTour(msgId, suggestion);
    } catch (err) {
      setApplyError(err?.message || "Không thể áp dụng vào tour hiện tại.");
    }
  };

  /** Chạy luồng tạo bản nháp tour từ thẻ xác nhận: quay về Quản lý Tour, mở phiên chat mới rồi tạo tour. */
  const handleConfirmCreateTour = async (msgId, promptText) => {
    const text = String(promptText || "").trim();
    if (!text || generating || chatSending) return;
    resolveCreateTourConfirm(msgId, "confirmed");
    setHistoryOpen(false);
    setComposerMode("create");
    // Quay về trang Quản lý Tour Du Lịch, mở phiên chat mới rồi chạy tạo bản nháp tour
    if (pathname !== "/provider/tours") {
      router.push("/provider/tours");
    }
    startNewSession();
    setDrawerOpen(true);
    await generateTourBatch(text);
  };

  return (
    <>
      <TourQuickPreviewModal
        tourId={previewTourId}
        open={Boolean(previewTourId)}
        onClose={() => setPreviewTourId(null)}
        onOpenEdit={handleOpenEditTour}
      />

      {/* Khung chat nổi gọn gàng (không chiếm toàn bộ chiều cao màn hình) */}
      {drawerOpen && (
        <section
          aria-label="Trợ lý AI Đối tác"
          className={`fixed bottom-24 right-4 z-[260] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-[width,height] duration-200 ${
            expanded
              ? "h-[640px] max-h-[82vh] w-[440px] max-w-[calc(100vw-2rem)]"
              : "h-[500px] max-h-[70vh] w-[390px] max-w-[calc(100vw-2rem)]"
          }`}
        >
          {/* Header */}
          <div className="shrink-0 bg-emerald-800 px-3.5 py-2.5 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/15">
                <Bot size={16} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-bold leading-tight truncate">Trợ lý AI Đối tác</p>
                <p className="text-[10.5px] text-emerald-100 truncate">
                  {hasApiKey ? `Gemini · ${activeModel}` : "Chưa cấu hình API Key"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen((prev) => !prev);
                  setConfirmDeleteSessionId(null);
                }}
                title="Lịch sử phiên trò chuyện"
                aria-label="Lịch sử phiên trò chuyện"
                aria-pressed={historyOpen}
                className={`relative p-1.5 rounded-lg transition cursor-pointer ${
                  historyOpen ? "bg-white/25 text-white" : "text-emerald-50 hover:bg-white/15"
                }`}
              >
                <History size={15} />
                {sessions.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-lime-300 text-emerald-950 text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                    {sessions.length > 9 ? "9+" : sessions.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  startNewSession();
                  setHistoryOpen(false);
                }}
                disabled={generating || chatSending}
                title="Phiên trò chuyện mới (vẫn giữ phiên cũ trong Lịch sử)"
                aria-label="Phiên trò chuyện mới"
                className="p-1.5 rounded-lg text-emerald-50 hover:bg-white/15 cursor-pointer disabled:opacity-40"
              >
                <Plus size={15} />
              </button>
              <Link
                href="/provider/ai-settings"
                onClick={() => setDrawerOpen(false)}
                title="Cấu hình API Key"
                className="p-1.5 rounded-lg text-emerald-50 hover:bg-white/15"
              >
                <KeyRound size={14} />
              </Link>
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                title={expanded ? "Thu gọn khung chat" : "Mở rộng khung chat"}
                aria-label={expanded ? "Thu gọn khung chat" : "Mở rộng khung chat"}
                className="p-1.5 rounded-lg text-emerald-50 hover:bg-white/15 cursor-pointer"
              >
                {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button
                type="button"
                onClick={handleMinimize}
                title="Thu nhỏ khung chat (bấm nút AI để mở lại)"
                aria-label="Thu nhỏ khung chat"
                className="p-1.5 rounded-lg text-emerald-50 hover:bg-white/15 cursor-pointer"
              >
                <Minus size={15} />
              </button>
              <button
                type="button"
                onClick={handleCloseDrawer}
                aria-label="Đóng Trợ lý AI"
                className="p-1.5 rounded-lg text-emerald-50 hover:bg-white/15 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Banner thiếu API Key */}
          {!hasApiKey && (
            <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="text-[11px] text-amber-900 leading-snug">
                <b>Cần nhập Gemini API Key</b> (lưu cục bộ trên trình duyệt) để AI tạo tour &amp; trả lời.
              </div>
              <Link
                href="/provider/ai-settings"
                onClick={() => setDrawerOpen(false)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
              >
                Nhập Key
              </Link>
            </div>
          )}

          {/* Banner ngữ cảnh tour đang mở review trong TourWizard */}
          {activeTour?.tourId && (
            <div className="shrink-0 bg-emerald-50/90 border-b border-emerald-200/80 px-3.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    Đang xem &amp; giữ ngữ cảnh tour
                  </p>
                  <p className="text-xs font-bold text-emerald-950 truncate">
                    {activeTour.title || `Tour #${activeTour.tourId}`}
                  </p>
                </div>
                {batchNav && (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[11px] font-bold text-emerald-800 tabular-nums mr-0.5">
                      {batchNav.currentIndex + 1}/{batchNav.savedItems.length}
                    </span>
                    <button
                      type="button"
                      disabled={!batchNav.prevTourId}
                      onClick={() => batchNav.prevTourId && handleOpenEditTour(batchNav.prevTourId)}
                      title="Tour trước trong lô"
                      className="w-6 h-6 rounded-md border border-emerald-200 bg-white text-emerald-800 flex items-center justify-center disabled:opacity-35 cursor-pointer hover:bg-emerald-100"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={!batchNav.nextTourId}
                      onClick={() => batchNav.nextTourId && handleOpenEditTour(batchNav.nextTourId)}
                      title="Tour tiếp theo trong lô"
                      className="w-6 h-6 rounded-md border border-emerald-200 bg-white text-emerald-800 flex items-center justify-center disabled:opacity-35 cursor-pointer hover:bg-emerald-100"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Nội dung chính */}
          {historyOpen ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/60 [scrollbar-width:thin]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <History size={14} className="text-emerald-700" />
                  Lịch sử phiên trò chuyện ({sessions.length})
                </p>
                <button
                  type="button"
                  disabled={generating || chatSending}
                  onClick={() => {
                    startNewSession();
                    setHistoryOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus size={12} /> Phiên mới
                </button>
              </div>

              {sessions.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Chưa có phiên trò chuyện nào được lưu.
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {sessions.map((s) => {
                    const isActive = s.id === activeSessionId;
                    const msgCount = (s.messages || []).length;
                    const timeStr = formatSessionTime(s.updatedAt);
                    const confirmingDelete = confirmDeleteSessionId === s.id;
                    return (
                      <li
                        key={s.id}
                        className={`group flex items-center gap-2 rounded-xl border p-2.5 transition ${
                          isActive
                            ? "border-emerald-300 bg-emerald-50/70"
                            : "border-slate-200 bg-white hover:border-emerald-200 hover:bg-emerald-50/30"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            switchSession(s.id);
                            setConfirmDeleteSessionId(null);
                            setHistoryOpen(false);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {s.title || "Phiên trò chuyện"}
                            </p>
                            {isActive && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-700 text-white text-[9.5px] font-bold shrink-0">
                                Đang mở
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-0.5">
                            {msgCount} tin nhắn{timeStr ? ` · ${timeStr}` : ""}
                          </p>
                        </button>
                        {confirmingDelete ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={generating || chatSending}
                              onClick={() => {
                                deleteSession(s.id);
                                setConfirmDeleteSessionId(null);
                              }}
                              className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSessionId(null)}
                              className="px-1.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[10px] font-bold cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={generating || chatSending}
                            onClick={() => setConfirmDeleteSessionId(s.id)}
                            title="Xóa phiên này"
                            aria-label="Xóa phiên này"
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer disabled:opacity-40 shrink-0"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <>
              {/* Luồng tin nhắn chat */}
              <div
                ref={messagesContainerRef}
                className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-slate-50/50 [scrollbar-width:thin]"
              >
                {messages.length === 0 && (
                  <div className="space-y-3 py-2">
                    {sessions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHistoryOpen(true)}
                        className="w-full flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/70 px-3 py-2 text-xs font-bold text-emerald-800 cursor-pointer transition"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <History size={14} /> Quay lại phiên cũ ({sessions.length} phiên đã lưu)
                        </span>
                        <ChevronRight size={14} />
                      </button>
                    )}

                    <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-2xs space-y-2">
                      <p className="text-sm font-bold text-slate-900">
                        Xin chào{userName ? ` ${userName}` : ""}!
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Mình có thể đọc văn phong từ các tour sẵn có của bạn kết hợp thông tin thực tế để tạo sẵn nhiều <b>bản nháp</b>, rồi đồng hành cùng bạn rà soát &amp; chỉnh sửa từng trường trước khi gửi duyệt.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-500 px-1">
                        {inTourDetail ? "Gợi ý câu hỏi tối ưu tour đang mở:" : "Gợi ý lệnh tạo tour nhanh:"}
                      </p>
                      {(inTourDetail ? REVIEW_STARTER_PROMPTS : STARTER_PROMPTS).map((sample, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setComposerMode(inTourDetail ? "chat" : "create");
                            setDraftPrompt(sample);
                          }}
                          className="w-full text-left rounded-xl border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/50 px-3 py-2 text-xs text-slate-700 transition cursor-pointer"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg, msgIdx) => {
                  const isUser = msg.role === "USER";
                  const msgBatch = msg.batchId ? batches.find((b) => b.id === msg.batchId) : null;
                  const sug = msg.suggestion;
                  const canApplyHere = Boolean(
                    sug && Number(activeTour?.tourId) === Number(sug.tourId),
                  );
                  const canRetryMsg = Boolean(
                    msg.isError && (
                      msg.retryPayload ||
                      messages.slice(0, msgIdx).some((m) => m.role === "USER" && m.content)
                    ),
                  );

                  return (
                    <div key={msg.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"} gap-1.5`}>
                      <div
                        className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                          isUser
                            ? "bg-emerald-700 text-white rounded-br-md"
                            : msg.isError
                              ? "bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-md"
                              : "bg-white text-slate-800 border border-slate-200/90 rounded-bl-md"
                        }`}
                      >
                        <SafeFormattedText text={msg.content} />

                        {msg.needsApiKey && (
                          <Link
                            href="/provider/ai-settings"
                            onClick={() => setDrawerOpen(false)}
                            className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-bold text-white"
                          >
                            <KeyRound size={12} /> Tới trang Cấu hình API Key
                          </Link>
                        )}

                        {msg.kind === "create_tour_confirm" && msg.createIntentPrompt && (
                          <div className="mt-2.5 space-y-2">
                            <p className="rounded-lg bg-emerald-50/70 border border-emerald-100 px-2.5 py-1.5 text-xs text-slate-700 italic line-clamp-3">
                              “{msg.createIntentPrompt}”
                            </p>
                            {msg.createIntentStatus === "confirmed" ? (
                              <p className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                                <Check size={13} /> Đã chuyển sang phiên mới để tạo bản nháp tour
                              </p>
                            ) : msg.createIntentStatus === "cancelled" ? (
                              <p className="text-[11px] font-medium text-slate-400">
                                Đã hủy tạo tour mới.
                              </p>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={generating || chatSending}
                                  onClick={() => handleConfirmCreateTour(msg.id, msg.createIntentPrompt)}
                                  className="h-7 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Sparkles size={12} /> Tạo bản nháp tour ngay
                                </button>
                                <button
                                  type="button"
                                  onClick={() => resolveCreateTourConfirm(msg.id, "cancelled")}
                                  className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-bold cursor-pointer hover:bg-slate-50"
                                >
                                  Hủy
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {canRetryMsg && (
                          <div className="mt-2">
                            <button
                              type="button"
                              disabled={generating || chatSending}
                              onClick={() => retryFailedMessage(msg.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-100/70 px-2.5 py-1 text-[11px] font-bold text-rose-700 shadow-2xs transition active:scale-95 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCw size={12} /> Thử lại
                            </button>
                          </div>
                        )}

                        {/* Nguồn tham khảo từ Google Search Grounding */}
                        {Array.isArray(msg.sources) && msg.sources.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Nguồn tra cứu tham khảo
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {msg.sources.slice(0, 4).map((src, sIdx) => (
                                <a
                                  key={sIdx}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 max-w-[200px] truncate"
                                >
                                  <span className="truncate">{src.title}</span>
                                  <ExternalLink size={9} className="shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Thẻ gợi ý chỉnh sửa trường có nút Áp dụng ngay */}
                        {sug && (
                          <div className="mt-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-bold text-emerald-800">
                                Đề xuất mới · {sug.fieldLabel}
                                {sug.stopName ? ` (${sug.stopName})` : ""}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white border border-emerald-100 p-2 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                              {sug.suggestedPrices
                                ? [
                                  ["ADULT", "Người lớn"],
                                  ["CHILD", "Trẻ em"],
                                  ["TODDLER", "Trẻ nhỏ"],
                                  ["INFANT", "Em bé"],
                                ]
                                  .filter(([k]) => sug.suggestedPrices[k] != null)
                                  .map(([k, label]) => `${label}: ${Number(sug.suggestedPrices[k]).toLocaleString("vi-VN")}đ`)
                                  .join("\n")
                                : sug.suggestedList?.length
                                  ? sug.suggestedList.map((line) => `• ${line}`).join("\n")
                                  : sug.suggestedValue}
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              {sug.applied ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                                  <Check size={13} /> Đã áp dụng vào tour
                                </span>
                              ) : canApplyHere ? (
                                isFieldEditableForTour(activeTour, sug.fieldKey) ? (
                                  <button
                                    type="button"
                                    disabled={applyingId === sug.id}
                                    onClick={() => handleApplySuggestion(msg.id, sug)}
                                    className="h-7 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    {applyingId === sug.id
                                      ? <Loader2 size={12} className="animate-spin" />
                                      : <Wand2 size={12} />}
                                    Áp dụng vào trường này
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                                    Tour đang ở chế độ chỉ đọc — không thể áp dụng
                                  </span>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditTour(sug.tourId)}
                                  className="h-7 px-2.5 rounded-lg border border-emerald-300 bg-white text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  Mở tour để áp dụng <ExternalLink size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Thời gian gửi nằm ngay dưới bong bóng chat, phía trên hàng Copy / Gửi lại */}
                      {msg.createdAt && formatSessionTime(msg.createdAt) && (
                        <span className={`text-[10px] font-medium text-slate-400 tabular-nums ${isUser ? "pr-1" : "pl-1"}`}>
                          {formatSessionTime(msg.createdAt)}
                        </span>
                      )}

                      {/* Nút nhỏ dưới bong bóng tin nhắn của người dùng hoặc câu trả lời của AI */}
                      {!msg.isError && !msg.needsApiKey && msg.kind !== "create_tour_confirm" && String(msg.content || "").trim() && (
                        <div className={`flex items-center gap-1 ${isUser ? "pr-0.5" : "pl-0.5"}`}>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg)}
                            title={isUser ? "Sao chép câu lệnh" : "Sao chép câu trả lời"}
                            aria-label={isUser ? "Sao chép câu lệnh" : "Sao chép câu trả lời"}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer"
                          >
                            {copiedMsgId === msg.id ? <Check size={10} /> : <Copy size={10} />}
                            {copiedMsgId === msg.id ? "Đã chép" : "Copy"}
                          </button>
                          {isUser && (
                            <button
                              type="button"
                              disabled={generating || chatSending}
                              onClick={() => handleResendMessage(msg)}
                              title="Gửi lại câu lệnh này"
                              aria-label="Gửi lại câu lệnh này"
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <RotateCw size={10} /> Gửi lại
                            </button>
                          )}
                        </div>
                      )}

                      {/* Nhúng thẻ tiến độ đợt tạo tour ngay trong dòng chat */}
                      {msgBatch && msg.kind === "batch_result" && (
                        <div className="w-full">
                          <ProviderAiBatchPanel
                            batch={msgBatch}
                            activeTourId={activeTour?.tourId}
                            generating={generating}
                            compact
                            onPreview={(id) => setPreviewTourId(id)}
                            onOpenEdit={handleOpenEditTour}
                            onRetryItem={retryBatchTour}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Trạng thái đang chạy tạo tour / đang trả lời */}
                {(generating || chatSending) && (
                  <div className="rounded-xl border border-emerald-200 bg-white p-3 shadow-2xs space-y-2">
                    {resumedNotice && (
                      <div className="rounded-lg bg-sky-50 border border-sky-200/80 px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 flex items-center gap-1.5">
                        <RotateCw size={12} className="shrink-0 text-sky-600" />
                        <span>{resumedNotice}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-emerald-800">
                        <Loader2 size={14} className="animate-spin text-emerald-600" />
                        {statusText || "AI đang suy nghĩ…"}
                      </span>
                      {(generating || chatSending) && (
                        <button
                          type="button"
                          onClick={stopGeneration}
                          className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Square size={10} /> Dừng
                        </button>
                      )}
                    </div>
                    {generating && runningBatch && (
                      <ProviderAiBatchPanel
                        batch={runningBatch}
                        activeTourId={activeTour?.tourId}
                        generating
                        compact
                        onPreview={(id) => setPreviewTourId(id)}
                        onOpenEdit={handleOpenEditTour}
                        onRetryItem={retryBatchTour}
                      />
                    )}
                  </div>
                )}

                {applyError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" /> {applyError}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Khu vực nhập lệnh phía dưới */}
              <form onSubmit={handleSubmit} className="shrink-0 border-t border-slate-200 bg-white p-3 space-y-2">
                {/* Chọn chế độ: Tạo bản nháp tour | Hỏi & Sửa nội dung */}
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                    {!inTourDetail ? (
                      <button
                        type="button"
                        onClick={() => setComposerMode("create")}
                        className="px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1 bg-white text-emerald-800 shadow-2xs"
                      >
                        <Sparkles size={12} /> Tạo bản nháp tour
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setComposerMode("chat")}
                        className="px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1 bg-white text-emerald-800 shadow-2xs"
                      >
                        <Wand2 size={12} /> Hỏi &amp; Sửa nội dung
                      </button>
                    )}
                  </div>
                </div>

                {/* Bộ chọn trường đang review (chỉ hiện khi đang ở chế độ chat & đang mở 1 tour có thể sửa) */}
                {effectiveComposerMode === "chat" && activeTourEditable && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div ref={fieldMenuRef} className="relative flex-1 min-w-[160px]">
                      <button
                        type="button"
                        onClick={() => setFieldMenuOpen((prev) => !prev)}
                        aria-haspopup="listbox"
                        aria-expanded={fieldMenuOpen}
                        aria-label="Chọn trường cần hỏi hoặc sửa"
                        className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[11px] font-semibold text-slate-700 transition hover:border-emerald-300 outline-none focus:border-emerald-500"
                      >
                        <span className="truncate">
                          {selectedFieldMeta ? `Sửa trường: ${selectedFieldMeta.label}` : "Hỏi chung (giữ ngữ cảnh tour đang mở)"}
                        </span>
                        <ChevronRight size={12} className={`shrink-0 text-slate-400 transition-transform ${fieldMenuOpen ? "-rotate-90" : "rotate-90"}`} />
                      </button>

                      {fieldMenuOpen && (
                        <ul
                          role="listbox"
                          aria-label="Danh sách trường"
                          className="absolute bottom-full left-0 z-20 mb-1 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl [scrollbar-width:thin]"
                          style={{ maxHeight: "150px" }}
                        >
                          {[{ key: "", label: "Hỏi chung (giữ ngữ cảnh tour đang mở)" }, ...editableFieldOptions].map((opt) => {
                            const isSelected = (targetField || "") === opt.key;
                            return (
                              <li key={opt.key || "general"}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    setTargetField(opt.key);
                                    setFieldMenuOpen(false);
                                  }}
                                  className={`w-full px-2.5 py-1.5 text-left text-[11px] font-semibold transition cursor-pointer ${
                                    isSelected
                                      ? "bg-emerald-600 text-white"
                                      : "text-slate-700 hover:bg-emerald-50"
                                  }`}
                                >
                                  {opt.key ? `Sửa trường: ${opt.label}` : opt.label}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {selectedFieldMeta?.needsStop && (activeTour?.stops?.length || 0) > 0 && (
                      <select
                        value={targetStopIndex}
                        onChange={(e) => setTargetStopIndex(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 outline-none max-w-[140px]"
                      >
                        {(activeTour.stops || []).map((st, idx) => (
                          <option key={st.id || idx} value={idx}>
                            Điểm {idx + 1}: {st.name || "Chưa đặt tên"}
                          </option>
                        ))}
                      </select>
                    )}

                    {selectedFieldMeta?.needsDay && (activeTour?.itinerary?.length || 0) > 0 && (
                      <select
                        value={targetDayIndex}
                        onChange={(e) => setTargetDayIndex(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 outline-none"
                      >
                        {(activeTour.itinerary || []).map((d, idx) => (
                          <option key={idx} value={idx}>
                            Ngày {idx + 1}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={draftPrompt}
                    onChange={(e) => setDraftPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                    disabled={generating || chatSending}
                    placeholder={
                      effectiveComposerMode === "create"
                        ? "VD: Tạo cho tôi 5 tour (ghi rõ tên hoặc điểm đến)…"
                        : targetField
                          ? "VD: Viết lại đoạn này giàu cảm xúc bản địa và súc tích hơn…"
                          : "Hỏi AI góp ý nội dung tour đang xem…"
                    }
                    className="flex-1 min-h-[40px] max-h-[120px] resize-none overflow-y-auto [scrollbar-width:thin] rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 outline-none transition focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={!draftPrompt.trim() || generating || chatSending}
                    aria-label="Gửi cho AI"
                    className="h-9 w-9 shrink-0 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {generating || chatSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      {/* Nút Robot nổi gọn phía trên thanh thao tác đáy (không che nút Lưu nháp / Tiếp tục) */}
      {!drawerOpen && (
        <div ref={menuContainerRef} className="fixed bottom-24 right-4 z-[240] flex flex-col items-end">
          {menuOpen && (
            <div
              role="dialog"
              aria-label="Gợi ý nhanh Trợ lý AI Đối tác"
              className="mb-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl rounded-br-md border border-emerald-100 bg-white p-3 shadow-2xl shadow-emerald-950/15"
            >
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <p className="text-[13px] font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-emerald-600" />
                    Trợ lý AI Đối tác
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Chọn nhanh nghiệp vụ hoặc mở khung chat tạo tour
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Đóng thẻ gợi ý"
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="mt-2 space-y-1">
                {PROVIDER_AI_QUICK_ACTIONS.map((item) => {
                  const Icon = QUICK_ICONS[item.id] || Sparkles;
                  const accentCls = QUICK_ACCENTS[item.accent] || QUICK_ACCENTS.emerald;
                  const showKeyWarn = item.id === "ai-settings" && !hasApiKey;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleQuickAction(item)}
                      className="group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-emerald-50/80 cursor-pointer"
                    >
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${accentCls}`}>
                        <Icon size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-800 group-hover:text-emerald-900 truncate">
                            {item.label}
                          </p>
                          {showKeyWarn && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9.5px] font-bold">
                              Chưa có key
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-slate-500 truncate mt-0.5">{item.description}</p>
                      </div>
                      <ChevronRight
                        size={14}
                        className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-700"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleFab}
            aria-expanded={menuOpen || drawerOpen}
            aria-label="Mở Trợ lý AI Đối tác"
            title={generating ? "AI đang tạo bản nháp tour…" : "Trợ lý AI Đối tác"}
            className={`group relative inline-flex items-center justify-center rounded-full bg-emerald-700 hover:bg-emerald-800 text-white shadow-lg shadow-emerald-950/25 ring-2 ring-white transition active:scale-95 cursor-pointer ${
              generating ? "h-10 gap-2 pl-3 pr-3.5 text-xs font-bold" : "h-11 w-11"
            }`}
          >
            <span className="relative flex h-6 w-6 items-center justify-center">
              {generating ? <Loader2 size={16} className="animate-spin" /> : <Bot size={19} />}
              <span
                className={`absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-emerald-700 ${
                  hasApiKey ? "bg-lime-300" : "bg-amber-300"
                }`}
              />
            </span>
            {generating && <span>AI đang tạo…</span>}
          </button>
        </div>
      )}
    </>
  );
}
