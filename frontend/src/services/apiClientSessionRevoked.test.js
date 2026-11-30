/**
 * Kiểm thử `apiClient` — phần xử lý "phiên bị đá" (SESSION-01).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiClient } from "@/services/apiClient";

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

describe("apiClient — SESSION-01 phiên bị đá", () => {
  it("401 kèm header X-Session-Revoked ⇒ coi là bị đá, không phải hết hạn", async () => {
    localStorage.setItem("jg_access_token", "old-token");
    localStorage.setItem("jg_refresh_token", "refresh-1");

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ message: "Unauthorized" }, {
          status: 401,
          headers: { "X-Session-Revoked": "true" },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthorized" }, { status: 401 }));

    await expect(apiClient.get("/bookings")).rejects.toMatchObject({ status: 401 });
    expect(apiClient.lastRefreshRevoked).toBe(false);
  });

  it("refresh trả header X-Session-Revoked ⇒ ghi nhớ tín hiệu bị đá", async () => {
    localStorage.setItem("jg_access_token", "old-token");
    localStorage.setItem("jg_refresh_token", "refresh-1");

    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes("/auth/refresh")) {
        return jsonResponse(
          { message: "Session revoked" },
          { status: 401, headers: { "X-Session-Revoked": "true" } }
        );
      }
      return jsonResponse({ message: "Unauthorized" }, { status: 401 });
    });

    await expect(apiClient.get("/bookings")).rejects.toMatchObject({ status: 401 });
    expect(apiClient.lastRefreshRevoked).toBe(true);
    // Phiên cũ phải bị xoá khỏi localStorage.
    expect(localStorage.getItem("jg_access_token")).toBeNull();
    expect(localStorage.getItem("jg_refresh_token")).toBeNull();
  });
});
