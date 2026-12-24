"use client";

import React, { useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Bold, ChevronLeft, ChevronRight, Clock, FileText, ListPlus, Plus, Trash2,
} from "lucide-react";
import { Field, TextInput, TextArea } from "../FormKit";
import { LIMITS } from "../../constants";
import { RevisionNoteBanner, isFieldNotesEdited, notesForField } from "../RevisionHighlight";
import {
  parseItineraryEntries,
  parseItineraryLines,
  serializeItineraryEntries,
} from "../../itineraryFormat";

/* ── Lịch trình (dạng chữ, không gắn điểm đến) ─────────────────────────── */
const emptyDay = () => ({ title: "", mainActivity: "", content: "" });
const emptyEntry = () => ({ time: "", text: "" });

/** Số ngày cần soạn: tour trong ngày = 1; nhiều ngày = "Số ngày" ở bước 1 (tối đa 60). */
const itineraryCount = (tour) =>
  (tour.tourFormat === "MULTI_DAY" ? Math.min(Math.max(Number(tour.durationDays) || 0, 0), 60) : 1);

/** Đủ số ngày (giữ phần dư trong state để tăng lại số ngày không mất nội dung trong phiên soạn). */
const fitDays = (list, count) =>
  Array.from({ length: Math.max(count, list.length) }, (_, i) => list[i] || emptyDay());

const fromTour = (tour) =>
  (tour.itinerary || []).map((d) => ({
    title: d.title || "",
    mainActivity: d.mainActivity || "",
    content: d.content || "",
  }));

const toBody = (days, count) => ({
  itinerary: fitDays(days, count).slice(0, count).map((d) => ({
    title: d.title.trim() || null,
    mainActivity: d.mainActivity.trim() || null,
    content: d.content.trim() || null,
  })),
});

const dayHasContent = (d) => Boolean(d?.title?.trim() || d?.mainActivity?.trim() || d?.content?.trim());

const initialEntriesFor = (content) => {
  const parsed = parseItineraryEntries(content);
  return parsed.length > 0 ? parsed : [emptyEntry()];
};

/** Render chữ có **in đậm** giống trang du khách. */
function BoldText({ text }) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") && p.length > 4
    ? <strong key={i} className="font-bold text-slate-900">{p.slice(2, -2)}</strong>
    : <React.Fragment key={i}>{p}</React.Fragment>));
}

function DayPreviewCard({ day, dayIndex, isDayTrip }) {
  const lines = parseItineraryLines(day.content);
  if (!day.title?.trim() && !day.mainActivity?.trim() && !lines.length) {
    return (
      <p className="text-xs text-slate-400 italic">
        Nhập thông tin bên trái để xem lịch trình hiển thị dạng mốc thời gian.
      </p>
    );
  }
  return (
    <div className="rounded-xl bg-white border border-slate-200/80 p-3.5 space-y-2">
      {!isDayTrip && (
        <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[11px] font-bold">
          Ngày {dayIndex + 1}
        </span>
      )}
      {day.title?.trim() && <p className="text-sm font-bold text-slate-900">{day.title.trim()}</p>}
      {day.mainActivity?.trim() && (
        <p className="rounded-lg bg-amber-50/80 border border-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-900">
          {day.mainActivity.trim()}
        </p>
      )}
      {lines.length > 0 && (
        <ul className="relative pl-4 space-y-2 before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-emerald-200">
          {lines.map((line, j) => (
            <li key={j} className="relative text-xs leading-relaxed text-slate-700">
              <span className="absolute -left-[15px] top-1.5 h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-white" />
              <BoldText text={line} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TimelinePreview({ days, activeIdx, isDayTrip }) {
  const [scope, setScope] = useState("current"); // "current" | "all"
  const showAll = !isDayTrip && days.length > 1 && scope === "all";
  const anyContent = days.some(dayHasContent);

  return (
    <aside className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 h-fit xl:sticky xl:top-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Clock size={14} className="text-emerald-700" /> Xem trước trên trang du khách
        </p>
        {!isDayTrip && days.length > 1 && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setScope("current")}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                scope === "current" ? "bg-emerald-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Ngày {activeIdx + 1}
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                scope === "all" ? "bg-emerald-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Tất cả
            </button>
          </div>
        )}
      </div>

      {showAll ? (
        !anyContent ? (
          <p className="text-xs text-slate-400 italic">Nhập nội dung bên trái để xem lịch trình hiển thị dạng mốc thời gian.</p>
        ) : (
          <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-0.5 [scrollbar-width:thin]">
            {days.map((d, i) => (dayHasContent(d) ? <DayPreviewCard key={i} day={d} dayIndex={i} isDayTrip={isDayTrip} /> : null))}
          </div>
        )
      ) : (
        <DayPreviewCard day={days[activeIdx] || emptyDay()} dayIndex={activeIdx} isDayTrip={isDayTrip} />
      )}
    </aside>
  );
}

/**
 * Trình soạn nội dung theo từng mốc thời gian (Giờ + Mô tả) để không bao giờ
 * bị lỗi tách chấm tròn khi lỡ xuống dòng; vẫn hỗ trợ bôi đen → bấm nút B in đậm.
 */
function MilestonesEditor({ entries, onChange, readOnly, limit, contentLength }) {
  const textRefs = useRef([]);

  const updateEntry = (idx, patch) => {
    const next = entries.map((e, i) => (i === idx ? { ...e, ...patch } : e));
    onChange(next);
  };

  const addEntry = () => onChange([...entries, emptyEntry()]);

  const removeEntry = (idx) => {
    if (entries.length <= 1) {
      onChange([emptyEntry()]);
      return;
    }
    onChange(entries.filter((_, i) => i !== idx));
  };

  const moveEntry = (idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= entries.length) return;
    const next = [...entries];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };

  const wrapSelectionBold = (idx) => {
    const el = textRefs.current[idx];
    const current = entries[idx]?.text || "";
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) {
      const inserted = `${current.slice(0, start)}**chữ in đậm**${current.slice(end)}`;
      updateEntry(idx, { text: inserted });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + 2, start + 12);
      });
      return;
    }
    const selected = current.slice(start, end);
    const wrapped = selected.startsWith("**") && selected.endsWith("**") && selected.length > 4
      ? selected.slice(2, -2)
      : `**${selected}**`;
    const nextText = `${current.slice(0, start)}${wrapped}${current.slice(end)}`;
    updateEntry(idx, { text: nextText });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + wrapped.length);
    });
  };

  const overLimit = limit && contentLength > limit;

  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        {entries.map((entry, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 space-y-2 transition-colors focus-within:border-emerald-300 focus-within:bg-white"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={entry.time}
                maxLength={24}
                disabled={readOnly}
                placeholder="07:30 / Sáng"
                aria-label={`Mốc giờ ${idx + 1}`}
                onChange={(e) => updateEntry(idx, { time: e.target.value.replace(/\r?\n+/g, " ") })}
                className="w-[116px] shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
              <span className="text-[11px] text-slate-400 hidden sm:inline">Mốc {idx + 1}</span>
              {!readOnly && (
                <div className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => wrapSelectionBold(idx)}
                    title="Bôi đen chữ bên dưới rồi bấm để in đậm"
                    aria-label="In đậm chữ đang chọn"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                  >
                    <Bold size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveEntry(idx, -1)}
                    disabled={idx === 0}
                    title="Đưa lên trên"
                    aria-label="Đưa mốc lên trên"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveEntry(idx, 1)}
                    disabled={idx === entries.length - 1}
                    title="Đưa xuống dưới"
                    aria-label="Đưa mốc xuống dưới"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeEntry(idx)}
                    title="Xóa mốc này"
                    aria-label="Xóa mốc"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:text-rose-600"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </div>

            <textarea
              ref={(el) => { textRefs.current[idx] = el; }}
              rows={2}
              value={entry.text}
              disabled={readOnly}
              placeholder="Mô tả hoạt động tại mốc này (bôi đen chữ rồi bấm nút B để in đậm)..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                }
              }}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\r?\n+/g, " ");
                updateEntry(idx, { text: cleaned });
              }}
              className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
            />
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        {!readOnly ? (
          <button
            type="button"
            onClick={addEntry}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-50"
          >
            <Plus size={14} /> Thêm mốc lịch trình
          </button>
        ) : <span />}
        {limit && (
          <span className={`text-[11px] tabular-nums ${overLimit ? "font-bold text-rose-600" : "text-slate-400"}`}>
            {contentLength.toLocaleString("vi-VN")}/{limit.toLocaleString("vi-VN")}
          </span>
        )}
      </div>
    </div>
  );
}

/** Bước 4 — Lịch trình theo ngày (không bắt buộc). Số ngày lấy theo hình thức / số ngày ở bước 1. */
export default function ItineraryStep({ tour, readOnly, revisionNotes = [], editedNotesMap = {}, onSave }) {
  const itineraryNotes = notesForField(revisionNotes, "itinerary");
  const itineraryEdited = isFieldNotesEdited(itineraryNotes, editedNotesMap);
  const [itinerary, setItinerary] = useState(() => fromTour(tour));
  const [selectedDay, setSelectedDay] = useState(0);
  const [editorMode, setEditorMode] = useState("milestones"); // "milestones" | "raw"
  const [entriesByDay, setEntriesByDay] = useState(() => {
    const initial = fromTour(tour);
    return { 0: initialEntriesFor(initial[0]?.content) };
  });

  const isDayTrip = tour.tourFormat !== "MULTI_DAY";
  const dayCount = itineraryCount(tour);
  const days = fitDays(itinerary, dayCount).slice(0, dayCount);
  const activeIdx = Math.min(selectedDay, Math.max(0, dayCount - 1));
  const activeDay = days[activeIdx] || emptyDay();
  const filledCount = days.filter(dayHasContent).length;

  const activeEntries = entriesByDay[activeIdx] ?? initialEntriesFor(activeDay.content);

  const setDay = (i, patch) => {
    const next = fitDays(itinerary, dayCount).map((d, j) => (j === i ? { ...d, ...patch } : d));
    setItinerary(next);
    if (!readOnly) onSave(toBody(next, dayCount));
  };

  const handleEntriesChange = (nextEntries) => {
    setEntriesByDay((prev) => ({ ...prev, [activeIdx]: nextEntries }));
    const serialized = serializeItineraryEntries(nextEntries);
    setDay(activeIdx, { content: serialized });
  };

  const handleRawContentChange = (value) => {
    setDay(activeIdx, { content: value });
    setEntriesByDay((prev) => {
      const next = { ...prev };
      delete next[activeIdx];
      return next;
    });
  };

  const switchDay = (nextIdx) => {
    setSelectedDay(nextIdx);
    setEntriesByDay((prev) => (
      prev[nextIdx] ? prev : { ...prev, [nextIdx]: initialEntriesFor(days[nextIdx]?.content) }
    ));
  };

  const switchMode = (mode) => {
    if (mode === "milestones") {
      setEntriesByDay((prev) => ({ ...prev, [activeIdx]: initialEntriesFor(activeDay.content) }));
    }
    setEditorMode(mode);
  };

  return (
    <section
      data-review-field="itinerary"
      className={`space-y-3 rounded-2xl transition-colors ${
        itineraryNotes.length > 0
          ? itineraryEdited
            ? "border border-emerald-400 bg-emerald-50/50 p-4 ring-1 ring-emerald-200"
            : "border border-rose-400 bg-rose-50/50 p-4 ring-1 ring-rose-200"
          : ""
      }`}
    >
      <RevisionNoteBanner notes={itineraryNotes} edited={itineraryEdited} />
      <p className="text-[11px] text-slate-500">
        Không bắt buộc. {isDayTrip ? "Tour trong ngày: ghi chặng và các mốc hoạt động trong ngày." : "Chọn từng ngày ở thanh bên dưới để soạn lịch trình gọn gàng, không cần cuộn dài."}
      </p>

      {dayCount === 0 ? (
        <p className="px-3 py-2.5 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
          Nhập &ldquo;Số ngày&rdquo; ở bước 1 (Thông tin cơ bản) để soạn lịch trình từng ngày.
        </p>
      ) : (
        <>
          {/* Thanh chọn ngày khi tour có nhiều ngày */}
          {!isDayTrip && dayCount > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:thin]" role="tablist" aria-label="Chọn ngày lịch trình">
                {days.map((d, i) => {
                  const active = i === activeIdx;
                  const filled = dayHasContent(d);
                  return (
                    <button
                      key={i}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => switchDay(i)}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                        active
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-white text-slate-700 border border-slate-200 hover:border-emerald-300 hover:text-emerald-800"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          active
                            ? (filled ? "bg-emerald-200" : "bg-white/50")
                            : (filled ? "bg-emerald-500" : "bg-slate-300")
                        }`}
                        aria-hidden="true"
                      />
                      Ngày {i + 1}
                    </button>
                  );
                })}
              </div>
              <span className="shrink-0 px-2 text-[11px] font-semibold text-slate-500 tabular-nums">
                Đã soạn {filledCount}/{dayCount} ngày
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)] gap-4 items-start">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-bold">
                  {isDayTrip ? "Trong ngày" : `Ngày ${activeIdx + 1}`}
                </span>
                {!isDayTrip && dayCount > 1 && (
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {activeIdx + 1} / {dayCount}
                  </span>
                )}
              </div>

              <Field label="Chặng">
                <TextInput
                  value={activeDay.title}
                  limit={LIMITS.TEXT.DAY_TITLE}
                  disabled={readOnly}
                  placeholder="Vd: Dinh Độc Lập – Nhà thờ Đức Bà & Bưu điện Trung tâm"
                  onChange={(e) => setDay(activeIdx, { title: e.target.value })}
                />
              </Field>

              <Field label="Hoạt động chính" hint="Hiển thị nổi bật đầu tiên trong ngày.">
                <TextInput
                  value={activeDay.mainActivity}
                  limit={LIMITS.TEXT.DAY_ACTIVITY}
                  disabled={readOnly}
                  placeholder="Vd: Khám phá dấu ấn lịch sử và kiến trúc Đông Dương"
                  onChange={(e) => setDay(activeIdx, { mainActivity: e.target.value })}
                />
              </Field>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700">Nội dung</label>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => switchMode("milestones")}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 transition-colors ${
                        editorMode === "milestones" ? "bg-white text-emerald-800 shadow-xs" : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <ListPlus size={12} /> Theo mốc
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode("raw")}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 transition-colors ${
                        editorMode === "raw" ? "bg-white text-emerald-800 shadow-xs" : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <FileText size={12} /> Văn bản
                    </button>
                  </div>
                </div>

                {editorMode === "milestones" ? (
                  <MilestonesEditor
                    entries={activeEntries}
                    onChange={handleEntriesChange}
                    readOnly={readOnly}
                    limit={LIMITS.TEXT.DAY_CONTENT}
                    contentLength={activeDay.content.length}
                  />
                ) : (
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-400">
                      Mỗi dòng một mốc (vd. <code className="px-1 rounded bg-slate-100 text-slate-600">**07:30** Tập trung…</code>). Bọc chữ trong <code className="px-1 rounded bg-slate-100 text-slate-600">**…**</code> để in đậm.
                    </p>
                    <TextArea
                      rows={isDayTrip ? 8 : 6}
                      limit={LIMITS.TEXT.DAY_CONTENT}
                      value={activeDay.content}
                      disabled={readOnly}
                      onChange={(e) => handleRawContentChange(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {!isDayTrip && dayCount > 1 && (
                <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    disabled={activeIdx === 0}
                    onClick={() => switchDay(activeIdx - 1)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft size={14} /> Ngày trước
                  </button>
                  <button
                    type="button"
                    disabled={activeIdx === dayCount - 1}
                    onClick={() => switchDay(activeIdx + 1)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Ngày tiếp theo <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>

            <TimelinePreview days={days} activeIdx={activeIdx} isDayTrip={isDayTrip} />
          </div>
        </>
      )}
    </section>
  );
}
