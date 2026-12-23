"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { authService } from "@/features/auth/services/authService";
import { persistAuthSession } from "@/features/auth/services/authSession";
import { resolvePostLoginPath } from "@/services/authRedirect";
import { ROUTES } from "@/constants/routes";
import { useT } from "@/i18n";

const AuthScreen = dynamic(
  () => import("@/features/auth").then((m) => m.AuthScreen),
  { ssr: false, loading: () => null },
);

/**
 * Trang nhận kết quả đăng nhập OAuth2 (Google) qua luồng chuyển hướng.
 *
 * ⚠️ SECURITY (SEC-02): backend KHÔNG còn truyền JWT trên query string.
 * Thay vào đó backend chuyển hướng với `?code=<mã một lần>` (hạn 60 giây).
 * Trang này POST mã đó lên `/api/v1/auth/oauth2/exchange` để lấy token — token
 * không bao giờ nằm trên URL (tránh rò rỉ qua lịch sử trình duyệt, header
 * `Referer`, log của proxy/CDN/analytics).
 *
 * Giữ giao diện trang đăng nhập phía sau lớp mờ, hiển thị popup xử lý / thành công
 * ngay trên trang đăng nhập cho đến khi tải xong và chuyển vào trang đích.
 */
function OAuth2RedirectOverlay() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState("processing"); // processing | success | error
  const [message, setMessage] = useState("");
  const exchanged = useRef(false);

  useEffect(() => {
    if (exchanged.current) return;
    exchanged.current = true;

    const run = async () => {
      const code = searchParams.get("code");
      const error = searchParams.get("error");

      if (error) {
        setStatus("error");
        setMessage(error);
        return;
      }

      if (!code) {
        setStatus("error");
        setMessage(t("misc.oauth2.missingCode"));
        return;
      }

      try {
        const response = await authService.exchangeOAuth2Code(code);
        const payload = response?.data || response;
        const user = payload?.user;
        const roleStr = String(user?.role || "TOURIST").toUpperCase();

        persistAuthSession({
          accessToken: payload?.accessToken || payload?.token,
          refreshToken: payload?.refreshToken,
          user,
          fallbackRole: roleStr,
        });

        const targetPath = resolvePostLoginPath(roleStr);
        router.prefetch?.(targetPath);

        setStatus("success");
        // Xoá mã khỏi thanh địa chỉ để không lưu lại trong history.
        if (typeof window !== "undefined") {
          window.__jgLoggingOut = false;
          window.history.replaceState({}, "", window.location.pathname);
        }

        // Chuyển trang ngay sau 1 nhịp vẽ ngắn để trang đích nạp song song thay vì khựng 1.25s.
        setTimeout(() => {
          router.replace(targetPath);
        }, 120);
      } catch (err) {
        setStatus("error");
        setMessage(err?.message || t("misc.oauth2.exchangeError"));
      }
    };

    run();
  }, [searchParams, router, t]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 jg-backdrop-in"
      role="dialog"
      aria-modal="true"
    >
      {status === "error" ? (
        <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-2xl jg-popup-spring">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-8 ring-rose-100">
            <AlertTriangle size={28} />
          </div>
          <h1 className="text-lg font-bold text-slate-900">{t("misc.oauth2.failedTitle")}</h1>
          <p className="mt-2 text-sm text-slate-500">{message}</p>
          <button
            type="button"
            onClick={() => router.replace(ROUTES.LOGIN)}
            className="mt-6 inline-flex cursor-pointer items-center justify-center rounded-xl border border-slate-200 px-5 py-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
          >
            {t("misc.oauth2.backToLogin")}
          </button>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          className="w-full max-w-sm rounded-3xl border border-emerald-100 bg-white p-7 text-center shadow-2xl jg-popup-spring"
        >
          <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center">
            {status === "success" && (
              <span className="absolute inset-0 rounded-full bg-emerald-400/35 jg-ring-pulse" aria-hidden="true" />
            )}
            <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-teal-50 text-teal-600 ring-8 ring-teal-100">
              {status === "success" ? (
                <CheckCircle2 size={30} />
              ) : (
                <Loader2 size={28} className="animate-spin" />
              )}
            </div>
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            {status === "success" ? t("misc.oauth2.successTitle") : t("misc.oauth2.processingTitle")}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {status === "success"
              ? t("misc.oauth2.redirectingDesc")
              : t("misc.oauth2.pleaseWaitDesc")}
          </p>
          {status === "success" && (
            <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full origin-left rounded-full bg-gradient-to-r from-emerald-600 to-teal-400"
                style={{ animation: "jg-progress 0.65s ease-out forwards" }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function OAuth2RedirectPage() {
  return (
    <div className="relative min-h-screen">
      {/* Giữ nguyên trang đăng nhập phía sau lớp mờ trong lúc hiện popup kết quả */}
      <div className="pointer-events-none select-none" aria-hidden="true">
        <AuthScreen initialTab="login" />
      </div>
      <React.Suspense fallback={null}>
        <OAuth2RedirectOverlay />
      </React.Suspense>
    </div>
  );
}
