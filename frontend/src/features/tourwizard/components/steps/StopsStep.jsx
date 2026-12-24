"use client";

import React, { useRef, useState } from "react";
import { Plus, GripVertical, ChevronUp, ChevronDown, Trash2, AlertCircle, MapPin, CheckCircle2 } from "lucide-react";
import { noteKey } from "../RevisionHighlight";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import StopDrawer, { newKey } from "../stops/StopDrawer";
import { normalizeQuestion, questionBody } from "../stops/QuestionEditor";
import { issueFor } from "../../hooks/useTourDraft";
import { LIMITS } from "../../constants";
import { newStopQrToken } from "../stops/ExperienceQr";

/* ── Chuyển đổi dữ liệu server <-> form ─────────────────────────────────── */

const stopFromServer = (s) => ({
  _key: `s${s.id}`,
  id: s.id,
  name: s.name || "",
  latitude: s.latitude ?? null,
  longitude: s.longitude ?? null,
  checkInRadiusMeters: s.checkInRadiusMeters ?? LIMITS.STOP_RADIUS_DEFAULT,
  qrToken: s.qrToken || newStopQrToken(),
  shortDescription: s.shortDescription || "",
  guestNote: s.guestNote || "",
  imageUrl: s.imageUrl || "",
  videoUrl: s.videoUrl || "",
  videoSource: s.videoSource || "YOUTUBE",
  culturalContent: s.culturalContent || "",
  culturalImages: s.culturalImages || [],
  funFact: s.funFact || "",
  timeline: (s.timeline || []).map((t) => ({ _key: newKey(), period: t.period || "", event: t.event || "" })),
  glossary: (s.glossary || []).map((g) => ({ _key: newKey(), term: g.term || "", meaning: g.meaning || "" })),
  artifacts: (s.artifacts || []).map((a) => ({
    _key: newKey(), name: a.name || "", imageUrl: a.imageUrl || "", shortDescription: a.shortDescription || "",
  })),
  thenNow: (s.thenNow || []).map((t) => ({
    _key: newKey(), thenImageUrl: t.thenImageUrl || "", nowImageUrl: t.nowImageUrl || "",
    thenLabel: t.thenLabel || "", caption: t.caption || "", credit: t.credit || "",
  })),
  quiz: (s.quiz || []).map((q) => ({ ...normalizeQuestion(q), _key: newKey() })),
  experiences: (s.experiences || []).map((e) => {
    const rawPool = Array.isArray(e.questions) && e.questions.length > 0
      ? e.questions
      : e.question ? [e.question] : [];
    const questions = rawPool.map((q) => ({ ...normalizeQuestion(q), _key: newKey() }));
    return {
      _key: newKey(),
      activityName: e.activityName || "",
      checkpointLatitude: e.checkpointLatitude ?? null,
      checkpointLongitude: e.checkpointLongitude ?? null,
      radiusMeters: e.radiusMeters ?? 50,
      durationSeconds: e.durationSeconds ?? null,
      qrToken: e.qrToken || null,
      question: questions[0] || normalizeQuestion(e.question),
      questions,
    };
  }),
});

const emptyStop = () => ({
  _key: newKey(), id: null, name: "", shortDescription: "", guestNote: "", imageUrl: "",
  // Mã QR check-in trạm sinh ngay để đối tác thấy và in trước khi lưu (backend giữ mã hợp lệ).
  latitude: null, longitude: null, checkInRadiusMeters: LIMITS.STOP_RADIUS_DEFAULT, qrToken: newStopQrToken(),
  videoUrl: "", videoSource: "YOUTUBE", culturalContent: "", culturalImages: [], funFact: "", timeline: [], glossary: [], artifacts: [], thenNow: [],
  // Điểm đến mới chưa có câu hỏi / trải nghiệm nào — đối tác bấm "Thêm" để soạn từng mục.
  quiz: [],
  experiences: [],
});

const stopsBody = (stops) => ({
  stops: stops.map((s) => ({
    id: s.id || null,
    name: s.name,
    latitude: s.latitude ?? null,
    longitude: s.longitude ?? null,
    checkInRadiusMeters: s.checkInRadiusMeters ?? null,
    qrToken: s.qrToken || null,
    shortDescription: s.shortDescription,
    guestNote: s.guestNote,
    imageUrl: s.imageUrl || null,
    videoUrl: s.videoUrl || null,
    videoSource: s.videoUrl ? s.videoSource : null,
    culturalContent: s.culturalContent,
    culturalImages: s.culturalImages,
    funFact: s.funFact || null,
    timeline: (s.timeline || []).map(({ _key, ...t }) => t),
    glossary: (s.glossary || []).map(({ _key, ...g }) => g),
    // Video đã chuyển lên cấp điểm đến — hiện vật không còn video riêng.
    artifacts: s.artifacts.map(({ _key, ...a }) => ({ ...a, videoUrl: null, videoSource: null })),
    thenNow: (s.thenNow || []).map(({ _key, ...t }) => t),
    quiz: s.quiz.map(questionBody),
    experiences: s.experiences.map(({ _key, question, questions, ...e }) => {
      const pool = Array.isArray(questions) && questions.length > 0
        ? questions
        : question ? [question] : [];
      const bodyPool = pool.map(questionBody);
      return { ...e, question: bodyPool[0] || null, questions: bodyPool };
    }),
  })),
});

export default function StopsStep({ tour, issues, readOnly, onSave, onFlush, onValidate, focus, revisionNotes = [], editedNotesMap = {}, revisionBaseline = {} }) {
  const [stops, setStops] = useState(() => (tour.stops || []).map(stopFromServer));
  const [openKey, setOpenKey] = useState(null);
  const dragFrom = useRef(null);
  const [dragOver, setDragOver] = useState(null);
  const { confirm, confirmDialog } = useConfirm();

  // Nhảy từ danh sách lỗi / ghi chú Moderator → mở đúng điểm đến (điều chỉnh state ngay khi render).
  const [seenFocus, setSeenFocus] = useState(null);
  if (focus?.nonce && focus.nonce !== seenFocus) {
    setSeenFocus(focus.nonce);
    const target = stops[focus.index];
    if (target) setOpenKey(target._key);
  }

  /** Lưu + gắn id server vào các điểm đến mới (để lần lưu sau cập nhật đúng điểm đến, giữ ghi chú Moderator). */
  const commit = (next) => {
    setStops(next);
    if (readOnly) return;
    const keys = next.map((s) => s._key);
    onSave(stopsBody(next), (saved) => {
      const idByKey = {};
      (saved?.stops || []).forEach((s, i) => { if (keys[i]) idByKey[keys[i]] = s.id; });
      setStops((prev) => prev.map((s) => (s.id ? s : { ...s, id: idByKey[s._key] ?? null })));
    });
  };

  /**
   * Nút "Lưu" trong khung điểm đến: ghi bản nháp vào danh sách, lưu lên máy chủ ngay rồi kiểm tra lại.
   * Giữ id server mới nhất (bản nháp mở từ trước khi điểm đến mới được cấp id).
   * Trả về { ok, issues } — issues là danh sách lỗi mới nhất (null nếu không kiểm tra được).
   */
  const saveStop = async (draft) => {
    const next = stops.map((x) => (x._key === draft._key ? { ...draft, id: x.id ?? draft.id } : x));
    commit(next);
    const ok = onFlush ? await onFlush() : true;
    if (!ok) return { ok: false, issues: null };
    return { ok: true, issues: onValidate ? await onValidate() : null };
  };

  const addStop = () => {
    const s = emptyStop();
    commit([...stops, s]);
    setOpenKey(s._key);
  };

  const move = (from, to) => {
    if (to < 0 || to >= stops.length || from === to) return;
    const next = [...stops];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    commit(next);
  };

  const remove = async (i) => {
    const ok = await confirm({
      tone: "danger", icon: "trash", title: "Xóa điểm đến này?",
      subject: stops[i].name || `Điểm đến ${i + 1}`,
      description: "Toàn bộ nội dung văn hóa, hiện vật, câu đố văn hóa và trải nghiệm thực tế của điểm đến sẽ bị xóa.",
      confirmLabel: "Xóa điểm đến",
    });
    if (!ok) return;
    if (openKey === stops[i]._key) setOpenKey(null);
    commit(stops.filter((_, j) => j !== i));
  };

  const openIndex = stops.findIndex((s) => s._key === openKey);
  const stopErrAt = (i) => (field) => issueFor(issues, "STOPS", field, i);
  const stopHasError = (i) => (issues || []).some((x) => x.step === "STOPS" && x.stopIndex === i);
  const listError = issueFor(issues, "STOPS", "stops");
  const rewardError = issueFor(issues, "STOPS", "rewardPoints");
  const notesForStop = (s) => (s?.id == null ? [] : revisionNotes.filter((n) => String(n.stopId) === String(s.id)));

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Danh sách điểm đến ({stops.length})</h3>
          <p className="text-[11px] text-slate-500">Kéo thả để sắp xếp thứ tự hành trình. Bấm vào một hàng để thiết lập.</p>
        </div>
        {!readOnly && (
          <button type="button" onClick={addStop}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <Plus size={15} /> Thêm điểm đến
          </button>
        )}
      </div>

      {(listError || rewardError) && (
        <p className="text-[11px] font-bold text-rose-600 flex items-center gap-1"><AlertCircle size={12} />{listError || rewardError}</p>
      )}

      {stops.length === 0 ? (
        <div className="py-10 rounded-xl border-2 border-dashed border-slate-200 text-center text-slate-400 space-y-1">
          <MapPin size={22} className="mx-auto" />
          <p className="text-sm font-bold text-slate-500">Chưa có điểm đến nào</p>
          <p className="text-[11px]">Tour cần ít nhất 1 điểm đến.</p>
        </div>
      ) : (
        <ol className="space-y-2">
          {stops.map((s, i) => {
            const stopRevNotes = notesForStop(s);
            const hasRev = stopRevNotes.length > 0;
            const stopEditedCount = stopRevNotes.filter((n) => Boolean(editedNotesMap[noteKey(n)])).length;
            const stopAllEdited = hasRev && stopEditedCount === stopRevNotes.length;
            const stopPartial = hasRev && stopEditedCount > 0 && !stopAllEdited;
            return (
            <li key={s._key}
              draggable={!readOnly}
              onDragStart={() => { dragFrom.current = i; }}
              onDragOver={(e) => { e.preventDefault(); setDragOver(i); }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => { e.preventDefault(); setDragOver(null); move(dragFrom.current, i); dragFrom.current = null; }}
              className={`flex items-center gap-2 p-2.5 rounded-xl border transition-colors ${dragOver === i ? "border-emerald-400 bg-emerald-50/50" : stopAllEdited ? "border-emerald-400 bg-emerald-50/60" : stopPartial ? "border-amber-400 bg-amber-50/60" : hasRev ? "border-rose-400 bg-rose-50/60" : stopHasError(i) ? "border-rose-300 bg-white" : "border-slate-200 bg-white hover:border-slate-300"}`}>
              {!readOnly && <GripVertical size={16} className="text-slate-300 cursor-grab shrink-0" />}
              <span className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${stopAllEdited ? "bg-emerald-100 text-emerald-700" : stopPartial ? "bg-amber-100 text-amber-800" : hasRev ? "bg-rose-100 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{i + 1}</span>
              <button type="button" onClick={() => setOpenKey(s._key)} className="flex-1 min-w-0 text-left cursor-pointer">
                <span className="block text-sm font-bold text-slate-800 truncate">{s.name || "Điểm đến chưa đặt tên"}</span>
              </button>
              {hasRev && (
                stopAllEdited ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                    <CheckCircle2 size={10} />
                    {stopRevNotes.length > 1 ? `Đã sửa ${stopEditedCount}/${stopRevNotes.length}` : "Đã chỉnh sửa"}
                  </span>
                ) : stopPartial ? (
                  <span className="rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800 tabular-nums shrink-0">
                    Đã sửa {stopEditedCount}/{stopRevNotes.length}
                  </span>
                ) : (
                  <span className="rounded-full bg-rose-100 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700 shrink-0">
                    Cần sửa ({stopRevNotes.length})
                  </span>
                )
              )}
              {stopHasError(i) && <AlertCircle size={15} className="text-rose-500 shrink-0" title="Điểm đến còn lỗi" />}
              {!readOnly && (
                <div className="flex items-center gap-0.5 shrink-0">
                  <button type="button" title="Lên" onClick={() => move(i, i - 1)} disabled={i === 0}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"><ChevronUp size={15} /></button>
                  <button type="button" title="Xuống" onClick={() => move(i, i + 1)} disabled={i === stops.length - 1}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"><ChevronDown size={15} /></button>
                  <button type="button" title="Xóa" onClick={() => remove(i)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 size={15} /></button>
                </div>
              )}
            </li>
            );
          })}
        </ol>
      )}

      {openIndex >= 0 && (
        <StopDrawer
          key={stops[openIndex]._key}
          stop={stops[openIndex]}
          index={openIndex}
          readOnly={readOnly}
          rewardPoints={tour.rewardPoints}
          stopErr={stopErrAt(openIndex)}
          revisionNotes={notesForStop(stops[openIndex])}
          editedNotesMap={editedNotesMap}
          revisionBaseline={revisionBaseline}
          focusField={focus?.index === openIndex && focus?.field ? focus : null}
          onClose={() => setOpenKey(null)}
          onSave={saveStop}
        />
      )}
    </div>
  );
}
