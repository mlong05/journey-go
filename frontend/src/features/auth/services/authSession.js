/**
 * Lưu phiên đăng nhập vào localStorage + phát sự kiện `storage`.
 *
 * ⚠️ SECURITY (SEC-02): dùng chung cho mọi luồng đăng nhập (email, Google ID token,
 * và OAuth2 code-exchange) ⇒ chỉ có MỘT chỗ ghi session ⇒ không sót trường nào.
 *
 * Lưu ý: KHÔNG lưu token trên URL. Mọi luồng đều nhận token qua body của request
 * POST rồi mới ghi xuống localStorage.
 */
import { STORAGE_KEYS } from "@/constants";
import { getLocale, translate } from "@/i18n/core";

const ROLE_META = {
  ADMIN: { path: "/admin", titleKey: "misc.role.admin.title", scopeKey: "misc.role.admin.scope" },
  CONTENT_MODERATOR: {
    path: "/moderator",
    titleKey: "misc.role.moderator.title",
    scopeKey: "misc.role.moderator.scope",
  },
  CONTENT_PROVIDER: {
    path: "/provider",
    titleKey: "misc.role.provider.title",
    scopeKey: "misc.role.provider.scopeFull",
  },
  TOURIST: { path: "/", titleKey: "misc.role.tourist.title", scopeKey: "misc.role.tourist.scope" },
};

/**
 * Lấy metadata của vai trò (đường dẫn trang chủ + nhãn hiển thị đã dịch).
 */
export function resolveRoleMeta(role) {
  const key = String(role || "TOURIST").toUpperCase();
  const meta =
    ROLE_META[key] || {
      path: "/",
      titleKey: "misc.role.user",
      scopeKey: "misc.role.tourist.scope",
    };
  const locale = getLocale();
  return {
    path: meta.path,
    titleKey: meta.titleKey,
    scopeKey: meta.scopeKey,
    title: translate(locale, meta.titleKey),
    scope: translate(locale, meta.scopeKey),
  };
}

/**
 * Ghi phiên đăng nhập vào localStorage.
 *
 * @param {object} params
 * @param {string} params.accessToken  Access token (JWT).
 * @param {string} [params.refreshToken] Refresh token.
 * @param {object} [params.user] Thông tin người dùng từ backend.
 * @param {string} [params.fallbackRole] Role dùng khi backend không trả về.
 * @param {string} [params.authProvider] Nguồn đăng nhập (GOOGLE / LOCAL).
 */
export function persistAuthSession({
  accessToken,
  refreshToken,
  user,
  fallbackRole = "TOURIST",
  authProvider,
} = {}) {
  if (typeof window === "undefined") return null;

  const roleStr = String(user?.role || fallbackRole || "TOURIST").toUpperCase();
  const meta = resolveRoleMeta(roleStr);

  const authSession = {
    user: {
      id: user?.id,
      email: user?.email,
      name: user?.fullName || user?.email,
      fullName: user?.fullName,
      phone: user?.phone || "",
      role: roleStr.toLowerCase(),
      roleRaw: roleStr,
      roleTitle: meta.title,
      roleScope: meta.scope,
      active: user?.active,
      avatarUrl: user?.avatarUrl,
      authProvider: authProvider || user?.authProvider || "GOOGLE",
      preferredLanguage: user?.preferredLanguage || "vi",
    },
    token: accessToken,
    accessToken,
    refreshToken,
    role: roleStr.toLowerCase(),
    rolePath: meta.path,
    loginAt: new Date().toISOString(),
  };

  localStorage.setItem("journey_go_auth", JSON.stringify(authSession));
  if (accessToken) {
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, accessToken);
    localStorage.setItem("jg_access_token", accessToken);
  }
  if (refreshToken) {
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
    localStorage.setItem("jg_refresh_token", refreshToken);
  }
  if (user) {
    localStorage.setItem(STORAGE_KEYS.USER_INFO, JSON.stringify(user));
    localStorage.setItem("jg_user_info", JSON.stringify(user));
  }

  window.dispatchEvent(new Event("storage"));
  return authSession;
}
