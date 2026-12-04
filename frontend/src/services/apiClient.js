/**
 * Base API Client wrapper dùng Fetch API.
 *
 * ── Hành vi chuẩn hoá ──
 *  • Mọi response đều là envelope `{ code, message, data, timestamp }`.
 *    - Thành công (2xx): trả nguyên envelope, caller tự lấy `.data`.
 *    - Lỗi: ném `Error` với `message` = message tiếng Việt của backend (đã viết sẵn theo
 *      ngữ cảnh nghiệp vụ — KHÔNG tự viết lại), kèm `code` (mã lỗi nghiệp vụ) và
 *      `status` (HTTP status) để UI xử lý riêng các mã đặc biệt.
 *  • 401 → tự refresh token rồi retry đúng 1 lần. Nếu refresh thất bại, mọi request đang
 *    chờ phải được reject (không được treo vô hạn).
 */

/** Lỗi API chuẩn hoá — `message` đã là tiếng Việt để hiển thị trực tiếp. */
export class ApiError extends Error {
  constructor(message, { code = null, status = null, payload = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

import { redirectToLogin } from "./authRedirect";
import { getLocale } from "@/i18n/core";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8088/api/v1";

const AUTH_ENDPOINTS = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  // Đổi mã OAuth2 — không có phiên trước đó ⇒ không được phép "refresh" rồi retry.
  "/auth/oauth2/exchange",
];

/**
 * ⚠️ SECURITY (SESSION-01): header backend dùng để báo "phiên đã bị thu hồi vì
 * tài khoản được đăng nhập ở nơi khác" (khác với phiên hết hạn thông thường).
 */
const SESSION_REVOKED_HEADER = "X-Session-Revoked";

class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.isRefreshing = false;
    this.refreshSubscribers = [];
    // ⚠️ SECURITY (SESSION-01): phiên refresh cuối cùng có bị "đá" (đăng nhập ở nơi
    // khác) hay không. Header `X-Session-Revoked` nằm trong response của /auth/refresh
    // ⇒ phải ghi nhớ lại, nếu không caller sẽ báo nhầm "phiên hết hạn".
    this.lastRefreshRevoked = false;
  }

  onRefreshed(token) {
    const subscribers = this.refreshSubscribers;
    this.refreshSubscribers = [];
    subscribers.forEach((callback) => callback(token));
  }

  onRefreshFailed(error) {
    const subscribers = this.refreshSubscribers;
    this.refreshSubscribers = [];
    subscribers.forEach((callback) => callback(null, error));
  }

  addRefreshSubscriber(callback) {
    this.refreshSubscribers.push(callback);
  }

  async refreshToken() {
    if (typeof window === "undefined") return null;
    const refreshToken =
      localStorage.getItem("jg_refresh_token") ||
      JSON.parse(localStorage.getItem("journey_go_auth") || "{}")?.refreshToken;

    if (!refreshToken) return null;

    this.lastRefreshRevoked = false;

    try {
      const res = await fetch(`${this.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept-Language": getLocale() },
        body: JSON.stringify({ refreshToken }),
      });
      const data = await res.json().catch(() => null);
      // ⚠️ SECURITY (SESSION-01): backend trả header này khi refresh token đã bị
      // thu hồi vì tài khoản đăng nhập ở nơi khác.
      this.lastRefreshRevoked = res.headers?.get?.(SESSION_REVOKED_HEADER) === "true";
      if (res.ok && data?.data?.accessToken) {
        const newAccessToken = data.data.accessToken;
        localStorage.setItem("jg_access_token", newAccessToken);
        const currentAuth = JSON.parse(localStorage.getItem("journey_go_auth") || "{}");
        if (currentAuth && typeof currentAuth === "object") {
          currentAuth.token = newAccessToken;
          currentAuth.accessToken = newAccessToken;
          if (data.data.refreshToken) {
            currentAuth.refreshToken = data.data.refreshToken;
            localStorage.setItem("jg_refresh_token", data.data.refreshToken);
          }
          localStorage.setItem("journey_go_auth", JSON.stringify(currentAuth));
        }
        window.dispatchEvent(new Event("storage"));
        return newAccessToken;
      }
    } catch (e) {
      console.warn("[Auto Refresh Error]", e);
    }
    return null;
  }

  /** Đọc access token hiện tại từ localStorage. */
  getAccessToken() {
    if (typeof window === "undefined") return null;
    const token = localStorage.getItem("jg_access_token");
    if (token) return token;
    try {
      const authObj = JSON.parse(localStorage.getItem("journey_go_auth") || "{}");
      return authObj?.token || authObj?.accessToken || null;
    } catch {
      return null;
    }
  }

  /** Xóa phiên đăng nhập cục bộ khi refresh token không còn dùng được. */
  clearSession() {
    if (typeof window === "undefined") return;
    [
      "jg_access_token",
      "jg_refresh_token",
      "jg_user_info",
      "journey_go_auth",
    ].forEach((key) => localStorage.removeItem(key));
    window.dispatchEvent(new Event("storage"));
  }

  /**
   * Gộp query params vào URL.
   *
   * <p>⚠️ `fetch` KHÔNG hỗ trợ `params` — đó là tuỳ chọn của axios. Nếu gửi
   * `options.params` thẳng cho `fetch`, tham số bị bỏ qua im lặng ⇒ backend trả
   * `400 "Thiếu tham số bắt buộc"` dù phía gọi đã truyền đúng giá trị.
   */
  buildUrl(endpoint, params) {
    const base = `${this.baseUrl}${endpoint}`;
    if (!params || typeof params !== "object") {
      return base;
    }
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      search.append(key, String(value));
    });
    const qs = search.toString();
    if (!qs) return base;
    return `${base}${endpoint.includes("?") ? "&" : "?"}${qs}`;
  }

  async request(endpoint, options = {}, isRetry = false) {
    const url = this.buildUrl(endpoint, options.params);
    const token = this.getAccessToken();

    const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
    const headers = {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      // Ngôn ngữ người dùng chọn (không dùng Accept-Language mặc định của trình duyệt) ⇒ lỗi backend đúng ngôn ngữ.
      "Accept-Language": getLocale(),
      ...options.headers,
    };

    const config = {
      ...options,
      // `params` đã được nối vào URL ⇒ không cần (và không nên) đưa vào init của fetch.
      params: undefined,
      headers,
    };

    let response;
    let data = null;

    try {
      response = await fetch(url, config);
      data = await response.json().catch(() => null);
    } catch (networkError) {
      console.error(`[API Error] ${options.method || "GET"} ${endpoint}:`, networkError?.message);
      throw new ApiError("Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại.", {
        status: 0,
      });
    }

    // 401 → refresh token rồi retry đúng 1 lần.
    if (response.status === 401 && !isRetry && !AUTH_ENDPOINTS.some((a) => endpoint.includes(a))) {
      const newToken = await this.ensureFreshToken();
      if (newToken) {
        return this.request(endpoint, options, true);
      }
      // Có token mà vẫn 401 ⇒ phiên đã hết hạn (hoặc bị đá): xóa phiên, đưa về trang
      // đăng nhập kèm callbackUrl để đăng nhập xong quay lại đúng trang này.
      // Không có token (khách vãng lai ở trang công khai) ⇒ chỉ báo lỗi, không chuyển trang.
      const hadSession = Boolean(token);
      // ⚠️ SECURITY (SESSION-01): phiên bị ĐÁ (đăng nhập ở nơi khác) — khác với hết hạn.
      // Tín hiệu có thể đến từ header của response gốc HOẶC từ response /auth/refresh.
      const revoked = response.headers.get(SESSION_REVOKED_HEADER) === "true"
        || this.lastRefreshRevoked;
      this.clearSession();
      if (hadSession && !options.silentAuth) redirectToLogin(revoked ? "revoked" : "expired");
      throw new ApiError(hadSession
        ? (revoked
          ? "Phiên đăng nhập của bạn đã kết thúc vì tài khoản này được đăng nhập ở nơi khác. Vui lòng đăng nhập lại để tiếp tục."
          : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.")
        : "Vui lòng đăng nhập để sử dụng chức năng này.", {
        code: data?.code ?? null,
        status: 401,
        payload: data,
      });
    }

    if (!response.ok) {
      throw new ApiError(
        data?.message || `Không thể xử lý yêu cầu (mã ${response.status}).`,
        { code: data?.code ?? null, status: response.status, payload: data },
      );
    }

    return data;
  }

  /**
   * Đảm bảo có access token mới.
   * - Chưa có request refresh nào chạy → chạy refresh, rồi báo cho mọi request đang chờ.
   * - Đang có refresh chạy → chờ và nhận kết quả.
   * Nếu refresh thất bại → resolve `null` cho TẤT CẢ subscriber (tránh request treo).
   */
  ensureFreshToken() {
    if (this.isRefreshing) {
      return new Promise((resolve) => {
        this.addRefreshSubscriber((newToken) => resolve(newToken || null));
      });
    }

    this.isRefreshing = true;
    return this.refreshToken()
      .then((newToken) => {
        this.isRefreshing = false;
        if (newToken) {
          this.onRefreshed(newToken);
        } else {
          this.onRefreshFailed(new Error("Refresh token không hợp lệ"));
        }
        return newToken || null;
      })
      .catch(() => {
        this.isRefreshing = false;
        this.onRefreshFailed(new Error("Refresh token không hợp lệ"));
        return null;
      });
  }

  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: "GET" });
  }

  post(endpoint, body, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  put(endpoint, body, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: "DELETE" });
  }

  patch(endpoint, body, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: "PATCH",
      body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
    });
  }

  upload(endpoint, formData, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: "POST",
      body: formData,
    });
  }

  /**
   * Tải file nhị phân (xlsx / csv) — KHÔNG đi qua `request()` vì hàm đó luôn
   * parse response thành JSON (file binary sẽ lỗi parse).
   *
   * Trả về `{ blob, filename }` — filename lấy từ header `Content-Disposition`
   * (backend trả tên file dạng `journeygo_bookings_2026-11-27.xlsx`).
   *
   * Vẫn hỗ trợ tự refresh token khi gặp 401 (giống `request`).
   */
  async download(endpoint, options = {}, isRetry = false) {
    const url = `${this.baseUrl}${endpoint}`;
    const token = this.getAccessToken();

    const headers = {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Accept-Language": getLocale(),
      ...options.headers,
    };

    let response;
    try {
      response = await fetch(url, { ...options, headers });
    } catch (networkError) {
      console.error(`[API Download Error] ${endpoint}:`, networkError?.message);
      throw new ApiError("Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại.", {
        status: 0,
      });
    }

    if (response.status === 401 && !isRetry && !AUTH_ENDPOINTS.some((a) => endpoint.includes(a))) {
      const newToken = await this.ensureFreshToken();
      if (newToken) {
        return this.download(endpoint, options, true);
      }
      const hadSession = Boolean(token);
      // ⚠️ SECURITY (SESSION-01): phiên bị đá (đăng nhập ở nơi khác).
      const revoked = response.headers.get(SESSION_REVOKED_HEADER) === "true"
        || this.lastRefreshRevoked;
      this.clearSession();
      if (hadSession && !options.silentAuth) redirectToLogin(revoked ? "revoked" : "expired");
      throw new ApiError(hadSession
        ? (revoked
          ? "Phiên đăng nhập của bạn đã kết thúc vì tài khoản này được đăng nhập ở nơi khác. Vui lòng đăng nhập lại để tiếp tục."
          : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.")
        : "Vui lòng đăng nhập để sử dụng chức này.", {
        code: null,
        status: 401,
      });
    }

    if (!response.ok) {
      // Lỗi trả về vẫn là JSON envelope → đọc để lấy message tiếng Việt.
      const errorBody = await response.json().catch(() => null);
      throw new ApiError(
        errorBody?.message || `Không thể tải file (mã ${response.status}).`,
        { code: errorBody?.code ?? null, status: response.status, payload: errorBody },
      );
    }

    const blob = await response.blob();
    return { blob, filename: parseFilename(response.headers.get("Content-Disposition")) };
  }
}

/**
 * Rút tên file từ header `Content-Disposition`.
 * Hỗ trợ cả dạng `filename="x.xlsx"` và dạng RFC 5987 `filename*=UTF-8''x.xlsx`.
 */
function parseFilename(contentDisposition) {
  if (!contentDisposition) return null;

  const extended = contentDisposition.match(/filename\*=(?:UTF-8'')?"?([^";]+)"?/i);
  if (extended) {
    try {
      return decodeURIComponent(extended[1]);
    } catch {
      return extended[1];
    }
  }

  const plain = contentDisposition.match(/filename="?([^";]+)"?/i);
  return plain ? plain[1] : null;
}

export const apiClient = new ApiClient(BASE_URL);
