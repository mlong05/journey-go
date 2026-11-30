/**
 * Kiểm thử `buildGoogleOAuth2Url` — dựng URL bắt đầu luồng đăng nhập Google.
 *
 * ⚠️ Vì sao quan trọng?
 *  • `redirect_uri` phải là URL TUYỆT ĐỐI (scheme + host + port + path).
 *    Backend (`OAuth2RedirectUriValidator`) so khớp chặt và TỪ CHỐI URI tương đối
 *    để chặn open redirect ⇒ nếu ta gửi `/oauth2/redirect` (đường dẫn tương đối)
 *    thì backend sẽ bỏ qua ⇒ redirect về `default-redirect-uri` (localhost ở dev).
 *  • Gốc backend phải bỏ hậu tố `/api/v1`, vì endpoint OAuth2 nằm NGOÀI `/api/v1`
 *    (`/oauth2/authorization/google`).
 */
import { describe, it, expect } from "vitest";
import { buildGoogleOAuth2Url } from "@/features/auth/services/googleOAuth2";

const PROD_API = "https://journeygo.id.vn/api/v1";
const WEB = "https://journeygo.id.vn";

describe("buildGoogleOAuth2Url", () => {
  it("trỏ tới endpoint OAuth2 của backend, không có hậu tố /api/v1", () => {
    const url = buildGoogleOAuth2Url(WEB, "/oauth2/redirect", PROD_API);
    expect(url.startsWith("https://journeygo.id.vn/oauth2/authorization/google")).toBe(true);
    expect(url).not.toContain("/api/v1");
  });

  it("gửi redirect_uri là URL tuyệt đối của web", () => {
    const url = new URL(buildGoogleOAuth2Url(WEB, "/oauth2/redirect", PROD_API));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://journeygo.id.vn/oauth2/redirect",
    );
  });

  it("redirect_uri luôn có scheme + host (backend từ chối URI tương đối)", () => {
    const url = new URL(buildGoogleOAuth2Url(WEB, "/oauth2/redirect", PROD_API));
    const redirectUri = url.searchParams.get("redirect_uri");
    expect(() => new URL(redirectUri)).not.toThrow();
    expect(new URL(redirectUri).protocol).toBe("https:");
    expect(new URL(redirectUri).hostname).toBe("journeygo.id.vn");
  });

  it("bỏ dấu slash cuối của origin web để không sinh //", () => {
    const url = new URL(
      buildGoogleOAuth2Url("https://journeygo.id.vn/", "/oauth2/redirect", PROD_API),
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://journeygo.id.vn/oauth2/redirect",
    );
  });

  it("chấp nhận origin web khác (dev) và giữ nguyên scheme", () => {
    const url = new URL(
      buildGoogleOAuth2Url("http://localhost:3000", "/oauth2/redirect", "http://localhost:8088/api/v1"),
    );
    expect(url.host).toBe("localhost:8088");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/oauth2/redirect",
    );
  });

  it("cho phép đổi path sau khi đăng nhập", () => {
    const url = new URL(
      buildGoogleOAuth2Url(WEB, "/account", PROD_API),
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://journeygo.id.vn/account",
    );
  });

  it("path không bắt đầu bằng / vẫn được chuẩn hoá", () => {
    const url = new URL(
      buildGoogleOAuth2Url(WEB, "oauth2/redirect", PROD_API),
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://journeygo.id.vn/oauth2/redirect",
    );
  });
});
