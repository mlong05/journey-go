/**
 * Smoke test cho trang Tổng quan vận hành của Admin (/admin).
 *
 * Bao phủ các quy tắc NGHIỆP VỤ then chốt:
 *  • 6 thẻ KPI cốt lõi hiển thị đúng số liệu từ backend.
 *  • ⚠️ "Đối tác đang hoạt động" phải lấy `activeProviders` (số chủ tour có tour
 *    đang publish) — KHÔNG phải `activeTourists` (số khách du lịch). Đây là lỗi
 *    từng xảy ra (nhãn "Đối tác" nhưng số liệu là số khách).
 *  • Thẻ "Hoàn tiền" hiện tỉ lệ % trên GMV.
 *  • Lỗi tải dữ liệu ⇒ hiện thông báo lỗi thay vì trang trắng.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

vi.mock("@/context/NotificationContext", () => ({
  useQueueRefresh: vi.fn(),
}));

vi.mock("@/features/dashboard", () => ({
  dashboardService: {
    getAdminOperations: vi.fn(),
  },
}));

vi.mock("@/features/destination", () => ({
  regionService: { getAll: vi.fn() },
}));

/** Các khối biểu đồ dùng recharts — không cần kiểm thử trong smoke test. */
vi.mock("@/app/admin/overview/TrendComparisonChart", () => ({
  default: () => <div data-testid="trend-chart" />,
}));
vi.mock("@/app/admin/overview/BookingFunnel", () => ({
  default: () => <div data-testid="booking-funnel" />,
}));
vi.mock("@/app/admin/overview/BookingStatusChart", () => ({
  default: () => <div data-testid="booking-status" />,
}));
vi.mock("@/app/admin/overview/RegionBreakdown", () => ({
  default: () => <div data-testid="region-breakdown" />,
}));
vi.mock("@/app/admin/overview/TourPerformance", () => ({
  TopToursCard: () => <div data-testid="top-tours" />,
  ExperienceStatsCard: () => <div data-testid="experience-stats" />,
  TopDestinationsCard: () => <div data-testid="top-destinations" />,
}));
vi.mock("@/app/admin/overview/revenue/PlatformRevenueSection", () => ({
  default: () => <div data-testid="platform-revenue" />,
}));

const AdminDashboardPage = (await import("@/app/admin/page")).default;
const { dashboardService } = await import("@/features/dashboard");
const { regionService } = await import("@/features/destination");

const OPERATIONS = {
  kpis: {
    platformRevenue: 12_500_000,
    gmv: 100_000_000,
    refundAmount: 2_000_000,
    refundRate: 2.0,
    successfulBookings: 250,
    avgBookingValue: 400_000,
    activeProviders: 17,
    // Cố tình đặt khác `activeProviders` để bắt được lỗi lấy nhầm số liệu.
    activeTourists: 999,
  },
  previousKpis: {
    platformRevenue: 10_000_000,
    gmv: 90_000_000,
    refundAmount: 1_000_000,
    successfulBookings: 200,
    avgBookingValue: 380_000,
    activeProviders: 10,
  },
  bookingBreakdown: { total: 300, successRatio: 83.3 },
  period: { label: "Tất cả", currentLabel: "toàn bộ", baselineLabel: "—" },
  revenueTrend: [],
  gmvTrend: [],
  bookingTrend: [],
  pendingActions: [],
  regions: [],
  topTours: [],
  experience: {},
  topDestinations: [],
  updatedAt: "2026-11-28T08:00:00Z",
};

beforeEach(() => {
  dashboardService.getAdminOperations.mockResolvedValue(OPERATIONS);
  regionService.getAll.mockResolvedValue([{ id: 1, name: "Miền Bắc" }]);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AdminDashboardPage — smoke", () => {
  it("hiển thị 5 thẻ KPI với số liệu từ backend", async () => {
    render(<AdminDashboardPage />);

    // Chờ KPI nạp xong.
    await waitFor(() => {
      expect(screen.getByText("Doanh thu nền tảng")).toBeInTheDocument();
    });

    expect(screen.getByText("Giá trị giao dịch (GMV)")).toBeInTheDocument();
    expect(screen.getByText("Hoàn tiền")).toBeInTheDocument();
    expect(screen.getByText("Booking thành công")).toBeInTheDocument();
    expect(screen.getByText("Đối tác đang hoạt động")).toBeInTheDocument();

    // ⚠️ "Giá trị đơn trung bình" đã bị LOẠI BỎ (lý do: trùng lặp ý nghĩa với
    // GMV và làm 6 thẻ quá chật trên production ⇒ số dài tràn ra, đẩy sparkline
    // lọt khỏi thẻ). ⇒ KHÔNG được xuất hiện nữa.
    expect(screen.queryByText("Giá trị đơn trung bình")).not.toBeInTheDocument();

    // GMV = 100.000.000đ
    await waitFor(() => {
      expect(screen.getByText(/100\.000\.000/)).toBeInTheDocument();
    });
    // Booking thành công = 250
    expect(screen.getByText("250")).toBeInTheDocument();
  });

  it("thẻ 'Đối tác đang hoạt động' lấy activeProviders, KHÔNG phải activeTourists", async () => {
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Đối tác đang hoạt động")).toBeInTheDocument();
    });

    // activeProviders = 17
    expect(screen.getByText("17")).toBeInTheDocument();
    // activeTourists = 999 ⇒ KHÔNG được xuất hiện (đó là lỗi từng xảy ra).
    expect(screen.queryByText("999")).not.toBeInTheDocument();
  });

  it("thẻ 'Hoàn tiền' hiện tỉ lệ % trên GMV", async () => {
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Hoàn tiền")).toBeInTheDocument();
    });
    // refundRate = 2.0 ⇒ "2.0% GMV" (nằm ở dòng phụ, dưới số).
    expect(screen.getByText(/2\.0% GMV/)).toBeInTheDocument();
  });

  /**
   * ⚠️ Hồi quy: đơn vị chính phải đứng NGAY SAU số (cùng dòng):
   * "81.685.300đ", "64.053.500đ", "250lượt", "17đối tác".
   */
  it("đơn vị hiển thị ngay sau số, cùng một dòng", async () => {
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Doanh thu nền tảng")).toBeInTheDocument();
    });

    // Mỗi thẻ: tìm <p> chứa số, rồi kiểm tra đơn vị nằm NGAY BÊN PHẢI nó
    // trong CÙNG hàng (cùng cha) — không phải ở dòng khác.
    const cases = [
      { label: "Giá trị giao dịch (GMV)", value: "100.000.000", unit: "đ" },
      { label: "Hoàn tiền", value: "2.000.000", unit: "đ" },
      { label: "Booking thành công", value: "250", unit: "lượt" },
      { label: "Đối tác đang hoạt động", value: "17", unit: "đối tác" },
    ];

    for (const c of cases) {
      const labelEl = screen.getByText(c.label);
      const card = labelEl.closest("div.h-full");
      expect(card).not.toBeNull();

      const valueEl = [...card.querySelectorAll("p")].find(
        (p) => p.textContent.trim() === c.value,
      );
      expect(valueEl).not.toBeNull();

      const unitEl = [...card.querySelectorAll("span")].find(
        (s) => s.textContent.trim() === c.unit,
      );
      expect(unitEl).not.toBeNull();

      // Cùng cha ⇒ cùng dòng, ngay sau số.
      expect(valueEl.parentElement.contains(unitEl)).toBe(true);
    }
  });

  it("gọi API với range mặc định 'all'", async () => {
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(dashboardService.getAdminOperations).toHaveBeenCalled();
    });
    expect(dashboardService.getAdminOperations).toHaveBeenCalledWith(
      "all",
      { from: "", to: "" },
      null
    );
  });

  it("hiện thông báo lỗi khi API thất bại", async () => {
    dashboardService.getAdminOperations.mockRejectedValue(
      new Error("Không tải được số liệu tổng quan.")
    );

    render(<AdminDashboardPage />);

    expect(
      await screen.findByText("Không tải được số liệu tổng quan.")
    ).toBeInTheDocument();
  });

  it("nút làm mới gọi lại API", async () => {
    const user = userEvent.setup();
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(dashboardService.getAdminOperations).toHaveBeenCalledTimes(1);
    });

    const refreshBtn = screen.getByRole("button", { name: /làm mới|refresh/i });
    await user.click(refreshBtn);

    await waitFor(() => {
      expect(dashboardService.getAdminOperations).toHaveBeenCalledTimes(2);
    });
  });

  /**
   * ⚠️ Hồi quy (lỗi thấy trên production): 2 thẻ KPI không có nút drill-down
   * ("Booking thành công" và "Giá trị đơn trung bình") ⇒ chiều cao nội dung các
   * thẻ KHÁC nhau ⇒ các liên kết ở đáy thẻ lệch hàng.
   *
   * ⇒ Cả 5 thẻ còn lại phải có đúng 1 liên kết drill-down.
   */
  it("cả 5 thẻ KPI đều có nút drill-down (không thẻ nào bị thiếu)", async () => {
    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Doanh thu nền tảng")).toBeInTheDocument();
    });

    const links = screen.getAllByRole("link");
    const adminLinks = links.filter((a) => a.getAttribute("href")?.startsWith("/admin/"));
    expect(adminLinks).toHaveLength(5);

    // Mỗi thẻ có đúng 1 nhãn drill-down riêng.
    const labels = adminLinks.map((a) => a.textContent);
    expect(labels).toEqual([
      "Xem tài chính",
      "Xem tài chính",
      "Xem hoàn tiền",
      "Xem đơn đặt tour",
      "Xem đối tác",
    ]);
  });
});
