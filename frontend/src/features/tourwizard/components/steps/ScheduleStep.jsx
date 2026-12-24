"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, CalendarCheck2, Lock, MapPin } from "lucide-react";
import { issueFor } from "../../hooks/useTourDraft";
import { parseItineraryEntries } from "../../itineraryFormat";
import { Field, TextInput, TextArea } from "../FormKit";
import { LIMITS } from "../../constants";
import { RevisionNoteBanner, isFieldNotesEdited, notesForField } from "../RevisionHighlight";

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Ngày hôm nay theo giờ Việt Nam (yyyy-mm-dd). */
function todayVN() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts; // en-CA cho dạng yyyy-mm-dd
}

function monthDays(y, m) {
  const count = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => i + 1);
}

/** Thứ trong tuần, 0 = Thứ 2 … 6 = Chủ nhật. */
const weekdayMon0 = (y, m, d) => (new Date(y, m, d).getDay() + 6) % 7;

const TIME_PRESETS = ["07:00", "07:30", "08:00", "08:30", "13:30"];
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Đọc giờ đầu tiên trong chuỗi (vd. "08:00", "8h30", "02:30 chiều", "08:00 – 09:30") thành số phút trong ngày. */
function parseClockMinutes(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const m = s.match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const lower = s.toLowerCase();
  if (h < 12 && (lower.includes("chiều") || lower.includes("tối") || lower.includes("pm"))) {
    h += 12;
  } else if (h === 12 && (lower.includes("sáng") || lower.includes("am"))) {
    h = 0;
  }
  return h * 60 + min;
}

function formatHHMM(minutes) {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export default function ScheduleStep({ tour, issues, showErrors = true, readOnly, isLive, revisionNotes = [], editedNotesMap = {}, onSave }) {
  const today = todayVN();
  const departureInfoNotes = notesForField(revisionNotes, "departureInfo");
  const departureDatesNotes = notesForField(revisionNotes, "departureDates");
  const departureInfoEdited = isFieldNotesEdited(departureInfoNotes, editedNotesMap);
  const departureDatesEdited = isFieldNotesEdited(departureDatesNotes, editedNotesMap);
  const [selected, setSelected] = useState(() => new Set(tour.departureDates || []));
  const [touched, setTouched] = useState({});
  const markTouched = (field) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  const shouldShow = (field) => showErrors || Boolean(touched[field]);
  // Thông tin khởi hành dùng chung cho mọi ngày.
  const [info, setInfo] = useState(() => ({
    departureTime: tour.departureTime || "",
    meetingPoint: tour.meetingPoint || "",
    pickupInfo: tour.pickupInfo || "",
    transportation: tour.transportation || "",
  }));
  const save = (dates, nextInfo) => {
    if (!readOnly) onSave({ departureDates: [...dates].sort(), ...nextInfo });
  };
  const updateInfo = (patch, field = null) => {
    const next = { ...info, ...patch };
    setInfo(next);
    if (field) markTouched(field);
    save(selected, next);
  };
  const [cursor, setCursor] = useState(() => {
    const first = (tour.departureDates || []).find((d) => d > today) || today;
    const [y, m] = first.split("-").map(Number);
    return { y, m: m - 1 };
  });

  /** Ngày đã có booking — không được bỏ (BR-06). */
  const bookedDates = useMemo(
    () => new Set((tour.slots || []).filter((s) => s.bookedCount > 0).map((s) => s.slotDate)),
    [tour.slots],
  );

  const commit = (next) => {
    bookedDates.forEach((d) => next.add(d));
    setSelected(next);
    save(next, info);
  };

  const days = monthDays(cursor.y, cursor.m);
  const openable = days.map((d) => iso(cursor.y, cursor.m, d)).filter((s) => s > today);
  const allOpen = openable.length > 0 && openable.every((s) => selected.has(s));

  const toggle = (s) => {
    if (readOnly || s <= today) return;
    if (bookedDates.has(s)) return;
    const next = new Set(selected);
    next.has(s) ? next.delete(s) : next.add(s);
    commit(next);
  };

  const applyMonth = (predicate) => {
    const next = new Set(selected);
    days.forEach((d) => {
      const s = iso(cursor.y, cursor.m, d);
      if (s <= today) return;
      if (predicate == null) next.delete(s);
      else if (predicate(weekdayMon0(cursor.y, cursor.m, d))) next.add(s);
      else next.delete(s);
    });
    commit(next);
  };

  const shiftMonth = (delta) => {
    const d = new Date(cursor.y, cursor.m + delta, 1);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  const futureSelected = [...selected].filter((s) => s > today).sort();
  const leading = weekdayMon0(cursor.y, cursor.m, 1);
  const error = shouldShow("departureDates") ? issueFor(issues, "SCHEDULE", "departureDates") : null;
  const infoErr = (f) => (shouldShow(f) ? issueFor(issues, "SCHEDULE", f) : null);
  const isStandardTime = !info.departureTime || HHMM_RE.test(info.departureTime.trim());

  /** Cảnh báo nếu giờ khởi hành muộn hơn mốc giờ đầu tiên trong Lịch trình ngày 1. */
  const firstItineraryTime = useMemo(() => {
    const entries = parseItineraryEntries(tour.itinerary?.[0]?.content);
    for (const entry of entries) {
      const mins = parseClockMinutes(entry.time);
      if (mins != null) return { mins, label: formatHHMM(mins) };
    }
    return null;
  }, [tour.itinerary]);

  const departureAfterFirstStop = useMemo(() => {
    if (!firstItineraryTime) return false;
    const depMins = parseClockMinutes(info.departureTime);
    return depMins != null && depMins > firstItineraryTime.mins;
  }, [info.departureTime, firstItineraryTime]);

  return (
    <div className="space-y-5">
      <section
        data-review-field="departureInfo"
        className={`rounded-2xl border p-4 space-y-4 transition-colors ${
          departureInfoNotes.length > 0
            ? departureInfoEdited
              ? "border-emerald-400 bg-emerald-50/50 ring-1 ring-emerald-200"
              : "border-rose-400 bg-rose-50/50 ring-1 ring-rose-200"
            : "border-slate-200"
        }`}
      >
        <RevisionNoteBanner notes={departureInfoNotes} edited={departureInfoEdited} />
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900"><MapPin size={15} className="text-emerald-600" />Thông tin khởi hành</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Áp dụng cho mọi ngày khởi hành bên dưới. Khách thấy ngay trên trang tour và trong vé.</p>
        </div>
        <Field label="Giờ khởi hành" required hint="Chọn giờ theo định dạng 24h (HH:mm) hoặc bấm nhanh các mốc phổ biến." error={infoErr("departureTime")}>
          <div className="space-y-2">
            {isStandardTime ? (
              <input
                type="time"
                value={info.departureTime}
                disabled={readOnly}
                onBlur={() => markTouched("departureTime")}
                onChange={(e) => updateInfo({ departureTime: e.target.value }, "departureTime")}
                className={`w-full sm:max-w-[180px] px-3 py-2 rounded-xl border text-sm font-semibold tabular-nums text-slate-800 bg-white focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 ${
                  infoErr("departureTime") ? "border-rose-300 focus:ring-rose-500/20" : "border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/20"
                }`}
              />
            ) : (
              <TextInput value={info.departureTime} limit={LIMITS.TEXT.DEPARTURE_TIME} disabled={readOnly} placeholder="08:00"
                wrapperClassName="sm:max-w-xs" error={infoErr("departureTime")}
                onBlur={() => markTouched("departureTime")}
                onChange={(e) => updateInfo({ departureTime: e.target.value }, "departureTime")} />
            )}
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-1.5">
                {TIME_PRESETS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updateInfo({ departureTime: t }, "departureTime")}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition active:scale-[0.96] cursor-pointer ${
                      info.departureTime === t
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            {departureAfterFirstStop && firstItineraryTime && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                <span className="flex items-start gap-2 leading-relaxed">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
                  <span>
                    Giờ khởi hành (<b>{info.departureTime.trim()}</b>) đang muộn hơn mốc giờ đầu tiên trong Lịch trình ngày 1 (<b>{firstItineraryTime.label}</b>). Vui lòng kiểm tra lại để tránh lệch giờ với du khách.
                  </span>
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => updateInfo({ departureTime: firstItineraryTime.label }, "departureTime")}
                    className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 cursor-pointer transition"
                  >
                    Đặt thành {firstItineraryTime.label}
                  </button>
                )}
              </div>
            )}
          </div>
        </Field>
        <Field label="Địa điểm tập trung" required error={infoErr("meetingPoint")}>
          <TextArea rows={2} value={info.meetingPoint} limit={LIMITS.TEXT.MEETING_POINT} disabled={readOnly}
            placeholder="Hội quán Phúc Kiến, 46 Trần Phú, phường Hội An, Đà Nẵng. Có mặt trước 15 phút."
            error={infoErr("meetingPoint")} onBlur={() => markTouched("meetingPoint")} onChange={(e) => updateInfo({ meetingPoint: e.target.value }, "meetingPoint")} />
        </Field>
        <Field label="Giờ đón và điểm đón" hint="Không bắt buộc. Để trống nếu tour không đón tận nơi.">
          <TextArea rows={3} value={info.pickupInfo} limit={LIMITS.TEXT.PICKUP_INFO} disabled={readOnly}
            placeholder={"07:15 – 07:40: đón miễn phí tại khách sạn trong bán kính 3 km quanh phố cổ.\nKhách ngoài bán kính tự đến điểm tập trung."}
            onChange={(e) => updateInfo({ pickupInfo: e.target.value })} />
        </Field>
        <Field label="Phương tiện di chuyển" required hint="Ghi rõ phương tiện di chuyển chính trong suốt tour." error={infoErr("transportation")}>
          <TextInput value={info.transportation} limit={LIMITS.TEXT.TRANSPORTATION} disabled={readOnly}
            placeholder="Ví dụ: Xe du lịch 29 chỗ máy lạnh / Đi bộ tham quan nội khu"
            error={infoErr("transportation")} onBlur={() => markTouched("transportation")}
            onChange={(e) => updateInfo({ transportation: e.target.value }, "transportation")} />
        </Field>
      </section>

      {tour.tourFormat === "MULTI_DAY" && (
        <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-800">
          Tour nhiều ngày: ngày được chọn là <b>ngày khởi hành</b>; chỗ được giữ trong suốt {tour.durationDays || "các"} ngày của tour.
        </div>
      )}
      {isLive && (
        <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-800">
          Tour đang bán: thêm ngày sẽ mở suất khởi hành mới ngay, bỏ ngày sẽ đóng suất đó. Ngày đã có khách đặt <Lock size={11} className="inline" /> không bỏ được.
        </div>
      )}

      <div
        data-review-field="departureDates"
        className={`rounded-2xl border p-4 space-y-4 transition-colors ${
          departureDatesNotes.length > 0
            ? departureDatesEdited
              ? "border-emerald-400 bg-emerald-50/50 ring-1 ring-emerald-200"
              : "border-rose-400 bg-rose-50/50 ring-1 ring-rose-200"
            : "border-slate-200"
        }`}
      >
        <RevisionNoteBanner notes={departureDatesNotes} edited={departureDatesEdited} />
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Tháng trước">
            <ChevronLeft size={18} />
          </button>
          <h3 className="text-sm font-bold text-slate-900">Tháng {cursor.m + 1}/{cursor.y}</h3>
          <button type="button" onClick={() => shiftMonth(1)} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Tháng sau">
            <ChevronRight size={18} />
          </button>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">
              <input type="checkbox" className="accent-emerald-600" checked={allOpen} disabled={openable.length === 0}
                onChange={(e) => applyMonth(e.target.checked ? () => true : null)} />
              Mở tour tất cả các ngày trong tháng
            </label>
            <button type="button" onClick={() => applyMonth((w) => w >= 5)} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Chỉ cuối tuần</button>
            <button type="button" onClick={() => applyMonth((w) => w < 5)} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Chỉ ngày thường</button>
            <button type="button" onClick={() => applyMonth(null)} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-rose-600 cursor-pointer">Bỏ chọn tất cả</button>
          </div>
        )}

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {WEEKDAYS.map((w, i) => (
            <span key={w} className={`text-[11px] font-bold ${i >= 5 ? "text-rose-500" : "text-slate-400"}`}>{w}</span>
          ))}
          {Array.from({ length: leading }).map((_, i) => <span key={`b${i}`} />)}
          {days.map((d) => {
            const s = iso(cursor.y, cursor.m, d);
            const past = s <= today;
            const on = selected.has(s);
            const booked = bookedDates.has(s);
            return (
              <button key={s} type="button" disabled={past || readOnly} onClick={() => toggle(s)}
                title={booked ? "Đã có booking — không bỏ được" : past ? "Ngày đã qua" : on ? "Đang mở bán" : "Không mở bán"}
                className={`relative h-10 rounded-lg text-sm font-bold transition-colors ${past ? "text-slate-300 cursor-not-allowed" : on ? "bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer" : "bg-slate-50 text-slate-700 hover:bg-emerald-50 cursor-pointer"} ${readOnly && !past ? "cursor-default" : ""}`}>
                {d}
                {booked && <Lock size={9} className="absolute top-1 right-1" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
        <p className="text-[11px] font-bold text-emerald-700 uppercase">Tổng số ngày khởi hành sẽ tạo</p>
        <p className="text-2xl font-bold text-emerald-900 flex items-center gap-2">
          <CalendarCheck2 size={20} /> {futureSelected.length}
        </p>
        <p className="text-[11px] text-emerald-700">Mỗi ngày {tour.maxGuestsPerSlot || "—"} chỗ (theo bước 2)</p>
      </div>
      {error && <p className="text-[11px] font-bold text-rose-600">{error}</p>}
    </div>
  );
}
