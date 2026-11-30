"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, Check, X } from "lucide-react";
import {
  BANK_OPTIONS,
  filterBankOptions,
  findBankOption,
} from "@/constants/bankOptions";

/**
 * Ô chọn NGÂN HÀNG có tìm kiếm (combobox).
 *
 * ── Vì sao không dùng `<select>` gốc ──
 * `<select>` gốc KHÔNG cho gõ ⇒ khách phải cuộn tìm trong ~22 ngân hàng.
 * Ở đây khách gõ được (VD gõ "V" ⇒ ra "VCB", gõ "tech" ⇒ ra "Techcombank"),
 * khớp theo MÃ viết tắt, tên gọn hoặc tên đầy đủ.
 *
 * ── Vì sao vẫn giữ lựa chọn "Khác" ──
 * Ngân hàng ngoài danh sách vẫn phải khai báo được ⇒ chọn "Khác" rồi gõ tay.
 *
 * @param {string} value tên ngân hàng đầy đủ đang chọn (gửi lên backend)
 * @param {(value: string) => void} onChange nhận tên ngân hàng đầy đủ
 * @param {Array} [options] danh sách ngân hàng (mặc định {@link BANK_OPTIONS})
 * @param {string} [placeholder] chữ gợi ý trong ô nhập
 * @param {string} [otherLabel] nhãn lựa chọn "Khác"
 * @param {string} [emptyText] chữ khi không có kết quả
 * @param {string} [className] class cho ô nhập
 * @param {string} [ariaLabel] nhãn A11y
 */
export default function BankCombobox({
  value,
  onChange,
  options = BANK_OPTIONS,
  placeholder = "",
  otherLabel = "Khác (ghi rõ tên ngân hàng)",
  emptyText = "Không tìm thấy ngân hàng",
  className = "",
  ariaLabel,
}) {
  /**
   * Từ khoá đang gõ — `null` = KHÔNG gõ ⇒ hiển thị nhãn của ngân hàng đã chọn.
   * Dùng state "null = không gõ" để KHÔNG cần setState trong effect.
   */
  const [query, setQuery] = useState(null);
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listId = "bank-combobox-list";

  const selected = findBankOption(value, options);
  const isOther = !selected && Boolean(value);

  // Đóng dropdown khi click ra ngoài hoặc nhấn Esc.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Nội dung hiển thị trong ô: đang gõ ⇒ từ khoá; không gõ ⇒ nhãn ngân hàng đã chọn.
  const display = query !== null
    ? query
    : (selected ? `${selected.code} · ${selected.name}` : (isOther ? value : ""));

  const filtered = useMemo(
    () => (query === null ? options : filterBankOptions(query, options)),
    [query, options],
  );

  const pick = (option) => {
    onChange(option.value);
    setQuery(null);
    setOpen(false);
  };

  /** Chọn "Khác" ⇒ giữ nội dung khách đang gõ làm tên ngân hàng tự nhập. */
  const pickOther = () => {
    const manual = (query ?? "").trim();
    onChange(manual);
    setQuery(null);
    setOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div className="relative" ref={rootRef}>
      <div className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          autoComplete="off"
          placeholder={placeholder}
          value={display}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className={`w-full cursor-text rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-8 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 ${className}`}
        />
        {display ? (
          <button
            type="button"
            aria-label="Xoá"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery("");
              onChange("");
              setOpen(true);
              inputRef.current?.focus();
            }}
            className="absolute right-7 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <X size={13} />
          </button>
        ) : null}
        <ChevronDown
          size={15}
          className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </div>

      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg shadow-slate-900/5"
        >
          {filtered.length === 0 ? (
            <p className="px-3.5 py-2.5 text-sm text-slate-400">{emptyText}</p>
          ) : (
            filtered.map((option) => {
              const active = option.value === value;
              return (
                <button
                  key={option.code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(option);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm transition ${
                    active ? "bg-teal-50/70 font-semibold text-teal-700" : "text-slate-700"
                  } hover:bg-slate-50`}
                >
                  <span className="truncate">
                    <b className="mr-1.5 font-bold">{option.code}</b>
                    {option.name}
                  </span>
                  {active ? <Check size={14} className="shrink-0 text-teal-600" /> : null}
                </button>
              );
            })
          )}

          {/* Lựa chọn "Khác" — luôn ở CUỐI danh sách. */}
          <button
            type="button"
            role="option"
            aria-selected={isOther}
            onMouseDown={(e) => {
              e.preventDefault();
              pickOther();
            }}
            className="flex w-full items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-2 text-left text-sm text-slate-600 transition hover:bg-slate-50"
          >
            <span className="truncate">{otherLabel}</span>
            {isOther ? <Check size={14} className="shrink-0 text-teal-600" /> : null}
          </button>
        </div>
      ) : null}
    </div>
  );
}
