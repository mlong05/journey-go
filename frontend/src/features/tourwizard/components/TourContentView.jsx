"use client";

import React, { useState } from "react";
import {
  Pencil, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, CheckCircle2, MapPin, Timer, Film, Clock,
  CalendarDays, Users, BookOpen, Lock, Globe, QrCode, HelpCircle, Compass, Map as MapIcon, Flag, Layers, Lightbulb, BedDouble,
} from "lucide-react";
import NoticeAccordion from "./NoticeAccordion";
import ItineraryView from "./ItineraryView";
import StopsOverviewMap, { stopLocation, googleMapsUrl } from "./stops/StopsOverviewMap";
import CheckpointMap from "./stops/CheckpointMap";
import { CheckpointDistanceNotice } from "./stops/StopActivitiesEditor";
import ExperienceQr from "./stops/ExperienceQr";
import VideoPreview from "./VideoPreview";
import { LIMITS } from "../constants";
import { formatLocalDate } from "@/lib/money";
import { optimizeImageUrl } from "@/lib/imageUrl";
import { useGuestTypes } from "@/lib/guestTypes";

const money = (v) => (v == null ? "—" : `${Number(v).toLocaleString("vi-VN")} đ`);
/** Ngày `LocalDate` (YYYY-MM-DD) → "dd/MM/yyyy" — không lệch múi giờ. */
const fmtDate = (s) => formatLocalDate(s) || s;

const WEEKDAYS_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const MAX_VISIBLE_MONTHS = 6;
const pad2 = (n) => String(n).padStart(2, "0");

function todayVN() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseIsoDate(iso) {
  const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return { y, m, d, key: `${y}-${pad2(m)}`, weekday: WEEKDAYS_SHORT[new Date(y, m - 1, d).getDay()] };
}

/**
 * Hiển thị ngày mở bán gom gọn theo từng tháng (dùng chung cho Moderator & Provider bước 6).
 * - Ít ngày (≤ 1 tháng và ≤ 10 ngày): hiện trực tiếp.
 * - Nhiều tháng: accordion chia dòng phẳng, mặc định mở tháng gần nhất còn ngày sắp tới,
 *   giới hạn 6 tháng đầu kèm nút "Xem thêm X tháng còn lại".
 */
function DepartureDatesByMonth({ dates }) {
  const today = React.useMemo(() => todayVN(), []);
  const { sorted, groups, defaultOpenKey } = React.useMemo(() => {
    const uniq = [...new Set((dates || []).filter(Boolean).map((d) => String(d).slice(0, 10)))].sort();
    const map = new Map();
    for (const iso of uniq) {
      const parsed = parseIsoDate(iso);
      if (!parsed) continue;
      if (!map.has(parsed.key)) {
        map.set(parsed.key, {
          key: parsed.key,
          label: `Tháng ${parsed.m}/${parsed.y}`,
          items: [],
          pastCount: 0,
        });
      }
      const g = map.get(parsed.key);
      const isPast = iso < today;
      if (isPast) g.pastCount += 1;
      g.items.push({ iso, day: `${pad2(parsed.d)}/${pad2(parsed.m)}`, weekday: parsed.weekday, isPast });
    }
    const list = [...map.values()];
    const firstUpcoming = list.find((g) => g.pastCount < g.items.length)?.key ?? list[0]?.key ?? null;
    return { sorted: uniq, groups: list, defaultOpenKey: firstUpcoming };
  }, [dates, today]);

  const [openKeys, setOpenKeys] = useState(() => new Set(defaultOpenKey ? [defaultOpenKey] : []));
  const [showAllMonths, setShowAllMonths] = useState(false);

  if (sorted.length === 0) {
    return (
      <p className="text-xs text-slate-400 italic inline-flex items-center gap-1.5">
        <CalendarDays size={13} /> Chưa chọn ngày mở bán
      </p>
    );
  }

  const rangeText =
    sorted.length === 1
      ? fmtDate(sorted[0])
      : `${fmtDate(sorted[0])} – ${fmtDate(sorted[sorted.length - 1])}`;

  const renderChip = (item) => (
    <span
      key={item.iso}
      title={item.isPast ? `${fmtDate(item.iso)} (đã qua)` : fmtDate(item.iso)}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${
        item.isPast
          ? "border-slate-200 bg-slate-50 text-slate-400 line-through decoration-slate-300"
          : "border-emerald-200/70 bg-emerald-50 text-emerald-800"
      }`}
    >
      <span className={item.isPast ? "text-slate-400 font-medium" : "text-emerald-600/80 font-medium"}>{item.weekday},</span>
      <span>{item.day}</span>
    </span>
  );

  // Ít ngày trong 1 tháng: hiện thẳng, khỏi bắt bấm mở
  if (groups.length === 1 && sorted.length <= 10) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <CalendarDays size={13} className="shrink-0 text-slate-400" />
          <span className="font-semibold text-slate-700">{sorted.length} ngày mở bán</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{rangeText}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {groups[0].items.map(renderChip)}
        </div>
      </div>
    );
  }

  const visibleGroups = showAllMonths ? groups : groups.slice(0, MAX_VISIBLE_MONTHS);
  const hiddenCount = groups.length - visibleGroups.length;
  const allOpen = groups.length > 0 && groups.every((g) => openKeys.has(g.key));

  const toggleMonth = (key) => {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (allOpen) {
      setOpenKeys(new Set());
    } else {
      setOpenKeys(new Set(groups.map((g) => g.key)));
      setShowAllMonths(true);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <CalendarDays size={13} className="shrink-0 text-slate-400" />
          <span className="font-semibold text-slate-700">{sorted.length} ngày mở bán</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{rangeText}</span>
          <span className="text-slate-400">({groups.length} tháng)</span>
        </p>
        {groups.length > 1 && (
          <button
            type="button"
            onClick={toggleAll}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
          >
            {allOpen ? "Thu gọn tất cả" : "Mở tất cả"}
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {visibleGroups.map((g) => {
          const isOpen = openKeys.has(g.key);
          const panelId = `dep-month-${g.key}`;
          return (
            <div key={g.key} className={isOpen ? "bg-slate-50/40" : "bg-white"}>
              <button
                type="button"
                onClick={() => toggleMonth(g.key)}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50/80 cursor-pointer"
              >
                <span className="text-sm font-semibold text-slate-800">{g.label}</span>
                <span className="text-xs text-slate-500 tabular-nums">{g.items.length} ngày</span>
                {g.pastCount > 0 && (
                  <span className="text-[11px] text-slate-400 tabular-nums">({g.pastCount} đã qua)</span>
                )}
                <ChevronDown
                  size={15}
                  className={`ml-auto shrink-0 text-slate-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                />
              </button>
              <div
                id={panelId}
                className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
                  isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                }`}
              >
                <div className="overflow-hidden">
                  <div className="px-3.5 pb-3 pt-0.5 flex flex-wrap gap-1.5">
                    {g.items.map(renderChip)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {groups.length > MAX_VISIBLE_MONTHS && (
        <button
          type="button"
          onClick={() => setShowAllMonths((v) => !v)}
          className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
        >
          {showAllMonths ? (
            <>Thu gọn bớt tháng <ChevronUp size={13} /></>
          ) : (
            <>Xem thêm {hiddenCount} tháng còn lại <ChevronDown size={13} /></>
          )}
        </button>
      )}
    </div>
  );
}

export function durationText(tour) {
  if (tour.tourFormat === "MULTI_DAY") return `${tour.durationDays || "?"} ngày ${tour.durationNights ?? "?"} đêm`;
  return "Trong ngày";
}

/** Khối mặc định — Moderator thay bằng khối có nút gắn cờ qua prop `Block`. */
function DefaultBlock({ children, className = "" }) {
  return <div className={className}>{children}</div>;
}

function Section({ id, index, title, subtitle, step, onEdit, rightSlot, accent = false, children }) {
  return (
    <section id={id} className="rounded-xl border border-slate-200 bg-white scroll-mt-4 overflow-hidden">
      <header className={`px-4 py-3 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 ${
        accent ? "bg-slate-50/90" : "bg-slate-50/60"
      }`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
              {index != null && (
                <span className="text-slate-400 font-semibold tabular-nums">{index}.</span>
              )}
              <span className="truncate">{title}</span>
            </h3>
            {subtitle && <p className="text-[11px] text-slate-500 truncate mt-0.5">{subtitle}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {rightSlot}
          {onEdit && (
            <button type="button" onClick={() => onEdit(step)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer">
              <Pencil size={12} /> Sửa
            </button>
          )}
        </div>
      </header>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  );
}

/** Nhãn báo trạng thái Check-in QR cho Kiểm duyệt viên (ẩn ảnh mã QR của Đối tác). */
function ModeratorQrNotice({ hasQr, scope = "trạm" }) {
  if (!hasQr) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500">
        <QrCode size={12} className="shrink-0 text-slate-400" />
        Chưa bật Check-in QR {scope}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/80 px-2.5 py-1 text-[11px] font-semibold text-teal-800">
      <QrCode size={12} className="shrink-0 text-teal-600" />
      Có Check-in QR {scope} <span className="font-normal text-teal-700">(mã QR chỉ hiển thị ở trang Đối tác)</span>
    </span>
  );
}

const TYPE_BADGES = {
  TEXT: "Nhập chữ",
  IMAGE_CHOICE: "Chọn ảnh",
  ORDERING: "Xếp thứ tự",
  MATCHING: "Nối cột",
  NUMBER: "Đoán số",
};

function QuestionView({ q, label, points }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">
          {label}
          {TYPE_BADGES[q?.type] && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-bold align-middle">{TYPE_BADGES[q.type]}</span>}
          : {q?.content || <i className="text-slate-400">chưa nhập</i>}
        </p>
        {points != null && <span className="shrink-0 text-[11px] font-bold text-slate-400">+{points} điểm</span>}
      </div>
      {q?.type === "TEXT" ? (
        <div className="px-2 py-1.5 rounded-md bg-slate-50 text-xs text-slate-600 space-y-1">
          <p>
            Khách nhập câu trả lời bằng chữ.
            {q.referenceAnswer ? <> Đáp án đúng (VI): <b className="text-slate-800">{q.referenceAnswer}</b></> : <span className="text-rose-600 font-semibold"> Chưa có đáp án đúng.</span>}
          </p>
          {(q.referenceAnswerEn || q.referenceAnswerJa) && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {q.referenceAnswerEn && (
                <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-700">
                  <b>EN:</b> {q.referenceAnswerEn}
                </span>
              )}
              {q.referenceAnswerJa && (
                <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-700">
                  <b>JA:</b> {q.referenceAnswerJa}
                </span>
              )}
            </div>
          )}
        </div>
      ) : q?.type === "NUMBER" ? (
        <p className="px-2.5 py-1.5 rounded-md bg-slate-50 text-xs text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
          <span>Khoảng trượt: <b>{q.numberMin ?? "—"} → {q.numberMax ?? "—"}</b></span>
          <span>Đáp án đúng: <b className="text-emerald-700">{q.numberCorrect ?? "—"}</b></span>
          <span>Sai số cho phép: <b>±{q.numberTolerance ?? 0}</b></span>
        </p>
      ) : q?.type === "ORDERING" ? (
        <ol className="space-y-1">
          {(q.answers || []).map((a, i) => (
            <li key={i} className="px-2 py-1 rounded-md bg-slate-50 text-xs text-slate-700">
              <b className="text-emerald-700">{i + 1}.</b> {a.content || "—"}
            </li>
          ))}
        </ol>
      ) : q?.type === "MATCHING" ? (
        <ol className="space-y-1">
          {(q.answers || []).map((a, i) => (
            <li key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-slate-50 text-xs text-slate-700">
              <b className="text-emerald-700 shrink-0">{i + 1}.</b>
              {a.imageUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={optimizeImageUrl(a.imageUrl, 120)} alt={a.content || `Cột A ${i + 1}`} loading="lazy" decoding="async" className="w-9 h-9 rounded object-cover shrink-0 border border-slate-200" />
              )}
              <span className="flex-1 min-w-0">{a.content || (a.imageUrl ? "[Ảnh]" : "—")}</span>
              <span className="text-slate-400 shrink-0">↔</span>
              <span className="flex-1 min-w-0 font-semibold text-slate-800">{a.matchText || "—"}</span>
            </li>
          ))}
        </ol>
      ) : q?.type === "IMAGE_CHOICE" ? (
        <ul className="grid grid-cols-4 gap-1.5">
          {(q.answers || []).map((a, i) => (
            <li key={i} className={`rounded-md overflow-hidden border-2 ${a.correct ? "border-emerald-500" : "border-transparent"}`}>
              {a.imageUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={optimizeImageUrl(a.imageUrl, 320)} alt={a.content || `Ảnh ${i + 1}`} loading="lazy" decoding="async" className="w-full aspect-[4/3] object-cover" />
                : <div className="w-full aspect-[4/3] bg-slate-100" />}
              <p className="px-1 py-0.5 text-[10px] text-slate-600 truncate">{String.fromCharCode(65 + i)}. {a.content || ""}</p>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {(q?.answers || []).map((a, i) => (
            <li key={i} className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 ${
              a.correct
                ? "bg-emerald-50 text-emerald-900 font-bold border border-emerald-300 shadow-2xs"
                : "bg-slate-50 text-slate-600 border border-transparent"
            }`}>
              {a.correct && <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />} {String.fromCharCode(65 + i)}. {a.content || "—"}
            </li>
          ))}
        </ul>
      )}
      {q?.explanation && (
        <p className="px-2 py-1.5 rounded-md bg-amber-50 text-xs text-amber-900">
          <b>Giải thích:</b> {q.explanation}
        </p>
      )}
    </div>
  );
}

/**
 * "Câu chuyện (mở sau check-in)" — thẻ 2 cột theo bố cục chữ Z cho Đối tác,
 * hoặc nội dung gọn trong phân khu "Câu chuyện văn hóa" cho Kiểm duyệt viên.
 */
function StoryCard({ stop: s, panel = true }) {
  const words = (s.culturalContent || "").trim().split(/\s+/).filter(Boolean).length;
  return (
    <div className={`overflow-hidden rounded-xl ${panel ? "border border-emerald-200/70 sm:grid sm:grid-cols-[168px_minmax(0,1fr)]" : ""}`}>
      {panel && <div className="flex items-center gap-3 bg-emerald-50/60 border-b sm:border-b-0 sm:border-r border-emerald-100 px-4 py-3 text-slate-800 sm:flex-col sm:items-start sm:justify-between sm:py-4">
        <div className="flex items-center gap-2.5 sm:flex-col sm:items-start sm:gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700"><BookOpen size={18} /></span>
          <div>
            <p className="text-sm font-bold leading-tight text-slate-900">Câu chuyện</p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500"><Lock size={11} />Mở sau khi khách check-in</p>
          </div>
        </div>
        <p className="ml-auto shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums text-emerald-700/80 sm:ml-0">{words.toLocaleString("vi-VN")} chữ</p>
      </div>}
      <div className={`min-w-0 bg-white ${panel ? "p-4" : ""}`}>
        <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">{s.culturalContent || <i className="text-slate-400">Chưa nhập câu chuyện văn hóa</i>}</p>

        {s.funFact && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3 py-2.5">
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
              <Lightbulb size={13} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">Điểm nhấn / Bạn có biết?</p>
              <p className="mt-0.5 text-xs leading-relaxed text-amber-950 whitespace-pre-line">{s.funFact}</p>
            </div>
          </div>
        )}

        {s.timeline?.length > 0 && (
          <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Dòng thời gian lịch sử ({s.timeline.length})
            </p>
            <ol className="relative pl-4 space-y-2 before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-teal-200">
              {s.timeline.map((item, idx) => (
                <li key={idx} className="relative text-xs">
                  <span className="absolute -left-[15px] top-1.5 h-2 w-2 rounded-full bg-teal-600 ring-2 ring-white" />
                  {item.period && (
                    <span className="inline-block rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 mr-1.5">
                      {item.period}
                    </span>
                  )}
                  <span className="text-slate-700 leading-relaxed">{item.event || "—"}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {s.glossary?.length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Thuật ngữ văn hóa ({s.glossary.length})
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {s.glossary.map((g, idx) => (
                <div key={idx} className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-xs">
                  <dt className="font-bold text-slate-900">{g.term || "—"}</dt>
                  <dd className="mt-0.5 text-slate-600 leading-relaxed">{g.meaning || "—"}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {s.culturalImages?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {s.culturalImages.map((u) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={u} src={optimizeImageUrl(u, 240)} alt="" loading="lazy" decoding="async" className="h-14 w-20 rounded-lg object-cover border border-slate-200" />
            ))}
          </div>
        )}
        {s.artifacts?.length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Hiện vật ({s.artifacts.length})</p>
            {s.artifacts.map((a) => (
              <div key={a.id} className="flex items-center gap-2 text-xs text-slate-700">
                {a.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={optimizeImageUrl(a.imageUrl, 120)} alt="" loading="lazy" decoding="async" className="h-10 w-10 rounded object-cover border border-slate-200" />
                )}
                <span><b>{a.name}</b> — {a.shortDescription}</span>
                {a.videoUrl && (
                  <a href={a.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-bold text-emerald-700"><Film size={11} />Video</a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Nội dung tour chỉ đọc.
 * - onEdit(step): hiện nút "Sửa" mỗi mục (bước 5 của đối tác).
 * - Block({ anchor, label, children }): bọc từng khối (Moderator gắn cờ). anchor = { step, stopId, field }.
 * - collapsibleStops: điểm đến thu gọn, có nút "Xem chi tiết" (dùng cho Đối tác ở bước 5).
 * - moderationMode: bố cục phân tầng dành riêng cho Kiểm duyệt viên:
 *     • Chuyển Điểm đến theo Tab (①, ②, ③) + nút "Mở tất cả".
 *     • Phân cấp rõ Hồ sơ Điểm đến (cấp cha) → 3 nhóm con (Câu chuyện văn hóa · Câu đố · Trải nghiệm).
 *     • Ẩn hình Mã QR (chỉ dành cho Đối tác), thay bằng nhãn báo đã cấu hình Check-in QR.
 *     • Thu gọn bản đồ vệ tinh phụ của từng trạm/trải nghiệm thành nút mở nhanh.
 */
export default function TourContentView({
  tour,
  onEdit,
  Block = DefaultBlock,
  collapsibleStops = false,
  showSchedule = true,
  storyPanel = true,
  moderationMode = false,
  flaggedNotes = [],
  activeStopIdx: controlledStopIdx,
  onActiveStopIdxChange,
}) {
  const [openStops, setOpenStops] = useState({});
  const [internalStopIdx, setInternalStopIdx] = useState(0);
  const [showAllStops, setShowAllStops] = useState(false);
  const [openMaps, setOpenMaps] = useState({});

  const stops = tour.stops || [];
  const rawIdx = controlledStopIdx !== undefined ? controlledStopIdx : internalStopIdx;
  const currentStopIdx = stops.length > 0 ? Math.min(Math.max(rawIdx, 0), stops.length - 1) : 0;
  const selectStop = (idx) => {
    if (onActiveStopIdxChange) onActiveStopIdxChange(idx);
    else setInternalStopIdx(idx);
  };
  const toggleMap = (key) => setOpenMaps((m) => ({ ...m, [key]: !m[key] }));

  const rp = tour.rewardPoints || {};
  const guestTypes = useGuestTypes();
  const slotTypes = (tour.prices || []).filter((p) => p.countsTowardSlot).map((p) => p.label);
  const useStopTabs = moderationMode && stops.length > 1 && !showAllStops;

  const stopFlagCount = (stopId) =>
    flaggedNotes.filter((n) => n.step === "STOPS" && String(n.stopId) === String(stopId)).length;

  return (
    <div className="space-y-4">
      <Section id="sec-BASIC_INFO" index={1} title="Thông tin Tour" step="BASIC_INFO" onEdit={onEdit} accent={moderationMode}>
        <Block anchor={{ step: "BASIC_INFO", field: "title" }} label="Tên, hình thức, khu vực, chủ đề">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-lg font-extrabold text-slate-900">{tour.title}</h4>
            {tour.visibility === "SPECIFIC_USER" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-bold text-teal-800">
                <Lock size={12} className="text-teal-600" /> Tour riêng cho khách: {tour.specificUserEmail || "Chỉ định"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                <Globe size={11} /> Công khai
              </span>
            )}
          </div>
          {/* Thanh tóm tắt nhanh: Mod liếc 2 giây nắm ngay thông số cốt lõi */}
          <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Clock size={11} className="text-indigo-500" /> Thời lượng
              </dt>
              <dd className="mt-0.5 text-xs font-extrabold text-slate-900 truncate">{durationText(tour)}</dd>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <MapPin size={11} className="text-emerald-600" /> Khu vực
              </dt>
              <dd className="mt-0.5 text-xs font-extrabold text-slate-900 truncate">{tour.region?.name || "—"}</dd>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Compass size={11} className="text-amber-600" /> Chủ đề
              </dt>
              <dd className="mt-0.5 text-xs font-extrabold text-slate-900 truncate">{tour.theme?.name || "—"}</dd>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Users size={11} className="text-teal-600" /> Số suất/ngày
              </dt>
              <dd className="mt-0.5 text-xs font-extrabold text-slate-900 truncate">
                {tour.maxGuestsPerSlot ?? "—"}
              </dd>
            </div>
            {tour.tourFormat === "MULTI_DAY" && tour.durationDays >= 2 && tour.accommodationIncluded && tour.accommodation && (
              <div className="col-span-2 sm:col-span-4 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                  <BedDouble size={12} className="text-emerald-600" /> Lưu trú
                </dt>
                <dd className="mt-0.5 text-xs font-extrabold text-slate-900">{tour.accommodation}</dd>
              </div>
            )}
          </dl>
        </Block>
        <Block anchor={{ step: "BASIC_INFO", field: "description" }} label="Mô tả và điểm nổi bật">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Mô tả & Điểm nổi bật</p>
          <p className="text-sm text-slate-700 whitespace-pre-line">{tour.description || <i className="text-slate-400">Chưa có mô tả</i>}</p>
          {tour.highlights?.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 marker:text-slate-300">
              {tour.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          )}
        </Block>
        <Block anchor={{ step: "BASIC_INFO", field: "notices" }} label="Những thông tin cần lưu ý">
          {/* Hiện đủ 4 mục (mục trống ghi "Chưa nhập") để người duyệt thấy mục nào còn thiếu */}
          <NoticeAccordion tour={tour} showEmpty />
        </Block>
        <Block anchor={{ step: "BASIC_INFO", field: "images" }} label="Hình ảnh">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1.5">Thư viện ảnh ({1 + (tour.images || []).filter((url) => url !== tour.coverImageUrl).length} ảnh)</p>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-100 border-2 border-amber-400">
              {tour.coverImageUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={optimizeImageUrl(tour.coverImageUrl, 480)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                : <span className="absolute inset-0 grid place-items-center text-[10px] font-bold text-slate-400">Chưa có ảnh bìa</span>}
              <span className="absolute top-1 left-1 px-1 rounded bg-amber-400 text-[10px] font-bold">Bìa</span>
            </div>
            {(tour.images || []).filter((url) => url !== tour.coverImageUrl).map((url, i) => (
              <div key={url} className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-100 border-2 border-transparent">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={optimizeImageUrl(url, 480)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                <span className="absolute top-1 left-1 px-1 rounded bg-slate-900/70 text-[10px] font-bold text-white">{i + 1}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            1 ảnh bìa · {(tour.images || []).filter((url) => url !== tour.coverImageUrl).length} ảnh tour (yêu cầu {LIMITS.IMAGES_MIN}–{LIMITS.IMAGES_MAX} ảnh)
          </p>
        </Block>
      </Section>

      <Section id="sec-PRICING" index={2} title="Giá vé & Chính sách hủy" step="PRICING" onEdit={onEdit} accent={moderationMode}>
        <Block anchor={{ step: "PRICING", field: "prices" }} label="Bảng giá và số chỗ">
          <div className="flex flex-wrap gap-2 text-xs mb-2">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-bold inline-flex items-center gap-1"><Users size={12} />{tour.maxGuestsPerSlot ?? "—"} suất / ngày khởi hành</span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">Tính suất: {slotTypes.join(", ") || "—"}</span>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {guestTypes.map((g) => {
                const p = (tour.prices || []).find((x) => x.guestType === g.key);
                return (
                  <tr key={g.key} className="border-t border-slate-100">
                    <td className="py-1.5 font-semibold text-slate-800">{g.label}</td>
                    <td className="py-1.5 text-xs text-slate-500">{g.age}</td>
                    <td className="py-1.5 text-right font-bold text-slate-900">{p?.price != null && Number(p.price) === 0 ? "Miễn phí" : money(p?.price)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Block>
        <Block anchor={{ step: "PRICING", field: "cancellationPolicy" }} label="Chính sách hủy">
          <p className="text-xs font-bold text-slate-500 mb-1">Chính sách hủy</p>
          <p className="text-sm text-slate-700 whitespace-pre-line">{tour.cancellationPolicy || <i className="text-slate-400">Chưa nhập</i>}</p>
        </Block>
      </Section>

      <Section
        id="sec-STOPS"
        index={3}
        title={`Điểm đến & Nội dung trải nghiệm (${stops.length})`}
        subtitle={`Điểm thưởng ${rp.snapshot ? "đã chốt" : "cấu hình hiện tại"}: +${rp.quizPerQuestion ?? "—"}đ/câu đố · +${rp.perExperience ?? "—"}đ/trải nghiệm · tối đa ${rp.maxTotalPoints ?? 0}đ`}
        step="STOPS"
        onEdit={onEdit}
        accent={moderationMode}
        rightSlot={
          moderationMode && stops.length > 1 ? (
            <button
              type="button"
              onClick={() => setShowAllStops((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-teal-300 hover:text-teal-800 transition-colors cursor-pointer"
            >
              <Layers size={13} className="text-slate-400" />
              {showAllStops ? "Xem theo từng trạm" : `Mở tất cả (${stops.length})`}
            </button>
          ) : null
        }
      >
        <div>
          <p className="text-xs font-bold text-slate-500 mb-1.5 inline-flex items-center gap-1"><MapPin size={12} />Bản đồ hành trình tổng quan</p>
          <StopsOverviewMap stops={stops} />
        </div>

        {/* Thanh Tab chọn Điểm đến khi ở chế độ Kiểm duyệt */}
        {moderationMode && stops.length > 1 && !showAllStops && (
          <div className="pt-1">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Chọn điểm đến để kiểm duyệt ({currentStopIdx + 1}/{stops.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Danh sách điểm đến">
              {stops.map((st, idx) => {
                const active = idx === currentStopIdx;
                const flags = stopFlagCount(st.id);
                return (
                  <button
                    key={st.id ?? idx}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => selectStop(idx)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-all cursor-pointer ${
                      active
                        ? "border-teal-700 bg-teal-700 text-white shadow-xs"
                        : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-teal-300 hover:bg-white"
                    }`}
                  >
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${
                      active ? "bg-white text-teal-800" : "bg-teal-700 text-white"
                    }`}>
                      {idx + 1}
                    </span>
                    <span className="font-bold max-w-[200px] truncate">{st.name || "Chưa đặt tên"}</span>
                    <span className={`text-[10px] font-medium ${active ? "text-teal-100" : "text-slate-400"}`}>
                      {(st.quiz || []).length} câu · {(st.experiences || []).length} TN
                    </span>
                    {flags > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        <Flag size={9} />{flags}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {stops.map((s, i) => {
          if (useStopTabs && i !== currentStopIdx) return null;
          const open = !collapsibleStops || openStops[s.id];
          const loc = stopLocation(s);
          const stopWords = (s.culturalContent || "").trim().split(/\s+/).filter(Boolean).length;
          const stopMapKey = `stop-${s.id}`;
          const showStopMap = !moderationMode || Boolean(openMaps[stopMapKey]);

          return (
            <div key={s.id} id={`stop-${s.id}`} className="rounded-2xl border border-slate-200/90 bg-slate-50/40 overflow-hidden shadow-2xs">
              {/* ── CẤP CHA: Thanh định danh Điểm đến ── */}
              <div className={`px-4 py-3 bg-gradient-to-r from-emerald-50/85 via-teal-50/45 to-white border-l-4 border-l-teal-600 flex flex-wrap items-center justify-between gap-2 ${open ? "border-b border-slate-200/80" : ""}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-teal-600 text-xs font-extrabold text-white shadow-2xs">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-teal-700">
                      Điểm đến #{i + 1}
                    </span>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                      {s.name || "Chưa đặt tên"}
                    </h4>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                    {s.quiz?.length || 0} câu đố · {s.experiences?.length || 0} trải nghiệm · +{s.maxPoints ?? 0}đ
                  </span>
                  {collapsibleStops && (
                    <button type="button" onClick={() => setOpenStops((o) => ({ ...o, [s.id]: !o[s.id] }))}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-teal-300 hover:bg-teal-50/50 text-[11px] font-bold text-slate-700 hover:text-teal-800 inline-flex items-center gap-1 transition-colors cursor-pointer">
                      {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />} {open ? "Thu gọn" : "Xem chi tiết"}
                    </button>
                  )}
                </div>
              </div>

              {open && (
                <div className="divide-y divide-slate-200/80">
                  {/* ── Hồ sơ gốc & Tọa độ Điểm đến (Thuộc Cấp Cha) ── */}
                  <div className="p-3.5 sm:p-4 bg-white">
                    <Block anchor={{ step: "STOPS", stopId: s.id, field: "info" }} label={`Điểm ${i + 1} – Thông tin & Vị trí`}>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                        Thông tin chung & Định vị trạm
                      </p>
                      <div className="flex flex-col sm:flex-row gap-3.5">
                        {s.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={optimizeImageUrl(s.imageUrl, 320)} alt="" loading="lazy" decoding="async" className="w-full sm:w-32 h-24 rounded-xl object-cover shrink-0 border border-slate-200" />
                        )}
                        <div className="space-y-2 min-w-0 flex-1">
                          <p className="text-sm text-slate-800 leading-relaxed">{s.shortDescription || <i className="text-slate-400">Chưa có mô tả ngắn</i>}</p>
                          {s.guestNote && (
                            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200/70 px-2.5 py-1.5 rounded-lg">
                              <b>Lưu ý cho khách:</b> {s.guestNote}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
                              <MapPin size={12} className="shrink-0 text-emerald-600" />
                              {loc ? (
                                <>
                                  <span>
                                    {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                                    {s.checkInRadiusMeters ? ` · bán kính ${s.checkInRadiusMeters}m` : ""}
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  <a href={googleMapsUrl(loc.lat, loc.lng)} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 hover:underline">
                                    Google Maps
                                  </a>
                                </>
                              ) : <i className="text-slate-400">Chưa chọn vị trí check-in</i>}
                            </span>

                            {/* Moderator chỉ xem trạng thái QR; Provider vẫn xem/tải ảnh QR bên dưới */}
                            {moderationMode && <ModeratorQrNotice hasQr={Boolean(s.qrToken)} scope="tại điểm đến" />}

                            {moderationMode && s.latitude != null && s.longitude != null && (
                              <button
                                type="button"
                                onClick={() => toggleMap(stopMapKey)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                              >
                                <MapIcon size={12} className="text-teal-600" />
                                {showStopMap ? "Ẩn bản đồ vùng check-in" : "Xem bản đồ vùng check-in"}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {showStopMap && s.latitude != null && s.longitude != null && (
                        <div className="mt-3">
                          <CheckpointMap latitude={s.latitude} longitude={s.longitude} radius={s.checkInRadiusMeters}
                            emptyLabel="Chưa chọn vị trí check-in" />
                        </div>
                      )}
                      {!moderationMode && s.qrToken && (
                        <div className="mt-2.5">
                          <ExperienceQr token={s.qrToken} label={`check-in ${s.name || "diem-den"}`} compact title="Mã QR check-in trạm" />
                        </div>
                      )}
                    </Block>
                  </div>

                  {/* ── CẤP CON: 3 Phân khu nội dung bên trong Điểm đến ── */}
                  <div className="p-3.5 sm:p-4 bg-slate-50/70">
                    <div className="sm:ml-2 sm:pl-4 sm:border-l-2 sm:border-teal-300/70 space-y-4">
                      {/* Phân khu 3.1: Câu chuyện văn hóa */}
                      <div className="rounded-xl border border-amber-200/80 bg-white overflow-hidden">
                        <div className="px-3.5 py-2.5 bg-amber-50/70 border-b border-amber-100 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                            <BookOpen size={14} className="text-amber-700" />
                            1. Câu chuyện văn hóa
                            <span className="font-normal text-[11px] text-amber-800/80">(mở khóa sau check-in)</span>
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                            <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5 tabular-nums">{stopWords.toLocaleString("vi-VN")} chữ</span>
                            {s.funFact && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">Điểm nhấn</span>}
                            {(s.timeline?.length > 0) && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">{s.timeline.length} mốc LS</span>}
                            {(s.glossary?.length > 0) && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">{s.glossary.length} thuật ngữ</span>}
                            {(s.culturalImages?.length > 0) && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">{s.culturalImages.length} ảnh</span>}
                            {(s.artifacts?.length > 0) && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">{s.artifacts.length} hiện vật</span>}
                            {s.videoUrl && <span className="rounded-md bg-white/90 border border-amber-200/70 px-2 py-0.5">Có video</span>}
                          </div>
                        </div>
                        <div className="p-3">
                          <Block anchor={{ step: "STOPS", stopId: s.id, field: "culturalContent" }} label={`Điểm ${i + 1} – Câu chuyện văn hóa`}>
                            {s.videoUrl && (
                              <div className="mb-3">
                                <p className="text-xs font-bold text-slate-500 mb-1 inline-flex items-center gap-1">
                                  <Film size={13} className="shrink-0" />Video câu chuyện văn hóa
                                </p>
                                <VideoPreview url={s.videoUrl} source={s.videoSource} />
                              </div>
                            )}
                            <StoryCard stop={s} panel={storyPanel && !moderationMode} />
                          </Block>
                        </div>
                      </div>

                      {/* Phân khu 3.2: Câu đố văn hóa */}
                      <div className="rounded-xl border border-sky-200/80 bg-white overflow-hidden">
                        <div className="px-3.5 py-2.5 bg-sky-50/70 border-b border-sky-100 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-950">
                            <HelpCircle size={14} className="text-sky-700" />
                            2. Câu đố văn hóa tại điểm đến
                          </span>
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            {(s.quiz || []).length > 2 && (
                              <span className="rounded-md bg-sky-100/80 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                                Rút ngẫu nhiên 2 câu / khách
                              </span>
                            )}
                            <span className="rounded-md bg-white/90 border border-sky-200/80 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                              {(s.quiz || []).length} câu đố
                            </span>
                          </span>
                        </div>
                        <div className="p-3 space-y-2.5">
                          {(s.quiz || []).length === 0 ? (
                            <p className="text-xs italic text-slate-400">Điểm đến này chưa có câu đố văn hóa.</p>
                          ) : (
                            (s.quiz || []).map((q, qi) => (
                              <Block key={q.id || qi} anchor={{ step: "STOPS", stopId: s.id, field: `quiz[${qi}]` }} label={`Điểm ${i + 1} – Câu đố ${qi + 1}`}>
                                <QuestionView q={q} label={`Câu đố ${qi + 1}`} points={q.points} />
                              </Block>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Phân khu 3.3: Trải nghiệm thực tế */}
                      <div className="rounded-xl border border-emerald-200/80 bg-white overflow-hidden">
                        <div className="px-3.5 py-2.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-950">
                            <Compass size={14} className="text-emerald-700" />
                            3. Hoạt động trải nghiệm thực tế
                          </span>
                          <span className="rounded-md bg-white/90 border border-emerald-200/80 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            {(s.experiences || []).length} hoạt động
                          </span>
                        </div>
                        <div className="p-3 space-y-3">
                          {(s.experiences || []).length === 0 ? (
                            <p className="text-xs italic text-slate-400">Điểm đến này không có hoạt động trải nghiệm thực tế.</p>
                          ) : (
                            (s.experiences || []).map((e, ei) => {
                              const expMapKey = `exp-${s.id}-${e.id || ei}`;
                              const showExpMap = !moderationMode || Boolean(openMaps[expMapKey]);
                              return (
                                <Block key={e.id || ei} anchor={{ step: "STOPS", stopId: s.id, field: `experiences[${ei}]` }} label={`Điểm ${i + 1} – Trải nghiệm ${ei + 1}`}>
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <p className="text-sm font-bold text-slate-900">Trải nghiệm {ei + 1}: {e.activityName || "—"}</p>
                                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0">+{e.points ?? 0} điểm</span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">
                                        <MapPin size={11} className="text-emerald-600" />
                                        {e.checkpointLatitude ?? "—"}, {e.checkpointLongitude ?? "—"} · bán kính {e.radiusMeters}m
                                      </span>
                                      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">
                                        <Timer size={11} className="text-slate-500" />
                                        {e.durationSeconds ? `${Math.floor(e.durationSeconds / 60)} phút ${e.durationSeconds % 60 ? `${e.durationSeconds % 60} giây` : ""}` : "—"}
                                      </span>

                                      {moderationMode && <ModeratorQrNotice hasQr={Boolean(e.qrToken)} scope="trải nghiệm" />}

                                      {moderationMode && e.checkpointLatitude != null && e.checkpointLongitude != null && (
                                        <button
                                          type="button"
                                          onClick={() => toggleMap(expMapKey)}
                                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700 cursor-pointer"
                                        >
                                          <MapIcon size={11} className="text-teal-600" />
                                          {showExpMap ? "Ẩn bản đồ vị trí" : "Xem bản đồ vị trí"}
                                        </button>
                                      )}
                                    </div>

                                    <CheckpointDistanceNotice stop={s} experience={e} />

                                    {showExpMap && e.checkpointLatitude != null && e.checkpointLongitude != null && (
                                      <div>
                                        <CheckpointMap latitude={e.checkpointLatitude} longitude={e.checkpointLongitude} radius={e.radiusMeters}
                                          reference={{ latitude: s.latitude, longitude: s.longitude, radius: s.checkInRadiusMeters }} />
                                      </div>
                                    )}

                                    {!moderationMode && e.qrToken && (
                                      <div><ExperienceQr token={e.qrToken} label={e.activityName} compact /></div>
                                    )}

                                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 space-y-2.5">
                                      {(() => {
                                        const pool = Array.isArray(e.questions) && e.questions.length > 0
                                          ? e.questions
                                          : e.question ? [e.question] : [];
                                        return (
                                          <>
                                            {pool.length > 1 && (
                                              <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/70">
                                                <span className="text-[11px] font-bold text-emerald-800">
                                                  Ngân hàng câu hỏi sau trải nghiệm ({pool.length} câu)
                                                </span>
                                                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                                  Rút ngẫu nhiên 1 câu / khách
                                                </span>
                                              </div>
                                            )}
                                            {pool.map((pq, pqi) => (
                                              <QuestionView
                                                key={pq.id || pqi}
                                                q={pq}
                                                label={pool.length > 1 ? `Câu hỏi dự phòng ${pqi + 1}` : "Câu hỏi nghiệm thu sau trải nghiệm"}
                                              />
                                            ))}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </div>
                                </Block>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Thanh chuyển nhanh Điểm đến Trước / Tiếp theo (chế độ Tab Kiểm duyệt) */}
                  {useStopTabs && (
                    <div className="px-4 py-2.5 bg-white flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        disabled={currentStopIdx === 0}
                        onClick={() => selectStop(currentStopIdx - 1)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ChevronLeft size={14} /> Điểm đến trước
                      </button>
                      <span className="text-slate-400 font-semibold tabular-nums">
                        Trạm {currentStopIdx + 1} / {stops.length}
                      </span>
                      <button
                        type="button"
                        disabled={currentStopIdx >= stops.length - 1}
                        onClick={() => selectStop(currentStopIdx + 1)}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100/70 px-3 py-1.5 font-bold text-teal-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Điểm đến tiếp theo <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </Section>

      <Section id="sec-ITINERARY" index={4} title="Lịch trình theo ngày" step="ITINERARY" onEdit={onEdit} accent={moderationMode}>
        <Block anchor={{ step: "ITINERARY", field: "itinerary" }} label="Lịch trình">
          <ItineraryView tour={tour} title={null} showEmpty />
        </Block>
      </Section>

      {showSchedule && (
        <Section id="sec-SCHEDULE" index={5} title="Lịch khởi hành & Điểm đón" step="SCHEDULE" onEdit={onEdit} accent={moderationMode}>
          <Block anchor={{ step: "SCHEDULE", field: "departureInfo" }} label="Thông tin khởi hành">
            <dl className="grid gap-2 text-sm sm:grid-cols-[150px_minmax(0,1fr)]">
              {[["Giờ khởi hành", tour.departureTime], ["Địa điểm tập trung", tour.meetingPoint], ["Giờ đón và điểm đón", tour.pickupInfo], ["Phương tiện di chuyển", tour.transportation]].map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="text-xs font-bold text-slate-500">{k}</dt>
                  <dd className="text-slate-800 whitespace-pre-line">{v || <i className="text-slate-400">Chưa nhập</i>}</dd>
                </React.Fragment>
              ))}
            </dl>
          </Block>
          <Block anchor={{ step: "SCHEDULE", field: "departureDates" }} label="Ngày khởi hành">
            <DepartureDatesByMonth dates={tour.departureDates} />
          </Block>
        </Section>
      )}
    </div>
  );
}
