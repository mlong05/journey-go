/**
 * Kiểm thử `apiClient` — tầng lớp quan trọng nhất của frontend:
 *  • Chuẩn hoá envelope `{ code, message, data }`.
 *  • Tự refresh token khi gặp 401 rồi retry ĐÚNG 1 LẦN.
 *  • Không treo request khi refresh thất bại (mọi subscriber phải được reject).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiClient, ApiError } from "@/services/apiClient";

/**
 * ⚠️ KHÔNG dùng `vi.resetModules()` trong file này.
 * `apiClient` là singleton; nếu reset module registry rồi import lại, ta sẽ có HAI
 * class `ApiError` khác nhau (class cũ trong scope test vs. class mà client ném ra)
 * ⇒ `toBeInstanceOf(ApiError)` luôn fail dù code hoàn toàn đúng.
 * ⇒ Import một lần ở top-level và dùng chung suốt file.
 */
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
  // Reset trạng thái của singleton (đặc biệt `isRefreshing`).
  apiClient.isRefreshing = false;
  apiClient.refreshSubscribers = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("apiClient — envelope & lỗi", () => {
  it("trả về nguyên envelope khi thành công", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ code: 200, message: "OK", data: { id: 7 } })
    );

    const res = await apiClient.get("/tours/7");

    expect(res).toEqual({ code: 200, message: "OK", data: { id: 7 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ném ApiError kèm code/status/payload khi backend trả lỗi", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { code: "BOOKING_SLOT_FULL", message: "Tour đã hết chỗ ngày 2026-12-03" },
        { status: 409 }
      )
    );

    await expect(apiClient.post("/bookings", {})).rejects.toBeInstanceOf(ApiError);

    try {
      await apiClient.post("/bookings", {});
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect(err.message).toBe("Tour đã hết chỗ ngày 2026-12-03");
      expect(err.code).toBe("BOOKING_SLOT_FULL");
      expect(err.status).toBe(409);
    }
  });

  it("ném ApiError với status 0 khi không kết nối được tới server", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(apiClient.get("/tours")).rejects.toMatchObject({ status: 0 });
  });

  it("gửi Authorization header khi đã có access token", async () => {
    localStorage.setItem("jg_access_token", "token-abc");
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: {} }));

    await apiClient.get("/auth/me");

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer token-abc");
  });
});

describe("apiClient — query params", () => {
  it("nối `params` vào query string của URL (fetch KHÔNG hỗ trợ `params`)", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: {} }));

    await apiClient.get("/partner-applications/activate/check", {
      params: { token: "abc123" },
    });

    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("/partner-applications/activate/check?token=abc123");
  });

  it("bỏ qua param rỗng / null / undefined", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: {} }));

    await apiClient.get("/refunds", {
      params: { status: "REFUNDED", reason: "", page: null, size: undefined },
    });

    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("status=REFUNDED");
    expect(url).not.toContain("reason=");
    expect(url).not.toContain("page=");
    expect(url).not.toContain("size=");
  });

  it("giữ nguyên query string có sẵn khi nối thêm params", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: {} }));

    await apiClient.get("/payments/return-result?a=1", { params: { b: "2" } });

    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("a=1");
    expect(url).toContain("b=2");
  });

  it("encode giá trị đặc biệt", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: 200, data: {} }));

    await apiClient.get("/tours", { params: { q: "Hạ Long Bay" } });

    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("q=H%E1%BA%A1+Long+Bay");
  });
});

describe("apiClient — refresh token khi gặp 401", () => {
  it("refresh thành công rồi retry request ĐÚNG 1 LẦN", async () => {
    localStorage.setItem("jg_refresh_token", "refresh-1");

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(
        jsonResponse({ code: 200, message: "OK", data: { accessToken: "new-token" } })
      )
      .mockResolvedValueOnce(jsonResponse({ code: 200, message: "OK", data: { id: 1 } }));

    const res = await apiClient.get("/bookings");

    expect(res.data).toEqual({ id: 1 });
    // 3 lần gọi: 1 lần 401 + 1 lần refresh + 1 lần retry
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toContain("/auth/refresh");
    // Token mới phải được dùng cho lần retry.
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe("Bearer new-token");
  });

  it("KHÔNG retry lần thứ hai khi request vẫn 401 sau refresh", async () => {
    localStorage.setItem("jg_refresh_token", "refresh-1");

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(
        jsonResponse({ code: 200, data: { accessToken: "new-token" } })
      )
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthorized" }, { status: 401 }));

    await expect(apiClient.get("/bookings")).rejects.toBeInstanceOf(ApiError);
    // Không có lần gọi thứ 4 ⇒ không retry vô hạn.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("xóa phiên và báo lỗi khi refresh token không còn dùng được", async () => {
    localStorage.setItem("jg_access_token", "old-token");
    localStorage.setItem("jg_refresh_token", "refresh-1");

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "Unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(jsonResponse({ message: "Refresh token invalid" }, { status: 401 }));

    await expect(apiClient.get("/bookings")).rejects.toMatchObject({ status: 401 });
    expect(localStorage.getItem("jg_access_token")).toBeNull();
    expect(localStorage.getItem("jg_refresh_token")).toBeNull();
  });

  it("KHÔNG gọi refresh cho endpoint auth (tránh vòng lặp refresh vô hạn)", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: "Unauthorized" }, { status: 401 }));

    await expect(apiClient.post("/auth/login", {})).rejects.toBeInstanceOf(ApiError);
    // Chỉ 1 lần gọi ⇒ không refresh token cho endpoint auth.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("nhiều request chờ đồng thời đều nhận kết quả refresh (không treo)", async () => {
    localStorage.setItem("jg_refresh_token", "refresh-1");

    // Request A và B cùng gặp 401 → chỉ MỘT lần refresh được gọi.
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes("/auth/refresh")) {
        return jsonResponse({ code: 200, data: { accessToken: "shared-token" } });
      }
      return jsonResponse({ message: "Unauthorized" }, { status: 401 });
    });

    const results = await Promise.allSettled([
      apiClient.get("/bookings"),
      apiClient.get("/trips"),
      apiClient.get("/wallet"),
    ]);

    // Tất cả đều phải kết thúc (không treo) và đều là lỗi 401.
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    const refreshCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes("/auth/refresh")
    );
    expect(refreshCalls.length).toBe(1);
  });
});

describe("apiClient — download", () => {
  it("rút đúng tên file từ Content-Disposition", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(null, {
        headers: {
          "Content-Disposition":
            "attachment; filename=\"journeygo_bookings_2026-11-27.xlsx\"",
        },
      })
    );

    const { filename } = await apiClient.download("/admin/exports/bookings");
    expect(filename).toBe("journeygo_bookings_2026-11-27.xlsx");
  });

  it("giải mã tên file dạng RFC 5987 (filename*=UTF-8''...)", async () => {
    const original = "Báo cáo đầy đủ.xlsx";
    fetchMock.mockResolvedValue(
      jsonResponse(null, {
        headers: {
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(original)}`,
        },
      })
    );

    const { filename } = await apiClient.download("/admin/exports/bookings");
    expect(filename).toBe(original);
  });
});
