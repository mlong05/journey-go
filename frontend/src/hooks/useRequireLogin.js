"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useAuthSession } from "./useAuthSession";
import { redirectToLogin, ROLE_HOME } from "@/services/authRedirect";

const subscribeNoop = () => () => {};

/**
 * Vai trò được phép vào từng khu vực staff.
 *
 * ⚠️ SECURITY (BUG-WEB-02): layout admin / moderator / provider phải kiểm tra
 * ROLE ngay từ đầu, không chỉ kiểm tra "đã đăng nhập". Nếu không, tài khoản
 * TOURIST gõ trực tiếp URL `/admin/settlements` sẽ thấy TOÀN BỘ menu Admin
 * và phải đợi tới khi API trả 403 mới biết — trải nghiệm rất tệ và lộ cấu
 * trúc quản trị. Nay bị chuyển hướng ngay sang trang chủ của vai trò thật.
 */
export const STAFF_AREA_ROLES = {
  "/admin": ["ADMIN"],
  "/moderator": ["CONTENT_MODERATOR"],
  "/provider": ["CONTENT_PROVIDER"],
};

/** Lấy role chuẩn hoá (HOA) từ phiên đăng nhập. */
export function sessionRole(session) {
  const raw = session?.roleRaw || session?.role || session?.user?.role || "";
  return String(raw || "").toUpperCase();
}

/**
 * Trang chủ phù hợp với vai trò hiện tại (fallback `/` cho du khách).
 */
export function homeForRole(role) {
  return ROLE_HOME[String(role || "").toUpperCase()] || "/";
}

/**
 * Khu vực staff đang chứa đường dẫn hiện tại (để biết cần role nào).
 * Trả về `null` nếu đường dẫn không thuộc khu vực staff nào.
 */
export function staffAreaForPath(pathname) {
  if (!pathname) return null;
  for (const [area, roles] of Object.entries(STAFF_AREA_ROLES)) {
    if (pathname === area || pathname.startsWith(`${area}/`)) {
      return { area, roles };
    }
  }
  return null;
}

/**
 * Khu vực cần đăng nhập (admin / moderator / đối tác): chưa có phiên ⇒ sang
 * `/login?callbackUrl=<trang hiện tại>&reason=required`, đăng nhập xong quay lại đúng trang.
 * Chờ đọc xong localStorage (ready) để không chuyển nhầm trong lúc hydration.
 *
 * @param {object} [options]
 * @param {string[]} [options.allowedRoles] các role được phép vào (HOA).
 *        Bỏ trống ⇒ chỉ yêu cầu đăng nhập (không kiểm tra role).
 * @param {string} [options.areaPath] đường dẫn khu vực staff (mặc định lấy từ
 *        `window.location.pathname`).
 */
export function useRequireLogin(options = {}) {
  const { allowedRoles, areaPath } = options;
  const session = useAuthSession();
  const ready = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const hasToken = Boolean(session?.token || session?.accessToken);

  const role = sessionRole(session);
  const area = staffAreaForPath(areaPath);
  // Nếu không truyền `allowedRoles` ⇒ suy ra từ khu vực hiện tại.
  const expectedRoles = allowedRoles || area?.roles || null;
  const roleAllowed = !expectedRoles || expectedRoles.includes(role);

  useEffect(() => {
    if (!ready) return;
    if (!hasToken) {
      redirectToLogin("required");
      return;
    }
    // ⚠️ SECURITY (BUG-WEB-02): sai role ⇒ đưa về trang chủ của vai trò thật.
    if (!roleAllowed) {
      if (typeof window !== "undefined") {
        window.location.replace(homeForRole(role));
      }
    }
  }, [ready, hasToken, role, roleAllowed]);

  return session;
}
