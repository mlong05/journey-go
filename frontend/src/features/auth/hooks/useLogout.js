"use client";

import { useState } from "react";
import { authService } from "@/features/auth/services/authService";
import { ROUTES } from "@/constants/routes";
import { STORAGE_KEYS } from "@/constants";
import { disconnectRealtime } from "@/services/realtimeService";
import { clearMeCache } from "@/features/tourist/services/touristService";
import { getLocale, translate } from "@/i18n";

export function useLogout({ redirectTo } = {}) {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutModal, setLogoutModal] = useState({
    isOpen: false,
    status: "idle", // "loading" | "success"
    message: "",
  });

  const performLogout = async () => {
    if (isLoggingOut) return;
    const tr = (key) => translate(getLocale(), key);
    if (typeof window !== "undefined") {
      // Đánh dấu ngay từ đầu để useRequireLogin / RequireTourist / SSE 401 không cướp điều hướng làm chớp modal.
      window.__jgLoggingOut = true;
    }
    setIsLoggingOut(true);
    setLogoutModal({
      isOpen: true,
      status: "loading",
      message: tr("misc.logout.connecting"),
    });

    try {
      // 1. Trích xuất refreshToken từ localStorage
      let refreshToken = null;
      if (typeof window !== "undefined") {
        refreshToken =
          localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN || "jg_refresh_token") ||
          localStorage.getItem("jg_refresh_token") ||
          JSON.parse(localStorage.getItem("journey_go_auth") || "{}")?.refreshToken;
      }

      // 2. Kết nối API /api/v1/auth/logout với body: { refreshToken }
      await authService.logout(refreshToken).catch((err) => {
        console.warn("[Logout API Warning]", err);
      });

      // 3. Hiển thị thông báo thành công
      setLogoutModal({
        isOpen: true,
        status: "success",
        message: tr("misc.logout.safeMsg"),
      });
    } catch (err) {
      console.error("[Logout Error]", err);
      setLogoutModal({
        isOpen: true,
        status: "success",
        message: tr("misc.logout.safeMsg"),
      });
    } finally {
      // 4. Ngắt kết nối chat tức thời (WebSocket) & xoá cache hồ sơ của tài khoản cũ
      disconnectRealtime();
      clearMeCache();

      // 5. Xóa sạch mọi session và token trong localStorage
      if (typeof window !== "undefined") {
        window.__jgLoggingOut = true;
        localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN || "jg_access_token");
        localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN || "jg_refresh_token");
        localStorage.removeItem(STORAGE_KEYS.USER_INFO || "jg_user_info");
        localStorage.removeItem("jg_access_token");
        localStorage.removeItem("jg_refresh_token");
        localStorage.removeItem("jg_user_info");
        localStorage.removeItem("journey_go_auth");
        if (window.google?.accounts?.id?.disableAutoSelect) {
          window.google.accounts.id.disableAutoSelect();
        }
        window.dispatchEvent(new Event("storage"));
      }

      // 6. Chuyển thẳng về trang đăng nhập sau nhịp hiển thị ngắn gọn (dùng replace để nút Back không quay lại dashboard cũ)
      const target = redirectTo || ROUTES.LOGIN || "/auth";
      setTimeout(() => {
        if (typeof window !== "undefined") {
          window.location.replace(target);
        }
      }, 650);
    }
  };

  return {
    performLogout,
    isLoggingOut,
    logoutModal,
    setLogoutModal,
  };
}

export default useLogout;
