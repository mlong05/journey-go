"use client";
/* eslint-disable @next/next/no-img-element -- ảnh bìa tour đến từ nhiều nguồn (Cloudinary, Wikimedia) */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Loader2, AlertTriangle, Send, ArrowLeft, ChevronDown, MessageCircle, Search, ExternalLink,
  Check, CheckCheck, BadgeCheck, Headset, Tag, Clock, ArrowRight, HelpCircle, X,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import AccountLayout, { refreshAccountSummary } from "./AccountLayout";
import { touristService, getTourPreview } from "../services/touristService";
import { useTouristSession } from "../hooks/useTouristSession";
import { useChatHistory, CHAT_PAGE_SIZE } from "@/hooks/useChatHistory";
import { LimitedField } from "@/components/ui/LimitedField";
import { useT, useI18n, translate, getLocale, INTL_LOCALE } from "@/i18n";

/*
 * Giao diện "Tin nhắn với nhà tour" — Unified Inbox tông xanh dương dịu (sky/blue),
 * tách biệt với nút hành động xanh ngọc của trang Tài khoản:
 *  • Gộp danh sách hội thoại + khung chat thành 1 khung liền mạch (có tìm kiếm + lọc Tất cả / Chưa đọc)
 *  • Hiển thị song song trạng thái hoạt động ("Đang hoạt động" / "Hoạt động X giờ trước")
 *    và tốc độ phản hồi ("Thường trả lời trong X phút / X giờ / 1 ngày") từ dữ liệu thật backend.
 *  • Nền khung chat có họa tiết chấm mịn nhẹ, thẻ tour rõ nét, gợi ý câu hỏi nhanh trên thanh nhập.
 */

const POLL_MS = 6000;
const SUGGESTION_KEYS = [
  "account.msg.suggestion1",
  "account.msg.suggestion2",
  "account.msg.suggestion3",
  "account.msg.suggestion4",
];

/** Tông xanh ngọc thương hiệu (ảnh đại diện, bong bóng tin nhắn của mình, nút gửi). */
const BRAND_TEAL_GRADIENT = "bg-gradient-to-br from-teal-600 to-teal-700";

const initials = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const timeOf = (iso) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "Hôm nay" / "Hôm qua" / "15/11/2026" cho dòng phân cách ngày. */
function dayLabel(iso, t, locale) {
  const d = new Date(iso);
  const now = new Date();
  const y = new Date();
  y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return t("account.msg.today");
  if (dayKey(d) === dayKey(y)) return t("time.yesterday");
  if (locale === "vi") return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return new Intl.DateTimeFormat(INTL_LOCALE[locale] || locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

/** Giờ ngắn cho danh sách: "01:51" (hôm nay), "Hôm qua", "15/11". */
function shortWhen(iso, t, locale) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const y = new Date();
  y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return timeOf(iso);
  if (dayKey(d) === dayKey(y)) return t("time.yesterday");
  if (locale === "vi") return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return new Intl.DateTimeFormat(INTL_LOCALE[locale] || locale, {
    month: "short",
    day: "numeric",
  }).format(d);
}

/**
 * Chuỗi trạng thái hoạt động: "Đang hoạt động" hoặc "Hoạt động ... phút/giờ/ngày trước"
 * (dựa trên `providerOnline` và `providerLastActiveAt` từ backend).
 */
function activityText(c, t) {
  if (c?.providerOnline) return t("account.msg.online");
  if (!c?.providerLastActiveAt) return null;
  const diffMs = Date.now() - new Date(c.providerLastActiveAt).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return t("account.msg.activeJustNow");
  const mins = Math.floor(diffMs / 60000);
  if (mins < 5) return t("account.msg.activeJustNow");
  if (mins < 60) return t("account.msg.activeMinutes", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("account.msg.activeHours", { n: hours });
  const days = Math.floor(hours / 24);
  return t("account.msg.activeDays", { n: Math.max(1, days) });
}

/** Chuỗi tốc độ phản hồi: "Thường trả lời trong ... phút / giờ / 1 ngày / vài ngày". */
function replySpeedText(c, t) {
  const m = Number(c?.providerReplyMinutes);
  if (!c?.providerReplyMinutes || Number.isNaN(m)) return null;
  if (m <= 10) return t("account.msg.replyFewMinutes");
  if (m < 60) return t("account.msg.replyMinutes", { n: Math.ceil(m / 5) * 5 });
  if (m < 24 * 60) return t("account.msg.replyHours", { n: Math.min(23, Math.max(1, Math.round(m / 60))) });
  if (m < 48 * 60) return t("account.msg.replyDay");
  return t("account.msg.replyDays");
}

/** Ảnh đại diện nhà tour: chữ cái đầu; chấm xanh lá (dưới) = trực tuyến, chấm xanh dương (trên) = chưa đọc. */
function Avatar({ name, size = 42, online = false, unread = false }) {
  return (
    <span
      className={`relative grid shrink-0 place-items-center rounded-full font-bold text-white shadow-xs ${BRAND_TEAL_GRADIENT}`}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {initials(name)}
      {unread && (
        <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-teal-600" />
      )}
      {online && (
        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />
      )}
    </span>
  );
}

/** Dòng trạng thái cho Header khung chat (hiện cả hoạt động gần nhất + thường trả lời trong...). */
function ProviderPresence({ conversation, compact = false, fallback = null }) {
  const t = useT();
  const online = !!conversation?.providerOnline;
  const activeLabel = activityText(conversation, t);
  const replyLabel = replySpeedText(conversation, t);

  if (compact) {
    const primary = activeLabel || replyLabel || fallback;
    if (!primary) return null;
    return (
      <span
        className={`mt-0.5 flex items-center gap-1.5 text-[11.5px] ${
          online ? "font-semibold text-emerald-600" : "font-medium text-slate-500"
        }`}
      >
        {online ? (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
        ) : (
          <Clock size={11} className="shrink-0 text-slate-400" />
        )}
        <span className="truncate">{primary}</span>
      </span>
    );
  }

  if (!activeLabel && !replyLabel && !fallback) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
      {activeLabel ? (
        <span
          className={`inline-flex items-center gap-1.5 ${
            online ? "font-semibold text-emerald-600" : "font-medium text-slate-500"
          }`}
        >
          {online ? (
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
          ) : (
            <Clock size={12} className="text-slate-400" />
          )}
          <span>{activeLabel}</span>
        </span>
      ) : fallback ? (
        <span className="font-medium text-slate-500">{fallback}</span>
      ) : null}

      {replyLabel && (
        <>
          {(activeLabel || fallback) && <span className="text-slate-300">·</span>}
          <span className="inline-flex items-center gap-1 text-slate-500">
            <MessageCircle size={11} className="text-teal-600" />
            <span>{replyLabel}</span>
          </span>
        </>
      )}
    </div>
  );
}

/** Thẻ tour trong khung chat — hiện khi tin nhắn chuyển sang hỏi một tour khác. */
function TourChip({ tourId, title, cover }) {
  const t = useT();
  return (
    <div className="flex justify-center py-2">
      <Link
        href={ROUTES.TOUR_DETAIL(tourId)}
        className="group flex max-w-[92%] items-center gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 pr-4 shadow-xs transition hover:border-teal-300 hover:shadow-sm"
      >
        {cover ? (
          <img src={cover} alt="" className="h-12 w-16 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="grid h-12 w-16 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
            <Tag size={16} />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-[10.5px] font-bold uppercase tracking-wider text-teal-700">
            {t("account.msg.askingAboutTour")}
          </span>
          <span className="mt-0.5 line-clamp-1 text-sm font-bold text-slate-800 group-hover:text-teal-700">
            {title || t("account.msg.tourFallback", { id: tourId })}
          </span>
        </span>
        <ExternalLink size={14} className="shrink-0 text-slate-400 transition group-hover:text-teal-700" />
      </Link>
    </div>
  );
}

function Thread({ conversation, myId, contextTourId, onBack, onSent }) {
  const { t, locale } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const fetchPage = useCallback(
    (cursor) => touristService.messagesPage(conversation.id, CHAT_PAGE_SIZE, cursor),
    [conversation.id],
  );

  const {
    messages,
    loading,
    loadingMore,
    hasMore,
    error: loadError,
    containerRef,
    handleScroll,
    appendMessage,
    loadMore,
  } = useChatHistory(fetchPage, { enabled: true, resetKey: String(conversation.id) });

  // Tour đang hỏi: tour mở từ trang chi tiết (?tour=) hoặc tour hiện tại của cuộc trò chuyện.
  const tourId = contextTourId || conversation.tourId;
  const preview = tourId ? getTourPreview(tourId, locale) : null;
  const [fetched, setFetched] = useState(null);
  useEffect(() => {
    if (!tourId || preview?.title) return undefined;
    let alive = true;
    touristService
      .tourDetail(tourId)
      .then((d) => {
        if (alive) {
          setFetched({
            id: `${locale}:${tourId}`,
            title: d?.title || d?.tour?.title,
            cover: d?.coverImageUrl || d?.tour?.coverImageUrl,
          });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tourId, locale, preview?.title]);

  const tourTitle =
    preview?.title ||
    (fetched?.id === `${locale}:${tourId}` ? fetched.title : null) ||
    (String(tourId) === String(conversation.tourId) ? conversation.tourTitle : null);
  const tourCover =
    preview?.coverImageUrl || (fetched?.id === `${locale}:${tourId}` ? fetched.cover : null);

  // Ô nhập tự cao theo nội dung (tối đa ~5 dòng).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);

  const sendBody = async (raw) => {
    const body = String(raw || "").trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      const m = await touristService.sendMessage(conversation.id, body, tourId);
      appendMessage(m);
      setText("");
      onSent?.();
    } catch (err) {
      setError(err?.message || translate(getLocale(), "account.msg.sendError"));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };
  const send = (e) => {
    e?.preventDefault();
    sendBody(text);
  };

  // Dựng dòng hiển thị: phân cách ngày, thẻ tour khi đổi tour, gom nhóm tin liên tiếp cùng người gửi.
  const rows = useMemo(() => {
    const out = [];
    let lastDay = null;
    let lastTour = null;
    (messages || []).forEach((m, i, arr) => {
      const day = dayKey(m.createdAt);
      if (day !== lastDay) {
        out.push({ type: "day", key: `d-${day}`, label: dayLabel(m.createdAt, t, locale) });
        lastDay = day;
        lastTour = null;
      }
      if (m.tourId && m.tourId !== lastTour) {
        out.push({ type: "tour", key: `t-${m.id}`, m });
        lastTour = m.tourId;
      }
      const next = arr[i + 1];
      const lastOfGroup =
        !next ||
        next.senderId !== m.senderId ||
        dayKey(next.createdAt) !== day ||
        (next.tourId && next.tourId !== m.tourId);
      out.push({ type: "msg", key: `m-${m.id}`, m, lastOfGroup });
    });
    return out;
  }, [messages, t, locale]);

  const myLast = [...(messages || [])].reverse().find((m) => m.senderId === myId);
  const canSend = !!text.trim() && !busy;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
      {/* Header khung chat */}
      <header className="flex items-center gap-3 border-b border-slate-100 bg-white px-4 py-3.5 sm:px-5">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("account.msg.backToList")}
          className="grid h-8 w-8 place-items-center rounded-full hover:bg-slate-100 md:hidden cursor-pointer"
        >
          <ArrowLeft size={17} />
        </button>
        <Avatar name={conversation.providerName} size={42} online={!!conversation.providerOnline} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-[15px] font-bold text-slate-900">
              {conversation.providerName}
            </p>
            <BadgeCheck
              size={16}
              className="shrink-0 text-teal-600"
              aria-label={t("account.msg.verified")}
            />
          </div>
          <ProviderPresence conversation={conversation} fallback={t("account.msg.verified")} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {conversation.bookingCode && (
            <span className="hidden rounded-lg bg-orange-50 px-2.5 py-1 text-[11px] font-bold text-orange-700 ring-1 ring-orange-200/70 lg:inline-flex">
              {t("account.msg.bookingCode", { code: conversation.bookingCode })}
            </span>
          )}
          {tourId && (
            <Link
              href={ROUTES.TOUR_DETAIL(tourId)}
              className="hidden shrink-0 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3 py-1.5 text-xs font-bold text-teal-700 transition hover:border-teal-300 hover:bg-teal-100 active:scale-[0.98] sm:inline-flex"
            >
              {t("account.msg.viewTour")}
              <ExternalLink size={12} />
            </Link>
          )}
        </div>
      </header>

      {/* Vùng hiển thị tin nhắn — nền chấm mịn tinh tế */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f8fafc] px-4 py-4 sm:px-5 [scrollbar-width:thin]"
        style={{
          backgroundImage: "radial-gradient(#cbd5e1 0.65px, transparent 0.65px)",
          backgroundSize: "20px 20px",
        }}
        aria-live="polite"
      >
        {loading ? (
          <p className="flex justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin text-teal-600" />
            {t("common.loading")}
          </p>
        ) : messages.length === 0 ? (
          <div className="mx-auto max-w-md py-6">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70">
              <Headset size={26} />
            </div>
            <p className="mt-3.5 text-center text-base font-bold text-slate-900">
              {t("account.msg.startAskingTitle")}
            </p>
            <p className="mt-1 text-center text-xs text-slate-500">
              {t("account.msg.startAskingDesc")}
            </p>
            <p className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {t("account.msg.suggestTitle")}
            </p>
            <div className="space-y-2">
              {SUGGESTION_KEYS.map((key) => {
                const s = t(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => sendBody(s)}
                    className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-left text-sm font-semibold text-slate-700 shadow-xs transition hover:border-teal-300 hover:bg-teal-50/40 hover:text-teal-800 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
                      <HelpCircle size={16} />
                    </span>
                    <span className="min-w-0 flex-1">{s}</span>
                    <Send size={14} className="shrink-0 text-teal-600 transition group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            {hasMore && (
              <div className="flex justify-center py-2">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={loadingMore}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-600 shadow-xs transition hover:border-teal-200 hover:text-teal-700 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 size={11} className="animate-spin" /> {t("merge.chat.loadingHistory")}
                    </>
                  ) : (
                    <>
                      <ChevronDown size={11} /> {t("merge.chat.loadOlder")}
                    </>
                  )}
                </button>
              </div>
            )}

            {rows.map((r) => {
              if (r.type === "day") {
                return (
                  <div key={r.key} className="flex items-center gap-3 py-2" role="separator">
                    <span className="h-px flex-1 bg-slate-200/80" />
                    <span className="rounded-full border border-slate-200/80 bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-slate-500 shadow-2xs">
                      {r.label}
                    </span>
                    <span className="h-px flex-1 bg-slate-200/80" />
                  </div>
                );
              }
              if (r.type === "tour") {
                return (
                  <TourChip
                    key={r.key}
                    tourId={r.m.tourId}
                    title={r.m.tourTitle}
                    cover={r.m.tourCoverImageUrl}
                  />
                );
              }
              const mine = r.m.senderId === myId;
              return (
                <div
                  key={r.key}
                  className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${
                    r.lastOfGroup ? "pb-2" : ""
                  }`}
                >
                  {!mine &&
                    (r.lastOfGroup ? (
                      <Avatar name={conversation.providerName} size={28} />
                    ) : (
                      <span className="w-7 shrink-0" />
                    ))}
                  <div
                    className={`max-w-[78%] px-3.5 py-2.5 text-sm shadow-xs ${
                      mine
                        ? `${BRAND_TEAL_GRADIENT} text-white`
                        : "border border-slate-200/80 bg-white text-slate-800"
                    } ${
                      mine
                        ? r.lastOfGroup
                          ? "rounded-2xl rounded-br-md"
                          : "rounded-2xl"
                        : r.lastOfGroup
                        ? "rounded-2xl rounded-bl-md"
                        : "rounded-2xl"
                    }`}
                  >
                    <p className="whitespace-pre-line break-words leading-relaxed">{r.m.body}</p>
                    <p
                      className={`mt-1 flex items-center justify-end gap-1 text-[10.5px] ${
                        mine ? "text-teal-100" : "text-slate-400"
                      }`}
                    >
                      {timeOf(r.m.createdAt)}
                      {mine &&
                        (r.m.read ? (
                          <CheckCheck size={13} className="text-teal-200" aria-label={t("account.msg.seen")} />
                        ) : (
                          <Check size={13} aria-label={t("account.msg.sent")} />
                        ))}
                      {mine && r.m.id === myLast?.id && r.m.read && (
                        <span className="text-teal-100">{t("account.msg.seen")}</span>
                      )}
                    </p>
                  </div>
                </div>
              );
            })}

            {loadingMore && (
              <p className="flex items-center justify-center gap-2 py-2 text-[11px] text-slate-400">
                <Loader2 size={11} className="animate-spin" /> {t("merge.chat.loadingOlder")}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Lỗi gửi / tải */}
      {(error || loadError) && (
        <p role="alert" className="flex items-center gap-1.5 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-600">
          <AlertTriangle size={13} />
          {error || loadError}
        </p>
      )}

      {/* Thanh nhập tin nhắn + ngữ cảnh tour + chip hỏi nhanh */}
      <form onSubmit={send} className="border-t border-slate-100 bg-white px-4 py-3 sm:px-5">
        {tourId && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-teal-100 bg-teal-50/60 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              {tourCover ? (
                <img src={tourCover} alt="" className="h-7 w-9 shrink-0 rounded-lg object-cover" />
              ) : (
                <Tag size={13} className="shrink-0 text-teal-600" />
              )}
              <span className="truncate text-xs text-slate-600">
                {t("account.msg.askingAboutLabel")}{" "}
                <Link
                  href={ROUTES.TOUR_DETAIL(tourId)}
                  className="font-bold text-teal-800 hover:underline"
                >
                  {tourTitle || t("account.msg.tourFallback", { id: tourId })}
                </Link>
              </span>
            </div>
          </div>
        )}

        {/* Hàng gợi ý câu hỏi nhanh (chỉ hiện khi đã có tin nhắn để điền nhanh 1 chạm) */}
        {messages.length > 0 && (
          <div className="mb-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-400">
              <MessageCircle size={11} className="text-teal-600" />
              {t("account.msg.quickAsk")}
            </span>
            {SUGGESTION_KEYS.map((key) => {
              const s = t(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setText(s);
                    inputRef.current?.focus();
                  }}
                  className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-medium text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 active:scale-[0.98] cursor-pointer"
                >
                  {s}
                </button>
              );
            })}
          </div>
        )}

        {/* Ô nhập liền khối với nút gửi */}
        <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-1.5 pl-3.5 transition focus-within:border-teal-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-teal-500/15">
          <label htmlFor="msg-input" className="sr-only">
            {t("account.msg.inputLabel")}
          </label>
          <LimitedField
            as="textarea"
            counter="near"
            limit={1000}
            wrapperClassName="flex-1"
            id="msg-input"
            ref={inputRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={t("account.msg.inputPlaceholder")}
            className="min-h-[36px] w-full resize-none bg-transparent py-1.5 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label={t("account.msg.send")}
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition active:scale-95 cursor-pointer disabled:cursor-not-allowed ${
              canSend
                ? `${BRAND_TEAL_GRADIENT} text-white shadow-sm shadow-teal-600/20 hover:brightness-105`
                : "bg-slate-200/80 text-slate-400"
            }`}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
          </button>
        </div>
        <p className="mt-1.5 hidden text-[11px] text-slate-400 sm:block">
          {t("account.msg.sendHint")}
        </p>
      </form>
    </div>
  );
}

function Messages() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = params.get("c");
  const contextTourId = params.get("tour");
  const { user } = useTouristSession();
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "unread"

  const load = useCallback(
    () =>
      touristService
        .conversations()
        .then((items) => setState({ loading: false, items, error: "" }))
        .catch((err) =>
          setState({
            loading: false,
            items: [],
            error: err?.message || translate(locale, "account.msg.loadError"),
          }),
        ),
    [locale],
  );

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS * 3);
    return () => clearInterval(timer);
  }, [load]);

  const open = useCallback(
    (id) => router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false }),
    [router, pathname],
  );
  const active = state.items.find((c) => String(c.id) === activeId);

  const unreadTotal = useMemo(
    () => state.items.filter((c) => c.unreadCount > 0).length,
    [state.items],
  );

  const list = useMemo(() => {
    const sorted = [...state.items].sort((a, b) =>
      String(b.lastMessageAt || b.updatedAt || "").localeCompare(
        String(a.lastMessageAt || a.updatedAt || ""),
      ),
    );
    const byTab = filter === "unread" ? sorted.filter((c) => c.unreadCount > 0) : sorted;
    const k = q.trim().toLowerCase();
    return k
      ? byTab.filter((c) =>
          `${c.providerName} ${c.tourTitle} ${c.bookingCode} ${c.lastMessage}`
            .toLowerCase()
            .includes(k),
        )
      : byTab;
  }, [state.items, q, filter]);

  // Trên màn hình máy tính, tự mở cuộc trò chuyện mới nhất nếu chưa chọn hội thoại nào
  useEffect(() => {
    if (state.loading || activeId || list.length === 0) return;
    if (typeof window !== "undefined" && window.innerWidth >= 768) {
      open(list[0].id);
    }
  }, [state.loading, activeId, list, open]);

  if (state.loading) return <div className="jg-shimmer h-[520px] rounded-3xl" aria-busy="true" />;
  if (state.error) {
    return (
      <p
        role="alert"
        className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700"
      >
        <AlertTriangle size={16} />
        {state.error}
      </p>
    );
  }

  if (!state.items.length) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/60">
          <MessageCircle size={28} />
        </div>
        <p className="mt-4 text-lg font-bold text-slate-900">{t("account.msg.emptyTitle")}</p>
        <p className="mt-1 text-sm text-slate-500">{t("account.msg.emptyDesc")}</p>
        <Link
          href={ROUTES.HOME}
          className={`mt-5 inline-flex rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-teal-600/20 transition hover:brightness-105 active:scale-[0.98] ${BRAND_TEAL_GRADIENT}`}
        >
          {t("account.msg.viewTour")}
        </Link>
      </div>
    );
  }

  return (
    /* Unified Inbox Shell — gộp cột danh sách & khung chat thành 1 khối liền mạch */
    <div className="grid h-[max(520px,calc(100dvh-14.5rem))] grid-cols-1 overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm md:h-[clamp(540px,calc(100dvh-11.5rem),780px)] md:grid-cols-[330px_minmax(0,1fr)] md:divide-x md:divide-slate-100">
      {/* ── Cột trái: Danh sách hội thoại ── */}
      <aside
        className={`flex min-h-0 flex-col bg-slate-50/40 ${active ? "hidden md:flex" : "flex"}`}
      >
        {/* Header cột danh sách + tìm kiếm + tab lọc */}
        <div className="shrink-0 space-y-2.5 border-b border-slate-100 bg-white px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">{t("account.msg.inboxTitle")}</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600">
              {state.items.length}
            </span>
          </div>

          <label className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 transition focus-within:border-teal-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-teal-500/15">
            <Search size={14} className="shrink-0 text-slate-400" />
            <span className="sr-only">{t("account.msg.searchAria")}</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("account.msg.searchPlaceholder")}
              className="w-full bg-transparent py-2 text-xs text-slate-800 outline-none placeholder:text-slate-400"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </label>

          <div className="flex items-center gap-1.5">
            {[
              { key: "all", label: t("account.msg.filterAll") },
              { key: "unread", label: t("account.msg.filterUnread"), count: unreadTotal },
            ].map((tab) => {
              const selected = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition active:scale-[0.98] cursor-pointer ${
                    selected
                      ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200/80"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="rounded-full bg-teal-700 px-1.5 py-px text-[10px] font-bold text-white">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Danh sách cuộc trò chuyện */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
          {list.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-slate-400">
              {t("account.msg.emptyFilter")}
            </p>
          ) : (
            <ul className="space-y-1" aria-label={t("account.msg.conversationsAria")}>
              {list.map((c) => {
                const on = String(c.id) === activeId;
                const unread = c.unreadCount > 0;
                const hasMessage = !!(c.lastMessage && String(c.lastMessage).trim());
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => open(c.id)}
                      aria-current={on ? "true" : undefined}
                      className={`relative flex w-full items-start gap-3 rounded-2xl p-3 text-left transition active:scale-[0.99] cursor-pointer ${
                        on
                          ? "bg-teal-50/85 ring-1 ring-teal-200/80"
                          : unread
                          ? "bg-white hover:bg-teal-50/40"
                          : "hover:bg-white"
                      }`}
                    >
                      {on && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-3 left-0 top-3 w-[3px] rounded-full bg-teal-700"
                        />
                      )}
                      <Avatar
                        name={c.providerName}
                        size={42}
                        online={!!c.providerOnline}
                        unread={unread}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span
                            className={`line-clamp-1 text-[13.5px] leading-snug ${
                              unread ? "font-extrabold text-slate-900" : "font-bold text-slate-800"
                            }`}
                          >
                            {c.providerName}
                            <BadgeCheck
                              size={13}
                              className="ml-1 inline-block -translate-y-px align-middle text-teal-600"
                              aria-hidden="true"
                            />
                          </span>
                          {hasMessage && (
                            <span
                              className={`shrink-0 text-[11px] ${
                                unread ? "font-bold text-teal-700" : "text-slate-400"
                              }`}
                            >
                              {shortWhen(c.lastMessageAt || c.updatedAt, t, locale)}
                            </span>
                          )}
                        </span>

                        <ProviderPresence conversation={c} compact />

                        {c.tourTitle && (
                          <span className="mt-1.5 flex min-w-0 max-w-full items-center gap-1 rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-100">
                            <Tag size={10} className="shrink-0 text-teal-600" />
                            <span className="truncate">{c.tourTitle}</span>
                          </span>
                        )}

                        {c.bookingCode && (
                          <span className="mt-1 inline-block max-w-full truncate rounded-md bg-orange-50 px-1.5 py-0.5 text-[10.5px] font-bold text-orange-700 ring-1 ring-orange-200/60">
                            {t("account.msg.bookingCode", { code: c.bookingCode })}
                          </span>
                        )}

                        {(!hasMessage || unread) && (
                          <span className="mt-1.5 flex items-center justify-between gap-2">
                            {!hasMessage ? (
                              <span className="flex min-w-0 flex-1 items-center gap-1 text-xs font-bold text-teal-700">
                                {t("account.msg.startChat")}
                                <ArrowRight size={12} />
                              </span>
                            ) : (
                              <span className="flex-1" />
                            )}
                            {unread && (
                              <span
                                className={`grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[10.5px] font-bold text-white ${BRAND_TEAL_GRADIENT}`}
                              >
                                {c.unreadCount > 99 ? "99+" : c.unreadCount}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* ── Cột phải: Khung chat đang mở ── */}
      {active ? (
        <Thread
          key={active.id}
          conversation={active}
          myId={user?.id}
          contextTourId={contextTourId}
          onBack={() => open(null)}
          onSent={() => {
            load();
            refreshAccountSummary();
          }}
        />
      ) : (
        <div className="hidden place-items-center bg-[#f8fafc] p-10 text-center text-sm text-slate-500 md:grid">
          <div className="max-w-xs">
            <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/60">
              <MessageCircle size={24} />
            </div>
            <p className="font-semibold text-slate-700">{t("account.msg.selectConversation")}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** Trang /account/messages — tin nhắn với nhà tour (?c={id}&tour={tourId}). */
export default function MessagesScreen() {
  const t = useT();
  return (
    <AccountLayout title={t("account.providerMessages")} wide>
      <Messages />
    </AccountLayout>
  );
}
