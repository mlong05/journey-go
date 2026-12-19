"use client";

import React, { useState } from "react";
import { ChevronDown, Check, Minus, CloudLightning, RotateCcw, Phone, Info } from "lucide-react";
import { NOTICE_SECTIONS } from "../constants";

/** Biểu tượng đơn sắc nhẹ cho từng mục — tránh quá nhiều màu sặc sỡ. */
const ICONS = {
  priceIncludes: Check,
  priceExcludes: Minus,
  forceMajeure: CloudLightning,
  refundPolicy: RotateCcw,
  contactInfo: Phone,
};

/** Mỗi dòng là một ý; bỏ ký hiệu đầu dòng người dùng tự gõ (-, •, *, +, 1., 1)). */
const toLines = (text) => text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-•*+–]|\d+[.)])\s*/, "").trim()).filter(Boolean);

/**
 * "Những thông tin cần lưu ý": mở sẵn mục đầu tiên có nội dung, mở mục này thì mục khác đóng lại.
 * Hiển thị dạng danh sách chia dòng gọn gàng. compact = cỡ chữ nhỏ cho khung điện thoại.
 * showEmpty: hiện cả mục trống (nhãn "Chưa nhập") để người duyệt thấy mục nào còn thiếu.
 */
export default function NoticeAccordion({ tour, compact = false, title = "Những thông tin cần lưu ý", showEmpty = false }) {
  const items = NOTICE_SECTIONS.filter((s) => showEmpty || (tour?.[s.key] || "").trim());
  const firstFilled = items.find((s) => (tour?.[s.key] || "").trim())?.key ?? null;
  const [open, setOpen] = useState(firstFilled);
  if (items.length === 0) return null;

  return (
    <section className={compact ? "space-y-1.5" : "space-y-2"}>
      {title && (
        <h3 className={`font-semibold text-slate-800 ${compact ? "text-[13px]" : "text-sm"}`}>
          {title}
        </h3>
      )}
      <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {items.map((s) => {
          const Icon = ICONS[s.key] || Info;
          const isOpen = open === s.key;
          const lines = toLines(tour?.[s.key] || "");
          const empty = lines.length === 0;
          const panelId = `notice-${s.key}`;
          return (
            <div key={s.key} className={isOpen ? "bg-slate-50/40" : "bg-white"}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : s.key)}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className={`flex w-full items-center gap-2.5 text-left transition-colors hover:bg-slate-50/80 cursor-pointer ${
                  compact ? "px-3 py-2" : "px-3.5 py-2.5"
                }`}
              >
                <Icon size={compact ? 13 : 15} className="shrink-0 text-slate-400" aria-hidden />
                <span className={`flex-1 font-medium text-slate-800 ${compact ? "text-xs" : "text-sm"}`}>
                  {s.label}
                </span>
                {empty && (
                  <span className={`shrink-0 text-slate-400 ${compact ? "text-[10px]" : "text-xs"}`}>
                    Chưa nhập
                  </span>
                )}
                <ChevronDown
                  size={compact ? 14 : 15}
                  className={`shrink-0 text-slate-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                />
              </button>
              {/* grid-rows 0fr → 1fr: trượt mở/đóng mượt, không cần đo chiều cao */}
              <div
                id={panelId}
                className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
                  isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                }`}
              >
                <div className="overflow-hidden">
                  <div className={compact ? "px-3 pb-2.5 pl-8" : "px-3.5 pb-3 pl-9"}>
                    {empty ? (
                      <p className={`italic text-slate-400 ${compact ? "text-[11px]" : "text-sm"}`}>
                        Chưa nhập
                      </p>
                    ) : (
                      <ul
                        className={`list-disc space-y-1 pl-4 leading-relaxed text-slate-700 marker:text-slate-300 ${
                          compact ? "text-[11px]" : "text-sm"
                        }`}
                      >
                        {lines.map((l, i) => (
                          <li key={i} className="break-words">{l}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
