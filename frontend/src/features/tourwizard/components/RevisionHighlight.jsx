"use client";

import React, { useEffect } from "react";
import { Flag } from "lucide-react";

/** Lọc danh sách ghi chú của Moderator theo mã trường (`field`). */
export function notesForField(notes, field) {
  if (!Array.isArray(notes) || !notes.length) return [];
  return notes.filter((n) => (n?.field || "") === field);
}

/** Khung đỏ hiển thị ghi chú yêu cầu chỉnh sửa ngay tại vùng bị gắn cờ. */
export function RevisionNoteBanner({ notes, className = "" }) {
  if (!notes?.length) return null;
  return (
    <div
      role="alert"
      className={`rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 space-y-1 ${className}`}
    >
      {notes.map((n, i) => (
        <p key={n.id ?? i} className="flex items-start gap-1.5 leading-relaxed">
          <Flag size={12} className="mt-0.5 shrink-0 text-rose-600" />
          <span>
            <b className="font-bold text-rose-900">Cần chỉnh sửa:</b>{" "}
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
