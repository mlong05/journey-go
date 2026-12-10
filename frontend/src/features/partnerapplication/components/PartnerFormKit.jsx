"use client";

/**
 * Bộ thành phần form dùng chung cho luồng hồ sơ đối tác.
 *
 * Tất cả kiểu dùng trong luồng đăng ký và cập nhật hồ sơ đối tác được khai báo
 * tập trung ở đây để các mục luôn đồng nhất về chiều cao ô nhập, kiểu nhãn,
 * focus ring và hiển thị lỗi.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Eye,
  FileCheck2,
  Loader2,
  Search,
  Upload,
  X,
} from "lucide-react";
import Tooltip from "@/components/ui/Tooltip";
import { LimitedField } from "@/components/ui/LimitedField";
import DocumentPreviewModal from "@/features/partnerapplication/components/DocumentPreviewModal";
import { translate } from "@/i18n";

/* ── Nhãn & Màu nhấn ──────────────────────────────────────────────────── */

export const ACCENTS = {
  emerald: {
    border: "focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100/80",
    text: "text-emerald-600",
  },
  teal: {
    border: "focus:border-teal-500 focus:ring-4 focus:ring-teal-100/80",
    text: "text-teal-600",
  },
};

/** Kiểu nhãn dùng chung cho mọi trường. */
export const labelCls = "mb-1.5 block text-[13px] font-semibold text-slate-700";

/** Dấu bắt buộc, đặt ngay sau nhãn. */
export const requiredMark = <span className="ml-0.5 text-rose-500">*</span>;

/** Thông báo lỗi dưới ô nhập. */
export function FieldError({ children }) {
  if (!children) return null;
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium leading-relaxed text-rose-600">
      <CircleAlert size={13} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Lời gợi ý dưới ô nhập. */
export function FieldHint({ children }) {
  if (!children) return null;
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{children}</p>
  );
}

/* ── Ô nhập ───────────────────────────────────────────────────────────── */

const CONTROL_BASE =
  "w-full rounded-xl border bg-white px-3.5 text-sm text-slate-800 " +
  "placeholder:text-slate-400 outline-none transition duration-200 " +
  "hover:border-slate-300 " +
  "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:hover:border-slate-200";

/**
 * Class chung cho mọi ô nhập. `height` mặc định là h-11 (44px) để các ô
 * dọc luôn thẳng hàng với nhau; ô nhiều dòng sẽ truyền "h-auto py-2.5".
 */
export function controlCls(error, height = "h-11", accent = "emerald") {
  const tone = ACCENTS[accent] ?? ACCENTS.emerald;
  return `${CONTROL_BASE} ${height} ${
    error
      ? "border-rose-300 focus:border-rose-400 focus:ring-4 focus:ring-rose-100"
      : `border-slate-200 ${tone.border}`
  }`;
}

/* ── Nút ──────────────────────────────────────────────────────────────── */

export function buttonCls(variant = "primary") {
  const base =
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm " +
    "font-semibold transition duration-200 active:scale-[0.98] " +
    "disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
  if (variant === "outline") {
    return `${base} border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50`;
  }
  if (variant === "ghost") {
    return `${base} text-slate-600 hover:bg-slate-100`;
  }
  if (variant === "subtle") {
    return `${base} border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`;
  }
  if (variant === "success") {
    return `${base} bg-emerald-700 text-white shadow-sm shadow-emerald-700/15 hover:bg-emerald-800`;
  }
  return `${base} bg-emerald-700 text-white shadow-sm shadow-emerald-700/15 hover:bg-emerald-800`;
}

/* ── Khối trường ──────────────────────────────────────────────────────── */

export function Field({
  label,
  required,
  htmlFor,
  error,
  hint,
  children,
  className = "",
}) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className={labelCls}>
          {label}
          {required && requiredMark}
        </label>
      )}
      {children}
      <FieldError>{error}</FieldError>
      {hint && <FieldHint>{hint}</FieldHint>}
    </div>
  );
}

/** limit: số ký tự tối đa ⇒ LimitedField (cắt phần dán dư, bộ đếm dưới ô). counter: "always" | "auto" | "never". */
export function TextInput({ error, className = "", accent = "emerald", limit, counter, ...props }) {
  const cls = `${controlCls(error, "h-11", accent)} ${className}`;
  if (limit) return <LimitedField as="input" limit={limit} counter={counter} {...props} className={cls} />;
  return <input {...props} className={cls} />;
}

export function TextArea({ error, rows = 3, className = "", accent = "emerald", limit, counter, ...props }) {
  const cls = `${controlCls(error, "h-auto py-2.5", accent)} resize-y ${className}`;
  if (limit) return <LimitedField as="textarea" rows={rows} limit={limit} counter={counter} {...props} className={cls} />;
  return <textarea rows={rows} {...props} className={cls} />;
}

/** Ô chọn, luôn kèm mũi tên để mọi dropdown trong luồng trông giống nhau. */
export function Select({ error, className = "", accent = "emerald", children, ...props }) {
  let selectedLabel = "";
  if (props.value !== undefined && props.value !== null && props.value !== "") {
    React.Children.forEach(children, (child) => {
      if (!child || !React.isValidElement(child)) return;
      if (child.props.value === props.value) {
        selectedLabel = String(child.props.children ?? "");
      }
    });
  }

  return (
    <Tooltip content={selectedLabel} className="block" focusable={false}>
      <span className="relative block">
        <select
          {...props}
          className={`${controlCls(error, "h-11", accent)} appearance-none pr-9 ${className}`}
        >
          {children}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
      </span>
    </Tooltip>
  );
}

/** Chuẩn hóa chuỗi để tìm kiếm không phân biệt dấu và hoa thường. */
function normalizeSearch(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

/** Ô chọn có tìm kiếm (dùng cho danh sách ngân hàng dài). */
export function SearchableSelect({
  id,
  options = [],
  value = "",
  onChange,
  placeholder = "",
  emptyText = "Không tìm thấy kết quả",
  error,
  disabled = false,
  accent = "emerald",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(null);
  const [active, setActive] = useState(0);
  const listRef = useRef(null);

  const display = query !== null ? query : value;

  const filtered = useMemo(() => {
    const k = query === null ? "" : normalizeSearch(query);
    if (!k) return options;
    return options.filter((opt) => normalizeSearch(opt).includes(k));
  }, [options, query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const pick = (opt) => {
    onChange(opt);
    setQuery(null);
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && filtered[active]) {
      e.preventDefault();
      pick(filtered[active]);
    } else if (e.key === "Escape") {
      setQuery(null);
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <Search
        size={15}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
      />
      <TextInput
        id={id}
        value={display}
        accent={accent}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-invalid={Boolean(error)}
        placeholder={placeholder}
        className="pl-10 pr-9"
        error={error}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          if (query !== null) {
            const exact = options.find((opt) => normalizeSearch(opt) === normalizeSearch(query));
            if (exact) onChange(exact);
            else if (!query.trim()) onChange("");
            setQuery(null);
          }
        }}
      />
      <ChevronDown
        size={16}
        className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-transform ${
          open ? "rotate-180" : ""
        }`}
      />
      {open && !disabled && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg shadow-slate-900/5"
        >
          {filtered.length === 0 ? (
            <li className="px-3.5 py-2.5 text-sm text-slate-400">{emptyText}</li>
          ) : (
            filtered.map((opt, i) => {
              const selected = opt === value;
              return (
                <li
                  key={opt}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(opt);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center justify-between px-3.5 py-2 text-sm transition ${
                    i === active ? "bg-emerald-50/70" : ""
                  } ${
                    selected ? "font-semibold text-emerald-700" : "text-slate-700"
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {selected && <Check size={15} className="shrink-0 text-emerald-600" />}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * Ô tải lên giấy tờ.
 */
export function FileField({
  label,
  required,
  field,
  value,
  fileName,
  uploading,
  onSelect,
  onClear,
  error,
  t,
}) {
  const tr = t || ((key) => translate("vi", key));
  const [previewOpen, setPreviewOpen] = useState(false);

  return (
    <Field label={label} required={required} error={error} htmlFor={field}>
      {value ? (
        <>
          <div className="flex h-11 items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5">
            <FileCheck2 size={17} className="shrink-0 text-emerald-600" />
            <Tooltip content={fileName} className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="flex w-full cursor-pointer items-center gap-1.5 text-left text-xs font-semibold text-emerald-800 hover:text-emerald-950"
              >
                <span className="min-w-0 flex-1 truncate underline decoration-emerald-400 underline-offset-2">
                  {fileName}
                </span>
                <Eye size={13} className="shrink-0 text-emerald-600" />
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={onClear}
              className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              aria-label={tr("home.pr.file.removeAria")}
            >
              <X size={15} />
            </button>
          </div>
          <DocumentPreviewModal
            open={previewOpen}
            onClose={() => setPreviewOpen(false)}
            title={label || fileName}
            url={value}
          />
        </>
      ) : (
        <label
          className={`flex h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-3.5 transition ${
            error
              ? "border-rose-300 bg-rose-50/30 hover:border-rose-400"
              : uploading
              ? "border-emerald-400 bg-emerald-50/60"
              : "border-slate-300 bg-slate-50/70 hover:border-emerald-400 hover:bg-emerald-50/40"
          }`}
        >
          {uploading ? (
            <Loader2 size={16} className="shrink-0 animate-spin text-emerald-600" />
          ) : (
            <Upload size={16} className="shrink-0 text-emerald-600" />
          )}
          <span className="truncate text-xs font-semibold text-slate-600">
            {uploading ? tr("home.pr.file.uploading") : tr("home.pr.file.uploadPrompt")}
          </span>
          <input
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            disabled={uploading}
            onChange={(e) => onSelect(e.target.files?.[0])}
          />
        </label>
      )}
    </Field>
  );
}

/** Thẻ chọn dạng lựa chọn (dùng cho loại hình đối tác). */
export function OptionCard({ selected, onClick, title, hint, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex items-start gap-3.5 rounded-xl border p-4 text-left transition duration-200 ${
        selected
          ? "border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-200/80"
          : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50/60"
      }`}
    >
      {Icon && (
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${
            selected
              ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/20"
              : "bg-slate-100 text-slate-500 group-hover:bg-emerald-50 group-hover:text-emerald-700"
          }`}
        >
          <Icon size={18} />
        </span>
      )}
      <div className="min-w-0 flex-1 pr-5">
        <p className="text-sm font-bold text-slate-900">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p>
      </div>
      <span
        className={`absolute right-3.5 top-3.5 flex h-5 w-5 items-center justify-center rounded-full border transition ${
          selected
            ? "border-emerald-600 bg-emerald-600 text-white"
            : "border-slate-300 bg-white"
        }`}
      >
        {selected && <Check size={12} strokeWidth={3} />}
      </span>
    </button>
  );
}

/** Hàng checkbox đồng ý. */
export function CheckRow({ checked, onChange, children }) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${
        checked
          ? "border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-200/70"
          : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50/50"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
      />
      <span className="text-[13px] leading-relaxed text-slate-700">{children}</span>
    </label>
  );
}
