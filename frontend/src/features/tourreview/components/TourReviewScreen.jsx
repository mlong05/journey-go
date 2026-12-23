"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Loader2, Flag, BadgeCheck, MessageSquareWarning, Ban, Eye, FileText, History, CheckCircle2, XCircle, AlertTriangle, Info, Sparkles, Lock, CheckCheck, X,
} from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { LimitedField } from "@/components/ui/LimitedField";
import TourContentView from "@/features/tourwizard/components/TourContentView";
import { TOUR_STATUS, REVIEW_CRITERIA, CRITERIA_MIN_TO_APPROVE, REJECTION_REASONS, STEP_LABEL, formatReviewField } from "@/features/tourwizard/constants";
import { tourReviewService } from "../services/tourReviewService";
import FlaggableBlock, { ReviewNotesContext, anchorId } from "./FlaggableBlock";
import CustomerPreview from "./CustomerPreview";
import { ModeratorAiReviewDrawer } from "@/features/moderatorai";
import { formatDateTimeVN } from "@/lib/money";

/** Chuẩn thời gian CHUNG: "14:19 15/11/2026" (giờ Việt Nam). */
const fmt = (iso) => (iso ? formatDateTimeVN(iso) || "" : "");
const ACTION_META = {
  SUBMITTED: { label: "Gửi duyệt", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  RESUBMITTED: { label: "Gửi duyệt lại", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  APPROVED: { label: "Phê duyệt", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  CHANGES_REQUESTED: { label: "Yêu cầu chỉnh sửa", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  REJECTED: { label: "Từ chối", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

function describeHistory(h, providerName) {
  const actor = h.actorName || "Hệ thống";
  const partner = providerName || "đối tác";
  const isResubmit = h.action === "SUBMITTED" && h.fromStatus === "CHANGES_REQUESTED";
  if (h.action === "SUBMITTED") {
    return {
      badge: isResubmit ? ACTION_META.RESUBMITTED : ACTION_META.SUBMITTED,
      summary: isResubmit
        ? <>Đối tác <b className="text-slate-900">{actor}</b> đã gửi lại tour sau chỉnh sửa cho <b className="text-slate-900">Bộ phận kiểm duyệt</b></>
        : <>Đối tác <b className="text-slate-900">{actor}</b> đã gửi tour cho <b className="text-slate-900">Bộ phận kiểm duyệt</b></>,
      noteLabel: "Ghi chú của đối tác",
      hideAutoNote: isResubmit && (h.note || "").trim().toLowerCase() === "gửi lại sau chỉnh sửa",
    };
  }
  if (h.action === "CHANGES_REQUESTED") {
    return {
      badge: ACTION_META.CHANGES_REQUESTED,
      summary: <>Kiểm duyệt viên <b className="text-slate-900">{actor}</b> đã gửi yêu cầu chỉnh sửa tới đối tác <b className="text-slate-900">{partner}</b></>,
      noteLabel: "Nội dung yêu cầu chỉnh sửa",
      hideAutoNote: false,
    };
  }
  if (h.action === "APPROVED") {
    return {
      badge: ACTION_META.APPROVED,
      summary: <>Kiểm duyệt viên <b className="text-slate-900">{actor}</b> đã phê duyệt tour cho đối tác <b className="text-slate-900">{partner}</b></>,
      noteLabel: "Ghi chú phê duyệt",
      hideAutoNote: false,
    };
  }
  if (h.action === "REJECTED") {
    return {
      badge: ACTION_META.REJECTED,
      summary: <>Kiểm duyệt viên <b className="text-slate-900">{actor}</b> đã từ chối duyệt tour của đối tác <b className="text-slate-900">{partner}</b></>,
      noteLabel: "Ghi chú từ chối",
      hideAutoNote: false,
    };
  }
  return {
    badge: { label: h.action || "Cập nhật", cls: "bg-slate-100 text-slate-700 border-slate-200" },
    summary: <><b className="text-slate-900">{actor}</b> thực hiện thao tác</>,
    noteLabel: "Ghi chú",
    hideAutoNote: false,
  };
}
const statusLabel = (s) => (s ? TOUR_STATUS[s]?.label || s : "—");
const STEP_SHORT = { BASIC_INFO: "Thông tin cơ bản", PRICING: "Giá vé", STOPS: "Điểm đến", ITINERARY: "Lịch trình", SCHEDULE: "Lịch khởi hành" };
/** Lịch sử cũ lưu dạng "STOPS info: …" → "Điểm đến: …" (bản mới backend đã ghi tiếng Việt). */
const readableNote = (text) =>
  String(text).replace(/\b(BASIC_INFO|PRICING|STOPS|ITINERARY|SCHEDULE)(?: [\w.[\]]+)?:/g, (_, step) => `${STEP_SHORT[step]}:`);
let noteSeq = 0;

/** Ghi chú đã lưu ở backend → dạng ghi chú hiển thị (FlaggableBlock khớp theo step/stopId/field). */
const savedNote = (n) => {
  const stepText = STEP_SHORT[n.step] || n.step;
  const fieldText = formatReviewField(n.field);
  return {
    step: n.step, stopId: n.stopId ?? null, field: n.field || "", note: n.note,
    label: fieldText ? `${stepText} · ${fieldText}` : stepText, localId: `saved-${n.id}`,
  };
};
const DECISION_RESULT = {
  APPROVED: { label: "Đồng ý duyệt", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: BadgeCheck },
  CHANGES_REQUESTED: { label: "Yêu cầu chỉnh sửa", cls: "bg-orange-50 text-orange-700 border-orange-200", Icon: MessageSquareWarning },
  REJECTED: { label: "Từ chối", cls: "bg-rose-50 text-rose-700 border-rose-200", Icon: Ban },
};
const reasonText = (codes) =>
  String(codes).split(",").map((c) => REJECTION_REASONS.find((r) => r.code === c.trim())?.label || c.trim()).join("; ");

function RejectReasons({ value, onChange, other, onOther }) {
  const toggle = (code) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  return (
    <div className="space-y-1.5">
      {/* 2 cột cho gọn — cột thao tác không cuộn */}
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        {REJECTION_REASONS.map((r) => (
          <label key={r.code} className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-700 cursor-pointer">
            <input type="checkbox" className="accent-rose-600 mt-0.5 shrink-0" checked={value.includes(r.code)} onChange={() => toggle(r.code)} />
            {r.label}
          </label>
        ))}
      </div>
      {value.includes("OTHER") && (
        <LimitedField as="input" limit={OTHER_REASON_MAX} value={other} onChange={(e) => onOther(e.target.value)} placeholder="Nội dung lý do khác"
          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-rose-400/30" />
      )}
    </div>
  );
}

const AFTER_DECISION_HREF = "/moderator";
const SCROLL = "[scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]";
const GENERAL_NOTE_MAX = 500;
/** Khớp TourReviewDecisionRequest.otherReason (@Size 500). */
const OTHER_REASON_MAX = 500;
const DECISION_COPY = {
  approve: { title: "Đã duyệt tour thành công", text: "Tour đang bán, các suất khởi hành đã được tạo và đối tác đã nhận thông báo, email.", Icon: CheckCircle2, tone: "emerald" },
  changes: { title: "Đã gửi yêu cầu chỉnh sửa thành công", text: "Tour chuyển sang Cần chỉnh sửa. Đã gửi thông báo và email kèm danh sách ghi chú cho đối tác.", Icon: MessageSquareWarning, tone: "amber" },
  reject: { title: "Đã từ chối tour thành công", text: "Đã gửi thông báo và email kèm lý do từ chối cho đối tác.", Icon: Ban, tone: "rose" },
};
const TONE = {
  emerald: "bg-emerald-50 ring-emerald-50/60 text-emerald-600",
  amber: "bg-orange-50 ring-orange-50/60 text-orange-500",
  rose: "bg-rose-50 ring-rose-50/60 text-rose-600",
};

const NOTICE_MS = 2500;

/**
 * Hộp thông báo thành công giữa màn hình (trang phía sau mờ đi).
 * Hiện khoảng 2.5 giây rồi chuyển về Bàn làm việc (trang đích được prefetch sẵn).
 */
function DecisionNotice({ kind, onDone }) {
  useEffect(() => {
    // Giữ thông báo khoảng 2.5 giây rồi mới chuyển trang (chỉ một lần khi hiện)
    const t = setTimeout(onDone, NOTICE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { title, text, Icon, tone } = DECISION_COPY[kind];
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-[2px] animate-in fade-in duration-200">
      <div role="status" aria-live="polite"
        className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-100 p-6 text-center space-y-3 animate-in zoom-in-95 fade-in duration-300">
        <div className={`mx-auto w-14 h-14 rounded-full ring-8 flex items-center justify-center ${TONE[tone]}`}>
          <Icon size={26} />
        </div>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-600 leading-relaxed">{text}</p>
        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" /> Đang chuyển về Bàn làm việc…
        </p>
      </div>
    </div>
  );
}

/** Màn hình "Content Moderator – Review Tour". */
export default function TourReviewScreen({ tourId }) {
  const router = useRouter();
  const [tour, setTour] = useState(null);
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("content"); // content | preview | history
  const [notes, setNotes] = useState([]);
  const [openFlagIds, setOpenFlagIds] = useState(() => new Set());
  const [activeStopIdx, setActiveStopIdx] = useState(0);
  const [criteria, setCriteria] = useState({});
  const [openHint, setOpenHint] = useState(null); // tiêu chí đang mở mô tả
  const [generalNote, setGeneralNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [reasons, setReasons] = useState([]);
  const [otherReason, setOtherReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [done, setDone] = useState(null);
  const [activeSection, setActiveSection] = useState("BASIC_INFO");
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const scrollRef = useRef(null);
  const { confirm, confirmDialog } = useConfirm();

  // Tải trước Bàn làm việc để sau khi duyệt chuyển trang gần như tức thì.
  useEffect(() => { router.prefetch(AFTER_DECISION_HREF); }, [router]);

  // Cache Components giữ nguyên state của trang khi điều hướng đi rồi quay lại (React <Activity> ẩn trang
  // thay vì gỡ). Nếu không xoá, mở lại tour vừa duyệt sẽ hiện lại hộp "Đã duyệt tour thành công" và tự
  // chuyển về Bàn làm việc, không xem được tour. Cleanup chạy đồng bộ ngay khi trang bị ẩn.
  useLayoutEffect(() => {
    if (!done) return undefined;
    return () => {
      setDone(null);
      setNotes([]);
      setOpenFlagIds(new Set());
      setActiveStopIdx(0);
      setCriteria({});
      setGeneralNote("");
      setRejectMode(false);
      setReasons([]);
      setOtherReason("");
      setActionError("");
      setTab("content");
      setAiDrawerOpen(false);
    };
  }, [done]);

  useEffect(() => {
    let alive = true;
    Promise.all([tourReviewService.detail(tourId), tourReviewService.history(tourId).catch(() => null)])
      .then(([detail, hist]) => {
        if (!alive) return;
        setTour(detail);
        setReview(hist);
        // Tour đã qua kiểm duyệt: điền lại tiêu chí + ghi chú của lần duyệt gần nhất để xem lại (chỉ đọc).
        // Tour đang chờ duyệt thì bắt đầu trống, tránh lẫn kết quả của lần gửi trước.
        if (detail?.status !== "PENDING_REVIEW" && hist) {
          setCriteria(hist.criteria ? Object.fromEntries(REVIEW_CRITERIA.map((c) => [c.key, hist.criteria[c.key]])) : {});
          setNotes((hist.notes || []).map(savedNote));
        }
      })
      .catch((err) => alive && setError(err?.message || "Không tải được tour."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [tourId]);

  const pending = tour?.status === "PENDING_REVIEW";
  const answered = REVIEW_CRITERIA.every((c) => typeof criteria[c.key] === "boolean");
  const passed = REVIEW_CRITERIA.filter((c) => criteria[c.key] === true).length;
  const canApprove = pending && answered && passed >= CRITERIA_MIN_TO_APPROVE && notes.length === 0;
  const showRequestChanges = notes.length > 0 || openFlagIds.size > 0;
  const canRequest = pending && answered && notes.length > 0;
  const canReject = pending && answered && (reasons.length > 0 || generalNote.trim()) && (!reasons.includes("OTHER") || otherReason.trim());
  const noteBody = () => generalNote.trim() || null;

  const resetCriteriaIfAllPassed = useCallback(() => {
    setCriteria((prev) => (REVIEW_CRITERIA.every((c) => prev[c.key] === true) ? {} : prev));
  }, []);

  const setFlagOpen = useCallback((id, open) => {
    if (open) resetCriteriaIfAllPassed();
    setOpenFlagIds((prev) => {
      const has = prev.has(id);
      if (Boolean(open) === has) return prev;
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, [resetCriteriaIfAllPassed]);

  const notesCtx = useMemo(() => ({
    notes,
    readOnly: !pending,
    addNote: (n) => {
      resetCriteriaIfAllPassed();
      setNotes((prev) => [...prev, { ...n, localId: `n${++noteSeq}` }]);
    },
    removeNote: (id) => setNotes((prev) => prev.filter((n) => n.localId !== id)),
    setFlagOpen,
  }), [notes, pending, resetCriteriaIfAllPassed, setFlagOpen]);

  const scrollTo = (n) => {
    setTab("content");
    if (n.stopId != null) {
      const idx = (tour?.stops || []).findIndex((s) => String(s.id) === String(n.stopId));
      if (idx >= 0) setActiveStopIdx(idx);
    }
    setTimeout(() => document.getElementById(anchorId(n))?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };

  const jumpToSection = (secId) => {
    const key = secId.replace(/^sec-/, "");
    setActiveSection(key);
    document.getElementById(secId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ScrollSpy: tự động cập nhật mục đang xem trên thanh mục lục khi Moderator cuộn hồ sơ.
  useEffect(() => {
    if (tab !== "content" && tab !== "preview") return undefined;
    const el = scrollRef.current;
    if (!el) return undefined;
    const keys = ["BASIC_INFO", "PRICING", "STOPS", "ITINERARY", "SCHEDULE", "NOTES"];
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const top = el.getBoundingClientRect().top + 96;
        let current = keys[0];
        for (const k of keys) {
          const node = document.getElementById(`sec-${k}`);
          if (node && node.getBoundingClientRect().top <= top) current = k;
        }
        setActiveSection(current);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", onScroll);
    };
  }, [tab, tour?.tourId]);

  const markAllPassed = () => {
    setCriteria(Object.fromEntries(REVIEW_CRITERIA.map((c) => [c.key, true])));
  };

  const criteriaBody = () => Object.fromEntries(REVIEW_CRITERIA.map((c) => [c.key, criteria[c.key]]));
  const notesBody = () => notes.map(({ step, stopId, field, note }) => ({ step, stopId: stopId ?? null, field, note }));

  const runAction = async (kind) => {
    const copy = {
      approve: { tone: "success", icon: "check", title: "Bạn có chắc chắn không?", confirmLabel: "Đồng ý duyệt",
        description: "Tour sẽ chuyển sang Đang bán, hệ thống chốt điểm thưởng, tạo suất khởi hành theo lịch và gửi email cho đối tác." },
      changes: { tone: "warning", icon: "warning", title: "Bạn có chắc chắn không?", confirmLabel: "Gửi yêu cầu chỉnh sửa",
        description: `Gửi ${notes.length} ghi chú cho đối tác. Tour chuyển sang Cần chỉnh sửa.` },
      reject: { tone: "danger", icon: "reject", title: "Bạn có chắc chắn không?", confirmLabel: "Từ chối tour",
        description: "Tour chuyển sang Bị từ chối và đối tác nhận email kèm lý do." },
    }[kind];
    const ok = await confirm({ ...copy, subject: tour.title });
    if (!ok) return;
    setBusy(true);
    setActionError("");
    try {
      if (kind === "approve") {
        await tourReviewService.approve(tourId, { note: noteBody(), criteria: criteriaBody() });
      } else if (kind === "changes") {
        await tourReviewService.requestChanges(tourId, { note: noteBody(), criteria: criteriaBody(), notes: notesBody() });
      } else {
        await tourReviewService.reject(tourId, {
          note: noteBody(), criteria: criteriaBody(), notes: notesBody(),
          reason: reasons.length ? reasons.join(",") : null,
          otherReason: reasons.includes("OTHER") ? otherReason : null,
        });
      }
      setDone(kind);
    } catch (err) {
      const issues = err?.payload?.data;
      setActionError(Array.isArray(issues)
        ? `${err.message}: ${issues.map((i) => `${STEP_LABEL[i.step] || i.step} – ${i.message}`).join("; ")}`
        : err?.message || "Thao tác thất bại.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="py-24 flex justify-center gap-2 text-slate-500 text-sm"><Loader2 size={18} className="animate-spin" />Đang tải tour…</div>;
  if (error || !tour) return <div className="py-24 text-center text-sm font-bold text-rose-600">{error || "Không tìm thấy tour."}</div>;

  const meta = TOUR_STATUS[tour.status] || TOUR_STATUS.DRAFT;
  const history = review?.history || [];
  const lastSubmit = history.slice().reverse().find((h) => h.action === "SUBMITTED");
  const submitterName = tour.createdByName || lastSubmit?.actorName;
  const submittedAt = tour.submittedAt || review?.submittedAt || lastSubmit?.createdAt;
  const decision = !pending ? DECISION_RESULT[review?.status] : null;

  return (
    <ReviewNotesContext.Provider value={notesCtx}>
      {confirmDialog}
      {done && <DecisionNotice kind={done} onDone={() => router.push(AFTER_DECISION_HREF)} />}
      <ModeratorAiReviewDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        tour={tour}
        canEdit={pending}
        existingNotes={notes}
        onApplyCriteria={(nextCriteria) => setCriteria(nextCriteria)}
        onAddFlagNote={(n) => notesCtx.addNote(n)}
        onJumpToIssue={(issue) => scrollTo(issue)}
        onApplyGeneralNote={(text) => setGeneralNote(text)}
        onApplyRejectionReasons={(codes) => {
          setRejectMode(true);
          setReasons(codes);
        }}
      />
      {/* 2 cột cuộn độc lập. Trái: thanh tab + mục lục đứng yên, tiêu đề/banner cuộn cùng nội dung để tối đa vùng đọc. Phải: cột tổng hợp / xem trước đứng yên. */}
      <div className={`flex-1 min-h-0 h-full grid grid-cols-1 xl:grid-cols-[1fr_360px] xl:grid-rows-[minmax(0,1fr)] gap-4 overflow-y-auto xl:overflow-hidden ${SCROLL}`}>
        <div className="min-w-0 xl:min-h-0 xl:h-full flex flex-col gap-2.5">
        {/* Thanh điều hướng cố định gọn nhẹ: nút Quay lại + Tab chính, hàng 2 là Mục lục hồ sơ có ScrollSpy */}
        <div className="shrink-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => router.push("/moderator/tours")} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer shrink-0" aria-label="Quay lại"><ArrowLeft size={16} /></button>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              {[["content", "Nội dung tour", FileText], ["preview", "Xem trước phía khách", Eye], ["history", "Lịch sử kiểm duyệt", History]].map(([k, l, Icon]) => (
                <button key={k} type="button" onClick={() => setTab(k)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    tab === k
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 hover:bg-white/80 hover:text-slate-900"
                  }`}>
                  <Icon size={13} />{l}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-col items-end">
              <button
                type="button"
                onClick={() => setAiDrawerOpen((v) => !v)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shadow-2xs ${
                  aiDrawerOpen
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                }`}
              >
                <Sparkles size={13} /> Trợ lý AI kiểm duyệt
              </button>
              <span className="mt-0.5 text-[10px] font-medium text-slate-500">
                Hỗ trợ rà soát &amp; đánh giá sơ bộ
              </span>
            </div>
          </div>

          {(tab === "content" || tab === "preview") && (
            <nav aria-label="Mục lục hồ sơ tour" className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2 py-1.5 shadow-2xs">
              {[
                ["BASIC_INFO", "1. Thông tin"],
                ["PRICING", "2. Giá vé"],
                ["STOPS", `3. Điểm đến (${(tour.stops || []).length})`],
                ["ITINERARY", "4. Lịch trình"],
                ["SCHEDULE", "5. Khởi hành"],
              ].map(([stepKey, secLabel]) => {
                const stepFlags = notes.filter((n) => n.step === stepKey).length;
                const isActive = activeSection === stepKey;
                return (
                  <button
                    key={stepKey}
                    type="button"
                    onClick={() => jumpToSection(`sec-${stepKey}`)}
                    aria-current={isActive ? "true" : undefined}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      isActive
                        ? "border-indigo-600 bg-indigo-50 text-indigo-800 shadow-2xs"
                        : "border-transparent bg-slate-50 text-slate-600 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <span>{secLabel}</span>
                    {stepFlags > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-500 px-1.5 py-px text-[10px] font-extrabold text-white">
                        {stepFlags}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => jumpToSection("sec-NOTES")}
                aria-current={activeSection === "NOTES" ? "true" : undefined}
                className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  notes.length > 0
                    ? "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100"
                    : activeSection === "NOTES"
                      ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                      : "border-transparent bg-slate-50 text-slate-500 hover:bg-slate-100"
                }`}
              >
                <Flag size={11} className={notes.length > 0 ? "text-orange-600" : "text-slate-400"} />
                <span>Ghi chú ({notes.length})</span>
              </button>
            </nav>
          )}
        </div>

          <div ref={scrollRef} className={`min-w-0 xl:flex-1 xl:min-h-0 xl:overflow-y-auto xl:pr-1 pb-6 space-y-3 ${SCROLL}`}>
            {/* Tiêu đề & banner nằm trong vùng cuộn để khi đọc sâu có tối đa diện tích màn hình */}
            <header className="rounded-xl border border-slate-200/90 bg-white px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px] font-bold text-teal-700 uppercase tracking-wide">Thẩm định tour</p>
                  {tour.visibility === "SPECIFIC_USER" && (
                    <span className="inline-flex items-center gap-1 rounded bg-teal-100 text-teal-800 px-2 py-0.5 text-[10px] font-bold">
                      <Sparkles size={11} /> Tour riêng theo yêu cầu
                    </span>
                  )}
                </div>
                <h1 className="mt-0.5 text-lg font-bold text-slate-900 break-words">{tour.title}</h1>
                {(submitterName || submittedAt || !pending) && (
                  <p className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {submitterName && <span>Người gửi: <b className="text-slate-700">{submitterName}</b></span>}
                    {submitterName && submittedAt && <span aria-hidden>·</span>}
                    {submittedAt && <span>Gửi lúc {fmt(submittedAt)}</span>}
                    {!pending && (
                      <>
                        {(submitterName || submittedAt) && <span aria-hidden>·</span>}
                        <span className="text-slate-500">
                          {decision ? "Đã kiểm duyệt (chỉ xem kết quả gần nhất)" : "Không ở trạng thái Chờ duyệt (chỉ xem)"}
                        </span>
                      </>
                    )}
                  </p>
                )}
              </div>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${meta.cls}`}>{meta.label}</span>
            </header>

            {tour.visibility === "SPECIFIC_USER" && (
              <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/70 text-xs text-teal-900 flex items-start gap-3">
                <div className="p-1.5 rounded-lg bg-teal-100 text-teal-800 shrink-0 mt-0.5">
                  <Lock size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-teal-950 flex items-center gap-1.5">
                    Tour được thiết kế riêng theo yêu cầu của khách hàng
                    {tour.tourRequestId && <span className="text-xs font-normal text-teal-700 font-mono">(Mã yêu cầu: #{tour.tourRequestId})</span>}
                  </p>
                  <p className="mt-1 text-slate-700 break-words">
                    Tour này chỉ mở quyền xem và đặt mua cho duy nhất tài khoản:{" "}
                    <b className="font-semibold text-teal-900 underline [overflow-wrap:anywhere]">{tour.specificUserEmail || "Chưa có email"}</b>.
                    Khi bạn duyệt, hệ thống sẽ tự động gửi thông báo trực tiếp đến khách hàng này.
                  </p>
                </div>
              </div>
            )}

            {/* Tab "Xem trước": cột trái vẫn hiện nội dung để đối chiếu, điện thoại nằm ở cột phải */}
            {(tab === "content" || tab === "preview") && (
              <>
                {pending && <p className="text-[11px] text-slate-500 mb-2.5">Bấm nút lá cờ ở góc phải mỗi mục để <b>Gắn cờ / Ghi chú</b>. Mục bị gắn cờ hiển thị viền cam và đếm trên thanh mục lục.</p>}
                <TourContentView
                  tour={tour}
                  Block={FlaggableBlock}
                  storyPanel={false}
                  moderationMode
                  flaggedNotes={notes}
                  activeStopIdx={activeStopIdx}
                  onActiveStopIdxChange={setActiveStopIdx}
                />

                {/* Ghi chú gắn cờ — cuối nội dung tour */}
                <section id="sec-NOTES" className="mt-5 rounded-2xl border border-slate-200 bg-white px-4 py-3 space-y-2 scroll-mt-16">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Flag size={14} className="text-orange-500" />Ghi chú ({notes.length})</h3>
                  {notes.length === 0 ? (
                    <p className="text-[11px] text-slate-400">{pending ? "Chưa có ghi chú. Gắn cờ trên khối nội dung để thêm." : "Lần duyệt này không có ghi chú gắn cờ."}</p>
                  ) : (
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                      {notes.map((n) => (
                        <li key={n.localId}>
                          <button type="button" onClick={() => scrollTo(n)} title="Đi tới khối nội dung này"
                            className="w-full h-full text-left p-2 rounded-lg border border-orange-200 bg-orange-50/60 hover:bg-orange-50 text-xs cursor-pointer">
                            <span className="block font-bold text-orange-800">{n.label}</span>
                            <span className="block text-slate-700">{n.note}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
            {tab === "history" && (
              <ol className="space-y-2.5">
                {(review?.history || []).slice().reverse().map((h, i) => {
                  const info = describeHistory(h, submitterName);
                  const noteBody = h.note && !info.hideAutoNote ? readableNote(h.note) : "";
                  return (
                    <li key={i} className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs space-y-2 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${info.badge.cls}`}>
                            {info.badge.label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {statusLabel(h.fromStatus)} → {statusLabel(h.toStatus)}
                          </span>
                        </div>
                        <span className="text-[11px] font-medium text-slate-400 tabular-nums">{fmt(h.createdAt)}</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{info.summary}</p>
                      {h.reason && (
                        <div className="rounded-lg bg-rose-50/70 border border-rose-200/80 px-3 py-2 text-rose-800 whitespace-pre-line break-words">
                          <span className="font-bold">Lý do từ chối: </span>
                          {reasonText(h.reason)}
                          {h.otherReason ? ` (${h.otherReason})` : ""}
                        </div>
                      )}
                      {noteBody && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-3 py-2 text-slate-700 whitespace-pre-line break-words leading-relaxed">
                          <span className="font-bold text-slate-800">{info.noteLabel}: </span>
                          {noteBody}
                        </div>
                      )}
                    </li>
                  );
                })}
                {!(review?.history || []).length && <p className="text-xs text-slate-400">Chưa có lịch sử kiểm duyệt.</p>}
              </ol>
            )}
          </div>
        </div>

          {/* Cột phải: cho phép cuộn dọc khi màn hình thấp để không bao giờ bị cắt nút thao tác */}
          <aside className={`flex flex-col gap-3 xl:min-h-0 xl:h-full xl:overflow-y-auto xl:pr-0.5 pb-6 xl:pb-2 ${SCROLL}`}>
            {tab === "preview" ? (
              <CustomerPreview tour={tour} />
            ) : (
            <>
            <div className="shrink-0 rounded-2xl border border-slate-200 bg-white px-4 py-3 space-y-1.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{pending ? "Tiêu chí kiểm duyệt" : "Kết quả tiêu chí"}</h3>
                <div className="flex items-center gap-2">
                  {pending && passed < REVIEW_CRITERIA.length && (
                    <button
                      type="button"
                      onClick={markAllPassed}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                    >
                      <CheckCheck size={12} /> Đạt tất cả
                    </button>
                  )}
                  <span className={`text-xs font-extrabold tabular-nums ${passed >= CRITERIA_MIN_TO_APPROVE ? "text-emerald-700" : "text-slate-500"}`}>
                    Đạt {passed}/5
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {pending
                  ? <>Đánh giá đủ 5 tiêu chí. Cần đạt đủ {CRITERIA_MIN_TO_APPROVE}/5 để duyệt. Bấm <Info size={10} className="inline -mt-0.5" /> để xem mô tả.</>
                  : answered ? "Các tiêu chí đã đánh giá ở lần duyệt gần nhất." : "Lần duyệt gần nhất chưa có đánh giá tiêu chí."}
              </p>
              {REVIEW_CRITERIA.map((c) => (
                <div key={c.key} className="px-2 py-1.5 rounded-lg border border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    {/* Ô nhỏ: bấm để hiện / ẩn mô tả tiêu chí */}
                    <button type="button" onClick={() => setOpenHint((k) => (k === c.key ? null : c.key))}
                      aria-expanded={openHint === c.key} title="Xem mô tả tiêu chí"
                      className="min-w-0 flex items-center gap-1 text-left text-xs font-bold text-slate-800 hover:text-teal-700 cursor-pointer">
                      <span className="truncate">{c.label}</span>
                      <Info size={12} className={`shrink-0 transition-colors ${openHint === c.key ? "text-teal-600" : "text-slate-400"}`} />
                    </button>
                    <div className="flex gap-1 shrink-0">
                      <button type="button" disabled={!pending} onClick={() => setCriteria((p) => ({ ...p, [c.key]: true }))}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-0.5 ${pending ? "cursor-pointer" : "cursor-default"} ${criteria[c.key] === true ? "bg-emerald-600 text-white" : `bg-slate-100 text-slate-500 ${pending ? "" : "opacity-40"}`}`}>
                        <CheckCircle2 size={11} />Đạt
                      </button>
                      <button type="button" disabled={!pending} onClick={() => setCriteria((p) => ({ ...p, [c.key]: false }))}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-0.5 ${pending ? "cursor-pointer" : "cursor-default"} ${criteria[c.key] === false ? "bg-rose-600 text-white" : `bg-slate-100 text-slate-500 ${pending ? "" : "opacity-40"}`}`}>
                        <XCircle size={11} />Không
                      </button>
                    </div>
                  </div>
                  {openHint === c.key && (
                    <p className="mt-1.5 px-2 py-1.5 rounded-md bg-teal-50/70 text-[11px] text-teal-900 leading-relaxed animate-in fade-in slide-in-from-top-2 duration-150">
                      {c.hint}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {decision && (
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 space-y-2 min-h-0 overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Quyết định kiểm duyệt</h3>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 ${decision.cls}`}>
                    <decision.Icon size={12} />{decision.label}
                  </span>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-slate-500">Người duyệt</dt>
                  <dd className="font-bold text-slate-800 truncate">{review.reviewerName || "—"}</dd>
                  <dt className="text-slate-500">Thời gian</dt>
                  <dd className="text-slate-800">{fmt(review.reviewedAt) || "—"}</dd>
                  {review.reason && (<>
                    <dt className="text-slate-500">Lý do</dt>
                    <dd className="text-rose-700">{reasonText(review.reason)}{review.otherReason ? ` (${review.otherReason})` : ""}</dd>
                  </>)}
                </dl>
                {review.decisionNote && (
                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <p className="text-[11px] font-bold text-slate-500 mb-0.5">Ghi chú chung</p>
                    <p className="text-xs text-slate-700 whitespace-pre-line break-words">{review.decisionNote}</p>
                  </div>
                )}
              </div>
            )}

            {pending && (
              <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2">
                {/* Ghi chú chung: cao cố định, không kéo giãn → cột không tràn màn hình; bộ đếm nằm dưới ô */}
                <LimitedField as="textarea" counter="always" rows={2} limit={GENERAL_NOTE_MAX} value={generalNote}
                  onChange={(e) => setGeneralNote(e.target.value)} placeholder="Ghi chú chung (không bắt buộc)"
                  className={`block w-full h-[60px] resize-none overflow-y-auto px-2.5 py-2 rounded-lg border border-slate-200 text-xs leading-snug text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 ${SCROLL}`} />

                {rejectMode && (
                  <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50/50 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold text-rose-700">Lý do từ chối (chọn mã hoặc nhập ghi chú chung)</p>
                      <button
                        type="button"
                        onClick={() => setRejectMode(false)}
                        aria-label="Đóng khung lý do từ chối"
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:bg-white hover:text-slate-800 cursor-pointer"
                      >
                        <X size={12} /> Đóng
                      </button>
                    </div>
                    <RejectReasons value={reasons} onChange={setReasons} other={otherReason} onOther={setOtherReason} />
                  </div>
                )}

                {actionError && <p className="text-[11px] font-bold text-rose-600 flex items-start gap-1"><AlertTriangle size={12} className="mt-px shrink-0" />{actionError}</p>}

                <button type="button" disabled={!canApprove || busy} onClick={() => runAction("approve")}
                  title={notes.length ? "Còn ghi chú lỗi — hãy gửi yêu cầu chỉnh sửa" : !answered ? "Đánh giá đủ 5 tiêu chí" : passed < CRITERIA_MIN_TO_APPROVE ? `Cần đạt đủ ${CRITERIA_MIN_TO_APPROVE}/5 tiêu chí` : ""}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <BadgeCheck size={15} />} Đồng ý
                </button>
                {notes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => jumpToSection("sec-NOTES")}
                    className="w-full flex items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-orange-800 hover:bg-orange-100 transition cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1"><Flag size={11} /> Có {notes.length} ghi chú gắn cờ</span>
                    <span className="underline">Xem ngay</span>
                  </button>
                )}
                {showRequestChanges && (
                  <button type="button" disabled={!canRequest || busy} onClick={() => runAction("changes")}
                    className="w-full py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer">
                    <MessageSquareWarning size={15} /> Gửi yêu cầu sửa đổi
                  </button>
                )}
                {answered && notes.length === 0 && (
                  <p className="text-[11px] text-slate-500 -mt-1.5">
                    {showRequestChanges
                      ? <>Cần lưu ít nhất 1 <b>Gắn cờ / Ghi chú</b> ở mục đang mở (ghi chú chung không tính).</>
                      : <>Muốn yêu cầu chỉnh sửa? Bấm nút lá cờ ở góc phải từng mục bên trái để gắn cờ và ghi chú.</>}
                  </p>
                )}
                {!rejectMode ? (
                  <button type="button" onClick={() => setRejectMode(true)}
                    className="w-full py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <Ban size={15} /> Từ chối…
                  </button>
                ) : (
                  <button type="button" disabled={!canReject || busy} onClick={() => runAction("reject")}
                    className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer">
                    <Ban size={15} /> Xác nhận từ chối
                  </button>
                )}
                {!answered && <p className="text-[11px] text-slate-500">Hãy đánh giá đủ 5 tiêu chí để mở các nút thao tác.</p>}
              </div>
            )}
            </>
            )}
          </aside>
      </div>
    </ReviewNotesContext.Provider>
  );
}
