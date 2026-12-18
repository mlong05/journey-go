"use client";

/**
 * Trang thiết lập mật khẩu lần đầu cho đối tác mới được duyệt.
 *
 * Link trong email duyệt dẫn tới `/activate?token=...` — token này chỉ dùng được
 * một lần và hết hạn sau 72 giờ (backend kiểm tra cả khi vừa mở trang lẫn khi gửi).
 */
import React, { useEffect, useRef, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  AlertTriangle,
  Eye,
  EyeOff,
  CircleAlert,
  ArrowRight,
  Circle,
} from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import {
  activateAccount,
  checkActivationToken,
} from "@/features/partnerapplication/services/partnerApplicationService";
import { ROUTES } from "@/constants/routes";
import { STORAGE_KEYS } from "@/constants";
import { useT, translate, getLocale } from "@/i18n";
import LanguageSwitcher from "@/components/common/LanguageSwitcher";

/** Xóa phiên đăng nhập cũ (vd. Admin/Tourist đang đăng nhập sẵn trên cùng trình duyệt) trước khi sang /login. */
function clearExistingSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("journey_go_auth");
  localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.USER_INFO);
  window.dispatchEvent(new Event("storage"));
}

const CARD_CLS =
  "w-full max-w-[440px] rounded-3xl border border-emerald-900/10 bg-white p-7 sm:p-8 shadow-xl shadow-emerald-950/[0.06]";

function ActivateForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useT();
  const token = searchParams.get("token") || "";

  const [checkingToken, setCheckingToken] = useState(() => Boolean(token));
  const [tokenError, setTokenError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const redirectTimerRef = useRef(null);

  useEffect(() => () => {
    if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
  }, []);

  // Kiểm tra token ngay khi mở trang: nếu link đã dùng hoặc hết hạn thì chặn luôn, không hiện form.
  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    checkActivationToken(token)
      .then(() => {
        if (alive) setTokenError("");
      })
      .catch((err) => {
        if (!alive) return;
        setTokenError(
          err?.message ||
          err?.response?.data?.message ||
          translate(getLocale(), "misc.activate.invalidLinkDesc"),
        );
      })
      .finally(() => {
        if (alive) setCheckingToken(false);
      });
    return () => { alive = false; };
  }, [token]);

  const hasMinLength = password.length >= 8;
  const hasConfirm = confirmPassword.length > 0;
  const isMismatch = hasConfirm && password !== confirmPassword;
  const isMatch = hasConfirm && hasMinLength && password === confirmPassword;

  const goToLogin = () => {
    clearExistingSession();
    router.push(ROUTES.LOGIN);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!hasMinLength) {
      setError(t("misc.activate.errPasswordLength"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("misc.activate.errPasswordMismatch"));
      return;
    }

    setLoading(true);
    try {
      await activateAccount(token, password, confirmPassword);
      clearExistingSession();
      setDone(true);
      redirectTimerRef.current = setTimeout(() => router.push(ROUTES.LOGIN), 2500);
    } catch (err) {
      setError(
        err?.message ||
        err?.response?.data?.message ||
        t("misc.activate.errGeneric"),
      );
    } finally {
      setLoading(false);
    }
  };

  if (!token || tokenError) {
    return (
      <div className={`${CARD_CLS} text-center`}>
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-8 ring-rose-50/70">
          <AlertTriangle size={28} />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          {t("misc.activate.invalidLinkTitle")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          {tokenError || t("misc.activate.invalidLinkDesc")}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={goToLogin}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white shadow-sm shadow-emerald-700/20 transition hover:bg-emerald-800 cursor-pointer"
          >
            {t("common.login")}
            <ArrowRight size={14} />
          </button>
          <Link
            href={ROUTES.HOME}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
          >
            {t("misc.activate.backHome")}
          </Link>
        </div>
      </div>
    );
  }

  if (checkingToken) {
    return (
      <div className={`${CARD_CLS} text-center py-12`}>
        <Loader2 size={28} className="mx-auto animate-spin text-emerald-700" />
        <p className="mt-3 text-sm font-medium text-slate-500">{t("common.loading")}</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className={`${CARD_CLS} text-center`}>
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-8 ring-emerald-50/70">
          <CheckCircle2 size={30} />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          {t("misc.activate.successTitle")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          {t("misc.activate.successDesc")}
        </p>
        <button
          type="button"
          onClick={goToLogin}
          className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-sm shadow-emerald-700/20 transition hover:bg-emerald-800 cursor-pointer"
        >
          {t("common.login")}
          <ArrowRight size={15} />
        </button>
      </div>
    );
  }

  return (
    <div className={CARD_CLS}>
      <div className="mb-6 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
          <KeyRound size={12} />
          {t("misc.activate.partnerBadge")}
        </span>
        <h1 className="mt-3.5 text-xl font-bold tracking-tight text-slate-900">
          {t("misc.activate.title")}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
          {t("misc.activate.subtitle")}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="activate-new-password"
            className="mb-1.5 block text-xs font-semibold text-slate-700"
          >
            {t("misc.activate.newPasswordLabel")}
          </label>
          <div className="relative">
            <Lock
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="activate-new-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError("");
              }}
              autoComplete="new-password"
              placeholder={t("misc.activate.newPasswordPlaceholder")}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t("misc.activate.hidePassword") : t("misc.activate.showPassword")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p
            className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
              hasMinLength ? "text-emerald-700" : "text-slate-500"
            }`}
          >
            {hasMinLength ? (
              <CheckCircle2 size={13} className="shrink-0 text-emerald-600" />
            ) : (
              <Circle size={13} className="shrink-0 text-slate-300" />
            )}
            <span>{t("misc.activate.ruleMinLength")}</span>
          </p>
        </div>

        <div>
          <label
            htmlFor="activate-confirm-password"
            className="mb-1.5 block text-xs font-semibold text-slate-700"
          >
            {t("misc.activate.confirmPasswordLabel")}
          </label>
          <div className="relative">
            <ShieldCheck
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="activate-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError("");
              }}
              autoComplete="new-password"
              aria-invalid={isMismatch}
              placeholder={t("misc.activate.confirmPasswordPlaceholder")}
              className={`h-11 w-full rounded-xl border bg-white pl-10 pr-10 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition ${
                isMismatch
                  ? "border-rose-300 focus:border-rose-400 focus:ring-4 focus:ring-rose-100"
                  : isMatch
                    ? "border-emerald-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                    : "border-slate-200 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((v) => !v)}
              aria-label={
                showConfirmPassword ? t("misc.activate.hidePassword") : t("misc.activate.showPassword")
              }
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            >
              {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {isMismatch && (
            <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600">
              <CircleAlert size={13} className="shrink-0" />
              <span>{t("misc.activate.errPasswordMismatch")}</span>
            </p>
          )}
          {isMatch && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 size={13} className="shrink-0 text-emerald-600" />
              <span>{t("misc.activate.passwordMatch")}</span>
            </p>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            <CircleAlert size={14} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || isMismatch}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-sm shadow-emerald-700/20 transition hover:bg-emerald-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={15} />}
          {t("misc.activate.submit")}
        </button>
      </form>
    </div>
  );
}

export default function ActivatePage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#f3f9f6] via-white to-[#eef6f2] px-4 py-12">
      <div className="absolute right-4 top-4 z-10">
        <LanguageSwitcher />
      </div>
      <div className="mb-6">
        <BrandLogo />
      </div>
      <Suspense fallback={null}>
        <ActivateForm />
      </Suspense>
    </div>
  );
}
