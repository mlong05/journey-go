"use client";

import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { INTL_LOCALE, useI18n } from "@/i18n";

/**
 * Thanh phân trang dùng chung cho TOÀN BỘ web.
 *
 * Thiết kế chuẩn (giống trang "Quản lý người dùng"):
 *   ‹‹ (trang đầu) › (trang trước) [1] [2] … [N] › (trang sau) ›› (trang cuối)
 *
 * Quy ước bắt buộc:
 *   • Mỗi trang luôn hiển thị **10 dòng** — không có ô chọn số dòng/trang.
 *     Xem `PAGE_SIZE` trong `@/lib/pagination`.
 *   • Bên trái: "Đang xem trang X / Y (Tổng N <đơn vị>)".
 *   • Bên phải: nút nhảy trang đầu/cuối + số trang.
 *
 * @param {number}   page           trang hiện tại (0-based)
 * @param {number}   totalPages     tổng số trang
 * @param {number}   totalElements  tổng số bản ghi
 * @param {string}   unit           tên đơn vị tiếng Việt (vd. "giao dịch")
 * @param {Function} onChange       nhận trang mới (0-based)
 * @param {string}  [className]    class bổ sung cho thẻ bọc ngoài
 */
export default function PaginationBar({
  page,
  totalPages,
  totalElements,
  unit,
  onChange,
  className = "",
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  // Đồng bộ màu nút trang đang chọn theo màu tab active trên Sidebar của từng vai trò.
  const activePageCls = pathname?.startsWith("/admin")
    ? "bg-rose-600 text-white border-rose-600"
    : pathname?.startsWith("/moderator")
      ? "bg-indigo-600 text-white border-indigo-600"
      : pathname?.startsWith("/provider")
        ? "bg-emerald-700 text-white border-emerald-700"
        : pathname?.startsWith("/lawyer")
          ? "bg-amber-700 text-white border-amber-700"
          : "bg-slate-900 text-white border-slate-900";
  const resolvedUnit = unit ?? t("pagination.defaultUnit");
  const total = Math.max(Number(totalPages) || 0, 1);
  const current = Math.min(Math.max((Number(page) || 0) + 1, 1), total);
  const count = Number(totalElements) || 0;

  // Danh sách số trang hiển thị: tối đa 5 nút quanh trang hiện tại,
  // kèm "…" khi còn trang ngoài tầm nhìn.
  const visiblePages = [];
  if (total <= 5) {
    for (let p = 1; p <= total; p += 1) visiblePages.push(p);
  } else {
    const start = Math.max(1, current - 2);
    const end = Math.min(total, current + 2);
    for (let p = start; p <= end; p += 1) visiblePages.push(p);
    if (start > 1) {
      visiblePages.unshift(1);
      if (start > 2) visiblePages.splice(1, 0, "...");
    }
    if (end < total) {
      if (end < total - 1) visiblePages.push("...");
      visiblePages.push(total);
    }
  }

  const goTo = (p) => onChange(Math.min(Math.max(p - 1, 0), total - 1));

  const navBtn =
    "p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
  const pageBtn =
    "min-w-[32px] h-7 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer";

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3 bg-slate-50/60 border-t border-slate-100 ${className}`}
    >
      {/* Bên trái: thông tin tổng số bản ghi */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <span className="text-xs text-slate-600 font-semibold">
          {t("pagination.showingPage")}{" "}
          <strong className="font-bold text-slate-900">{current}</strong> /{" "}
          <strong className="font-bold text-slate-900">{total}</strong>{" "}
          <span className="text-slate-400">
            ({t("pagination.totalPrefix")}
            <strong className="text-slate-700">
              {count.toLocaleString(INTL_LOCALE[locale] || "vi-VN")}
            </strong>{" "}
            {resolvedUnit})
          </span>
        </span>
      </div>

      {/* Bên phải: nút điều hướng + số trang */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => goTo(1)}
          disabled={current === 1}
          className={navBtn}
          title={t("pagination.firstPage")}
          aria-label={t("pagination.firstPage")}
        >
          <ChevronsLeft size={14} />
        </button>
        <button
          type="button"
          onClick={() => goTo(current - 1)}
          disabled={current === 1}
          className={navBtn}
          title={t("pagination.prevPage")}
          aria-label={t("pagination.prevPage")}
        >
          <ChevronLeft size={14} />
        </button>

        {visiblePages.map((p, idx) =>
          p === "..." ? (
            <span
              key={`dots-${idx}`}
              className="px-2 text-xs text-slate-400 font-bold select-none"
            >
              …
            </span>
          ) : (
            <button
              key={`page-${p}`}
              type="button"
              onClick={() => goTo(p)}
              className={`${pageBtn} ${
                p === current
                  ? activePageCls
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
              }`}
              aria-current={p === current ? "page" : undefined}
            >
              {p}
            </button>
          ),
        )}

        <button
          type="button"
          onClick={() => goTo(current + 1)}
          disabled={current === total}
          className={navBtn}
          title={t("pagination.nextPage")}
          aria-label={t("pagination.nextPage")}
        >
          <ChevronRight size={14} />
        </button>
        <button
          type="button"
          onClick={() => goTo(total)}
          disabled={current === total}
          className={navBtn}
          title={t("pagination.lastPage")}
          aria-label={t("pagination.lastPage")}
        >
          <ChevronsRight size={14} />
        </button>
      </div>
    </div>
  );
}
