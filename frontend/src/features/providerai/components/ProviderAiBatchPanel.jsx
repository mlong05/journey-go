"use client";

import React from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  AlertCircle,
  Eye,
  Pencil,
  RotateCw,
  Layers,
  MapPin,
} from "lucide-react";
import AiTourBadge from "./AiTourBadge";

const STATUS_STYLE = {
  pending: { label: "Chờ tạo", cls: "bg-slate-100 text-slate-600 border-slate-200", Icon: Clock },
  generating: { label: "Đang tạo…", cls: "bg-sky-50 text-sky-700 border-sky-200", Icon: Loader2, spin: true },
  saved: { label: "Bản nháp", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle2 },
  error: { label: "Lỗi tạo tour", cls: "bg-rose-50 text-rose-700 border-rose-200", Icon: AlertCircle },
};

/**
 * Thẻ hiển thị tiến độ và danh sách N bản nháp tour của 1 đợt tạo AI.
 * Dùng được cả inline trong khung chat lẫn trong tab "Lô bản nháp".
 */
export default function ProviderAiBatchPanel({
  batch,
  activeTourId = null,
  generating = false,
  compact = false,
  onPreview,
  onOpenEdit,
  onRetryItem,
}) {
  if (!batch) {
    return (
      <div className="py-12 px-4 text-center space-y-2">
        <Layers size={26} className="mx-auto text-slate-300" />
        <p className="text-sm font-bold text-slate-700">Chưa có đợt tạo tour AI nào</p>
        <p className="text-xs text-slate-500 max-w-xs mx-auto">
          Chuyển sang tab Trò chuyện và ra lệnh cho AI (ví dụ: &ldquo;Tạo cho tôi 3 tour làng nghề Huế, Hội An, Bát Tràng&rdquo;).
        </p>
      </div>
    );
  }

  const items = batch.items || [];
  const savedCount = items.filter((i) => i.status === "saved").length;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Đợt tạo bản nháp · {savedCount}/{items.length} hoàn tất
          </p>
          <p className="text-xs font-semibold text-slate-800 truncate" title={batch.prompt}>
            &ldquo;{batch.prompt}&rdquo;
          </p>
        </div>
      </div>

      <ul className="divide-y divide-slate-100">
        {items.map((item, idx) => {
          const st = STATUS_STYLE[item.status] || STATUS_STYLE.pending;
          const Icon = st.Icon;
          const isCurrent = item.tourId && Number(activeTourId) === Number(item.tourId);

          return (
            <li
              key={`${batch.id}-${idx}`}
              className={`p-3 space-y-2 transition-colors ${isCurrent ? "bg-emerald-50/50" : "bg-white"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-extrabold text-slate-400 tabular-nums">#{idx + 1}</span>
                    <span className="text-xs font-bold text-slate-900 leading-snug">
                      {item.title}
                    </span>
                    <AiTourBadge compact />
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-bold">
                        Đang mở
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${st.cls}`}>
                      <Icon size={11} className={st.spin ? "animate-spin" : ""} />
                      {st.label}
                    </span>
                    {item.stopCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-500">
                        <MapPin size={10} /> {item.stopCount} điểm đến
                      </span>
                    )}
                    {item.plan?.tourFormat && (
                      <span className="text-[10px] text-slate-500">
                        · {item.plan.tourFormat === "MULTI_DAY"
                          ? `${item.plan.durationDays || 2} ngày${item.plan.durationNights > 0 ? ` ${item.plan.durationNights} đêm` : ""}`
                          : "Trong ngày"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.status === "saved" && item.tourId && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPreview?.(item.tourId)}
                        title="Xem nhanh toàn bộ nội dung"
                        className="h-7 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye size={12} />
                        {!compact && <span>Xem</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenEdit?.(item.tourId)}
                        className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil size={11} /> Sửa
                      </button>
                    </>
                  )}
                  {item.status === "error" && (
                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => onRetryItem?.(batch.id, idx)}
                      className="h-7 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCw size={11} /> Thử lại
                    </button>
                  )}
                </div>
              </div>

              {item.error && (
                <p className="text-[11px] text-rose-600 bg-rose-50/80 border border-rose-100 rounded-lg px-2.5 py-1.5">
                  {item.error}
                </p>
              )}

              {!compact && item.status === "saved" && item.missingSummary?.length > 0 && (
                <ul className="rounded-lg bg-amber-50/70 border border-amber-100 px-2.5 py-1.5 space-y-0.5 text-[10.5px] text-amber-900 list-disc pl-5">
                  {item.missingSummary.slice(0, 3).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
