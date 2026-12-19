"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, ExternalLink, AlertTriangle } from "lucide-react";
import { providerTourService } from "@/features/tourwizard/services/providerTourService";
import TourContentView from "@/features/tourwizard/components/TourContentView";

function TourQuickPreviewDialog({ tourId, onClose, onOpenEdit }) {
  const [tour, setTour] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    providerTourService.get(tourId)
      .then((data) => {
        if (alive) setTour(data);
      })
      .catch((err) => {
        if (alive) setError(err?.message || "Không tải được chi tiết bản nháp.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [tourId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[320] flex items-center justify-center p-3 sm:p-5" role="presentation">
      <div onClick={onClose} className="absolute inset-0 bg-slate-900/55 backdrop-blur-xs" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-tour-preview-title"
        className="relative flex flex-col w-full max-w-4xl max-h-[calc(100dvh-2rem)] rounded-2xl bg-slate-50 shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 bg-white border-b border-slate-200">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Xem nhanh bản nháp AI
            </p>
            <h2 id="ai-tour-preview-title" className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {tour?.title || `Tour #${tourId}`}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenEdit?.(tourId)}
              className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              Mở sửa &amp; gửi duyệt <ExternalLink size={13} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="shrink-0 bg-amber-50/90 border-b border-amber-200/80 px-5 py-2 text-[11px] font-medium text-amber-900 flex items-center gap-2">
          <AlertTriangle size={14} className="shrink-0 text-amber-600" />
          <span>
            Đây là bản nháp được AI điền sẵn đầy đủ nội dung &amp; hình ảnh minh họa. Hãy rà soát lại thông tin, thay ảnh riêng nếu cần, kiểm tra tọa độ GPS rồi tích cam kết bản quyền để gửi duyệt.
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 [scrollbar-width:thin]">
          {loading ? (
            <div className="py-20 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin text-emerald-600" /> Đang tải nội dung bản nháp…
            </div>
          ) : error ? (
            <div className="py-16 text-center text-sm font-semibold text-rose-600">{error}</div>
          ) : tour ? (
            <TourContentView tour={tour} />
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Cửa sổ xem nhanh toàn bộ nội dung 5 bước của 1 bản nháp tour AI vừa tạo
 * (giúp đối tác đọc hết nội dung ngay cả khi Bước 1 chưa có ảnh thật).
 */
export default function TourQuickPreviewModal({ tourId, open, onClose, onOpenEdit }) {
  if (!open || !tourId || typeof document === "undefined") return null;
  return (
    <TourQuickPreviewDialog
      key={tourId}
      tourId={tourId}
      onClose={onClose}
      onOpenEdit={onOpenEdit}
    />
  );
}
