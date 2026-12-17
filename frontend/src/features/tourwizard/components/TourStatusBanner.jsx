"use client";

import React from "react";
import { Lock, XCircle, Copy, Store, Loader2 } from "lucide-react";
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
export default function TourStatusBanner({ tour, busy, onDuplicate }) {
  const review = tour.latestReview;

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
