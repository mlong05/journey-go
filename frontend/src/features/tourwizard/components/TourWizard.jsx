"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, AlertCircle, Loader2, CloudOff, CheckCircle2, RotateCw, Save, Flag, ChevronRight, Sparkles } from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useProviderAi, AiTourBadge } from "@/features/providerai";
import { useTourDraft, issuesForStep } from "../hooks/useTourDraft";
import { providerTourService, catalogService, extractIssues } from "../services/providerTourService";
import { WIZARD_STEPS, TOUR_STATUS, CONTENT_EDITABLE, PRICING_EDITABLE, STEP_LABEL, formatReviewField } from "../constants";
import TourStatusBanner from "./TourStatusBanner";
import BasicInfoStep from "./steps/BasicInfoStep";
import PricingStep from "./steps/PricingStep";
import StopsStep from "./steps/StopsStep";
import ItineraryStep from "./steps/ItineraryStep";
import ScheduleStep from "./steps/ScheduleStep";
import ReviewStep from "./steps/ReviewStep";
import StepNumber from "./StepNumber";
import {
  extractNoteFingerprint,
  getOrInitRevisionBaseline,
  noteKey,
  useRevisionJump,
} from "./RevisionHighlight";

const timeText = (d) => (d ? d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "");

function SaveIndicator({ saveState, lastSavedAt, saveError, onRetry }) {
  if (saveState === "saving" || saveState === "pending") {
    return <span className="text-xs font-semibold text-slate-500 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" />Đang lưu…</span>;
  }
  if (saveState === "error") {
    return (
      <span className="text-xs font-bold text-rose-600 inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 max-w-md text-right" title={saveError}>
        <CloudOff size={13} />Chưa lưu được
        <button type="button" onClick={onRetry} className="underline inline-flex items-center gap-0.5 cursor-pointer"><RotateCw size={11} />Thử lại</button>
        {/* Hiện luôn lý do để đối tác biết cần sửa gì (trước chỉ hiện khi rê chuột) */}
        {saveError && <span className="basis-full text-[11px] font-semibold text-rose-500 line-clamp-2">{saveError}</span>}
      </span>
    );
  }
  if (!lastSavedAt) return null;
  return <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5"><CheckCircle2 size={13} />Đã lưu lúc {timeText(lastSavedAt)}</span>;
}

const AFTER_SUBMIT_HREF = "/provider/tours";

/**
 * Hộp thông báo "gửi tour thành công" giữa màn hình (render qua Portal để luôn nổi trên toàn bộ giao diện).
 * Có hiệu ứng pop-up bật nhẹ, vòng lan tỏa và nét vẽ dấu tích thành công.
 */
function SubmittedNotice({ tourTitle, onDone, onStay }) {
  const [navigating, setNavigating] = useState(false);

  const handleGo = () => {
    if (navigating) return;
    setNavigating(true);
    onDone();
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[3px] jg-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submitted-tour-title"
    >
      <div
        role="status"
        aria-live="polite"
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-100 p-6 sm:p-7 text-center space-y-4 jg-popup-spring"
      >
        <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-emerald-400/40 jg-ring-pulse" aria-hidden="true" />
          <div className="relative w-16 h-16 rounded-full bg-emerald-600 ring-8 ring-emerald-50 flex items-center justify-center shadow-lg shadow-emerald-600/25">
            <svg viewBox="0 0 24 24" className="w-8 h-8 text-white" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 13l4 4L19 7" className="jg-check-draw" />
            </svg>
          </div>
        </div>

        <div className="space-y-1.5">
          <h2 id="submitted-tour-title" className="text-lg font-bold text-slate-900">
            Gửi duyệt tour thành công!
          </h2>
          {tourTitle && (
            <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl px-3 py-1.5 inline-block max-w-full truncate">
              {tourTitle}
            </p>
          )}
          <p className="text-sm text-slate-600 leading-relaxed pt-1">
            Tour đã được gửi cho kiểm duyệt viên và chuyển sang trạng thái <b>Chờ duyệt</b>. Bạn sẽ nhận thông báo và email ngay khi có kết quả.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={navigating}
            onClick={onStay}
            className="sm:flex-1 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition cursor-pointer disabled:opacity-50"
          >
            Xem lại tour
          </button>
          <button
            type="button"
            disabled={navigating}
            onClick={handleGo}
            className="sm:flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-70 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] cursor-pointer disabled:cursor-wait"
          >
            {navigating ? (
              <>
                <Loader2 size={15} className="animate-spin" /> Đang chuyển…
              </>
            ) : (
              <>
                Về danh sách tour <ArrowRight size={15} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Màn hình tạo / sửa tour theo bước của Đối tác. */
export default function TourWizard({ tourId, initialStep }) {
  const router = useRouter();
  const draft = useTourDraft(tourId);
  const { tour, loading, loadError, issues, saveState, saveError, lastSavedAt, queueSave, flush, retry, setTour, refreshIssues, reload } = draft;
  const [step, setStep] = useState(initialStep && WIZARD_STEPS.some((s) => s.key === initialStep) ? initialStep : "BASIC_INFO");
  const [focusStop, setFocusStop] = useState(null);
  const [regions, setRegions] = useState([]);
  const [themes, setThemes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [savingDraftBtn, setSavingDraftBtn] = useState(false);
  const [draftJustSaved, setDraftJustSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState("success");
  const [submitted, setSubmitted] = useState(false);
  const [revisionTarget, setRevisionTarget] = useState(null);
  const [liveOverrides, setLiveOverrides] = useState({});
  const [syncVersion, setSyncVersion] = useState(0);
  const [confirmedSteps, setConfirmedSteps] = useState(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem(`jg_wizard_confirmed_${tourId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  });
  const { confirm, confirmDialog } = useConfirm();
  const providerAi = useProviderAi();
  const registerActiveTour = providerAi?.registerActiveTour;
  const unregisterActiveTour = providerAi?.unregisterActiveTour;
  // Ô nội dung bước tự cuộn (layout đối tác khóa cuộn của trang) — dùng để cuộn về đầu khi đổi bước.
  const contentRef = useRef(null);
  // Ghi nhớ người dùng đã bấm "Lưu nháp" chủ động và chưa có chỉnh sửa mới ⇒ rời trang không hỏi lại.
  const draftConfirmedRef = useRef(false);
  const noticeTimerRef = useRef(null);
  const savedBadgeTimerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(noticeTimerRef.current);
    clearTimeout(savedBadgeTimerRef.current);
  }, []);

  const handleQueueSave = (stepKey, body, onSaved) => {
    draftConfirmedRef.current = false;
    setDraftJustSaved(false);
    if (body && typeof body === "object") {
      setLiveOverrides((prev) => ({ ...prev, [stepKey]: body }));
    }
    queueSave(stepKey, body, onSaved);
  };

  const handleSaveDraft = async () => {
    setSavingDraftBtn(true);
    setNotice("");
    try {
      const ok = await flush();
      if (ok) {
        draftConfirmedRef.current = true;
        setDraftJustSaved(true);
        setNoticeTone("success");
        setNotice("Đã lưu bản nháp thành công. Bạn có thể thoát và quay lại chỉnh sửa bất cứ lúc nào.");
        clearTimeout(noticeTimerRef.current);
        clearTimeout(savedBadgeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => setNotice(""), 4000);
        savedBadgeTimerRef.current = setTimeout(() => setDraftJustSaved(false), 2500);
      } else {
        setNoticeTone("error");
        setNotice(saveError || "Chưa lưu được bản nháp. Vui lòng kiểm tra lại rồi thử lại.");
      }
    } finally {
      setSavingDraftBtn(false);
    }
  };
  // Tải trước danh sách tour để sau khi gửi duyệt chuyển trang gần như tức thì.
  useEffect(() => { router.prefetch(AFTER_SUBMIT_HREF); }, [router]);
  // Cache Components giữ state trang khi điều hướng (React <Activity>): gửi duyệt xong rồi mở lại tour
  // thì hộp "đã gửi" hiện lại và tự chuyển trang. Xoá cờ ngay khi trang bị ẩn.
  useLayoutEffect(() => {
    if (!submitted) return undefined;
    return () => setSubmitted(false);
  }, [submitted]);
  const focusSeq = useRef(0); // mã duy nhất cho mỗi lần nhảy tới một điểm đến
  const leaveRef = useRef(null); // hàm rời trang mới nhất (cho trình nghe click link)
  const leavingRef = useRef(false); // đang hỏi xác nhận rời trang

  useEffect(() => {
    catalogService.regions().then(setRegions).catch(() => {});
    catalogService.themes().then(setThemes).catch(() => {});
  }, []);

  // Đồng bộ tour đang mở với Trợ lý AI Đối tác để giữ ngữ cảnh khi review & áp dụng gợi ý 1-click.
  useEffect(() => {
    if (!registerActiveTour || !tour?.tourId) return undefined;
    registerActiveTour(
      tour,
      step,
      (updatedTour) => {
        setTour(updatedTour);
        setLiveOverrides({});
        setSyncVersion((v) => v + 1);
        refreshIssues();
        setNoticeTone("success");
        setNotice("Đã áp dụng gợi ý của AI vào bản nháp tour.");
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => setNotice(""), 3500);
      },
      flush,
    );
    return undefined;
  }, [registerActiveTour, tour, step, setTour, refreshIssues, flush]);

  useEffect(() => () => {
    unregisterActiveTour?.();
  }, [unregisterActiveTour]);

  const status = tour?.status;
  const contentReadOnly = !CONTENT_EDITABLE.includes(status);
  const pricingReadOnly = !PRICING_EDITABLE.includes(status);
  const isLive = status === "PUBLISHED";
  const stepIndex = WIZARD_STEPS.findIndex((s) => s.key === step);

  const stepState = useMemo(() => {
    const map = {};
    WIZARD_STEPS.forEach((s) => {
      map[s.key] = issuesForStep(issues, s.key).filter((i) => s.key !== "REVIEW" || i.field !== "contentRightsConfirmed").length;
    });
    return map;
  }, [issues]);
  const [gateNotice, setGateNotice] = useState("");
  const [checking, setChecking] = useState(false);

  // Các bước người dùng đã bấm "Tiếp tục" / kiểm tra — với Bản nháp mới, chỉ hiện lỗi sau khi người dùng thử đi tiếp.
  const [attemptedSteps, setAttemptedSteps] = useState(() => new Set());
  const isDraft = status === "DRAFT";
  const stepShowsErrors = (key) => !isDraft || attemptedSteps.has(key);
  const revisionNotes = useMemo(
    () => (status === "CHANGES_REQUESTED" ? (tour?.latestReview?.notes || []) : []),
    [status, tour?.latestReview?.notes],
  );
  const revisionDecisionNote = status === "CHANGES_REQUESTED" ? (tour?.latestReview?.decisionNote || "").trim() : "";

  const liveTour = useMemo(() => {
    if (!tour) return null;
    let merged = { ...tour };
    if (liveOverrides.BASIC_INFO) merged = { ...merged, ...liveOverrides.BASIC_INFO };
    if (liveOverrides.PRICING) merged = { ...merged, ...liveOverrides.PRICING };
    if (liveOverrides.ITINERARY) merged = { ...merged, ...liveOverrides.ITINERARY };
    if (liveOverrides.SCHEDULE) merged = { ...merged, ...liveOverrides.SCHEDULE };
    if (liveOverrides.STOPS) merged = { ...merged, ...liveOverrides.STOPS };
    return merged;
  }, [tour, liveOverrides]);

  const revisionBaseline = useMemo(
    () => (status === "CHANGES_REQUESTED" && revisionNotes.length > 0
      ? getOrInitRevisionBaseline(tour, revisionNotes)
      : {}),
    [status, tour, revisionNotes],
  );

  const editedNotesMap = useMemo(() => {
    if (status !== "CHANGES_REQUESTED" || !revisionNotes.length || !liveTour) return {};
    const map = {};
    for (const n of revisionNotes) {
      const k = noteKey(n);
      const base = revisionBaseline[k];
      const current = extractNoteFingerprint(liveTour, n);
      map[k] = base !== undefined && current !== base;
    }
    return map;
  }, [status, revisionNotes, liveTour, revisionBaseline]);

  const editedTotal = useMemo(
    () => revisionNotes.filter((n) => Boolean(editedNotesMap[noteKey(n)])).length,
    [revisionNotes, editedNotesMap],
  );
  const panelAllEdited = revisionNotes.length > 0 && editedTotal === revisionNotes.length;
  const panelPartialEdited = editedTotal > 0 && editedTotal < revisionNotes.length;

  const goTo = async (key, stopIndex = null, field = null, stopId = null) => {
    await flush();
    setStep(key);
    setGateNotice("");
    if (field) {
      const nonce = (focusSeq.current += 1);
      setRevisionTarget({ step: key, field, stopIndex, stopId, nonce });
      setFocusStop(stopIndex != null ? { index: stopIndex, field, nonce } : null);
    } else {
      setRevisionTarget(null);
      setFocusStop(stopIndex != null ? { index: stopIndex, nonce: (focusSeq.current += 1) } : null);
      contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  useRevisionJump(contentRef, revisionTarget && revisionTarget.step !== "STOPS" ? revisionTarget : null);

  /** Số lỗi của một bước (bỏ ô xác nhận bản quyền — chỉ tích ở bước cuối khi gửi). */
  const countStepIssues = (list, key) =>
    issuesForStep(list, key).filter((i) => key !== "REVIEW" || i.field !== "contentRightsConfirmed").length;

  const gated = CONTENT_EDITABLE.includes(status);
  const unconfirmedSteps = useMemo(
    () => (gated
      ? WIZARD_STEPS.slice(0, -1)
        .map((s, i) => ({ ...s, num: i + 1 }))
        .filter((s) => !confirmedSteps.has(s.key) || stepState[s.key] > 0)
      : []),
    [gated, confirmedSteps, stepState],
  );

  /**
   * Nút "Tiếp tục" (góc dưới phải): lưu + kiểm tra CHỈ bước hiện tại.
   * Hợp lệ thì đánh dấu bước hiện tại đã xác nhận (tích xanh) rồi sang bước kế tiếp.
   */
  const handleContinue = async () => {
    const nextStep = WIZARD_STEPS[stepIndex + 1];
    if (!nextStep) return;
    if (!gated) return goTo(nextStep.key);

    setChecking(true);
    try {
      const saved = await flush();
      if (!saved) {
        setGateNotice("Còn thay đổi chưa lưu được. Vui lòng bấm \"Thử lại\" rồi tiếp tục.");
        return;
      }
      let fresh = issues;
      try {
        fresh = await providerTourService.validate(tourId);
        draft.setIssues(fresh);
      } catch {
        /* không kiểm tra được thì dùng kết quả gần nhất */
      }
      const stepIssues = issuesForStep(fresh, step).filter(
        (i) => step !== "REVIEW" || i.field !== "contentRightsConfirmed",
      );
      if (stepIssues.length > 0) {
        setAttemptedSteps((prev) => new Set(prev).add(step));
        setGateNotice({
          title: `Vui lòng điền đầy đủ các trường còn thiếu ở bước "${WIZARD_STEPS[stepIndex].label}" trước khi tiếp tục.`,
          details: [...new Set(stepIssues.map((i) => i.message).filter(Boolean))],
        });
        contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setConfirmedSteps((prev) => {
        const next = new Set(prev);
        next.add(step);
        try {
          window.localStorage.setItem(`jg_wizard_confirmed_${tourId}`, JSON.stringify([...next]));
        } catch {
          /* bỏ qua lỗi lưu localStorage */
        }
        return next;
      });
      await goTo(nextStep.key);
    } finally {
      setChecking(false);
    }
  };

  const jumpToIssue = (issue) => {
    const key = issue.step === "ACCOUNT" ? "REVIEW" : issue.step;
    goTo(key, issue.stopIndex);
  };

  /**
   * Rời trang tạo tour: lưu ngay thay đổi đang chờ, rồi hỏi xác nhận nếu tour chưa gửi duyệt
   * (vẫn ở Bản nháp / Cần chỉnh sửa) hoặc còn thay đổi chưa lưu được.
   */
  const leaveTo = async (href) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    try {
      const ok = await flush();
      if (!ok) {
        const leave = await confirm({ tone: "warning", icon: "warning", title: "Còn thay đổi chưa lưu",
          description: "Một số thay đổi chưa lưu được lên máy chủ. Rời trang sẽ mất các thay đổi này.", confirmLabel: "Vẫn rời trang" });
        if (!leave) return;
      } else if (CONTENT_EDITABLE.includes(status) && !draftConfirmedRef.current) {
        const leave = await confirm({
          tone: "warning", icon: "warning", title: "Bạn có chắc chắn muốn thoát?",
          subject: tour?.title || "Tour chưa đặt tên",
          description: status === "CHANGES_REQUESTED"
            ? "Tour chưa được gửi duyệt lại. Các thay đổi đã được lưu, tour vẫn ở trạng thái Cần chỉnh sửa."
            : "Tour chưa được gửi duyệt và sẽ được lưu ở trạng thái Bản nháp. Bạn có thể quay lại hoàn thiện sau.",
          confirmLabel: "Thoát", cancelLabel: "Ở lại tiếp tục",
        });
        if (!leave) return;
      }
      router.push(href);
    } finally {
      leavingRef.current = false;
    }
  };
  const backToList = () => leaveTo("/provider/tours");

  // Bấm link khác trong trang (thanh bên, logo…) cũng đi qua hộp xác nhận.
  useEffect(() => { leaveRef.current = leaveTo; });
  useEffect(() => {
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      leaveRef.current?.(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true); // capture: chạy trước điều hướng của next/link
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  const handleSubmit = async (confirmed) => {
    const ok = await flush();
    if (!ok) throw new Error("Còn thay đổi chưa lưu được, vui lòng bấm Thử lại trước khi gửi.");
    try {
      const saved = await providerTourService.submit(tourId, confirmed);
      setTour(saved);
      setSubmitted(true);
      refreshIssues();
      return null;
    } catch (err) {
      const list = extractIssues(err);
      if (list) {
        draft.setIssues(list);
        return list;
      }
      throw err;
    }
  };

  const runAction = async (fn, message) => {
    setBusy(true);
    setNotice("");
    try {
      const res = await fn();
      if (res?.tourId && res.tourId !== Number(tourId)) {
        router.push(`/provider/tours/${res.tourId}/edit`);
        return;
      }
      if (res) setTour(res);
      setNoticeTone("success");
      setNotice(message);
    } catch (err) {
      setNoticeTone("error");
      setNotice(err?.message || "Thao tác thất bại.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="py-24 flex items-center justify-center gap-2 text-slate-500 text-sm"><Loader2 size={18} className="animate-spin" />Đang tải tour…</div>;
  }
  if (loadError || !tour) {
    return (
      <div className="py-24 text-center space-y-3">
        <p className="text-sm font-bold text-rose-600">{loadError || "Không tìm thấy tour."}</p>
        <button type="button" onClick={reload} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Tải lại</button>
      </div>
    );
  }

  const meta = TOUR_STATUS[status] || TOUR_STATUS.DRAFT;
  const common = { tour, issues };

  return (
    <div className="flex-1 min-h-0 h-full flex flex-col gap-4">
      {confirmDialog}
      {submitted && (
        <SubmittedNotice
          tourTitle={tour.title}
          onDone={() => { router.push(AFTER_SUBMIT_HREF); }}
          onStay={() => setSubmitted(false)}
        />
      )}
      {/* Header */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={backToList} className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 transition active:scale-[0.96] cursor-pointer" aria-label="Về danh sách tour">
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wide">Tạo tour – {WIZARD_STEPS.length} bước</p>
            <h1 className={`text-lg font-bold truncate ${tour.title ? "text-slate-900" : "text-slate-400 italic"}`}>{tour.title || "Tour chưa đặt tên"}</h1>
          </div>
          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${meta.cls}`}>{meta.label}</span>
          {providerAi?.isAiTour?.(tour.tourId) && <AiTourBadge />}
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {providerAi && (
            <button
              type="button"
              onClick={() => providerAi.openDrawer("chat")}
              className="h-8 px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition active:scale-[0.98]"
            >
              <Sparkles size={13} className="text-emerald-600" /> Hỏi AI tối ưu
            </button>
          )}
          <SaveIndicator saveState={saveState} lastSavedAt={lastSavedAt} saveError={saveError} onRetry={retry} />
        </div>
      </div>

      <div className="shrink-0 empty:hidden">
        <TourStatusBanner tour={tour} busy={busy}
          onDuplicate={() => runAction(() => providerTourService.duplicate(tourId), "Đã tạo bản nháp mới")} />
      </div>
      {notice && (
        <div
          role="status"
          className={`shrink-0 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            noticeTone === "error" || saveState === "error"
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {noticeTone === "error" || saveState === "error" ? <AlertCircle size={15} className="shrink-0" /> : <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />}
          <span>{notice}</span>
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[260px_1fr] lg:grid-rows-[minmax(0,1fr)] gap-5">
        {/* Thanh tiến độ — giữ cố định, không cuộn theo nội dung */}
        <aside className="min-h-0 flex flex-col gap-3 lg:h-full lg:overflow-hidden">
          <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-2.5 space-y-2.5 shadow-2xs">
            {/* Thanh tiến trình theo bước hiện tại (khớp 100% với 6 bước tạo tour) */}
            {(() => {
              const currentStepNum = stepIndex + 1;
              const totalSteps = WIZARD_STEPS.length;
              const pct = Math.round((currentStepNum / totalSteps) * 100);
              return (
                <div className="hidden lg:block px-2 pt-1 pb-2 border-b border-slate-100">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1.5">
                    <span>Tiến trình</span>
                    <span className="tabular-nums text-emerald-700">Bước {currentStepNum}/{totalSteps}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-600 transition-all duration-300" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })()}

            <nav className="flex lg:flex-col gap-1 overflow-x-auto" aria-label="Các bước tạo tour">
              {WIZARD_STEPS.map((s, i) => {
                const active = s.key === step;
                const errors = stepShowsErrors(s.key) ? stepState[s.key] : 0;
                const stepRevNotes = revisionNotes.filter((n) => n.step === s.key);
                const revCount = stepRevNotes.length;
                const revEdited = stepRevNotes.filter((n) => Boolean(editedNotesMap[noteKey(n)])).length;
                const revAllDone = revCount > 0 && revEdited === revCount;
                const revPartial = revCount > 0 && revEdited > 0 && !revAllDone;
                const revZero = revCount > 0 && revEdited === 0;
                const done = i < WIZARD_STEPS.length - 1 && stepState[s.key] === 0 && (confirmedSteps.has(s.key) || !gated);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => goTo(s.key)}
                    disabled={checking}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left shrink-0 transition active:scale-[0.98] cursor-pointer disabled:cursor-wait ${
                      active
                        ? revZero
                          ? "bg-rose-50 text-rose-900 shadow-[inset_3px_0_0_0_#e11d48]"
                          : revPartial
                            ? "bg-amber-50 text-amber-900 shadow-[inset_3px_0_0_0_#d97706]"
                            : "bg-emerald-50 text-emerald-900 shadow-[inset_3px_0_0_0_#047857]"
                        : revZero
                          ? "border border-rose-300 bg-rose-50/70 text-rose-900 hover:bg-rose-50"
                          : revPartial
                            ? "border border-amber-300 bg-amber-50/70 text-amber-900 hover:bg-amber-50"
                            : revAllDone
                              ? "border border-emerald-200 bg-emerald-50/60 text-emerald-900 hover:bg-emerald-50"
                              : "hover:bg-slate-50 text-slate-600"
                    }`}
                  >
                    <StepNumber
                      n={i + 1}
                      showDoneBadge={false}
                      status={active ? (errors || revZero ? "error" : revPartial ? "idle" : "active") : errors || revZero ? "error" : done || revAllDone ? "done" : "idle"}
                    />
                    <span className="text-xs font-bold whitespace-nowrap">
                      <span className="hidden sm:inline">{s.label}</span><span className="sm:hidden">{s.short}</span>
                    </span>
                    {revCount > 0 ? (
                      revAllDone ? (
                        <span
                          className="ml-auto inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                          title={`Đã chỉnh sửa ${revEdited}/${revCount} ghi chú`}
                        >
                          <CheckCircle2 size={9} />
                          {revCount > 1 ? `${revEdited}/${revCount}` : "Đã sửa"}
                        </span>
                      ) : revEdited > 0 ? (
                        <span
                          className="ml-auto inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums"
                          title={`Đã chỉnh sửa ${revEdited}/${revCount} ghi chú`}
                        >
                          {revEdited}/{revCount}
                        </span>
                      ) : (
                        <span
                          className="ml-auto inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                          title={`${revCount} ghi chú cần chỉnh sửa`}
                        >
                          <Flag size={9} />
                          {revCount}
                        </span>
                      )
                    ) : done ? (
                      <CheckCircle2 size={16} className="ml-auto shrink-0 text-emerald-600" aria-label="Đã xác nhận" />
                    ) : errors > 0 && !active && (
                      <span className="ml-auto text-[10px] font-bold text-rose-600 hidden lg:inline shrink-0 whitespace-nowrap">{errors} lỗi</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {(revisionNotes.length > 0 || revisionDecisionNote) && (
            <div
              className={`flex max-h-44 lg:max-h-none lg:flex-1 min-h-0 flex-col rounded-2xl border bg-white shadow-2xs overflow-hidden transition-colors ${
                panelAllEdited
                  ? "border-emerald-300"
                  : panelPartialEdited
                    ? "border-amber-300"
                    : "border-rose-200/90"
              }`}
            >
              <div
                className={`shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b transition-colors ${
                  panelAllEdited
                    ? "bg-emerald-50/80 border-emerald-100"
                    : panelPartialEdited
                      ? "bg-amber-50/80 border-amber-100"
                      : "bg-rose-50/80 border-rose-100"
                }`}
              >
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                    panelAllEdited
                      ? "text-emerald-800"
                      : panelPartialEdited
                        ? "text-amber-800"
                        : "text-rose-800"
                  }`}
                >
                  {panelAllEdited ? (
                    <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
                  ) : (
                    <Flag size={12} className={`${panelPartialEdited ? "text-amber-600" : "text-rose-600"} shrink-0`} />
                  )}
                  {panelAllEdited ? "Đã chỉnh sửa xong" : "Cần chỉnh sửa"}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {revisionNotes.length > 1 ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums border ${
                        panelAllEdited
                          ? "bg-emerald-100 border-emerald-200 text-emerald-800"
                          : panelPartialEdited
                            ? "bg-amber-100 border-amber-200 text-amber-800"
                            : "bg-rose-100 border-rose-200 text-rose-700"
                      }`}
                    >
                      {editedTotal}/{revisionNotes.length} đã sửa
                    </span>
                  ) : panelAllEdited ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 size={9} />
                      Đã chỉnh sửa
                    </span>
                  ) : (
                    <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 tabular-nums">
                      {revisionNotes.length}
                    </span>
                  )}
                </div>
              </div>
              <div
                className={`flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5 [scrollbar-width:thin] ${
                  panelAllEdited
                    ? "[scrollbar-color:#6ee7b7_transparent]"
                    : panelPartialEdited
                      ? "[scrollbar-color:#fcd34d_transparent]"
                      : "[scrollbar-color:#fda4af_transparent]"
                }`}
              >
                {revisionDecisionNote && (
                  <div className="rounded-xl bg-amber-50/90 border border-amber-200/80 px-2.5 py-2 text-[11px] text-amber-950 whitespace-pre-line break-words leading-snug">
                    <span className="font-bold">Nhận xét chung: </span>
                    {revisionDecisionNote}
                  </div>
                )}
                {revisionNotes.map((n, noteIdx) => {
                  const stopIdx = n.stopId != null ? (tour.stops || []).findIndex((s) => s.id === n.stopId) : -1;
                  const isCurrentStep = n.step === step;
                  const isEdited = Boolean(editedNotesMap[noteKey(n)]);
                  const isActiveTarget =
                    revisionTarget &&
                    revisionTarget.step === n.step &&
                    (revisionTarget.field || null) === (n.field || null) &&
                    (revisionTarget.stopId ?? null) === (n.stopId ?? null);
                  return (
                    <button
                      key={n.id ?? noteIdx}
                      type="button"
                      onClick={() => goTo(n.step, stopIdx >= 0 ? stopIdx : null, n.field || null, n.stopId ?? null)}
                      className={`w-full text-left rounded-xl border px-2.5 py-2 transition-colors cursor-pointer flex items-start gap-1.5 ${
                        isEdited
                          ? isActiveTarget
                            ? "border-emerald-400 bg-emerald-50 ring-1 ring-emerald-300"
                            : isCurrentStep
                              ? "border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50"
                              : "border-emerald-200/80 bg-emerald-50/35 hover:border-emerald-300 hover:bg-emerald-50/60"
                          : isActiveTarget
                            ? "border-rose-400 bg-rose-50 ring-1 ring-rose-300"
                            : isCurrentStep
                              ? "border-rose-200 bg-rose-50/50 hover:bg-rose-50"
                              : "border-slate-200/80 bg-white hover:border-rose-300 hover:bg-rose-50/40"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p
                            className={`text-[10px] font-bold leading-snug break-words ${
                              isEdited ? "text-emerald-800" : "text-rose-700"
                            }`}
                          >
                            {STEP_LABEL[n.step] || n.step}
                            {stopIdx >= 0 ? ` · Điểm ${stopIdx + 1}` : ""}
                            {n.field ? ` · ${formatReviewField(n.field)}` : ""}
                          </p>
                          {isEdited && (
                            <span className="inline-flex items-center gap-0.5 shrink-0 rounded-full bg-emerald-100 border border-emerald-200 px-1.5 py-px text-[9px] font-bold text-emerald-800">
                              <CheckCircle2 size={9} />
                              Đã chỉnh sửa
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-700 leading-snug mt-0.5 line-clamp-2 break-words" title={n.note}>
                          {n.note}
                        </p>
                      </div>
                      <ChevronRight
                        size={13}
                        className={`${isEdited ? "text-emerald-500" : "text-rose-400"} shrink-0 mt-0.5`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Khung nội dung bước + thanh điều hướng cố định phía dưới */}
        <div className="min-w-0 min-h-0 h-full flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          {/* Vùng nội dung cuộn dọc */}
          <div
            ref={contentRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]"
          >
            <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Bước {stepIndex + 1} / {WIZARD_STEPS.length}
                </p>
                <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">
                  {WIZARD_STEPS[stepIndex].label}
                </h2>
              </div>
            </div>
            {gateNotice && (
              <div className="mb-5 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700 space-y-1">
                <p className="font-bold flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  {typeof gateNotice === "string" ? gateNotice : gateNotice.title}
                </p>
                {typeof gateNotice !== "string" && gateNotice.details?.length > 0 && (
                  <ul className="list-disc pl-6 space-y-0.5 font-medium text-rose-700/90">
                    {gateNotice.details.map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div key={step} className="jg-page-enter">
              {step === "BASIC_INFO" && (
                <BasicInfoStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  showErrors={stepShowsErrors("BASIC_INFO")}
                  regions={regions}
                  themes={themes}
                  readOnly={contentReadOnly}
                  revisionNotes={revisionNotes.filter((n) => n.step === "BASIC_INFO")}
                  editedNotesMap={editedNotesMap}
                  revisionTarget={revisionTarget?.step === "BASIC_INFO" ? revisionTarget : null}
                  onSave={(body) => handleQueueSave("BASIC_INFO", body)}
                />
              )}
              {step === "PRICING" && (
                <PricingStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  showErrors={stepShowsErrors("PRICING")}
                  readOnly={pricingReadOnly}
                  isLive={isLive}
                  revisionNotes={revisionNotes.filter((n) => n.step === "PRICING")}
                  editedNotesMap={editedNotesMap}
                  onSave={(body) => handleQueueSave("PRICING", body)}
                />
              )}
              {step === "STOPS" && (
                <StopsStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  showErrors={stepShowsErrors("STOPS")}
                  readOnly={contentReadOnly}
                  focus={focusStop}
                  revisionNotes={revisionNotes.filter((n) => n.step === "STOPS")}
                  editedNotesMap={editedNotesMap}
                  revisionBaseline={revisionBaseline}
                  onFlush={flush}
                  onValidate={refreshIssues}
                  onSave={(body, onSaved) => handleQueueSave("STOPS", body, onSaved)}
                />
              )}
              {step === "ITINERARY" && (
                <ItineraryStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  readOnly={contentReadOnly}
                  revisionNotes={revisionNotes.filter((n) => n.step === "ITINERARY")}
                  editedNotesMap={editedNotesMap}
                  onSave={(body) => handleQueueSave("ITINERARY", body)}
                />
              )}
              {step === "SCHEDULE" && (
                <ScheduleStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  showErrors={stepShowsErrors("SCHEDULE")}
                  readOnly={pricingReadOnly}
                  isLive={isLive}
                  revisionNotes={revisionNotes.filter((n) => n.step === "SCHEDULE")}
                  editedNotesMap={editedNotesMap}
                  onSave={(body) => handleQueueSave("SCHEDULE", body)}
                />
              )}
              {step === "REVIEW" && (
                <ReviewStep
                  key={`${tour.tourId}-${syncVersion}`}
                  {...common}
                  readOnly={contentReadOnly}
                  unconfirmedSteps={unconfirmedSteps}
                  onEdit={(k) => goTo(k)}
                  onJump={jumpToIssue}
                  onSubmit={handleSubmit}
                />
              )}
            </div>
          </div>

          {/* Thanh nút "Quay lại", "Lưu nháp" và "Tiếp tục" - Cố định ở đáy */}
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-3 z-10">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => goTo(WIZARD_STEPS[stepIndex - 1].key)}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer hover:bg-slate-50 active:scale-[0.98] transition"
            >
              <ArrowLeft size={15} /> Quay lại
            </button>
            <div className="flex items-center gap-2.5">
              {(!contentReadOnly || !pricingReadOnly) && (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saveState === "saving" || savingDraftBtn}
                  className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-[0.98] transition ${
                    draftJustSaved
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {savingDraftBtn || saveState === "saving" ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Đang lưu…
                    </>
                  ) : draftJustSaved ? (
                    <>
                      <CheckCircle2 size={14} /> {contentReadOnly ? "Đã lưu thay đổi" : "Đã lưu nháp"}
                    </>
                  ) : (
                    <>
                      <Save size={14} /> {contentReadOnly ? "Lưu thay đổi" : "Lưu nháp"}
                    </>
                  )}
                </button>
              )}
              {stepIndex < WIZARD_STEPS.length - 1 && (
                <button
                  type="button"
                  onClick={handleContinue}
                  disabled={checking}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-wait active:scale-[0.98] transition"
                >
                  {checking ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Đang kiểm tra…
                    </>
                  ) : (
                    <>
                      {gated ? "Xác nhận và tiếp tục" : "Tiếp tục"} <ArrowRight size={15} />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
