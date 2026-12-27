/**
 * Smoke test cho trang "Quản lý đối tác" của Admin (/admin/partners).
 *
 * Bao phủ các quy tắc NGHIỆP VỤ then chốt:
 *  • ⚠️ Hồi quy cho lỗi "9 vs 2": trang này phải có tab "Đối tác đang hoạt động"
 *    hiển thị danh sách ProviderProfile — CÙNG nguồn với KPI "Đối tác đang hoạt
 *    động" ở trang /admin. Trước đây trang chỉ có hàng đợi đơn đăng ký
 *    (PartnerApplication) ⇒ Admin bấm "Xem đối tác" thấy 2 dòng trong khi thẻ KPI
 *    ghi 9.
 *  • `?tab=applications` ⇒ mở thẳng lưới xem "Đơn đăng ký".
 *  • ⚠️ Hồi quy cho lỗi "11 vs 3": mặc định (không có `?tab=`) PHẢI là lưới xem
 *    "Đối tác đang hoạt động" — nếu mặc định là "Đơn đăng ký" thì bấm "Quản lý
 *    đối tác" ở sidebar ra 3 dòng trong khi KPI ghi 11 ⇒ hai đường vào cho hai
 *    con số khác nhau.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.__searchParams || ""),
  usePathname: () => "/admin/partners",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/features/partnerapplication/services/partnerApplicationService", () => ({
  approveApplication: vi.fn(),
  getById: vi.fn(),
  getQueue: vi.fn(),
  getStats: vi.fn(),
  rejectApplication: vi.fn(),
}));

vi.mock("@/features/providerprofile/services/providerProfileService", () => ({
  getProviderProfiles: vi.fn(),
}));

const AdminPartnersPage = (await import("@/app/admin/partners/page")).default;
const {
  getById,
  getQueue,
  getStats,
} = await import("@/features/partnerapplication/services/partnerApplicationService");
const { getProviderProfiles } = await import(
  "@/features/providerprofile/services/providerProfileService"
);

const APPLICATIONS = {
  content: [
    {
      id: 1,
      businessName: "Công ty Lữ hành ABC",
      email: "abc@test.local",
      representativeName: "Nguyễn Văn A",
      representativePosition: "OWNER",
      partnerType: "TRAVEL_AGENCY",
      travelScope: "DOMESTIC",
      status: "PENDING",
      legalReviewStatus: "PENDING",
      submittedAt: "2026-11-20T08:00:00Z",
    },
  ],
  totalElements: 1,
  totalPages: 1,
};

const ACTIVE_PROVIDERS = {
  content: [
    {
      id: 10,
      userId: 100,
      email: "sapa@test.local",
      fullName: "Lê Văn B",
      providerName: "Sapa Trekking Co-op",
      commissionRate: 0.2,
      active: true,
      hasWallet: true,
      createdAt: "2026-01-15T08:00:00Z",
    },
    {
      id: 11,
      userId: 101,
      email: "mekong@test.local",
      fullName: "Trần Văn C",
      providerName: "Mekong Delta Tours",
      commissionRate: 0.15,
      active: true,
      hasWallet: true,
      createdAt: "2026-02-20T08:00:00Z",
    },
  ],
  totalElements: 2,
  totalPages: 1,
};

beforeEach(() => {
  window.__searchParams = "";
  getQueue.mockResolvedValue(APPLICATIONS);
  getStats.mockResolvedValue({ PENDING: 1, APPROVED: 0, REJECTED: 0 });
  getProviderProfiles.mockResolvedValue(ACTIVE_PROVIDERS);
});

afterEach(() => {
  vi.clearAllMocks();
  delete window.__searchParams;
});

describe("AdminPartnersPage — smoke", () => {
  /**
   * ⚠️ Hồi quy cho lỗi "11 vs 3": mặc định phải mở "Đối tác đang hoạt động" —
   * cùng danh sách mà KPI "Đối tác đang hoạt động" (11) đang đếm.
   */
  it("mặc định hiển thị lưới xem 'Đối tác đang hoạt động'", async () => {
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Sapa Trekking Co-op")).toBeInTheDocument();
    });

    expect(getProviderProfiles).toHaveBeenCalledWith(
      expect.objectContaining({ active: true }),
    );
    // Hàng đợi đơn đăng ký KHÔNG được nạp khi mở mặc định.
    expect(getQueue).not.toHaveBeenCalled();
    expect(screen.queryByText("Công ty Lữ hành ABC")).not.toBeInTheDocument();
  });

  it("?tab=applications mở thẳng lưới xem 'Đơn đăng ký'", async () => {
    window.__searchParams = "tab=applications";
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Lữ hành ABC")).toBeInTheDocument();
    });

    expect(getQueue).toHaveBeenCalled();
    expect(getProviderProfiles).not.toHaveBeenCalled();
  });

  it("?tab=active mở thẳng lưới xem 'Đối tác đang hoạt động' và gọi đúng API", async () => {
    window.__searchParams = "tab=active";
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Sapa Trekking Co-op")).toBeInTheDocument();
    });

    // Danh sách hồ sơ đối tác — KHÔNG phải hàng đợi đơn đăng ký.
    expect(screen.getByText("Mekong Delta Tours")).toBeInTheDocument();
    expect(screen.queryByText("Công ty Lữ hành ABC")).not.toBeInTheDocument();

    // Gọi đúng endpoint ProviderProfile với active=true.
    expect(getProviderProfiles).toHaveBeenCalledWith(
      expect.objectContaining({ active: true }),
    );
    expect(getQueue).not.toHaveBeenCalled();
  });

  it("bấm tab 'Đơn đăng ký' sẽ nạp hàng đợi đơn đăng ký", async () => {
    const user = userEvent.setup();
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Sapa Trekking Co-op")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Đơn đăng ký/i }));

    await waitFor(() => {
      expect(screen.getByText("Công ty Lữ hành ABC")).toBeInTheDocument();
    });
    expect(getQueue).toHaveBeenCalled();
  });

  it("ô hoa hồng hiển thị dạng phần trăm", async () => {
    window.__searchParams = "tab=active";
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Sapa Trekking Co-op")).toBeInTheDocument();
    });

    // commissionRate = 0.2 ⇒ "20%"
    expect(screen.getByText("20%")).toBeInTheDocument();
    // commissionRate = 0.15 ⇒ "15%"
    expect(screen.getByText("15%")).toBeInTheDocument();
  });

  it("khóa nút Duyệt khi kiểm duyệt viên chưa xác minh hợp lệ và mở khóa khi legalReviewStatus = VALID", async () => {
    const user = userEvent.setup();
    window.__searchParams = "tab=applications";
    getById.mockResolvedValue(APPLICATIONS.content[0]);
    const { unmount } = render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Lữ hành ABC")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /^Duyệt$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Từ chối$/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Đang xử lý$/i }));
    expect(await screen.findByRole("button", { name: /Phê duyệt/i })).toBeDisabled();
    unmount();

    const validApp = { ...APPLICATIONS.content[0], legalReviewStatus: "VALID" };
    getQueue.mockResolvedValue({
      content: [validApp],
      totalElements: 1,
      totalPages: 1,
    });
    getById.mockResolvedValue(validApp);
    render(<AdminPartnersPage />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Lữ hành ABC")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /^Đang xử lý$/i }));
    expect(await screen.findByRole("button", { name: /Phê duyệt/i })).toBeEnabled();
  });
});
