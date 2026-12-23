"use client";
/* eslint-disable @next/next/no-img-element -- ảnh tour đến từ nhiều nguồn (Cloudinary, Wikimedia) do đối tác nhập */

import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, Clock, MapPin, Tag, Store, Check, X, XCircle, Minus, Plus, CalendarDays, Loader2, AlertTriangle, ListChecks,
  Footprints, Info, ShieldCheck, Sparkles, MessageCircle, Heart, MessagesSquare, CheckCircle2, Lock, Timer, BedDouble,
} from "lucide-react";
import { PaymentCountdown, usePendingBooking } from "./PendingBooking";
import { ROUTES } from "@/constants/routes";
import { optimizeImageUrl } from "@/lib/imageUrl";
import TouristShell from "./TouristShell";
import { touristService, getTourPreview } from "../services/touristService";
import { tourCoverTransition } from "./TourCard";
import Breadcrumbs from "./Breadcrumbs";
import DepartureSchedule from "./DepartureSchedule";
import LoginRequiredModal from "./LoginRequiredModal";
import { TourReviewsSection } from "@/features/tourreviews";
import { useTouristSession } from "../hooks/useTouristSession";
import { usePurchasedBooking } from "../hooks/usePurchasedBooking";
import { dateTime, durationLabel, shortDate, longDate, tomorrowIso, vnd } from "../utils";
import { parseItineraryLines } from "@/features/tourwizard/itineraryFormat";
import { useT, useI18n, translate, getLocale } from "@/i18n";

/** Render Markdown inline nhẹ (`**đậm**`, `*nghiêng*`) để không hiện thô ký tự `**...**`. */
function renderInlineMarkdown(text) {
  const raw = String(text || "");
  const parts = [];
  const regex = /\*\*(.+?)\*\*|__(.+?)__|\*([^*\n]+?)\*/g;
  let cursor = 0;
  let match;
  let key = 0;
  while ((match = regex.exec(raw)) !== null) {
    if (match.index > cursor) parts.push(raw.slice(cursor, match.index));
    const bold = match[1] ?? match[2];
    const italic = match[3];
    if (bold != null) {
      parts.push(<strong key={`b-${key++}`} className="font-bold text-slate-900">{bold}</strong>);
    } else if (italic != null) {
      parts.push(<em key={`i-${key++}`}>{italic}</em>);
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < raw.length) parts.push(raw.slice(cursor));
  return parts;
}

/** "**08:00** Đón khách" → giờ in đậm + nội dung (hỗ trợ `**đậm**` bên trong câu, tự gộp dòng xuống nhầm). */
function ItineraryContent({ text }) {
  const lines = parseItineraryLines(text);
  return (
    <ol className="relative space-y-3 border-l-2 border-teal-100 pl-5">
      {lines.map((line, i) => {
        const m = line.match(/^\*\*(.+?)\*\*\s*(.*)$/);
        return (
          <li key={i} className="relative text-sm text-slate-700">
            <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-teal-600" />
            {m ? (
              <>
                <b className="mr-2 tabular-nums text-teal-800">{m[1]}</b>
                {renderInlineMarkdown(m[2])}
              </>
            ) : (
              renderInlineMarkdown(line)
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Khối lịch trình trên trang chi tiết tour: 1 ngày hiển thị thẳng, nhiều ngày dùng Tab chọn ngày gọn gàng. */
function ItinerarySection({ itinerary }) {
  const t = useT();
  const [selectedDay, setSelectedDay] = useState(0);
  const multiDay = itinerary.length > 1;
  const activeIdx = Math.min(selectedDay, itinerary.length - 1);
  const activeDay = itinerary[activeIdx];

  return (
    <Section title={t("tour.itinerary")} icon={ListChecks}>
      {multiDay && (
        <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]" role="tablist">
          {itinerary.map((d, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={d.dayNumber}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedDay(idx)}
                className={`shrink-0 cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? "bg-teal-700 text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300 hover:text-teal-800"
                }`}
              >
                {t("tour.dayPrefix", { day: d.dayNumber }).replace(/[:\s–-]+$/, "")}
              </button>
            );
          })}
        </div>
      )}
      {activeDay && (
        <div className="space-y-3">
          {(multiDay || activeDay.title) && (
            <p className="text-sm font-bold text-slate-900">
              {multiDay ? t("tour.dayPrefix", { day: activeDay.dayNumber }) : ""}{activeDay.title}
            </p>
          )}
          {activeDay.mainActivity && (
            <p className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2 text-xs font-semibold text-amber-900">
              {renderInlineMarkdown(activeDay.mainActivity)}
            </p>
          )}
          <ItineraryContent text={activeDay.content} />
        </div>
      )}
    </Section>
  );
}

const lines = (s) => String(s || "").split("\n").map((l) => l.trim()).filter(Boolean);

function Section({ title, icon: Icon, children }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-extrabold text-slate-900">{Icon && <Icon size={18} className="text-teal-700" />}{title}</h2>
      {children}
    </section>
  );
}

/**
 * Ảnh lớn = ảnh bìa; hàng dưới = tối đa 5 ảnh tour (không gồm ảnh bìa). Bấm ảnh nhỏ để xem lớn,
 * bấm lại ảnh đang chọn để quay về ảnh bìa.
 */
function Gallery({ cover, album = [], title, tourId }) {
  const t = useT();
  const [active, setActive] = useState(-1);
  const main = active >= 0 ? album[active] : cover || album[0];
  if (!main) return <div className="jg-shimmer aspect-[16/9] rounded-3xl lg:aspect-auto lg:h-[clamp(260px,calc(100dvh-23rem),560px)]" />;
  const thumbs = album.slice(0, 8);
  const thumbCols = thumbs.length <= 3 ? "grid-cols-3" : thumbs.length === 5 ? "grid-cols-5" : "grid-cols-4";
  return (
    <div className="space-y-2">
      {/* Cùng tên chuyển trang với ảnh bìa trên thẻ ⇒ ảnh thẻ "phóng" thành ảnh này */}
      {/* Máy tính: cao tối đa (màn hình − header − tên tour) để ảnh nằm trọn khi vừa mở trang */}
      <div className="relative aspect-[16/9] overflow-hidden rounded-3xl bg-slate-100 lg:aspect-auto lg:h-[clamp(260px,calc(100dvh-23rem),560px)]" style={{ viewTransitionName: tourCoverTransition(tourId), viewTransitionClass: "morph" }}>
        <img key={main} src={optimizeImageUrl(main, 1280)} alt={title} decoding="async" className={`h-full w-full object-cover ${active >= 0 ? "jg-fade-in" : ""}`} />
        {active >= 0 && cover && (
          <button type="button" onClick={() => setActive(-1)}
            className="jg-press absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-800 shadow-sm">{t("tour.viewCover")}</button>
        )}
      </div>
      {thumbs.length > 0 && (
        <div className={`grid ${thumbCols} gap-2`} role="group" aria-label={t("tour.galleryLabel")}>
          {thumbs.map((src, i) => (
            <button key={src} type="button" onClick={() => setActive(i === active ? -1 : i)} aria-label={t("tour.photoAlt", { index: i + 1 })} aria-pressed={i === active}
              className={`aspect-[4/3] overflow-hidden rounded-xl border-2 transition duration-200 active:scale-95 cursor-pointer ${i === active ? "border-teal-600" : "border-transparent opacity-80 hover:-translate-y-0.5 hover:opacity-100"}`}>
              <img src={optimizeImageUrl(src, 240)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BookingPanel({ tour, dates, date, availabilityError, onRetryAvailability }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { ready, isLoggedIn, isTourist } = useTouristSession();
  // Đơn đã mua của du khách cho tour này (nếu có) ⇒ khung đặt tour bị khoá.
  const bookingId = params?.get("bookingId") || "";
  const { booking: purchased, loading: purchasedLoading, preview } = usePurchasedBooking(tour.tourId, bookingId);
  // Đơn đang giữ chỗ cho tour này (khách đã thoát trang thanh toán / quay lại từ VNPay).
  const { pending, clear: clearPending } = usePendingBooking(tour.tourId);
  const open = dates.filter((d) => d.available && (d.remaining ?? 0) > 0);
  // Đối tác khai báo giá cho cả 4 loại khách (0đ = miễn phí).
  const prices = useMemo(() => (tour.prices || []).filter((p) => p.price != null), [tour.prices]);
  const [counts, setCounts] = useState({ ADULT: 1 });
  const [needLogin, setNeedLogin] = useState(false);
  const [slotNotice, setSlotNotice] = useState(null);
  const chosen = date || open[0]?.date || "";
  const remaining = dates.find((d) => d.date === chosen)?.remaining ?? 0;
  const activeSlotNotice = slotNotice && slotNotice.date === chosen ? slotNotice : null;
  const showSlotNotice = (message) => {
    setSlotNotice((prev) => ({ id: (prev?.id ?? 0) + 1, message, date: chosen }));
  };
  useEffect(() => {
    if (!activeSlotNotice) return undefined;
    const timer = window.setTimeout(() => setSlotNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [activeSlotNotice]);

  const isSlotType = (p) => p?.countsTowardSlot !== false;

  // Cắt giảm tổng số khách KHÔNG tính suất (tính gộp mọi loại countsTowardSlot = false)
  // sao cho tổng không vượt quá số Người lớn (1 Người lớn kèm tối đa 1 khách không tính suất).
  const trimNonSlotToAdults = (next, nonSlotTypes) => {
    const maxAccompanied = next.ADULT || 0;
    let totalNonSlot = nonSlotTypes.reduce((sum, k) => sum + (next[k] || 0), 0);
    if (totalNonSlot <= maxAccompanied) return next;
    let excess = totalNonSlot - maxAccompanied;
    for (let idx = nonSlotTypes.length - 1; idx >= 0 && excess > 0; idx -= 1) {
      const k = nonSlotTypes[idx];
      const cur = next[k] || 0;
      const drop = Math.min(cur, excess);
      if (drop > 0) {
        next[k] = cur - drop;
        excess -= drop;
      }
    }
    return next;
  };

  // Hàm thuần điều chỉnh (clamp) số khách theo số chỗ còn lại của ngày đã chọn.
  const clampCountsToRemaining = (raw, cap) => {
    if (!chosen || cap <= 0) return raw;
    const next = { ...raw };
    const slotTypes = prices.filter(isSlotType).map((p) => p.guestType);
    const nonSlotTypes = prices.filter((p) => !isSlotType(p)).map((p) => p.guestType);
    if ((next.ADULT || 0) < 1 && cap >= 1) next.ADULT = 1;
    let used = slotTypes.reduce((sum, k) => sum + (next[k] || 0), 0);
    if (used > cap) {
      let excess = used - cap;
      for (const k of [...slotTypes.filter((t) => t !== "ADULT"), "ADULT"]) {
        if (excess <= 0) break;
        const minKeep = k === "ADULT" ? 1 : 0;
        const cur = next[k] || 0;
        const drop = Math.min(Math.max(0, cur - minKeep), excess);
        if (drop > 0) {
          next[k] = cur - drop;
          excess -= drop;
        }
      }
    }
    return trimNonSlotToAdults(next, nonSlotTypes);
  };

  // ── ĐÃ MUA TOUR ⇒ khoá ngày + số khách, nút "Đã thanh toán" ──────────────
  // ⚠️ BUG-BIZ-06: `preview` (người được mời CHƯA xác nhận) cũng khoá khung đặt tour
  // ⇒ chỉ XEM, không có nút "Đặt tour".
  const paid = Boolean(purchased);
  // Ngày đã chọn khi đặt (giữ đúng như lúc đặt) — nếu ngày đó không còn trong
  // danh sách lịch (VD đã khép) thì vẫn hiển thị để khách thấy đúng ngày đã đặt.
  const lockedDate = paid ? String(purchased.experienceDate || "").slice(0, 10) : "";
  const effectiveDate = paid ? lockedDate : chosen;

  // ⚠️ BUG-BIZ-06: chưa xác định được trạng thái đơn/lời mời ⇒ KHÔNG hiện nút
  // "Đặt tour" (tránh nháy nút bấm được cho người được mời chưa xác nhận).
  // Chỉ hiện nút đặt khi ĐÃ biết chắc là có thể đặt.
  const checking = purchasedLoading;

  // Số khách đã chọn lúc đặt (đếm theo loại vé trong danh sách hành khách).
  const bookedCounts = useMemo(() => {
    const acc = {};
    (purchased?.passengers || []).forEach((p) => {
      if (p.status === "REVOKED" || p.status === "REPLACED") return;
      const type = String(p.guestType || "ADULT").toUpperCase();
      acc[type] = (acc[type] || 0) + 1;
    });
    return acc;
  }, [purchased]);

  const effectiveCounts = paid
    ? prices.reduce((acc, p) => ({ ...acc, [p.guestType]: bookedCounts[p.guestType] || 0 }), {})
    : clampCountsToRemaining(counts, remaining);

  const seats = prices.reduce((s, p) => s + (isSlotType(p) ? effectiveCounts[p.guestType] || 0 : 0), 0);
  const nonSlotTotal = prices.reduce((s, p) => s + (!isSlotType(p) ? effectiveCounts[p.guestType] || 0 : 0), 0);
  const total = prices.reduce((s, p) => s + Number(p.price || 0) * (effectiveCounts[p.guestType] || 0), 0);
  const guests = Object.values(effectiveCounts).reduce((a, b) => a + b, 0);
  const problem = paid ? "" : !open.length ? t("tour.noAvailableDates")
    : (effectiveCounts.ADULT || 0) < 1 ? t("tour.minOneAdult")
    : seats > remaining ? t("tour.onlySeatsLeft", { date: shortDate(chosen, locale), count: remaining }) : "";

  const change = (type, delta) => {
    if (paid) return;
    const priceItem = prices.find((x) => x.guestType === type);
    const countsSlot = isSlotType(priceItem);
    const nonSlotItems = prices.filter((x) => !isSlotType(x));
    const nonSlotTypes = nonSlotItems.map((x) => x.guestType);

    if (delta > 0) {
      if (!chosen || remaining <= 0) {
        showSlotNotice("Rất tiếc, ngày khởi hành này hiện đã hết chỗ nhận đặt.");
        return;
      }
      if (countsSlot) {
        if (seats >= remaining) {
          showSlotNotice(
            `Rất tiếc, tour hiện tại số chỗ còn nhận chỉ còn: ${remaining} chỗ`,
          );
          return;
        }
      } else {
        // Chỉ áp dụng quy tắc 1 Người lớn kèm tối đa 1 khách không tính suất (tính gộp tất cả loại không tick "Tính slot").
        // Nếu đối tác đã tick "Tính slot" thì loại khách đó trừ thẳng vào số chỗ còn nhận, không áp quy tắc kèm theo Người lớn.
        const adults = effectiveCounts.ADULT || 0;
        if (nonSlotTotal >= adults) {
          const nonSlotLabels = nonSlotItems.map((x) => x.label).filter(Boolean).join(" hoặc ");
          showSlotNotice(
            `Mỗi Người lớn chỉ được kèm tối đa 1 ${nonSlotLabels || priceItem?.label || "khách không tính suất"} (hiện đang chọn ${adults} Người lớn).`,
          );
          return;
        }
      }
    }

    if (delta < 0) setSlotNotice(null);

    setCounts((raw) => {
      const c = clampCountsToRemaining(raw, remaining);
      const cur = c[type] || 0;
      if (delta > 0) {
        if (countsSlot) {
          const curSeats = prices.reduce((s, x) => s + (isSlotType(x) ? c[x.guestType] || 0 : 0), 0);
          if (remaining <= 0 || curSeats >= remaining) return c;
        } else {
          // Tổng khách không tính suất (gộp tất cả loại không tính slot) không vượt quá số Người lớn.
          const adults = c.ADULT || 0;
          const curNonSlotSum = nonSlotTypes.reduce((sum, k) => sum + (c[k] || 0), 0);
          if (curNonSlotSum >= adults) return c;
        }
      }
      const minVal = type === "ADULT" ? 1 : 0;
      const nextVal = Math.max(minVal, cur + delta);
      if (nextVal === cur) return c;
      const next = { ...c, [type]: nextVal };
      if (type === "ADULT") {
        trimNonSlotToAdults(next, nonSlotTypes);
      }
      return next;
    });
  };
  const p = new URLSearchParams({ date: chosen });
  Object.entries(effectiveCounts).forEach(([k, v]) => v > 0 && p.set(k.toLowerCase(), String(v)));
  const target = `${ROUTES.CHECKOUT(tour.tourId)}?${p}`;
  // Chưa đăng nhập: hỏi xác nhận trước, khách đồng ý mới sang trang đăng nhập (quay lại thẳng trang thanh toán).
  const book = () => (isLoggedIn ? router.push(target) : setNeedLogin(true));

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_10px_30px_rgba(16,32,29,0.08)]">
      {/* ── ĐÃ MUA: thông báo + ngày/số khách bị khoá ─────────────────────── */}
      {paid && !preview && (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-800">
            <CheckCircle2 size={16} />{t("tour.alreadyPurchased")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-700">
            {t("tour.orderPrefix")}<b className="font-mono">{purchased.bookingCode}</b>{t("tour.purchasedOrderLocked")}
          </p>
        </div>
      )}

      {/* ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận lời mời) xem trang tour
          ở chế độ CHỈ XEM — nhắc xác nhận lời mời, KHÔNG có nút "Đặt tour". */}
      {preview && (
        <div className="mb-4 rounded-2xl border border-violet-200 bg-violet-50 p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold text-violet-800">
            <Lock size={16} />{t("tour.previewOnlyTitle")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-violet-700">
            {t("tour.previewOnlyDesc")}
          </p>
          <Link href={ROUTES.ACCOUNT_INVITATIONS}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-700 py-2.5 text-sm font-bold text-white hover:bg-violet-800">
            {t("trips.invConfirmBtn")}
          </Link>
        </div>
      )}

      {/* Ngày khởi hành đang chọn (chọn/đổi ngày trực tiếp ở mục Lịch khởi hành bên trái) */}
      <div className="rounded-2xl border border-teal-200/80 bg-teal-50/50 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800">
            <CalendarDays size={14} className="text-teal-700" />
            {t("tour.departureLabel")}
          </span>
          {!paid && open.length > 0 && (
            <a
              href="#lich-khoi-hanh"
              className="text-xs font-bold text-teal-700 hover:text-teal-900 underline underline-offset-2"
            >
              {t("tour.selectDate")}
            </a>
          )}
        </div>
        {availabilityError ? (
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-rose-600">{availabilityError}</p>
            {onRetryAvailability && (
              <button type="button" onClick={onRetryAvailability} className="shrink-0 cursor-pointer text-xs font-bold text-teal-700 underline">
                {t("common.retry") || "Thử lại"}
              </button>
            )}
          </div>
        ) : effectiveDate ? (
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <p className="text-sm font-extrabold text-slate-900">{shortDate(effectiveDate, locale)}</p>
            <span className="rounded-full bg-white border border-teal-200/80 px-2 py-0.5 text-[11px] font-bold text-teal-700">
              {paid ? t("tour.selectedDate") : t("tour.seatsLeftShort", { count: remaining })}
            </span>
          </div>
        ) : (
          <p className="mt-1 text-xs text-slate-500">{t("tour.noOpenDates")}</p>
        )}
      </div>

      {(tour.departureTime || tour.meetingPoint) && (
        <dl className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
          {tour.departureTime && (
            <div className="flex items-start gap-2"><Clock size={13} className="mt-px shrink-0 text-teal-700" />
              <dt className="shrink-0 text-slate-500">{t("tour.departureLabel")}</dt><dd className="ml-auto text-right font-bold text-slate-800">{tour.departureTime}</dd></div>
          )}
          {tour.meetingPoint && (
            <div className="flex items-start gap-2"><MapPin size={13} className="mt-px shrink-0 text-teal-700" />
              <dt className="shrink-0 text-slate-500">{t("tour.meetingLabel")}</dt><dd className="ml-auto line-clamp-2 text-right font-bold text-slate-800">{tour.meetingPoint}</dd></div>
          )}
        </dl>
      )}

      <fieldset className="mt-4 space-y-2">
        <legend className="mb-2 text-sm font-bold text-slate-800">{t("tour.guestsLabel")}</legend>
        {prices.map((p) => (
          <div key={p.guestType} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">{p.label} <span className="font-normal text-slate-500">· {p.ageRange}</span></p>
              <p className="text-xs text-slate-500">{`${Number(p.price) > 0 ? vnd(p.price) : t("common.free")}${isSlotType(p) ? "" : t("tour.notCountedTowardSlot")}`}</p>
            </div>
            <div className="flex items-center gap-2">
              {(() => {
                const val = effectiveCounts[p.guestType] || 0;
                const decDisabled = paid || (p.guestType === "ADULT" ? val <= 1 : val <= 0);
                const atLimit = !chosen || remaining <= 0 || (
                  isSlotType(p)
                    ? seats >= remaining
                    : nonSlotTotal >= (effectiveCounts.ADULT || 0)
                );
                return (
                  <>
                    <button type="button" onClick={() => change(p.guestType, -1)} disabled={decDisabled} aria-label={t("tour.decreaseGuest", { label: p.label })}
                      className="grid h-8 w-8 place-items-center rounded-full border border-slate-200 text-slate-600 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"><Minus size={14} /></button>
                    <span className="w-6 text-center font-bold tabular-nums" aria-live="polite">{val}</span>
                    <button
                      type="button"
                      onClick={() => change(p.guestType, 1)}
                      disabled={paid}
                      aria-label={t("tour.increaseGuest", { label: p.label })}
                      className={`grid h-8 w-8 place-items-center rounded-full border transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                        atLimit
                          ? "border-slate-200 text-slate-300 hover:border-rose-200 hover:bg-rose-50/50 hover:text-rose-500"
                          : "border-slate-200 text-slate-600 hover:border-teal-400 hover:text-teal-700"
                      }`}
                    ><Plus size={14} /></button>
                  </>
                );
              })()}
            </div>
          </div>
        ))}
      </fieldset>

      <div className="mt-4 flex items-end justify-between border-t border-dashed border-slate-200 pt-3">
        <span className="text-sm text-slate-600">{t("tour.subtotalGuests", { count: guests })}</span>
        <span className="text-xl font-extrabold tabular-nums text-slate-900">{vnd(total)}</span>
      </div>
      {problem && <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-amber-700"><AlertTriangle size={13} className="mt-px shrink-0" />{problem}</p>}
      {preview ? (
        /* ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận) — CHỈ XEM, không đặt tour được. */
        <>
          <button type="button" disabled
            className="mt-4 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-[15px] font-bold text-white disabled:opacity-70">
            <Lock size={16} />{t("tour.previewOnlyButton")}
          </button>
          <p className="mt-2 text-center text-xs font-semibold text-violet-700">
            {t("tour.previewOnlyNote")}
          </p>
        </>
      ) : paid ? (
        /* ĐÃ THANH TOÁN — không thể đặt lại. */
        <>
          <button type="button" disabled
            className="mt-4 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-[15px] font-bold text-white disabled:opacity-70">
            <Lock size={16} />{t("tour.paid")}
          </button>
          <p className="mt-2 text-center text-xs font-semibold text-emerald-700">
            {t("tour.paidNote")}
          </p>
          <Link href={ROUTES.TRIPS} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
            {t("tour.viewMyTrips")}
          </Link>
        </>
      ) : ready && isLoggedIn && !isTourist ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{t("tour.staffCannotBook")}</p>
      ) : pending ? (
        /* ĐANG GIỮ CHỖ — đưa khách về đúng đơn cũ (đồng hồ chạy tiếp), không tạo đơn mới. */
        <>
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
            <p className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
              <Timer size={15} />{t("tour.holdingSeatBefore")}<PaymentCountdown deadline={pending.paymentDeadline} onExpire={clearPending} />{t("tour.holdingSeatAfter")}
            </p>
            <p className="mt-1 text-xs text-amber-800">
              {t("tour.orderPrefix")}<b className="font-mono">{pending.bookingCode}</b> · {longDate(pending.experienceDate, locale)} · {vnd(pending.totalAmount)}
            </p>
          </div>
          <Link href={ROUTES.TRIP_DETAIL(pending.id)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-3 text-[15px] font-bold text-white shadow-[0_6px_16px_rgba(234,88,12,0.3)] transition duration-200 hover:-translate-y-0.5 hover:bg-orange-700">
            {t("pending.continuePayment")}
          </Link>
          <button type="button" onClick={book} disabled={Boolean(problem)}
            className="mt-2 w-full rounded-xl py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed">
            {t("tour.changeOrderHint")}
          </button>
        </>
      ) : (
        <button type="button" onClick={book} disabled={Boolean(problem) || checking}
          className="mt-4 w-full rounded-xl bg-orange-600 py-3 text-[15px] font-bold text-white shadow-[0_6px_16px_rgba(234,88,12,0.3)] transition duration-200 hover:-translate-y-0.5 hover:bg-orange-700 hover:shadow-[0_10px_22px_rgba(234,88,12,0.38)] active:translate-y-0 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-40 disabled:shadow-none motion-reduce:transition-none cursor-pointer disabled:cursor-not-allowed">
          {t("tour.bookNow")}
        </button>
      )}
      <LoginRequiredModal open={needLogin} onClose={() => setNeedLogin(false)} callbackUrl={target}
        title={t("tour.loginToBookTitle")}
        message={t("tour.loginToBookMessage")} />

      {/* Thông báo nổi khi bấm vượt quá giới hạn suất còn nhận / giới hạn Em bé — tự tắt sau 5 giây */}
      {activeSlotNotice && typeof document !== "undefined" && createPortal(
        <div
          key={activeSlotNotice.id}
          role="alert"
          className="fixed right-4 top-20 z-[90] flex max-w-sm items-start gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-[0_14px_34px_rgba(15,23,42,0.16)]"
        >
          <XCircle size={18} className="mt-0.5 shrink-0 text-rose-500" />
          <span className="leading-snug">{activeSlotNotice.message}</span>
          <button
            type="button"
            onClick={() => setSlotNotice(null)}
            aria-label="Đóng thông báo"
            className="ml-1 shrink-0 cursor-pointer rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={14} />
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Nút hỏi nhà tour trước khi đặt: mở (hoặc lấy lại) cuộc trò chuyện rồi chuyển sang trang tin nhắn. */
function AskProvider({ tour }) {
  const t = useT();
  const router = useRouter();
  const { ready, isLoggedIn, isTourist } = useTouristSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needLogin, setNeedLogin] = useState(false);
  if (ready && isLoggedIn && !isTourist) return null;
  const providerLabel = tour.providerName || t("tour.providerFallback");
  const ask = async () => {
    if (!isLoggedIn) { setNeedLogin(true); return; }
    setBusy(true); setError("");
    try {
      const c = await touristService.startConversation(tour.tourId);
      router.push(`${ROUTES.ACCOUNT_MESSAGES}?c=${c.id}&tour=${tour.tourId}`);
    } catch (err) { setError(err?.message || t("tour.chatOpenError")); setBusy(false); }
  };
  return (
    <div className="mt-3">
      <button type="button" onClick={ask} disabled={busy} title={t("tour.askProviderTooltip", { provider: providerLabel })}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-teal-200 bg-white py-2.5 text-sm font-bold text-teal-800 transition hover:bg-teal-50 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none cursor-pointer">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <MessageCircle size={15} />}{t("tour.askProviderButton")}
      </button>
      {error && <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">{error}</p>}
      <LoginRequiredModal open={needLogin} onClose={() => setNeedLogin(false)} callbackUrl={ROUTES.TOUR_DETAIL(tour.tourId)}
        title={t("tour.loginToChatTitle")}
        message={t("tour.loginToChatMessage", { provider: providerLabel })} />
    </div>
  );
}

/** Bài cộng đồng đã duyệt gắn với tour (chỉ đọc). Ẩn khi chưa có bài. */
function CommunityPosts({ tourId }) {
  const t = useT();
  const [posts, setPosts] = useState([]);
  useEffect(() => {
    let alive = true;
    touristService.communityPosts({ tourId, size: 4 }).then((p) => alive && setPosts(p)).catch(() => {});
    return () => { alive = false; };
  }, [tourId]);
  if (!posts.length) return null;
  return (
    <Section title={t("tour.communityTitle")} icon={MessagesSquare}>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {posts.map((p) => {
          const media = p.mediaList?.find((m) => String(m.mediaType || "").toUpperCase().startsWith("IMAGE")) || p.mediaList?.[0];
          return (
            <li key={p.id} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200">
              {media?.mediaUrl && <img src={optimizeImageUrl(media.mediaUrl, 640)} alt="" loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover" />}
              <div className="p-3.5">
                <div className="flex items-center gap-2">
                  {p.authorAvatarUrl
                    ? <img src={optimizeImageUrl(p.authorAvatarUrl, 96)} alt="" loading="lazy" decoding="async" className="h-7 w-7 rounded-full object-cover" />
                    : <span className="grid h-7 w-7 place-items-center rounded-full bg-teal-700 text-[11px] font-bold text-white">{String(p.authorName || "?").trim().split(/\s+/).pop()?.[0]}</span>}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-slate-900">{p.authorName}</span>
                    <span className="block text-[11px] text-slate-400">{dateTime(p.createdAt)}</span>
                  </span>
                </div>
                {p.title && <p className="mt-2 font-bold leading-snug text-slate-900">{p.title}</p>}
                <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm text-slate-600">{p.content}</p>
                <p className="mt-2 flex gap-3 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1"><Heart size={12} />{p.likesCount || 0}</span>
                  <span className="inline-flex items-center gap-1"><MessageCircle size={12} />{p.commentsCount || 0}</span>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-slate-400">{t("tour.communityFootnote")}</p>
    </Section>
  );
}

/** Trang /tours/[id] — chi tiết tour công khai + khung đặt chỗ. */
export default function TourDetailScreen({ tourId }) {
  const { t, locale } = useI18n();
  const [tour, setTour] = useState(null);
  const [dates, setDates] = useState([]);
  // Ngày khởi hành đang chọn — dùng chung cho thẻ "Lịch khởi hành" và khung đặt tour.
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityTick, setAvailabilityTick] = useState(0);
  // Tóm tắt tour đã thấy ở danh sách (ảnh bìa, tên) ⇒ hiện ngay khi chuyển trang.
  const [preview] = useState(() => getTourPreview(tourId));

  useEffect(() => {
    let alive = true;
    Promise.all([
      touristService.tourDetail(tourId),
      touristService.availability(tourId).then(
        (d) => ({ ok: true, data: d }),
        (err) => ({ ok: false, error: err?.message || "Không tải được lịch khởi hành." })
      ),
    ])
      // Chỉ mở đặt từ ngày mai: bỏ ngày hôm nay (và ngày đã qua) khỏi danh sách chọn.
      .then(([detail, avail]) => {
        if (!alive) return;
        setTour(detail);
        if (avail.ok) {
          setAvailabilityError("");
          setDates((avail.data || []).filter((x) => x.date >= tomorrowIso()));
        } else {
          setDates([]);
          setAvailabilityError(avail.error);
        }
      })
      .catch((err) => alive && setError(err?.message || translate(getLocale(), "tour.notFound")));
    return () => { alive = false; };
  }, [tourId, locale, availabilityTick]);

  // Ảnh bìa riêng + ảnh tour (máy chủ ghép ảnh bìa vào đầu `images` ⇒ bỏ ra khỏi album).
  const album = useMemo(() => [...new Set((tour?.images || []).filter((u) => u && u !== tour?.coverImageUrl))], [tour]);

  if (error) {
    return (
      <TouristShell>
        <div className="mx-auto max-w-md px-4 py-24 text-center">
          <AlertTriangle size={32} className="mx-auto text-rose-500" />
          <p className="mt-3 font-bold text-slate-900">{error}</p>
          <Link href={ROUTES.HOME} className="mt-5 inline-flex rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white">{t("tour.browseOtherTours")}</Link>
        </div>
      </TouristShell>
    );
  }
  if (!tour) {
    return (
      <TouristShell>
        <div className="mx-auto max-w-page px-4 py-6 sm:px-6 lg:px-8" aria-busy="true">
          <Breadcrumbs fallback={ROUTES.HOME} items={[{ label: t("nav.explore"), href: ROUTES.HOME }, { label: preview?.title || t("tour.detailTitle") }]} />
          <div className="mt-3 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
            <div className="min-w-0 space-y-5">
          <header>
            {preview?.title
              ? <h1 className="text-[clamp(24px,3vw,34px)] font-extrabold leading-tight tracking-tight text-slate-900 text-balance">{preview.title}</h1>
              : <div className="jg-shimmer h-9 w-2/3 rounded-lg" />}
            <div className="jg-shimmer mt-3 h-4 w-80 max-w-full rounded" />
          </header>
              <Gallery cover={preview?.coverImageUrl} title={preview?.title || ""} tourId={tourId} />
              <div className="jg-shimmer h-40 rounded-3xl" />
            </div>
            <div className="jg-shimmer h-96 rounded-3xl" />
          </div>
          <p className="sr-only" role="status"><Loader2 size={18} className="animate-spin" />{t("tour.loading")}</p>
        </div>
      </TouristShell>
    );
  }

  return (
    <TouristShell>
      <div className="mx-auto max-w-page px-4 py-6 sm:px-6 lg:px-8">
        <Breadcrumbs fallback={ROUTES.HOME} items={[{ label: t("nav.explore"), href: ROUTES.HOME }, { label: tour.title }]} />
        <div className="mt-3 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-5">
        <header>
          {tour.visibility === "SPECIFIC_USER" && (
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200 px-3 py-1 text-xs font-bold text-teal-800">
              <Sparkles size={14} className="text-teal-600" />
              Tour được thiết kế riêng dành cho tài khoản của bạn
            </div>
          )}
          <h1 className="text-[clamp(24px,3vw,34px)] font-extrabold leading-tight tracking-tight text-slate-900 text-balance">{tour.title}</h1>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1"><Clock size={15} />{durationLabel(t, tour)}</span>
            {tour.tourFormat === "MULTI_DAY" && tour.durationDays >= 2 && tour.accommodationIncluded && tour.accommodation && (
              <span className="inline-flex items-center gap-1 font-medium text-teal-800"><BedDouble size={15} className="text-teal-700" />{tour.accommodation}</span>
            )}
            {tour.region?.name && <span className="inline-flex items-center gap-1"><MapPin size={15} />{tour.region.name}</span>}
            {tour.theme?.name && <span className="inline-flex items-center gap-1"><Tag size={15} />{tour.theme.name}</span>}
            {tour.providerName && <span className="inline-flex items-center gap-1"><Store size={15} />{tour.providerName}</span>}
          </div>
        </header>
            <Gallery cover={tour.coverImageUrl} album={album} title={tour.title} tourId={tour.tourId} />

            <Section title={t("tour.overview")}>
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-slate-700">{renderInlineMarkdown(tour.description)}</p>
              {tour.highlights?.length > 0 && (
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {tour.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm text-slate-700"><Check size={16} className="mt-0.5 shrink-0 text-teal-600" />{h}</li>
                  ))}
                </ul>
              )}
            </Section>

            <DepartureSchedule tour={tour} dates={dates} date={date} onDateChange={setDate} />

            {tour.itinerary?.length > 0 && <ItinerarySection itinerary={tour.itinerary} />}

            {tour.stops?.length > 0 && (
              <Section title={t("tour.stopsTitle", { count: tour.stops.length })} icon={Footprints}>
                <ol className="space-y-4">
                  {tour.stops.map((s) => (
                    <li key={s.id} className="grid grid-cols-1 gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-100">
                        {s.imageUrl && <img src={optimizeImageUrl(s.imageUrl, 480)} alt={s.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                        <span className="absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-teal-700 text-xs font-extrabold text-white">{s.sequenceOrder}</span>
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-slate-900">{s.name}</h3>
                        <p className="mt-1 text-sm text-slate-600">{s.shortDescription}</p>
                        {s.guestNote && <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500"><Info size={13} className="mt-px shrink-0" />{s.guestNote}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </Section>
            )}

            {(tour.priceIncludes || tour.priceExcludes) && (
              <Section title={t("schedule.prices")}>
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-sm font-bold text-slate-800">{t("tour.included")}</p>
                    <ul className="space-y-1.5">{lines(tour.priceIncludes).map((l) => <li key={l} className="flex items-start gap-2 text-sm text-slate-700"><Check size={15} className="mt-0.5 shrink-0 text-teal-600" />{l}</li>)}</ul>
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-bold text-slate-800">{t("tour.excluded")}</p>
                    <ul className="space-y-1.5">{lines(tour.priceExcludes).map((l) => <li key={l} className="flex items-start gap-2 text-sm text-slate-700"><X size={15} className="mt-0.5 shrink-0 text-rose-500" />{l}</li>)}</ul>
                  </div>
                </div>
              </Section>
            )}

            <CommunityPosts tourId={tour.tourId} />

            {(() => {
              const policies = [
                [t("tour.policyCancellation"), tour.cancellationPolicy],
                [t("tour.policyRefund"), tour.refundPolicy],
                [t("tour.policyForceMajeure"), tour.forceMajeure],
                [t("tour.policyContact"), tour.contactInfo],
              ].filter(([, v]) => v);
              if (policies.length === 0) return null;
              return (
                <Section title={t("tour.policies")} icon={ShieldCheck}>
                  <dl className="grid gap-4 text-sm">
                    {policies.map(([k, v]) => (
                      <Fragment key={k}>
                        <div>
                          <dt className="font-bold text-slate-800">{k}</dt>
                          <dd className="mt-0.5 whitespace-pre-line text-slate-600">{v}</dd>
                        </div>
                      </Fragment>
                    ))}
                  </dl>
                </Section>
              );
            })()}

            <TourReviewsSection tourId={tour.tourId} />
          </div>

          <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pb-1 [scrollbar-width:thin]">
            <BookingPanel
              tour={tour}
              dates={dates}
              date={date}
              availabilityError={availabilityError}
              onRetryAvailability={() => setAvailabilityTick((k) => k + 1)}
            />
            <AskProvider tour={tour} />
          </aside>
        </div>
      </div>
    </TouristShell>
  );
}
