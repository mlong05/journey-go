import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/features/partnerapplication/services/partnerApplicationService", () => ({
  getLawyerQueue: vi.fn(),
  getLawyerStats: vi.fn(),
  getLawyerById: vi.fn(),
  submitLegalReview: vi.fn(),
}));

const LawyerPartnersClient = (await import("@/app/lawyer/LawyerPartnersClient")).default;
const {
  getLawyerQueue,
  getLawyerStats,
  getLawyerById,
  submitLegalReview,
} = await import("@/features/partnerapplication/services/partnerApplicationService");

const SAMPLE_APP = {
  id: 10,
  status: "PENDING",
  legalReviewStatus: "PENDING",
  legalReviewNote: null,
  email: "legal-check@example.com",
  emailVerified: true,
  phone: "0901234567",
  representativeName: "Nguyễn Văn A",
  representativePosition: "DIRECTOR",
  businessName: "Công ty Du lịch Di Sản",
  partnerType: "TRAVEL_AGENCY",
  travelScope: "DOMESTIC",
  taxCode: "0101234567",
  businessRegistrationInfo: "GPKD 0101234567",
  operationLicenseUrl: "https://cdn.example.com/op.pdf",
  businessRegistrationUrl: "https://cdn.example.com/biz.pdf",
  travelLicenseUrl: "https://cdn.example.com/travel.pdf",
  signatureDocumentUrl: "https://cdn.example.com/sig.pdf",
  province: "Thành phố Hà Nội",
  ward: "Phường Hoàn Kiếm",
  addressDetail: "Số 1 Tràng Tiền",
  businessScope: "Tour di sản",
  submittedAt: "2026-12-16T08:00:00Z",
};

describe("LawyerPartnersClient", () => {
  beforeEach(() => {
    getLawyerQueue.mockResolvedValue({
      content: [SAMPLE_APP],
      totalElements: 1,
      totalPages: 1,
    });
    getLawyerStats.mockResolvedValue({
      ALL: 1,
      PENDING: 1,
      VALID: 0,
      INVALID: 0,
    });
    getLawyerById.mockResolvedValue(SAMPLE_APP);
    submitLegalReview.mockResolvedValue({
      ...SAMPLE_APP,
      legalReviewStatus: "VALID",
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("chỉ hiển thị 2 mục Thông tin người đại diện & Thông tin doanh nghiệp trong chi tiết hồ sơ", async () => {
    const user = userEvent.setup();
    render(<LawyerPartnersClient />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Du lịch Di Sản")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^Đang xử lý$/i }));

    await waitFor(() => {
      expect(screen.getByText("Thông tin người đại diện")).toBeInTheDocument();
      expect(screen.getByText("Thông tin doanh nghiệp")).toBeInTheDocument();
    });

    // Không được hiển thị thông tin thanh toán hay cam kết
    expect(screen.queryByText("Thông tin thanh toán")).not.toBeInTheDocument();
    expect(screen.queryByText("Xác nhận & Điều khoản")).not.toBeInTheDocument();
    expect(screen.queryByText("Ngân hàng thụ hưởng")).not.toBeInTheDocument();
  });

  it("cho phép luật sư gửi kết quả hợp lệ hoặc báo không hợp lệ kèm lý do bên trong modal chi tiết", async () => {
    const user = userEvent.setup();
    render(<LawyerPartnersClient />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Du lịch Di Sản")).toBeInTheDocument();
    });

    // Ngoài bảng không hiển thị nút Hợp lệ / Không hợp lệ
    expect(screen.queryByRole("button", { name: /^Hợp lệ$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Không hợp lệ$/i })).not.toBeInTheDocument();

    // Mở chi tiết và xác nhận hợp lệ
    await user.click(screen.getByRole("button", { name: /^Đang xử lý$/i }));
    await user.click(await screen.findByRole("button", { name: /Xác nhận hợp lệ/i }));
    await user.click(await screen.findByRole("button", { name: /Gửi xác nhận hợp lệ/i }));

    await waitFor(() => {
      expect(submitLegalReview).toHaveBeenCalledWith(10, {
        valid: true,
        note: "",
      });
    });

    const alertDialog = await screen.findByRole("alertdialog");
    await user.click(within(alertDialog).getByRole("button", { name: /^Đóng$/i }));

    // Báo không hợp lệ kèm lý do bên trong modal chi tiết
    await user.click(screen.getByRole("button", { name: /^Báo không hợp lệ$/i }));
    const reasonInput = await screen.findByPlaceholderText(/Ảnh giấy phép lữ hành bị mờ/i);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Hủy bỏ/i })).toHaveFocus();
    });
    await user.type(reasonInput, "Thiếu dấu giáp lai");
    await user.click(screen.getByRole("button", { name: /Gửi báo không hợp lệ/i }));

    await waitFor(() => {
      expect(submitLegalReview).toHaveBeenCalledWith(10, {
        valid: false,
        note: "Thiếu dấu giáp lai",
      });
    });
  });

  it("ẩn các nút duyệt/báo không hợp lệ khi hồ sơ đã được luật sư xử lý (VALID hoặc INVALID)", async () => {
    const validApp = {
      ...SAMPLE_APP,
      id: 11,
      businessName: "Công ty Đã Hợp Lệ",
      legalReviewStatus: "VALID",
      legalReviewNote: "Đủ giấy tờ",
    };
    const invalidApp = {
      ...SAMPLE_APP,
      id: 12,
      businessName: "Công ty Đã Báo Lỗi",
      legalReviewStatus: "INVALID",
      legalReviewNote: "Ảnh mờ",
    };

    getLawyerQueue.mockResolvedValue({
      content: [validApp, invalidApp],
      totalElements: 2,
      totalPages: 1,
    });
    getLawyerById.mockResolvedValue(invalidApp);

    const user = userEvent.setup();
    render(<LawyerPartnersClient />);

    await waitFor(() => {
      expect(screen.getByText("Công ty Đã Hợp Lệ")).toBeInTheDocument();
      expect(screen.getByText("Công ty Đã Báo Lỗi")).toBeInTheDocument();
    });

    // Không hiển thị nút Hợp lệ / Không hợp lệ trên bảng
    expect(screen.queryByRole("button", { name: /^Hợp lệ$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Không hợp lệ$/i })).not.toBeInTheDocument();

    // Mở chi tiết hồ sơ đã xử lý (nút hiển thị "Chi tiết" thay vì "Đang xử lý")
    const viewButtons = screen.getAllByRole("button", { name: /^Chi tiết$/i });
    await user.click(viewButtons[1]);

    await waitFor(() => {
      expect(
        screen.getByText("Hồ sơ này đã được thẩm định pháp lý và không thể chỉnh sửa kết quả."),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /Xác nhận hợp lệ/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo không hợp lệ/i })).not.toBeInTheDocument();
  });
});
