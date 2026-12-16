"use client";

import React, { useState } from "react";
import { Lock, MessageSquareWarning, XCircle, Copy, Store, ChevronRight, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { STEP_LABEL, REJECTION_REASONS, formatReviewField } from "../constants";

const reasonText = (review) => {
  if (!review?.reason) return null;
  return review.reason.split(",").map((code) =>
    code === "OTHER" && review.otherReason ? review.otherReason : REJECTION_REASONS.find((r) => r.code === code)?.label || code,
  ).join("; ");
};

/**
 * Banner theo trạng thái tour (mục 8 tài liệu): khóa nội dung, ghi chú Moderator, lý do từ chối.
 */
export default function TourStatusBanner({ tour, busy, onJumpNote, onDuplicate }) {
  const [notesCollapsed, setNotesCollapsed] = useState(false);
  const review = tour.latestReview;
  const stopIndexOf = (stopId) => (tour.stops || []).findIndex((s) => s.id === stopId);

  if (tour.status === "PENDING_REVIEW") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
        <Lock size={18} className="text-amber-600 mt-0.5 shrink-0" />
        <div className="text-sm text-amber-900">
          <p className="font-bold">Tour đang chờ kiểm duyệt (lần gửi thứ {tour.versionNumber || 1})</p>
          <p className="text-xs mt-0.5">Tạm khóa chỉnh sửa (chế độ chỉ xem) trong lúc chờ kết quả kiểm duyệt.</p>
        </div>
      </div>
    );
  }

  if (tour.status === "CHANGES_REQUESTED") {
    const notes = review?.notes || [];
    return (
      <div className="rounded-2xl border border-orange-200 bg-orange-50/90 p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <MessageSquareWarning size={18} className="text-orange-600 mt-0.5 shrink-0" />
            <div className="text-sm text-orange-900 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold">Kiểm duyệt viên yêu cầu chỉnh sửa</p>
                {notes.length > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-100 border border-orange-200/80 text-[11px] font-bold text-orange-800">
                    {notes.length} ghi chú
                  </span>
                )}
              </div>
              {review?.decisionNote && (
                <p className="text-xs mt-1 whitespace-pre-line break-words leading-relaxed">{review.decisionNote}</p>
              )}
              <p className="text-xs mt-0.5 text-orange-800/85">Sửa theo các ghi chú bên dưới rồi gửi duyệt lại ở bước 6.</p>
            </div>
          </div>
          {notes.length > 1 && (
            <button
              type="button"
              onClick={() => setNotesCollapsed((v) => !v)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-orange-200 bg-white/80 hover:bg-white text-[11px] font-bold text-orange-800 transition-colors cursor-pointer"
            >
              {notesCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
              {notesCollapsed ? "Hiện ghi chú" : "Thu gọn"}
            </button>
          )}
        </div>
        {!notesCollapsed && notes.length > 0 && (
          <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:#fdba74_transparent]">
            {notes.map((n, noteIdx) => {
              const idx = n.stopId != null ? stopIndexOf(n.stopId) : -1;
              return (
                <li key={n.id ?? noteIdx}>
                  <button
                    type="button"
                    onClick={() => onJumpNote({
                      step: n.step,
                      stopIndex: idx >= 0 ? idx : null,
                      stopId: n.stopId ?? null,
                      field: n.field || null,
                    })}
                    className="w-full text-left px-3 py-2 rounded-xl bg-white border border-orange-200/90 hover:border-orange-300 hover:bg-orange-50/30 text-xs flex items-start gap-2.5 transition-colors cursor-pointer"
                  >
                    <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2.5">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200/70 font-bold text-orange-800 shrink-0 w-fit max-w-full break-words">
                        {STEP_LABEL[n.step] || n.step}{idx >= 0 ? ` · Điểm ${idx + 1}` : ""}{n.field ? ` · ${formatReviewField(n.field)}` : ""}
                      </span>
                      <span className="flex-1 min-w-0 text-slate-700 leading-relaxed whitespace-pre-line break-words sm:pt-0.5">
                        {n.note}
                      </span>
                    </div>
                    <ChevronRight size={14} className="text-orange-500 shrink-0 mt-1" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  if (tour.status === "REJECTED") {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <XCircle size={18} className="text-rose-600 mt-0.5 shrink-0" />
          <div className="text-sm text-rose-900 min-w-0">
            <p className="font-bold">Tour bị từ chối</p>
            {reasonText(review) && <p className="text-xs mt-0.5 break-words"><b>Lý do:</b> {reasonText(review)}</p>}
            {review?.decisionNote && <p className="text-xs mt-0.5 whitespace-pre-line break-words">{review.decisionNote}</p>}
            {(review?.notes || []).length > 0 && (
              <div className="mt-1 space-y-0.5 max-h-40 overflow-y-auto pr-1 [scrollbar-width:thin]">
                {(review?.notes || []).map((n) => (
                  <p key={n.id} className="text-xs whitespace-pre-line break-words">
                    • <b>{STEP_LABEL[n.step] || n.step}{n.field ? ` · ${formatReviewField(n.field)}` : ""}:</b> {n.note}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
        <button type="button" onClick={onDuplicate} disabled={busy}
          className="px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-rose-100 cursor-pointer shrink-0 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />} Tạo lại từ bản nháp
        </button>
      </div>
    );
  }

  if (tour.status === "PUBLISHED") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <div className="flex items-start gap-3">
          <Store size={18} className="text-emerald-600 mt-0.5 shrink-0" />
          <div className="text-sm text-emerald-900">
            <p className="font-bold">Tour đã được duyệt và đang bán</p>
            <p className="text-xs mt-0.5">
              Bạn vẫn có thể cập nhật <b>giá vé</b> và <b>lịch khởi hành</b> mà không cần duyệt lại. Để thay đổi thông tin hoặc điểm đến, vui lòng tạo tour mới hoặc liên hệ hỗ trợ.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
