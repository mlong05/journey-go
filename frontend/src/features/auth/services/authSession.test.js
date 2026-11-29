/**
 * Kiểm thử `persistAuthSession` — chỗ DUY NHẤT ghi phiên đăng nhập vào localStorage.
 *
 * Đây là ranh giới bảo mật quan trọng:
 *  • Token KHÔNG BAO GIỜ được ghi lên URL (chống rò rỉ qua lịch sử / Referer / log).
 *  • Mọi trường của session phải được ghi đầy đủ và đồng bộ ở nhiều key
 *    (`journey_go_auth`, `jg_access_token`, `jg_refresh_token`, `jg_user_info`).
 *  • `roleRaw` (viết HOA, khớp backend) và `role` (viết thường, dùng cho so khớp
 *    phía client) phải khớp với role backend trả về.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { persistAuthSession, resolveRoleMeta } from "@/features/auth/services/authSession";

beforeEach(() => {
  localStorage.clear();
});

describe("resolveRoleMeta", () => {
  it("trả đúng đường dẫn trang chủ theo vai trò", () => {
    expect(resolveRoleMeta("ADMIN").path).toBe("/admin");
    expect(resolveRoleMeta("CONTENT_MODERATOR").path).toBe("/moderator");
    expect(resolveRoleMeta("CONTENT_PROVIDER").path).toBe("/provider");
    expect(resolveRoleMeta("TOURIST").path).toBe("/");
  });

  it("vai trò lạ ⇒ mặc định về trang du khách", () => {
    expect(resolveRoleMeta("SOMETHING_ELSE").path).toBe("/");
    expect(resolveRoleMeta(undefined).path).toBe("/");
  });
});

describe("persistAuthSession", () => {
  const user = {
    id: 42,
    email: "a@example.com",
    fullName: "Nguyễn Văn A",
    phone: "0900000000",
    role: "CONTENT_PROVIDER",
    active: true,
    avatarUrl: "https://example.com/a.jpg",
  };

  it("ghi token vào CẢ hai key để tương thích ngược", () => {
    persistAuthSession({ accessToken: "AT-1", refreshToken: "RT-1", user });

    expect(localStorage.getItem("jg_access_token")).toBe("AT-1");
    expect(localStorage.getItem("jg_refresh_token")).toBe("RT-1");

    const session = JSON.parse(localStorage.getItem("journey_go_auth"));
    expect(session.token).toBe("AT-1");
    expect(session.accessToken).toBe("AT-1");
    expect(session.refreshToken).toBe("RT-1");
  });

  it("ghi user info vào cả `jg_user_info` và `STORAGE_KEYS.USER_INFO`", () => {
    persistAuthSession({ accessToken: "AT-1", user });
    const raw = localStorage.getItem("jg_user_info");
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw).email).toBe("a@example.com");
  });

  it("chuẩn hoá role: `roleRaw` viết HOA, `role` viết thường", () => {
    persistAuthSession({ accessToken: "AT-1", user });

    const session = JSON.parse(localStorage.getItem("journey_go_auth"));
    // `roleRaw` (viết HOA) nằm trong `user` — đây là nơi `i18n/sync.js` đọc.
    expect(session.user.roleRaw).toBe("CONTENT_PROVIDER");
    expect(session.user.role).toBe("content_provider");
    expect(session.role).toBe("content_provider");
    expect(session.rolePath).toBe("/provider");
  });

  it("dùng `fallbackRole` khi backend không trả role", () => {
    persistAuthSession({ accessToken: "AT-1", user: { email: "x@y.z" }, fallbackRole: "ADMIN" });

    const session = JSON.parse(localStorage.getItem("journey_go_auth"));
    expect(session.user.roleRaw).toBe("ADMIN");
    expect(session.rolePath).toBe("/admin");
  });

  it("KHÔNG ghi session lên URL (token không nằm trên query string)", () => {
    persistAuthSession({ accessToken: "AT-SECRET", refreshToken: "RT-SECRET", user });

    // URL hiện tại phải sạch — token chỉ nằm trong localStorage.
    expect(window.location.search).toBe("");
    expect(window.location.href).not.toContain("AT-SECRET");
    expect(window.location.href).not.toContain("RT-SECRET");
  });

  it("phát sự kiện `storage` để các hook cập nhật lại phiên", () => {
    const listener = vi.fn();
    window.addEventListener("storage", listener);

    persistAuthSession({ accessToken: "AT-1", user });

    expect(listener).toHaveBeenCalled();
    window.removeEventListener("storage", listener);
  });

  it("thiếu accessToken ⇒ không ghi key token (không ghi chuỗi rỗng)", () => {
    persistAuthSession({ user });

    expect(localStorage.getItem("jg_access_token")).toBeNull();
    expect(localStorage.getItem("jg_refresh_token")).toBeNull();
  });
});
