"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { hasLocalSession, pingSession, SESSION_PING_INTERVAL_MS } from "@/services/sessionService";

/** Các trang đăng nhập — không cần heartbeat (chưa có phiên). */
const AUTH_PATHS = ["/login", "/register", "/auth", "/activate", "/oauth2"];
/** Giãn cách tối thiểu giữa 2 lần ping liên tiếp do focus/visibility (tránh spam khi chuyển tab/click). */
const MIN_PING_GAP_MS = 10_000;

const isAuthPath = (path) =>
  AUTH_PATHS.some((p) => path === p || path?.startsWith(`${p}/`) || path?.startsWith(`${p}?`));

/**
 * ⚠️ SECURITY (SESSION-01): heartbeat giám sát phiên đăng nhập.
 *
 * <p>Gọi {@code GET /session/ping} định kỳ (mặc định 30 giây) và khi tab được
 * focus lại (có tiết lưu tránh gọi dày đặc mỗi lần đổi route). Nếu phiên đã bị thu hồi
 * (tài khoản đăng nhập ở nơi khác) ⇒ backend trả 401 kèm header {@code X-Session-Revoked: true}
 * ⇒ {@code apiClient} xoá phiên cục bộ và chuyển về {@code /login?reason=revoked}.
 */
export default function SessionHeartbeat() {
  const pathname = usePathname();
  const authPathRef = useRef(isAuthPath(pathname));
  const lastPingAtRef = useRef(0);

  useEffect(() => {
    authPathRef.current = isAuthPath(pathname);
  }, [pathname]);

  useEffect(() => {
    let stopped = false;

    const check = ({ force = false } = {}) => {
      if (stopped || authPathRef.current) return;
      // Phiên đã bị xoá cục bộ (đăng xuất / bị đá) ⇒ không cần hỏi nữa.
      if (!hasLocalSession()) return;
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - lastPingAtRef.current < MIN_PING_GAP_MS) return;
      lastPingAtRef.current = now;
      pingSession().catch(() => {});
    };

    // Kiểm tra 1 lần khi mở app + định kỳ 30 giây (không khởi động lại theo mỗi lần đổi pathname).
    check();
    const timer = setInterval(() => check(), SESSION_PING_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);

    const onFocus = () => check();
    window.addEventListener("focus", onFocus);

    // Đồng bộ giữa các tab: chỉ ping ngay khi key liên quan phiên đăng nhập thay đổi.
    const onStorage = (e) => {
      if (!e?.key || e.key === "jg_access_token" || e.key === "journey_go_auth") {
        check({ force: true });
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
