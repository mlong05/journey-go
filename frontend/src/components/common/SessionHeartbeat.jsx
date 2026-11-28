"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { hasLocalSession, pingSession, SESSION_PING_INTERVAL_MS } from "@/services/sessionService";

/** Các trang đăng nhập — không cần heartbeat (chưa có phiên). */
const AUTH_PATHS = ["/login", "/register", "/auth", "/activate", "/oauth2"];

const isAuthPath = (path) =>
  AUTH_PATHS.some((p) => path === p || path?.startsWith(`${p}/`) || path?.startsWith(`${p}?`));

/**
 * ⚠️ SECURITY (SESSION-01): heartbeat giám sát phiên đăng nhập.
 *
 * <p>Gọi {@code GET /session/ping} định kỳ (mặc định 30 giây) và mỗi khi tab được
 * focus lại. Nếu phiên đã bị thu hồi (tài khoản đăng nhập ở nơi khác) ⇒ backend trả
 * 401 kèm header {@code X-Session-Revoked: true} ⇒ {@code apiClient} xoá phiên cục bộ
 * và chuyển người dùng về {@code /login?reason=revoked} — KHÔNG cần reload trang.
 */
export default function SessionHeartbeat() {
  const pathname = usePathname();

  useEffect(() => {
    if (isAuthPath(pathname)) return undefined;
    if (!hasLocalSession()) return undefined;

    let stopped = false;
    let timer = null;

    const check = () => {
      if (stopped) return;
      // Phiên đã bị xoá cục bộ (đăng xuất / bị đá) ⇒ không cần hỏi nữa.
      if (!hasLocalSession()) return;
      if (document.visibilityState === "visible") {
        // Lỗi (mạng, 500…) bị `apiClient` xử lý: nếu 401 + X-Session-Revoked ⇒ tự
        // chuyển về trang đăng nhập. Lỗi khác chỉ bỏ qua, không spam console.
        pingSession().catch(() => {});
      }
    };

    // Kiểm tra ngay khi vào trang + định kỳ.
    check();
    timer = setInterval(check, SESSION_PING_INTERVAL_MS);

    // Người dùng quay lại tab (sau khi đăng nhập ở nơi khác) ⇒ kiểm tra ngay.
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);

    // Click lại vào cửa sổ trình duyệt (tab vẫn visible) ⇒ kiểm tra ngay.
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);

    // Đồng bộ giữa các tab: tab khác vừa đăng nhập ⇒ kiểm tra ngay.
    const onStorage = () => check();
    window.addEventListener("storage", onStorage);

    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [pathname]);

  return null;
}
