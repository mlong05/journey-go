import { apiClient } from "@/services/apiClient";

/**
 * ⚠️ SECURITY (SESSION-01): nền tảng client đang đăng nhập.
 *
 * <p>Chỉ `WEB` mới chịu chính sách "1 tài khoản chỉ 1 phiên Web" (đăng nhập ở nơi
 * khác ⇒ phiên cũ bị đá). `MOBILE` đăng nhập độc lập, không bị ảnh hưởng.
 */
export const CLIENT_TYPE = {
  WEB: "WEB",
  MOBILE: "MOBILE",
};

export const authService = {
  login: async (credentials) => {
    return apiClient.post("/auth/login", {
      ...credentials,
      clientType: CLIENT_TYPE.WEB,
    });
  },

  loginWithGoogle: async (idToken, role = "TOURIST") => {
    return apiClient.post("/auth/google", {
      idToken,
      role,
      clientType: CLIENT_TYPE.WEB,
    });
  },

  /**
   * ⚠️ SECURITY (SEC-02): đổi mã OAuth2 một lần lấy token.
   *
   * Mã do backend cấp trên query string sau khi đăng nhập OAuth2 (`?code=...`),
   * hạn 60 giây & chỉ dùng được 1 lần. Token được trả về trong BODY của
   * response ⇒ token KHÔNG BAO GIỜ nằm trên URL (tránh rò rỉ qua lịch sử
   * trình duyệt, header `Referer`, log của proxy/CDN/analytics).
   *
   *   @param {string} code mã một lần lấy từ query string.
   */
  exchangeOAuth2Code: async (code) => {
    return apiClient.post("/auth/oauth2/exchange", {
      code,
      clientType: CLIENT_TYPE.WEB,
    });
  },

  register: async (userData) => {
    return apiClient.post("/auth/register", {
      ...userData,
      clientType: CLIENT_TYPE.WEB,
    });
  },

  getProfile: async () => {
    return apiClient.get("/auth/me");
  },

  updateProfile: async (data) => {
    return apiClient.put("/auth/profile", data);
  },

  refreshToken: async (refreshToken) => {
    let token = refreshToken;
    if (!token && typeof window !== "undefined") {
      token =
        localStorage.getItem("jg_refresh_token") ||
        JSON.parse(localStorage.getItem("journey_go_auth") || "{}")?.refreshToken;
    }
    return apiClient.post("/auth/refresh", { refreshToken: token });
  },

  logout: async (refreshToken) => {
    let token = refreshToken;
    if (!token && typeof window !== "undefined") {
      token =
        localStorage.getItem("jg_refresh_token") ||
        JSON.parse(localStorage.getItem("journey_go_auth") || "{}")?.refreshToken;
    }
    return apiClient.post("/auth/logout", token ? { refreshToken: token } : {});
  },

  // Gửi mã OTP khôi phục mật khẩu
  forgotPassword: async (email) => {
    return apiClient.post("/auth/forgot-password", { email });
  },

  // Xác thực mã OTP 6 chữ số
  verifyOtp: async (email, otp) => {
    return apiClient.post("/auth/verify-otp", { email, otp });
  },

  // Đặt lại mật khẩu mới bằng mã OTP
  resetPassword: async ({ email, otp, newPassword, confirmPassword }) => {
    return apiClient.post("/auth/reset-password", {
      email,
      otp,
      newPassword,
      confirmPassword,
    });
  },

  // Đổi mật khẩu tài khoản khi đã đăng nhập
  changePassword: async ({ currentPassword, newPassword, confirmPassword }) => {
    return apiClient.post("/auth/change-password", {
      currentPassword,
      newPassword,
      confirmPassword,
    });
  },
};
