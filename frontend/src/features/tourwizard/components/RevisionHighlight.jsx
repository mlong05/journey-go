"use client";

import React, { useEffect } from "react";
import { CheckCircle2, Flag } from "lucide-react";

/** Lọc danh sách ghi chú của Moderator theo mã trường (`field`). */
export function notesForField(notes, field) {
  if (!Array.isArray(notes) || !notes.length) return [];
  return notes.filter((n) => (n?.field || "") === field);
}

/** Khóa định danh ổn định cho từng ghi chú yêu cầu chỉnh sửa. */
export function noteKey(note) {
  if (!note) return "";
  if (note.id != null) return String(note.id);
  return `${note.step || ""}:${note.stopId ?? ""}:${note.field || ""}:${note.note || ""}`;
}

/** Trả về true khi tất cả ghi chú của vùng hiện tại đã được đối tác chỉnh sửa so với bản gốc. */
export function isFieldNotesEdited(notes, editedNotesMap) {
  if (!Array.isArray(notes) || !notes.length || !editedNotesMap) return false;
  return notes.every((n) => Boolean(editedNotesMap[noteKey(n)]));
}

const trimStr = (v) => (v == null ? "" : String(v).trim());
const numOrNull = (v) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const boolOrNull = (v) => (v == null ? null : Boolean(v));
const cleanStrList = (arr) => (Array.isArray(arr) ? arr.map(trimStr).filter(Boolean) : []);

function normalizeQuestion(q) {
  if (!q) return null;
  const type = q.type || q.questionType || "MULTIPLE_CHOICE";
  const answers = Array.isArray(q.answers)
    ? q.answers.map((a) => ({
        content: trimStr(a?.content),
        correct: Boolean(a?.correct),
        imageUrl: trimStr(a?.imageUrl),
        matchText: trimStr(a?.matchText),
      }))
    : [];
  return {
    type,
    content: trimStr(q.content),
    explanation: trimStr(q.explanation),
    referenceAnswer: trimStr(q.referenceAnswer),
    referenceAnswerEn: trimStr(q.referenceAnswerEn),
    referenceAnswerJa: trimStr(q.referenceAnswerJa),
    numberMin: numOrNull(q.numberMin),
    numberMax: numOrNull(q.numberMax),
    numberCorrect: numOrNull(q.numberCorrect),
    numberTolerance: type === "NUMBER" ? (numOrNull(q.numberTolerance) ?? 0) : null,
    answers,
  };
}

function normalizeExperience(e) {
  if (!e) return null;
  const pool =
    Array.isArray(e.questions) && e.questions.length > 0
      ? e.questions
      : e.question
        ? [e.question]
        : [];
  return {
    activityName: trimStr(e.activityName),
    checkpointLatitude: numOrNull(e.checkpointLatitude),
    checkpointLongitude: numOrNull(e.checkpointLongitude),
    radiusMeters: numOrNull(e.radiusMeters),
    durationSeconds: numOrNull(e.durationSeconds),
    questions: pool.map((q) => {
      if (!q) return null;
      return {
        content: trimStr(q.content),
        referenceAnswer: trimStr(q.referenceAnswer),
        referenceAnswerEn: trimStr(q.referenceAnswerEn),
        referenceAnswerJa: trimStr(q.referenceAnswerJa),
      };
    }),
  };
}

/**
 * Tạo dấu vân tay nội dung cho một vùng con bên trong điểm đến (`info`, `culturalContent`, `quiz[i]`, `experiences[i]`).
 */
export function extractStopFieldFingerprint(stop, field) {
  if (!stop) return JSON.stringify(null);
  const f = field || "";

  if (f === "info") {
    return JSON.stringify({
      name: trimStr(stop.name),
      latitude: numOrNull(stop.latitude),
      longitude: numOrNull(stop.longitude),
      checkInRadiusMeters: numOrNull(stop.checkInRadiusMeters),
      shortDescription: trimStr(stop.shortDescription),
      guestNote: trimStr(stop.guestNote),
      imageUrl: trimStr(stop.imageUrl),
    });
  }

  if (f === "culturalContent") {
    const videoUrl = trimStr(stop.videoUrl);
    return JSON.stringify({
      videoUrl,
      videoSource: videoUrl ? trimStr(stop.videoSource) : "",
      culturalContent: trimStr(stop.culturalContent),
      culturalImages: cleanStrList(stop.culturalImages),
      funFact: trimStr(stop.funFact),
      timeline: (Array.isArray(stop.timeline) ? stop.timeline : [])
        .map((t) => ({ period: trimStr(t?.period), event: trimStr(t?.event) }))
        .filter((t) => t.period || t.event),
      glossary: (Array.isArray(stop.glossary) ? stop.glossary : [])
        .map((g) => ({ term: trimStr(g?.term), meaning: trimStr(g?.meaning) }))
        .filter((g) => g.term || g.meaning),
      artifacts: (Array.isArray(stop.artifacts) ? stop.artifacts : []).map((a) => ({
        name: trimStr(a?.name),
        imageUrl: trimStr(a?.imageUrl),
        shortDescription: trimStr(a?.shortDescription),
      })),
      thenNow: (Array.isArray(stop.thenNow) ? stop.thenNow : [])
        .map((t) => ({
          thenImageUrl: trimStr(t?.thenImageUrl),
          nowImageUrl: trimStr(t?.nowImageUrl),
          thenLabel: trimStr(t?.thenLabel),
          caption: trimStr(t?.caption),
          credit: trimStr(t?.credit),
        }))
        .filter((t) => t.thenImageUrl || t.nowImageUrl || t.caption),
    });
  }

  const quizMatch = f.match(/^quiz\[(\d+)\]$/);
  if (quizMatch) {
    const idx = Number(quizMatch[1]);
    return JSON.stringify(normalizeQuestion(stop.quiz?.[idx]));
  }

  const expMatch = f.match(/^experiences\[(\d+)\]$/);
  if (expMatch) {
    const idx = Number(expMatch[1]);
    return JSON.stringify(normalizeExperience(stop.experiences?.[idx]));
  }

  return JSON.stringify({
    name: trimStr(stop.name),
    shortDescription: trimStr(stop.shortDescription),
    culturalContent: trimStr(stop.culturalContent),
    quiz: (stop.quiz || []).map(normalizeQuestion),
    experiences: (stop.experiences || []).map(normalizeExperience),
  });
}

/**
 * Tạo dấu vân tay nội dung cho một ghi chú Moderator bất kỳ trên tour (dùng so sánh đã sửa / chưa sửa).
 */
export function extractNoteFingerprint(tour, note) {
  if (!tour || !note) return JSON.stringify(null);
  const step = note.step || "";
  const field = note.field || "";

  if (step === "BASIC_INFO") {
    if (field === "title") {
      return JSON.stringify({
        title: trimStr(tour.title),
        visibility: trimStr(tour.visibility || "ALL"),
        specificUserEmail:
          (tour.visibility || "ALL") === "SPECIFIC_USER"
            ? trimStr(tour.specificUserEmail).toLowerCase()
            : "",
        tourRequestId: numOrNull(tour.tourRequestId),
        tourFormat: trimStr(tour.tourFormat || "DAY_TRIP"),
        durationMinutes: numOrNull(tour.durationMinutes),
        durationDays: numOrNull(tour.durationDays),
        durationNights: numOrNull(tour.durationNights),
        accommodationIncluded: boolOrNull(tour.accommodationIncluded),
        accommodation: trimStr(tour.accommodation),
        regionId: numOrNull(tour.regionId ?? tour.region?.id),
        themeId: numOrNull(tour.themeId ?? tour.theme?.id),
      });
    }
    if (field === "description") {
      return JSON.stringify({
        description: trimStr(tour.description),
        highlights: cleanStrList(tour.highlights),
      });
    }
    if (field === "notices") {
      return JSON.stringify({
        priceIncludes: trimStr(tour.priceIncludes),
        priceExcludes: trimStr(tour.priceExcludes),
        forceMajeure: trimStr(tour.forceMajeure),
        refundPolicy: trimStr(tour.refundPolicy),
        contactInfo: trimStr(tour.contactInfo),
      });
    }
    if (field === "images") {
      const cover = trimStr(tour.coverImageUrl);
      const images = cleanStrList(tour.images).filter((u) => u !== cover);
      return JSON.stringify({ coverImageUrl: cover, images });
    }
  }

  if (step === "PRICING") {
    if (field === "prices") {
      const prices = (Array.isArray(tour.prices) ? tour.prices : [])
        .map((p) => ({
          guestType: trimStr(p?.guestType),
          price: numOrNull(p?.price),
          countsTowardSlot: Boolean(p?.countsTowardSlot),
        }))
        .sort((a, b) => a.guestType.localeCompare(b.guestType));
      return JSON.stringify({
        prices,
        maxGuestsPerSlot: numOrNull(tour.maxGuestsPerSlot),
      });
    }
    if (field === "cancellationPolicy") {
      return JSON.stringify({ cancellationPolicy: trimStr(tour.cancellationPolicy) });
    }
  }

  if (step === "ITINERARY") {
    const items = (Array.isArray(tour.itinerary) ? tour.itinerary : []).map((d) => ({
      title: trimStr(d?.title),
      mainActivity: trimStr(d?.mainActivity),
      content: trimStr(d?.content),
    }));
    while (items.length > 0) {
      const last = items[items.length - 1];
      if (last.title || last.mainActivity || last.content) break;
      items.pop();
    }
    return JSON.stringify(items);
  }

  if (step === "SCHEDULE") {
    if (field === "departureInfo") {
      return JSON.stringify({
        departureTime: trimStr(tour.departureTime),
        meetingPoint: trimStr(tour.meetingPoint),
        pickupInfo: trimStr(tour.pickupInfo),
        transportation: trimStr(tour.transportation),
      });
    }
    if (field === "departureDates") {
      const dates = cleanStrList(tour.departureDates).sort();
      return JSON.stringify(dates);
    }
  }

  if (step === "STOPS") {
    const stop =
      note.stopId != null
        ? (tour.stops || []).find((s) => String(s?.id) === String(note.stopId))
        : null;
    return extractStopFieldFingerprint(stop, field);
  }

  return JSON.stringify(null);
}

function reviewBaselineStorageKey(tour, notes) {
  const reviewId =
    tour?.latestReview?.id ??
    tour?.latestReview?.reviewedAt ??
    notes.map((n) => noteKey(n)).sort().join("|");
  return `jg_rev_baseline_${tour?.tourId ?? "tmp"}_${reviewId}`;
}

/**
 * Lấy hoặc khởi tạo snapshot gốc (baseline) của đợt yêu cầu chỉnh sửa hiện tại trong localStorage.
 * Giúp trạng thái "Đã chỉnh sửa" giữ nguyên sau khi lưu nháp hoặc tải lại trang, và tự reset ở vòng duyệt mới.
 */
export function getOrInitRevisionBaseline(tour, notes) {
  if (!tour || !Array.isArray(notes) || !notes.length) return {};
  const current = {};
  for (const n of notes) {
    current[noteKey(n)] = extractNoteFingerprint(tour, n);
  }
  if (typeof window === "undefined") return current;
  try {
    const storageKey = reviewBaselineStorageKey(tour, notes);
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        let changed = false;
        const merged = { ...parsed };
        for (const [k, v] of Object.entries(current)) {
          if (!(k in merged)) {
            merged[k] = v;
            changed = true;
          }
        }
        if (changed) {
          window.localStorage.setItem(storageKey, JSON.stringify(merged));
        }
        return merged;
      }
    }
    window.localStorage.setItem(storageKey, JSON.stringify(current));
    return current;
  } catch {
    return current;
  }
}

/** Khung hiển thị ghi chú yêu cầu chỉnh sửa ngay tại vùng bị gắn cờ (chuyển xanh khi đã chỉnh sửa). */
export function RevisionNoteBanner({ notes, edited = false, className = "" }) {
  if (!notes?.length) return null;
  return (
    <div
      role="alert"
      className={`rounded-xl border px-3 py-2 text-xs space-y-1 transition-colors ${
        edited
          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : "border-rose-300 bg-rose-50 text-rose-800"
      } ${className}`}
    >
      {notes.map((n, i) => (
        <p key={n.id ?? i} className="flex items-start gap-1.5 leading-relaxed">
          {edited ? (
            <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-600" />
          ) : (
            <Flag size={12} className="mt-0.5 shrink-0 text-rose-600" />
          )}
          <span>
            <b className={`font-bold ${edited ? "text-emerald-900" : "text-rose-900"}`}>
              {edited ? "Đã chỉnh sửa:" : "Cần chỉnh sửa:"}
            </b>{" "}
            <span className="whitespace-pre-line break-words">{n.note}</span>
          </span>
        </p>
      ))}
    </div>
  );
}

/**
 * Cuộn tới đúng vùng `[data-review-field]` khi đối tác bấm ghi chú và nháy tối nổi bật ~1.8s.
 */
export function useRevisionJump(containerRef, target) {
  const nonce = target?.nonce ?? null;
  const field = target?.field ?? null;

  useEffect(() => {
    if (!nonce || !field) return undefined;
    let clearTimer = null;
    const findTimer = window.setTimeout(() => {
      const root = containerRef?.current;
      if (!root) return;
      const el = [...root.querySelectorAll("[data-review-field]")].find(
        (node) => node.getAttribute("data-review-field") === field,
      );
      if (!el) return;
      el.scrollIntoView?.({ behavior: "smooth", block: "center" });
      el.classList.remove("jg-revision-flash");
      void el.offsetWidth;
      el.classList.add("jg-revision-flash");
      clearTimer = window.setTimeout(() => {
        el.classList.remove("jg-revision-flash");
      }, 1900);
    }, 80);

    return () => {
      window.clearTimeout(findTimer);
      if (clearTimer != null) window.clearTimeout(clearTimer);
    };
  }, [containerRef, nonce, field]);
}
