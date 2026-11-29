"use client";

/**
 * ProviderSupportChat — màn "Hỗ trợ khách hàng" cho Đối tác (CONTENT_PROVIDER).
 *
 * ── Luồng ──
 *  • Du khách nhắn cho nhà tour từ chi tiết tour (nút "Chat với bên …") hoặc khung
 *    "Hỗ trợ trong đơn này" ⇒ toàn bộ hội thoại tập trung tại đây theo thời gian thực.
 *
 * ── API ──
 *  • GET  /api/v1/provider-chat/provider/conversations
 *  • GET  /api/v1/provider-chat/conversations/{id}/messages
 *  • POST /api/v1/provider-chat/conversations/{id}/messages
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  ChevronDown,
  ExternalLink,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Tag,
  Ticket,
  X,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useRealtimeMessages } from "@/hooks/useRealtimeMessages";
import { useChatHistory, CHAT_PAGE_SIZE } from "@/hooks/useChatHistory";
import { providerChatService } from "../services/providerChatService";
import { LimitedField } from "@/components/ui/LimitedField";
import ChatBubble from "@/components/ui/ChatBubble";

const QUICK_REPLIES = [
  {
    label: "Xác nhận còn chỗ",
    text: "Chào bạn! Tour hiện vẫn còn chỗ cho ngày bạn dự định đi. Bạn cần bên mình hỗ trợ giữ chỗ cho bao nhiêu khách ạ?",
  },
  {
    label: "Thông tin điểm đón",
    text: "Điểm đón tập trung sẽ được gửi chi tiết qua vé và hướng dẫn viên sẽ liên hệ xác nhận trước giờ khởi hành 30 phút ạ.",
  },
  {
    label: "Chính sách trẻ em",
    text: "Giá vé trẻ em được tính theo độ tuổi khi đặt tour trên hệ thống. Bạn cho mình biết độ tuổi các bé để tư vấn chuẩn bị phù hợp nhé!",
  },
  {
    label: "Cảm ơn & hẹn gặp",
    text: "Cảm ơn bạn đã tin tưởng lựa chọn tour của chúng tôi. Chúc bạn có một chuyến trải nghiệm thật vui vẻ và đáng nhớ!",
  },
];

const pad = (n) => String(n).padStart(2, "0");

function initialsOf(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function dayKey(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return "Hôm nay";
  if (dayKey(d) === dayKey(yesterday)) return "Hôm qua";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Nhãn thời gian rút gọn cho danh sách hội thoại: "10:30", "Hôm qua", "12/11". */
function timeLabel(iso) {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const now = new Date();
  if (dayKey(at) === dayKey(now)) {
    return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(at) === dayKey(yesterday)) return "Hôm qua";
  return `${pad(at.getDate())}/${pad(at.getMonth() + 1)}`;
}

function TouristAvatar({ name, size = 40, unread = false }) {
  return (
    <span
      className="relative grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 font-bold text-white shadow-xs"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {initialsOf(name)}
      {unread && (
        <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-orange-500" />
      )}
    </span>
  );
}

export default function ProviderSupportChat({ currentUserId }) {
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "unread" | "booked"

  const conversationsRef = useRef([]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useRealtimeMessages(
    useCallback(
      (payload) => {
        if (payload?.scope !== "PROVIDER_CHAT") return;
        const conversationId = Number(payload.conversationId);
        const exists = conversationsRef.current.some((c) => Number(c.id) === conversationId);
        if (!exists) {
          setReloadKey((k) => k + 1);
          return;
        }
        setConversations((prev) => {
          const next = prev.map((c) =>
            Number(c.id) === conversationId
              ? {
                  ...c,
                  lastMessage: payload.body,
                  lastMessageAt: payload.createdAt,
                  unreadCount: Number(c.id) === Number(activeId) ? 0 : (c.unreadCount || 0) + 1,
                }
              : c,
          );
          return next.sort(
            (a, b) =>
              new Date(b.lastMessageAt || b.updatedAt || 0) -
              new Date(a.lastMessageAt || a.updatedAt || 0),
          );
        });
      },
      [activeId],
    ),
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await providerChatService.listProviderConversations();
        if (cancelled) return;
        setConversations(list);
        setError("");
        setActiveId((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          return list.length > 0 ? list[0].id : null;
        });
      } catch (err) {
        if (cancelled) return;
        setError(err?.message || "Không tải được danh sách tin nhắn.");
        setConversations([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const unreadTotal = useMemo(
    () => conversations.filter((c) => (c.unreadCount || 0) > 0).length,
    [conversations],
  );

  const filteredConversations = useMemo(() => {
    const k = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === "unread" && !(c.unreadCount > 0)) return false;
      if (filter === "booked" && !c.bookingCode) return false;
      if (!k) return true;
      const hay = `${c.touristName || ""} ${c.tourTitle || ""} ${c.bookingCode || ""} ${c.lastMessage || ""}`.toLowerCase();
      return hay.includes(k);
    });
  }, [conversations, query, filter]);

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) || null,
    [conversations, activeId],
  );

  const refresh = () => setReloadKey((k) => k + 1);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* ── Tiêu đề ── */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Hỗ trợ khách hàng</h1>
          <p className="mt-1 text-sm text-slate-500">
            Tin nhắn khách hàng gửi tới bạn qua mục &ldquo;Chat với bên đối tác&rdquo; hoặc khung
            &ldquo;Hỗ trợ trong đơn này&rdquo; ({conversations.length} hội thoại).
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/40 hover:text-emerald-700"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Làm mới
        </button>
      </div>

      {error && (
        <div className="flex shrink-0 items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {/* ── Khung 3 cột (Desktop lớn): Danh sách (trái) + Chat (giữa) + Ngữ cảnh (phải) ── */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:grid lg:grid-cols-[310px_minmax(0,1fr)] xl:grid-cols-[310px_minmax(0,1fr)_280px] lg:divide-x lg:divide-slate-100">
        {/* Cột 1: Danh sách hội thoại (trên mobile/tablet ẩn khi đã chọn hội thoại để nhường chỗ cho khung chat) */}
        <aside className={`${active ? "hidden lg:flex" : "flex flex-1"} min-h-0 flex-col border-b border-slate-100 bg-slate-50/40 lg:border-b-0`}>
          <div className="shrink-0 space-y-2.5 border-b border-slate-100 bg-white px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Hội thoại
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600">
                {conversations.length}
              </span>
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 transition focus-within:border-emerald-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500/15">
              <Search size={14} className="shrink-0 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm khách hàng, tour, mã đơn…"
                className="w-full bg-transparent py-2 text-xs text-slate-800 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="cursor-pointer text-slate-400 hover:text-slate-600"
                  aria-label="Xóa tìm kiếm"
                >
                  <X size={13} />
                </button>
              )}
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: "all", label: "Tất cả" },
                { key: "unread", label: "Chưa đọc", count: unreadTotal },
                { key: "booked", label: "Đã đặt đơn" },
              ].map((tab) => {
                const on = filter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition ${
                      on
                        ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/90"
                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="rounded-full bg-emerald-600 px-1.5 py-px text-[10px] font-bold text-white">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]">
            {loading ? (
              <p className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
                <Loader2 size={16} className="animate-spin text-emerald-600" /> Đang tải…
              </p>
            ) : filteredConversations.length === 0 ? (
              <div className="px-4 py-14 text-center">
                <MessageSquare size={24} className="mx-auto text-slate-300" />
                <p className="mt-2 text-sm font-bold text-slate-600">
                  {conversations.length === 0 ? "Chưa có tin nhắn nào" : "Không có hội thoại phù hợp"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {conversations.length === 0
                    ? "Khi khách nhắn từ trang chi tiết tour, tin nhắn sẽ xuất hiện ở đây."
                    : "Thử thay đổi từ khóa hoặc bộ lọc."}
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredConversations.map((c) => {
                  const selected = c.id === activeId;
                  const unread = (c.unreadCount || 0) > 0;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(c.id);
                          if ((c.unreadCount || 0) > 0) {
                            setConversations((prev) =>
                              prev.map((item) => (item.id === c.id ? { ...item, unreadCount: 0 } : item)),
                            );
                          }
                        }}
                        className={`relative flex w-full cursor-pointer items-start gap-3 rounded-2xl p-3 text-left transition ${
                          selected
                            ? "bg-emerald-50/85 ring-1 ring-emerald-200/80"
                            : unread
                            ? "bg-white hover:bg-emerald-50/40"
                            : "hover:bg-white"
                        }`}
                      >
                        {selected && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-3 left-0 top-3 w-[3px] rounded-full bg-emerald-600"
                          />
                        )}
                        <TouristAvatar
                          name={c.touristName || "Khách hàng"}
                          size={40}
                          unread={unread}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p
                              className={`min-w-0 flex-1 truncate text-[13.5px] ${
                                unread ? "font-extrabold text-slate-900" : "font-bold text-slate-800"
                              }`}
                            >
                              {c.touristName || "Khách hàng"}
                            </p>
                            {unread && (
                              <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                                {c.unreadCount > 99 ? "99+" : c.unreadCount}
                              </span>
                            )}
                            <span
                              className={`shrink-0 text-[10.5px] ${
                                unread ? "font-bold text-emerald-700" : "text-slate-400"
                              }`}
                            >
                              {timeLabel(c.lastMessageAt || c.updatedAt)}
                            </span>
                          </div>

                          {c.tourTitle && (
                            <span className="mt-1 flex max-w-full items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-100">
                              <Tag size={10} className="shrink-0 text-emerald-600" />
                              <span className="truncate">{c.tourTitle}</span>
                            </span>
                          )}

                          {c.bookingCode && (
                            <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-bold text-amber-800 ring-1 ring-amber-200/70">
                              <Ticket size={10} className="shrink-0" />
                              <span className="truncate">Đơn {c.bookingCode}</span>
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Cột 2 + Cột 3: Khung tin nhắn & Panel ngữ cảnh */}
        {active ? (
          <ConversationThread
            key={active.id}
            conversation={active}
            currentUserId={currentUserId}
            onSent={refresh}
            onBack={() => setActiveId(null)}
          />
        ) : (
          <div className="hidden flex-1 items-center justify-center bg-[#f8fafc] px-6 py-16 text-center lg:flex xl:col-span-2">
            <div className="max-w-xs">
              <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                <MessageSquare size={24} />
              </div>
              <p className="text-sm font-bold text-slate-700">
                Chọn một hội thoại để xem tin nhắn
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tin nhắn của khách hàng sẽ hiển thị tại đây kèm thông tin tour và câu trả lời nhanh.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Một cuộc trò chuyện: danh sách tin nhắn + ô soạn trả lời + panel ngữ cảnh bên phải (xl+).
 */
function ConversationThread({ conversation, currentUserId, onSent, onBack }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const inputRef = useRef(null);

  const fetchPage = useCallback(
    (cursor) => providerChatService.listMessagesPage(conversation.id, CHAT_PAGE_SIZE, cursor),
    [conversation.id],
  );

  const {
    messages,
    loading,
    loadingMore,
    hasMore,
    error,
    containerRef,
    handleScroll,
    appendMessage,
    loadMore,
  } = useChatHistory(fetchPage, { enabled: true, resetKey: String(conversation.id) });

  useRealtimeMessages(
    useCallback(
      (payload) => {
        if (payload?.scope !== "PROVIDER_CHAT") return;
        if (Number(payload.conversationId) !== Number(conversation.id)) return;
        appendMessage(payload.message);
      },
      [conversation.id, appendMessage],
    ),
  );

  // Tự giãn chiều cao ô nhập (tối đa ~4 dòng).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [text]);

  const handleSend = async (e) => {
    e?.preventDefault?.();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError("");
    try {
      const created = await providerChatService.sendMessage(conversation.id, body);
      appendMessage(created);
      setText("");
      onSent?.();
    } catch (err) {
      setSendError(err?.message || "Không gửi được tin nhắn.");
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const applyQuickReply = (templateText) => {
    setText(templateText);
    inputRef.current?.focus();
  };

  // Nhóm phân cách theo ngày.
  const rows = useMemo(() => {
    const out = [];
    let lastDay = "";
    (messages || []).forEach((m) => {
      const d = dayKey(m.createdAt);
      if (d && d !== lastDay) {
        out.push({ type: "day", key: `day-${d}`, label: dayLabel(m.createdAt) });
        lastDay = d;
      }
      out.push({ type: "msg", key: `msg-${m.id}`, m });
    });
    return out;
  }, [messages]);

  const canSend = !!text.trim() && !sending;

  return (
    <>
      {/* Cột 2: Khung tin nhắn chính */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
        {/* Header khung chat */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Quay lại danh sách hội thoại"
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <TouristAvatar name={conversation.touristName || "Khách hàng"} size={40} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-bold text-slate-900">
                  {conversation.touristName || "Khách hàng"}
                </p>
                <span
                  className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold sm:inline-flex ${
                    conversation.bookingCode
                      ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {conversation.bookingCode ? "Khách đã đặt tour" : "Hỏi trước khi đặt"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {conversation.tourTitle || conversation.subject || "Hỗ trợ khách hàng"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {conversation.bookingCode && (
              <Link
                href={ROUTES.PROVIDER_BOOKINGS}
                className="hidden items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 sm:inline-flex xl:hidden"
              >
                <Ticket size={12} /> Đơn {conversation.bookingCode}
              </Link>
            )}
            {conversation.tourId && (
              <Link
                href={ROUTES.TOUR_DETAIL(conversation.tourId)}
                target="_blank"
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
              >
                Xem tour <ExternalLink size={12} />
              </Link>
            )}
          </div>
        </div>

        {/* Vùng tin nhắn — nền chấm mịn tinh tế */}
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f8fafc] px-5 py-4 [scrollbar-width:thin]"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 0.65px, transparent 0.65px)",
            backgroundSize: "20px 20px",
          }}
        >
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 size={16} className="animate-spin text-emerald-600" /> Đang tải tin nhắn…
            </p>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-semibold text-slate-600">
                Chưa có tin nhắn nào trong hội thoại này.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Bạn có thể chọn nhanh một câu trả lời mẫu bên dưới để chủ động chào khách.
              </p>
            </div>
          ) : (
            <>
              {hasMore && (
                <div className="mb-3 flex justify-center">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-slate-600 shadow-2xs transition hover:border-emerald-200 hover:text-emerald-700 disabled:opacity-60"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 size={12} className="animate-spin" /> Đang tải lịch sử…
                      </>
                    ) : (
                      <>
                        <ChevronDown size={12} /> Xem tin nhắn cũ hơn
                      </>
                    )}
                  </button>
                </div>
              )}

              <ul className="space-y-2.5">
                {rows.map((r) =>
                  r.type === "day" ? (
                    <li key={r.key} className="flex items-center gap-3 py-1.5" role="separator">
                      <span className="h-px flex-1 bg-slate-200/80" />
                      <span className="rounded-full border border-slate-200/80 bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-slate-500">
                        {r.label}
                      </span>
                      <span className="h-px flex-1 bg-slate-200/80" />
                    </li>
                  ) : (
                    <ChatBubble
                      key={r.key}
                      mine={currentUserId != null && Number(r.m.senderId) === Number(currentUserId)}
                      body={r.m.body}
                      createdAt={r.m.createdAt}
                      author={conversation.touristName || "Khách hàng"}
                    />
                  ),
                )}
              </ul>

              {loadingMore && (
                <p className="flex items-center justify-center gap-2 py-3 text-[11px] text-slate-400">
                  <Loader2 size={12} className="animate-spin" /> Đang tải tin nhắn cũ…
                </p>
              )}
            </>
          )}
        </div>

        {/* Ô soạn tin nhắn + gợi ý trả lời nhanh */}
        <div className="shrink-0 border-t border-slate-100 bg-white px-5 py-3">
          {(error || sendError) && (
            <p className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error || sendError}
            </p>
          )}

          {/* Thanh chip gợi ý trả lời nhanh (hiện trên < xl, còn xl+ đã có sẵn ở panel phải) */}
          <div className="mb-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:hidden">
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-400">
              <Sparkles size={11} className="text-emerald-600" />
              Trả lời nhanh:
            </span>
            {QUICK_REPLIES.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => applyQuickReply(item.text)}
                className="shrink-0 cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-medium text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
              >
                {item.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSend}
            className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-1.5 pl-3.5 transition focus-within:border-emerald-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500/15"
          >
            <LimitedField
              as="textarea"
              counter="near"
              limit={1000}
              wrapperClassName="flex-1"
              ref={inputRef}
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Nhập tin nhắn trả lời khách hàng…"
              className="min-h-[36px] w-full resize-none bg-transparent py-1.5 text-sm text-slate-800 outline-none placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Gửi tin nhắn"
              className={`grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl transition active:scale-95 disabled:cursor-not-allowed ${
                canSend
                  ? "bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                  : "bg-slate-200/80 text-slate-400"
              }`}
            >
              {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            </button>
          </form>
          <p className="mt-1.5 hidden text-[11px] text-slate-400 sm:block">
            Enter để gửi · Shift + Enter để xuống dòng
          </p>
        </div>
      </div>

      {/* Cột 3 (Desktop xl+): Panel ngữ cảnh khách hàng & câu trả lời mẫu */}
      <aside className="hidden min-h-0 flex-col overflow-y-auto bg-slate-50/50 p-4 [scrollbar-width:thin] xl:flex">
        <div className="space-y-4">
          {/* Thông tin khách hàng */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Khách hàng
            </p>
            <div className="mt-3 flex items-center gap-3">
              <TouristAvatar name={conversation.touristName || "Khách hàng"} size={42} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {conversation.touristName || "Khách hàng"}
                </p>
                <span
                  className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    conversation.bookingCode
                      ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {conversation.bookingCode ? "Đã đặt đơn tour" : "Tư vấn trước khi đặt"}
                </span>
              </div>
            </div>
          </div>

          {/* Thông tin tour & đơn hàng */}
          {(conversation.tourTitle || conversation.bookingCode) && (
            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ngữ cảnh trao đổi
              </p>
              {conversation.tourTitle && (
                <div>
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <Tag size={12} className="text-emerald-600" /> Tour quan tâm
                  </span>
                  <p className="mt-1 text-xs font-bold leading-snug text-slate-800">
                    {conversation.tourTitle}
                  </p>
                  {conversation.tourId && (
                    <Link
                      href={ROUTES.TOUR_DETAIL(conversation.tourId)}
                      target="_blank"
                      className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700 hover:underline"
                    >
                      Mở trang chi tiết tour <ExternalLink size={11} />
                    </Link>
                  )}
                </div>
              )}

              {conversation.bookingCode && (
                <div className="border-t border-slate-100 pt-3">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <Ticket size={12} className="text-amber-600" /> Mã đơn đặt tour
                  </span>
                  <p className="mt-1 font-mono text-xs font-bold text-amber-800">
                    {conversation.bookingCode}
                  </p>
                  <Link
                    href={ROUTES.PROVIDER_BOOKINGS}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700 hover:underline"
                  >
                    Xem danh sách đơn đặt <ExternalLink size={11} />
                  </Link>
                </div>
              )}

              {conversation.lastMessageAt && (
                <div className="border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock size={12} className="text-slate-400" />
                    Cập nhật: <b className="text-slate-700">{timeLabel(conversation.lastMessageAt)}</b>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Mẫu trả lời nhanh CSKH */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <Sparkles size={12} className="text-emerald-600" /> Trả lời nhanh
            </p>
            <div className="mt-2.5 space-y-1.5">
              {QUICK_REPLIES.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => applyQuickReply(item.text)}
                  className="w-full cursor-pointer rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-800"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
