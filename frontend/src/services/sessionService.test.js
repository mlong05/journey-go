/**
 * Kiểm thử heartbeat phiên đăng nhập (SESSION-01).
 *
 * <p>Mục tiêu: khi tài khoản đăng nhập ở nơi khác, tab cũ phải bị đưa về trang
 * đăng nhập NGAY (không cần reload trang).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiClient } from "@/services/apiClient";
import { hasLocalSession, pingSession } from "@/services/sessionService";

let fetchMock;

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k] ?? null },
    json: async () => body,
    blob: async () => body,
  };
}

beforeEach(() => {
  fetchMock = vi.fn();
  global.fetch = fetchMock;
  localStorage.clear();
  apiClient.isRefreshing = false;
  apiClient.refreshSubscribers = [];
  apiClient.lastRefreshRevoked = false;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sessionService", () => {
  it("hasLocalSession phải phát hiện phiên qua cả 2 nguồn lưu trữ", () => {
    expect(hasLocalSession()).toBe(false);

    localStorage.setItem("jg_access_token", "AT-1");
    expect(hasLocalSession()).toBe(true);

    localStorage.clear();
    localStorage.setItem(
      "journey_go_auth",
      JSON.stringify({ accessToken: "AT-2" })
    );
    expect(hasLocalSession()).toBe(true);
  });

  it("pingSession gọi GET /session/ping", async () => {
    localStorage.setItem("jg_access_token", "AT-1");
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: null }));

    await pingSession();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/session/ping");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer AT-1");
  });

  it("ping trả 401 + X-Session-Revoked ⇒ phiên bị đá, phải xoá phiên cục bộ", async () => {
    localStorage.setItem("jg_access_token", "AT-OLD");
    localStorage.setItem("jg_refresh_token", "RT-OLD");

    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes("/auth/refresh")) {
        return jsonResponse(
          { message: "Session revoked" },
          { status: 401, headers: { "X-Session-Revoked": "true" } }
        );
      }
      return jsonResponse(
        { message: "Unauthorized" },
        { status: 401, headers: { "X-Session-Revoked": "true" } }
      );
    });

    await expect(pingSession()).rejects.toMatchObject({ status: 401 });

    // Phiên cũ phải bị xoá khỏi localStorage ngay (không cần reload trang).
    expect(localStorage.getItem("jg_access_token")).toBeNull();
    expect(localStorage.getItem("jg_refresh_token")).toBeNull();
  });
});
