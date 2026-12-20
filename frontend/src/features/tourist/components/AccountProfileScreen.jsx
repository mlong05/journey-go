"use client";
/* eslint-disable @next/next/no-img-element -- ảnh đại diện / ảnh bìa lưu trên Cloudinary, Google, Wikimedia */

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Loader2, Camera, CheckCircle2, AlertTriangle, Eye, EyeOff, Lock, Award, ChevronDown, ChevronRight,
  Globe, UserRound, ImagePlus, MapPin, X,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import AccountLayout, { refreshAccountSummary } from "./AccountLayout";
import { touristService, getTourPreview } from "../services/touristService";
import { patchSessionUser, todayIso } from "../utils";
import { LimitedField } from "@/components/ui/LimitedField";
import { useT, useI18n, translate, getLocale, INTL_LOCALE, LOCALES } from "@/i18n";
import LanguageConfirmModal from "@/components/common/LanguageConfirmModal";
import "../profile-passport.css";

const input = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 aria-[invalid=true]:border-rose-400";
const initials = (name) => String(name || "?").trim().split(/\s+/).slice(-2).map((w) => w[0]).join("").toUpperCase();
/** Số điện thoại Việt Nam: 0xxxxxxxxx hoặc +84xxxxxxxxx (đầu số di động 3/5/7/8/9). */
const PHONE_RE = /^(0|\+84)(3|5|7|8|9)\d{8}$/;
const monthYear = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
const FALLBACK_COVER = "/image/hero/mucangchai-terraces.jpg";

/** Màu mực của từng con tem (xoay vòng) và góc nghiêng — để dải tem trông như đóng dấu thật. */
const STAMP_INKS = ["#0F766E", "#C2410C", "#4338CA", "#A16207", "#BE123C"];
const STAMP_ROT = [-6, 4, -2, 7, -4];
const STAMP_SLOTS = 5;

function Toast({ kind, text }) {
  if (!text) return null;
  const ok = kind === "ok";
  return (
    <p role={ok ? "status" : "alert"} className={`jg-fade-in flex items-start gap-1.5 text-sm font-semibold ${ok ? "text-emerald-700" : "text-rose-600"}`}>
      {ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}{text}
    </p>
  );
}

/** Popup thông báo đổi thông tin thành công có hiệu ứng pop-up bật nhẹ & vẽ dấu tích. */
function SuccessPopup({ text, onClose }) {
  const t = useT();
  useEffect(() => {
    if (!text) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [text, onClose]);

  if (!text || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[3px] jg-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-success-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="status"
        aria-live="polite"
        className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-100 p-6 text-center space-y-4 jg-popup-spring"
      >
        <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-teal-400/40 jg-ring-pulse" aria-hidden="true" />
          <div className="relative w-16 h-16 rounded-full bg-teal-700 ring-8 ring-teal-50 flex items-center justify-center shadow-lg shadow-teal-700/25">
            <svg viewBox="0 0 24 24" className="w-8 h-8 text-white" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 13l4 4L19 7" className="jg-check-draw" />
            </svg>
          </div>
        </div>
        <div className="space-y-1.5">
          <h2 id="profile-success-title" className="text-lg font-bold text-slate-900">
            {t("account.profile.successTitle")}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">{text}</p>
        </div>
        <div className="pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full inline-flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] cursor-pointer"
          >
            {t("account.profile.successClose")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Popup danh sách các vùng miền đã đến kèm số chuyến đi và tên tour. */
function VisitedRegionsModal({ open, regions, onClose }) {
  const t = useT();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[3px] jg-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="visited-regions-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-5 shadow-2xl jg-popup-spring">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-100">
              <MapPin size={18} />
            </span>
            <h2 id="visited-regions-title" className="text-base font-extrabold text-slate-900">
              {t("account.profile.fieldRegions")} ({regions.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("account.profile.successClose")}
            className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <ul className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
          {regions.map((r) => (
            <li key={r.id} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">{r.name || `#${r.id}`}</span>
                <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 ring-1 ring-teal-200/70">
                  {t("account.profile.regionsTripCount", { count: r.count })}
                </span>
              </div>
              {r.tours.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600">
                  {r.tours.map((title) => (
                    <li key={title} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600/70" aria-hidden="true" />
                      <span>{title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-4">
          <button
            type="button"
            onClick={onClose}
            className="w-full inline-flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] cursor-pointer"
          >
            {t("account.profile.successClose")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ─────────────────────────── Trang dữ liệu hộ chiếu ─────────────────────────── */

/**
 * Đầu trang: dải ảnh bìa (đổi được) + lời chào, ảnh hộ chiếu có nút camera rõ ràng,
 * họ tên và 5 chỉ số hộ chiếu (bấm nhanh sang Thành tựu / Điểm thưởng).
 */
function PassportHero({ user, stats, visitedRegions = [], cover, onAvatar, avatarBusy, onCover, onCoverReset, coverBusy }) {
  const { t, locale } = useI18n();
  const numLocale = INTL_LOCALE[locale];
  const fileRef = useRef(null);
  const coverRef = useRef(null);
  const [regionsOpen, setRegionsOpen] = useState(false);
  const firstName = String(user?.fullName || "").trim().split(/\s+/).pop();
  const num = (v) => (v === null || v === undefined ? "–" : Number(v).toLocaleString(numLocale));
  const fields = [
    { key: "member", label: t("account.profile.fieldMemberSince"), value: monthYear(user?.createdAt) || "–" },
    { key: "trips", label: t("account.profile.fieldTrips"), value: num(stats.done), href: ROUTES.TRIPS },
    {
      key: "regions",
      label: t("account.profile.fieldRegions"),
      value: num(stats.regions),
      onClick: visitedRegions.length > 0 ? () => setRegionsOpen(true) : undefined,
    },
    { key: "stamps", label: t("account.profile.fieldStamps"), value: num(stats.badges), href: ROUTES.ACCOUNT_ACHIEVEMENTS },
    { key: "points", label: t("account.profile.fieldPoints"), value: num(stats.points), href: ROUTES.ACCOUNT_REWARDS },
  ];

  return (
    <section
      className="overflow-hidden rounded-[26px] border border-slate-200/90 bg-white shadow-[0_14px_34px_-24px_rgba(15,23,42,0.38)]"
      aria-labelledby="passport-name"
    >
      {/* Dải ảnh bìa: ảnh du khách chọn → ảnh chuyến gần nhất → ruộng bậc thang Mù Cang Chải */}
      <div className="relative h-32 sm:h-36">
        <img src={cover || FALLBACK_COVER} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(15,23,42,0.08)_0%,rgba(15,23,42,0.58)_100%)]" aria-hidden="true" />
        {/* Nút đổi / gỡ ảnh bìa */}
        <div className="absolute right-3 top-3 flex gap-2">
          {user?.coverImageUrl && (
            <button
              type="button"
              onClick={onCoverReset}
              disabled={coverBusy}
              aria-label={t("account.profile.coverReset")}
              title={t("account.profile.coverReset")}
              className="grid h-8 w-8 place-items-center rounded-xl bg-white/90 text-slate-700 shadow-sm backdrop-blur transition hover:bg-white disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={() => coverRef.current?.click()}
            disabled={coverBusy}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white/90 px-3 text-xs font-bold text-slate-800 shadow-sm backdrop-blur transition hover:bg-white disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
          >
            {coverBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
            {t("account.profile.coverChange")}
          </button>
        </div>
        <input ref={coverRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onCover} className="hidden" />
        <p className="font-script absolute bottom-3 left-5 text-3xl leading-none text-orange-100 drop-shadow sm:left-[144px] sm:text-[32px]">
          {t("home.hero.greetingUser", { name: firstName })}
        </p>
      </div>

      <div className="jg-passport-page px-5 pb-5 sm:px-6 sm:pb-6">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end">
          {/* Ảnh đại diện tròn đồng bộ toàn hệ thống, có nút camera nhỏ ở góc */}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={avatarBusy}
            aria-label={t("account.profile.changeAvatarAria")}
            className="group relative -mt-12 h-24 w-24 shrink-0 rounded-full border-4 border-white bg-teal-700 shadow-[0_10px_24px_-10px_rgba(15,23,42,0.5)] cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/40"
          >
            <span className="block h-full w-full overflow-hidden rounded-full">
              {user?.avatarUrl
                ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" />
                : <span className="grid h-full w-full place-items-center text-3xl font-extrabold text-white">{initials(user?.fullName)}</span>}
              <span className="absolute inset-0 grid place-items-center rounded-full bg-slate-900/50 text-xs font-bold text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                {avatarBusy
                  ? <Loader2 size={18} className="animate-spin" />
                  : <span className="flex flex-col items-center gap-1"><Camera size={16} />{t("account.profile.changeAvatar")}</span>}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="absolute bottom-0 right-0 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-teal-700 text-white shadow-sm transition group-hover:bg-teal-800"
            >
              {avatarBusy ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
            </span>
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onAvatar} className="hidden" />

          <div className="min-w-0 flex-1 sm:pb-1">
            <h1 id="passport-name" className="truncate text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[26px]">{user?.fullName}</h1>
            <p className="truncate text-sm text-slate-500">{user?.email}</p>
          </div>
        </div>

        {/* 5 chỉ số kiểu hộ chiếu */}
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-0 sm:divide-x sm:divide-slate-200/80">
          {fields.map(({ key, label, value, href, onClick }) => {
            const interactive = Boolean(href || onClick);
            const inner = (
              <>
                <dt className="flex items-center gap-1 truncate text-xs font-medium text-slate-500">
                  <span className="truncate">{label}</span>
                  {interactive && <ChevronRight size={12} className="shrink-0 text-slate-400 group-hover:text-teal-700" />}
                </dt>
                <dd className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900 transition-colors group-hover:text-teal-800">{value}</dd>
              </>
            );
            return (
              <div key={key} className="min-w-0 sm:px-4 sm:first:pl-0">
                {href ? (
                  <Link
                    href={href}
                    className="group -mx-2 -my-1.5 block rounded-xl px-2 py-1.5 transition hover:bg-teal-50/70"
                  >
                    {inner}
                  </Link>
                ) : onClick ? (
                  <button
                    type="button"
                    onClick={onClick}
                    className="group -mx-2 -my-1.5 block w-full cursor-pointer rounded-xl px-2 py-1.5 text-left transition hover:bg-teal-50/70"
                  >
                    {inner}
                  </button>
                ) : (
                  <div className="py-0.5">{inner}</div>
                )}
              </div>
            );
          })}
        </dl>
        <VisitedRegionsModal open={regionsOpen} regions={visitedRegions} onClose={() => setRegionsOpen(false)} />
      </div>
    </section>
  );
}

/* ─────────────────────────── Cài đặt tài khoản ─────────────────────────── */

const ROW_TONES = {
  teal: { icon: "bg-teal-50 text-teal-700 ring-1 ring-teal-100", openBox: "bg-slate-50/70", hover: "hover:bg-slate-50/80", chevronOn: "bg-teal-700 text-white" },
  indigo: { icon: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100", openBox: "bg-slate-50/70", hover: "hover:bg-slate-50/80", chevronOn: "bg-indigo-600 text-white" },
  orange: { icon: "bg-orange-50 text-orange-600 ring-1 ring-orange-100", openBox: "bg-slate-50/70", hover: "hover:bg-slate-50/80", chevronOn: "bg-orange-600 text-white" },
};

function SettingsRow({ id, Icon, title, summary, open, onToggle, tone: toneKey = "teal", children }) {
  const tone = ROW_TONES[toneKey] || ROW_TONES.teal;
  return (
    <div className={`transition-colors ${open ? tone.openBox : ""}`}>
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          className={`flex w-full items-center gap-3.5 px-5 py-4 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500/40 sm:px-6 ${open ? "" : tone.hover}`}
        >
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone.icon}`}>
            <Icon size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-slate-900">{title}</span>
            <span className="block truncate text-xs text-slate-500 sm:text-sm">{summary}</span>
          </span>
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${open ? tone.chevronOn : "text-slate-400"}`}>
            <ChevronDown size={17} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </span>
        </button>
      </h3>
      {open && (
        <div id={`${id}-panel`} className="jg-fade-in px-5 pb-5 pt-1 sm:px-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

/** Sửa họ tên, số điện thoại (email chỉ xem). Nút Lưu chỉ bật khi dữ liệu thay đổi. */
function PersonalForm({ user, onSaved, onClose, confirm }) {
  const t = useT();
  const initialName = user?.fullName || "";
  const initialPhone = user?.phone || "";
  const [form, setForm] = useState({ fullName: initialName, phone: initialPhone });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const phone = form.phone.replace(/\s+/g, "");
  const isDirty = form.fullName.trim() !== initialName.trim() || phone !== initialPhone.replace(/\s+/g, "");
  const errors = {
    fullName: !form.fullName.trim() ? t("account.profile.errFullNameRequired") : "",
    phone: phone && !PHONE_RE.test(phone) ? t("account.profile.errPhoneInvalid") : "",
  };

  const save = async (e) => {
    e.preventDefault();
    if (!isDirty || errors.fullName || errors.phone) return;
    const summary = [form.fullName.trim(), phone || t("account.profile.noPhone")].filter(Boolean).join(" · ");
    const ok = await confirm({
      tone: "brand",
      icon: "info",
      title: t("account.profile.confirmSaveTitle"),
      subject: summary,
      description: t("account.profile.confirmSaveDesc"),
      confirmLabel: t("account.profile.confirmSaveBtn"),
      cancelLabel: t("account.profile.cancel"),
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const u = await touristService.updateProfile({ fullName: form.fullName.trim(), phone: phone || null, avatarUrl: user?.avatarUrl || null });
      setForm({ fullName: u?.fullName || "", phone: u?.phone || "" });
      setBusy(false);
      onSaved(u, translate(getLocale(), "account.profile.savedInfo"));
    } catch (err) {
      setError(err?.message || translate(getLocale(), "account.profile.saveError"));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="acc-name" className="mb-1.5 block text-xs font-bold text-slate-600">{t("account.profile.fullName")}</label>
        <LimitedField
          as="input"
          limit={150}
          id="acc-name"
          className={input}
          value={form.fullName}
          autoComplete="name"
          aria-invalid={Boolean(errors.fullName)}
          onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
        />
        {errors.fullName && <p className="mt-1 text-xs font-semibold text-rose-600">{errors.fullName}</p>}
      </div>
      <div>
        <label htmlFor="acc-phone" className="mb-1.5 block text-xs font-bold text-slate-600">{t("account.profile.phone")}</label>
        <input
          id="acc-phone"
          className={input}
          value={form.phone}
          maxLength={20}
          inputMode="tel"
          autoComplete="tel"
          aria-invalid={Boolean(errors.phone)}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
          placeholder="0912345678"
        />
        {errors.phone && <p className="mt-1 text-xs font-semibold text-rose-600">{errors.phone}</p>}
      </div>
      <div className="sm:col-span-2">
        <label htmlFor="acc-email" className="mb-1.5 block text-xs font-bold text-slate-600">{t("account.profile.email")}</label>
        <input id="acc-email" className={`${input} bg-slate-50 text-slate-500`} value={user?.email || ""} disabled />
        <p className="mt-1.5 flex items-center gap-1 text-xs text-slate-400"><Lock size={11} />{t("account.profile.emailLockedNote")}</p>
      </div>
      {error && <div className="sm:col-span-2"><Toast kind="err" text={error} /></div>}
      <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
        <button
          type="submit"
          disabled={busy || !isDirty || Boolean(errors.fullName || errors.phone)}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          {busy && <Loader2 size={15} className="animate-spin" />}
          {t("account.profile.save")}
        </button>
        {isDirty && (
          <button
            type="button"
            onClick={() => { setForm({ fullName: initialName, phone: initialPhone }); setError(""); }}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50 cursor-pointer"
          >
            {t("account.profile.cancel")}
          </button>
        )}
        {!isDirty && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50 cursor-pointer"
          >
            {t("account.profile.cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

/** Độ mạnh mật khẩu 0–3: độ dài ≥ 8, có chữ hoa + chữ thường, có số hoặc ký tự đặc biệt. */
function strength(pw) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) s += 1;
  return pw.length < 6 ? Math.min(s, 1) : s;
}
const STRENGTH = [["", ""], ["account.profile.pwWeak", "bg-rose-500"], ["account.profile.pwMedium", "bg-amber-500"], ["account.profile.pwStrong", "bg-emerald-500"]];

function PasswordField({ id, label, value, onChange, autoComplete, invalid }) {
  const t = useT();
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-bold text-slate-600">{label}</label>
      <div className="relative">
        <input id={id} type={show ? "text" : "password"} className={`${input} pr-10`} value={value} onChange={onChange} autoComplete={autoComplete} aria-invalid={invalid} maxLength={100} />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? t("account.profile.hidePassword") : t("account.profile.showPassword")}
          className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
        >
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </div>
  );
}

/** Đổi mật khẩu (tài khoản Google: đặt mật khẩu, không cần mật khẩu hiện tại). */
function PasswordForm({ user, onDone, onClose, confirm }) {
  const t = useT();
  const isGoogle = user?.authProvider === "GOOGLE";
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const score = strength(form.newPassword);
  const mismatch = form.confirmPassword && form.confirmPassword !== form.newPassword;
  const tooShort = form.newPassword && form.newPassword.length < 6;

  const submit = async (e) => {
    e.preventDefault();
    if (tooShort || mismatch || !form.newPassword) return;
    const ok = await confirm({
      tone: "warning",
      icon: "warning",
      title: t("account.profile.confirmPwTitle"),
      description: t("account.profile.confirmPwDesc"),
      confirmLabel: isGoogle ? t("account.profile.setPassword") : t("account.profile.changePassword"),
      cancelLabel: t("account.profile.cancel"),
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await touristService.changePassword(form);
      onDone(translate(getLocale(), "account.profile.pwChanged"));
    } catch (err) {
      setError(err?.message || translate(getLocale(), "account.profile.pwChangeError"));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      {!isGoogle && (
        <div className="sm:col-span-2 sm:max-w-sm">
          <PasswordField id="pw-cur" label={t("account.profile.currentPassword")} value={form.currentPassword} onChange={set("currentPassword")} autoComplete="current-password" />
        </div>
      )}
      <div>
        <PasswordField id="pw-new" label={t("account.profile.newPassword")} value={form.newPassword} onChange={set("newPassword")} autoComplete="new-password" invalid={Boolean(tooShort)} />
        {form.newPassword && (
          <div className="mt-2" aria-live="polite">
            <div className="flex gap-1">
              {[1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${score >= i ? STRENGTH[score][1] : "bg-slate-200"}`} />)}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {tooShort
                ? t("account.profile.pwTooShort")
                : t("account.profile.pwStrength", { level: t(STRENGTH[score][0] || "account.profile.pwWeak") })}
            </p>
          </div>
        )}
      </div>
      <div>
        <PasswordField id="pw-confirm" label={t("account.profile.confirmPassword")} value={form.confirmPassword} onChange={set("confirmPassword")} autoComplete="new-password" invalid={Boolean(mismatch)} />
        {mismatch && <p className="mt-1 text-xs font-semibold text-rose-600">{t("account.profile.pwMismatch")}</p>}
      </div>
      {error && <div className="sm:col-span-2"><Toast kind="err" text={error} /></div>}
      <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
        <button
          type="submit"
          disabled={busy || !form.newPassword || Boolean(tooShort || mismatch) || (!isGoogle && !form.currentPassword)}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          {busy && <Loader2 size={15} className="animate-spin" />}
          {isGoogle ? t("account.profile.setPassword") : t("account.profile.changePassword")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50 cursor-pointer"
        >
          {t("account.profile.cancel")}
        </button>
      </div>
    </form>
  );
}

/** Chọn ngôn ngữ hiển thị — mở popup xác nhận trước khi lưu và tải lại trang. */
function LanguagePicker() {
  const { t, locale } = useI18n();
  const [pendingLocale, setPendingLocale] = useState(null);
  const pick = (code) => {
    if (code === locale) return;
    setPendingLocale(code);
  };
  return (
    <div>
      <div className="grid max-w-md grid-cols-3 gap-2.5" role="radiogroup" aria-label={t("account.profile.prefsLanguage")}>
        {LOCALES.map((l) => {
          const on = l.code === locale;
          return (
            <button
              key={l.code}
              type="button"
              role="radio"
              aria-checked={on}
              lang={l.code}
              onClick={() => pick(l.code)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition cursor-pointer ${
                on
                  ? "border-teal-600 bg-teal-50 text-teal-800 shadow-2xs"
                  : "border-slate-200 text-slate-700 hover:border-teal-300 hover:bg-slate-50"
              }`}
            >
              {l.label}
            </button>
          );
        })}
      </div>
      <LanguageConfirmModal targetCode={pendingLocale} onClose={() => setPendingLocale(null)} />
    </div>
  );
}

/** Dải "hoàn thiện hồ sơ" — chỉ hiện khi còn thiếu: phần trăm + việc tiếp theo cần làm. */
function CompletenessBanner({ user, stats, onAddPhone }) {
  const t = useT();
  const trips = (stats.upcoming || 0) + (stats.done || 0);
  const steps = [
    { key: "avatar", done: Boolean(user?.avatarUrl), label: t("account.profile.stepAvatarHint") },
    { key: "phone", done: Boolean(user?.phone), label: t("account.profile.stepPhone"), action: { label: t("account.profile.stepAdd"), onClick: onAddPhone } },
    { key: "trip", done: trips > 0, label: t("account.profile.stepTrip"), action: { label: t("account.profile.stepExplore"), href: ROUTES.HOME } },
    { key: "badge", done: stats.badges > 0, label: t("account.profile.stepBadge"), action: { label: t("account.profile.stepView"), href: ROUTES.ACCOUNT_ACHIEVEMENTS } },
  ];
  if (stats.upcoming === null) return null;
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const percent = Math.round((doneCount / steps.length) * 100);
  const nextStep = steps.find((s) => !s.done);
  const actionCls = "shrink-0 rounded-xl bg-white px-3.5 py-1.5 text-xs font-bold text-teal-800 shadow-xs ring-1 ring-teal-200/80 transition hover:bg-teal-50 cursor-pointer";
  return (
    <div className="mx-5 mb-3 mt-1 flex flex-wrap items-center gap-3 rounded-2xl border border-teal-100 bg-teal-50/70 px-4 py-3 sm:mx-6">
      <span className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-extrabold tabular-nums text-white">
        {t("account.profile.completeBanner", { percent })}
      </span>
      <span className="min-w-0 flex-1 text-sm text-teal-950/80">{nextStep.label}</span>
      {nextStep.action && (nextStep.action.href
        ? <Link href={nextStep.action.href} className={actionCls}>{nextStep.action.label}</Link>
        : <button type="button" onClick={nextStep.action.onClick} className={actionCls}>{nextStep.action.label}</button>)}
    </div>
  );
}

function SettingsPanel({ user, stats, onSaved, confirm, onSuccess }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState("personal");
  const toggle = (key) => { setOpen((cur) => (cur === key ? null : key)); };
  const isGoogle = user?.authProvider === "GOOGLE";
  const joined = user?.createdAt
    ? new Intl.DateTimeFormat(INTL_LOCALE[locale] || locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(user.createdAt))
    : "–";
  const currentLang = LOCALES.find((l) => l.code === locale)?.label || locale;

  return (
    <section
      className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_12px_32px_-24px_rgba(15,23,42,0.35)]"
      aria-labelledby="settings-title"
    >
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 id="settings-title" className="text-lg font-extrabold tracking-tight text-slate-900">
          {t("account.profile.settingsHeading")}
        </h2>
      </div>

      <CompletenessBanner user={user} stats={stats} onAddPhone={() => { setOpen("personal"); }} />

      <div className="divide-y divide-slate-100">
        <SettingsRow
          id="personal"
          Icon={UserRound}
          tone="teal"
          title={t("account.profile.rowPersonal")}
          summary={[user?.fullName, user?.phone || t("account.profile.noPhone")].filter(Boolean).join(" · ")}
          open={open === "personal"}
          onToggle={() => toggle("personal")}
        >
          <PersonalForm
            user={user}
            confirm={confirm}
            onClose={() => setOpen(null)}
            onSaved={(u, text) => { onSaved(u); onSuccess(text); }}
          />
        </SettingsRow>

        <SettingsRow
          id="security"
          Icon={Lock}
          tone="orange"
          title={t("account.profile.rowSecurity")}
          summary={t("account.profile.securitySummary", { method: isGoogle ? t("account.profile.methodGoogle") : t("account.profile.methodEmail"), date: joined })}
          open={open === "security"}
          onToggle={() => toggle("security")}
        >
          <PasswordForm user={user} confirm={confirm} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); onSuccess(text); }} />
        </SettingsRow>

        <SettingsRow
          id="language"
          Icon={Globe}
          tone="indigo"
          title={t("account.profile.prefsLanguage")}
          summary={currentLang}
          open={open === "language"}
          onToggle={() => toggle("language")}
        >
          <LanguagePicker />
        </SettingsRow>
      </div>
    </section>
  );
}

/* ─────────────────────────── Dải tem di sản ─────────────────────────── */

function StampStrip({ badges }) {
  const { t, locale } = useI18n();
  const fmt = (iso) => (iso ? new Intl.DateTimeFormat(INTL_LOCALE[locale] || locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso)) : "");
  const recent = useMemo(() => [...badges]
    .sort((a, b) => String(b.earnedAt || "").localeCompare(String(a.earnedAt || "")))
    .slice(0, STAMP_SLOTS), [badges]);
  const ghosts = Math.max(0, STAMP_SLOTS - recent.length);

  return (
    <section
      className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-[0_12px_32px_-24px_rgba(15,23,42,0.3)] sm:p-6"
      aria-labelledby="stamps-title"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="stamps-title" className="text-lg font-extrabold tracking-tight text-slate-900">
          {t("account.profile.stampsHeading")}
        </h2>
        <Link
          href={ROUTES.ACCOUNT_ACHIEVEMENTS}
          className="inline-flex items-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 transition hover:bg-teal-100 sm:text-sm"
        >
          {t("account.profile.stampsViewAll")}
          <ChevronRight size={15} />
        </Link>
      </div>
      {badges.length === 0 && <p className="mt-1.5 text-sm text-slate-500">{t("account.profile.stampsEmpty")}</p>}

      <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-5 sm:gap-5">
        {recent.map((b, i) => {
          const ink = STAMP_INKS[i % STAMP_INKS.length];
          return (
            <li key={b.id ?? `${b.badgeId}-${i}`} className="flex flex-col items-center text-center">
              <div
                className="jg-stamp jg-stamp-press grid h-[82px] w-[82px] place-items-center rounded-full border-[3px] p-1 transition-transform hover:scale-105"
                style={{ "--rot": `${STAMP_ROT[i % STAMP_ROT.length]}deg`, "--i": i, borderColor: ink, color: ink }}
                title={b.badgeDescription || b.badgeName}
              >
                <span className="grid h-full w-full place-items-center overflow-hidden rounded-full border border-dashed" style={{ borderColor: ink }}>
                  {b.badgeIconUrl
                    ? <img src={b.badgeIconUrl} alt="" className="h-12 w-12 object-contain" />
                    : <Award size={28} strokeWidth={1.75} />}
                </span>
              </div>
              <p className="mt-2.5 line-clamp-2 text-xs font-bold leading-snug text-slate-800">{b.badgeName}</p>
              {b.earnedAt && <p className="mt-0.5 text-[11px] tabular-nums text-slate-400">{fmt(b.earnedAt)}</p>}
            </li>
          );
        })}
        {Array.from({ length: ghosts }, (_, i) => (
          <li key={`ghost-${i}`} className="flex flex-col items-center justify-start text-center" aria-hidden="true">
            <div
              className="jg-stamp grid h-[82px] w-[82px] place-items-center rounded-full border-2 border-dashed border-slate-200/90 bg-slate-50/40 text-xl font-extrabold text-slate-300"
              style={{ "--rot": `${STAMP_ROT[(recent.length + i) % STAMP_ROT.length]}deg` }}
            >
              ?
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ─────────────────────────── Trang ─────────────────────────── */

/** Trang /account — Hồ sơ du khách: thông tin hộ chiếu, cài đặt tài khoản, dải tem di sản. */
export default function AccountProfileScreen() {
  return (
    <AccountLayout>
      <ProfileContent />
    </AccountLayout>
  );
}

function ProfileContent() {
  const { t, locale } = useI18n();
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");
  const [data, setData] = useState({ bookings: null, badges: [], points: null });
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState({ kind: "", text: "" });
  const [coverBusy, setCoverBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const { confirm, confirmDialog } = useConfirm();
  const today = todayIso();

  useEffect(() => {
    touristService.me().then(setUser).catch((e) => setError(e?.message || translate(getLocale(), "account.profile.loadError")));
    Promise.all([
      touristService.myBadges().catch(() => []),
      touristService.myPoints().catch(() => null),
    ]).then(([badges, points]) => setData((d) => ({ ...d, badges, points: points?.currentBalance ?? null })));
  }, []);

  useEffect(() => {
    let alive = true;
    // Danh sách tour công khai để tính vùng miền và lấy ảnh bìa mặc định khi người dùng chưa tải ảnh riêng.
    Promise.all([
      touristService.publishedTours({ size: 200 }).catch(() => null),
      touristService.myBookings({ all: true }).catch(() => []),
    ]).then(([, bookings]) => {
      if (alive) setData((d) => ({ ...d, bookings }));
    });
    return () => { alive = false; };
  }, [locale]);

  const { stats, visitedRegions, cover: tripCover } = useMemo(() => {
    const bookings = data.bookings;
    if (!bookings) return { stats: { upcoming: null, done: null, regions: null, badges: null, points: data.points }, visitedRegions: [], cover: null };
    const isDone = (b) => b.status === "COMPLETED" || (b.status === "CONFIRMED" && b.experienceDate < today);
    const done = bookings.filter(isDone).sort((a, b) => String(b.experienceDate).localeCompare(String(a.experienceDate)));
    const upcoming = bookings.filter((b) => b.status === "CONFIRMED" && b.experienceDate >= today);
    const regionMap = new Map();
    for (const b of done) {
      const preview = getTourPreview(b.tourId, locale);
      if (!preview?.regionId) continue;
      const key = String(preview.regionId);
      const entry = regionMap.get(key) || {
        id: key,
        name: preview.regionName || "",
        count: 0,
        tours: [],
      };
      entry.count += 1;
      const title = (preview.title || b.tourTitle || "").trim();
      if (title && !entry.tours.includes(title)) entry.tours.push(title);
      regionMap.set(key, entry);
    }
    const regions = [...regionMap.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, INTL_LOCALE[locale] || locale),
    );
    const lastCover = done.map((b) => getTourPreview(b.tourId)?.coverImageUrl).find(Boolean) || null;
    return {
      stats: { upcoming: upcoming.length, done: done.length, regions: regions.length, badges: data.badges.length, points: data.points },
      visitedRegions: regions,
      cover: lastCover,
    };
  }, [data, today, locale]);

  const saved = (u) => {
    setUser(u);
    patchSessionUser({ fullName: u.fullName, name: u.fullName, phone: u.phone || "", avatarUrl: u.avatarUrl });
    refreshAccountSummary();
  };

  const onAvatar = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) { setAvatarMsg({ kind: "err", text: translate(getLocale(), "account.profile.avatarTypeError") }); return; }
    if (file.size > 5 * 1024 * 1024) { setAvatarMsg({ kind: "err", text: translate(getLocale(), "account.profile.avatarSizeError") }); return; }
    const ok = await confirm({
      tone: "brand",
      icon: "info",
      title: t("account.profile.confirmAvatarTitle"),
      subject: file.name,
      description: t("account.profile.confirmAvatarDesc"),
      confirmLabel: t("account.profile.confirmSaveBtn"),
      cancelLabel: t("account.profile.cancel"),
    });
    if (!ok) return;
    setAvatarBusy(true); setAvatarMsg({ kind: "", text: "" });
    try { saved(await touristService.uploadAvatar(file)); setSuccessMsg(translate(getLocale(), "account.profile.avatarUpdated")); }
    catch (err) { setAvatarMsg({ kind: "err", text: err?.message || translate(getLocale(), "account.profile.avatarUploadError") }); }
    finally { setAvatarBusy(false); }
  };

  /** Ảnh bìa: chọn từ máy ⇒ xác nhận ⇒ tải lên Cloudinary ⇒ lưu URL vào tài khoản. */
  const onCover = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) { setAvatarMsg({ kind: "err", text: translate(getLocale(), "account.profile.avatarTypeError") }); return; }
    if (file.size > 8 * 1024 * 1024) { setAvatarMsg({ kind: "err", text: translate(getLocale(), "account.profile.coverSizeError") }); return; }
    const ok = await confirm({
      tone: "brand",
      icon: "info",
      title: t("account.profile.confirmCoverTitle"),
      subject: file.name,
      description: t("account.profile.confirmCoverDesc"),
      confirmLabel: t("account.profile.confirmSaveBtn"),
      cancelLabel: t("account.profile.cancel"),
    });
    if (!ok) return;
    setCoverBusy(true); setAvatarMsg({ kind: "", text: "" });
    try {
      const url = await touristService.uploadImage(file, "journeygo/profile-covers");
      setUser(await touristService.updateProfile({ coverImageUrl: url }));
      setSuccessMsg(translate(getLocale(), "account.profile.coverUpdated"));
    } catch (err) { setAvatarMsg({ kind: "err", text: err?.message || translate(getLocale(), "account.profile.coverSaveError") }); }
    finally { setCoverBusy(false); }
  };

  /** Bỏ ảnh bìa riêng ⇒ xác nhận ⇒ về ảnh mặc định (ảnh chuyến gần nhất / phong cảnh). */
  const onCoverReset = async () => {
    const ok = await confirm({
      tone: "warning",
      icon: "warning",
      title: t("account.profile.confirmCoverResetTitle"),
      description: t("account.profile.confirmCoverResetDesc"),
      confirmLabel: t("account.profile.confirmSaveBtn"),
      cancelLabel: t("account.profile.cancel"),
    });
    if (!ok) return;
    setCoverBusy(true); setAvatarMsg({ kind: "", text: "" });
    try {
      setUser(await touristService.updateProfile({ coverImageUrl: "" }));
      setSuccessMsg(translate(getLocale(), "account.profile.coverResetDone"));
    }
    catch (err) { setAvatarMsg({ kind: "err", text: err?.message || translate(getLocale(), "account.profile.coverSaveError") }); }
    finally { setCoverBusy(false); }
  };

  if (error) return <p role="alert" className="text-sm font-semibold text-rose-600">{error}</p>;
  if (!user) {
    return (
      <div className="space-y-5" aria-busy="true">
        <div className="jg-shimmer h-72 rounded-[26px]" />
        <div className="jg-shimmer h-80 rounded-3xl" />
        <div className="jg-shimmer h-44 rounded-3xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {confirmDialog}
      <SuccessPopup text={successMsg} onClose={() => setSuccessMsg("")} />
      <PassportHero
        user={user}
        stats={stats}
        visitedRegions={visitedRegions}
        cover={user.coverImageUrl || tripCover}
        onAvatar={onAvatar}
        avatarBusy={avatarBusy}
        onCover={onCover}
        onCoverReset={onCoverReset}
        coverBusy={coverBusy}
      />
      {avatarMsg.text && <Toast kind={avatarMsg.kind} text={avatarMsg.text} />}
      <SettingsPanel user={user} stats={stats} onSaved={saved} confirm={confirm} onSuccess={setSuccessMsg} />
      <StampStrip badges={data.badges} />
    </div>
  );
}
