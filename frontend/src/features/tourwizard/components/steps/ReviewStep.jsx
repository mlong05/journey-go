"use client";

import React, { useState } from "react";
import { Send, Loader2, AlertTriangle, ShieldCheck, ChevronRight } from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import TourContentView from "../TourContentView";
import { STEP_LABEL } from "../../constants";

/**
 * Bước 5 – Xem lại toàn bộ và gửi duyệt.
 * onSubmit(confirmed) trả danh sách lỗi (nếu có) hoặc null khi gửi thành công.
 */
export default function ReviewStep({ tour, issues, readOnly, unconfirmedSteps = [], onEdit, onSubmit, onJump }) {
  const [confirmed, setConfirmed] = useState(!!tour.contentRightsConfirmed);
  const [submitting, setSubmitting] = useState(false);
  const [submitIssues, setSubmitIssues] = useState(null);
  const [error, setError] = useState("");
  const { confirm, confirmDialog } = useConfirm();

  // Lỗi còn lại (bỏ qua ô cam kết — được gửi kèm lúc bấm Gửi duyệt).
  const blocking = (submitIssues || issues || []).filter((i) => i.field !== "contentRightsConfirmed");

  const handleSubmit = async () => {
    const ok = await confirm({
      tone: "success",
      icon: "check",
      title: "Xác nhận gửi duyệt tour?",
      subject: tour?.title || "Tour chưa đặt tên",
      description:
        "Sau khi gửi duyệt, nội dung tour sẽ tạm khóa cho đến khi kiểm duyệt viên xử lý. Bạn có chắc chắn muốn gửi duyệt tour này không?",
      confirmLabel: "Xác nhận gửi duyệt",
      cancelLabel: "Quay lại kiểm tra",
    });
    if (!ok) return;

    setError("");
    setSubmitting(true);
    try {
      const result = await onSubmit(confirmed);
      setSubmitIssues(result && result.length ? result : null);
    } catch (err) {
      setError(err?.message || "Gửi duyệt thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {confirmDialog}
      <TourContentView tour={tour} onEdit={readOnly ? null : onEdit} collapsibleStops />

      {!readOnly && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
          {blocking.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
              <p className="text-xs font-bold text-rose-700 flex items-center gap-1.5">
                <AlertTriangle size={14} /> Còn {blocking.length} mục cần sửa trước khi gửi duyệt
              </p>
              <ul className="space-y-1 max-h-56 overflow-y-auto">
                {blocking.map((i, idx) => (
                  <li key={idx}>
                    <button type="button" onClick={() => onJump(i)}
                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white text-xs text-rose-800 flex items-center gap-2 cursor-pointer">
                      <span className="font-bold shrink-0">{STEP_LABEL[i.step] || i.step}{i.stopIndex != null ? ` · Điểm ${i.stopIndex + 1}` : ""}</span>
                      <span className="flex-1">{i.message}</span>
                      <ChevronRight size={13} className="shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {unconfirmedSteps.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
              <p className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                <AlertTriangle size={14} className="shrink-0" />
                Vui lòng xác nhận đầy đủ các bước 1–5 (bấm &ldquo;Xác nhận và tiếp tục&rdquo; ở từng bước) trước khi gửi duyệt.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {unconfirmedSteps.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => onEdit(s.key)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100/70 transition cursor-pointer"
                  >
                    Bước {s.num}: {s.label}
                    <ChevronRight size={12} />
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" className="mt-0.5 w-4 h-4 accent-emerald-600" checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)} />
            <span className="text-sm text-slate-700">
              Tôi cam kết có quyền sử dụng toàn bộ hình ảnh, video và nội dung trong tour này, và nội dung lịch sử
              được viết dựa trên nguồn đáng tin cậy.
            </span>
          </label>

          {error && <p className="text-xs font-bold text-rose-600">{error}</p>}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500 flex items-start sm:items-center gap-1.5">
              <ShieldCheck size={14} className="mt-0.5 sm:mt-0 shrink-0 text-emerald-600" />
              <span>Hệ thống sẽ kiểm tra lại toàn bộ thông tin khi gửi. Sau khi gửi, nội dung sẽ tạm khóa cho đến khi kiểm duyệt viên xử lý.</span>
            </p>
            <button type="button" onClick={handleSubmit} disabled={!confirmed || submitting || unconfirmedSteps.length > 0}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0">
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              Gửi duyệt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
