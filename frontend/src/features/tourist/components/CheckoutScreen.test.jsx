/**
 * Smoke test cho luồng Checkout (đặt tour) — phía du khách.
 *
 * Bao phủ các quy tắc NGHIỆP VỤ then chốt:
 *  • Bắt buộc xác nhận đã đọc quy định mang theo giấy tờ tùy thân (checkbox) mới
 *    được thanh toán (nút bị disable ⇒ không thể bỏ qua).
 *  • Validate hành khách: thiếu tên / ngày sinh / email ⇒ báo lỗi, KHÔNG gọi API tạo đơn.
 *  • Áp voucher: giảm giá được trừ khỏi tổng tiền.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// ── Mock các phụ thuộc nặng / cần network ──────────────────────────────────
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.__searchParams || ""),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/checkout/1",
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

vi.mock("@/features/tourist/components/TouristShell", () => ({
  default: ({ children }) => <div data-testid="tourist-shell">{children}</div>,
}));

vi.mock("@/features/tourist/components/RequireTourist", () => ({
  default: ({ children }) => <div data-testid="require-tourist">{children}</div>,
}));

vi.mock("@/features/tourist/components/Breadcrumbs", () => ({
  default: () => <nav data-testid="breadcrumbs" />,
}));

vi.mock("@/features/tourist/hooks/useTouristSession", () => ({
  useTouristSession: () => ({
    ready: true,
    isTourist: true,
    isStaff: false,
    isLoggedIn: true,
    role: "tourist",
    user: { id: 1, fullName: "Nguyễn Văn A", email: "a@example.com" },
    session: { accessToken: "token" },
  }),
}));

vi.mock("@/features/tourist/hooks/usePurchasedBooking", () => ({
  usePurchasedBooking: () => ({ booking: null, loading: false }),
}));

vi.mock("@/features/tourist/components/PendingBooking", () => ({
  PaymentCountdown: () => <span data-testid="countdown" />,
  usePendingBooking: () => ({ pending: null, reload: vi.fn(), clear: vi.fn() }),
  notifyPaymentCompleted: vi.fn(),
}));

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    tourDetail: vi.fn(),
    myVouchers: vi.fn(),
    createBooking: vi.fn(),
    initPayment: vi.fn(),
    validateVoucher: vi.fn(),
    cancelBooking: vi.fn(),
  },
}));

const CheckoutScreen = (await import("@/features/tourist/components/CheckoutScreen")).default;
const { touristService } = await import("@/features/tourist/services/touristService");

// ── Fixtures ────────────────────────────────────────────────────────────────
const _futureDate = new Date();
_futureDate.setDate(_futureDate.getDate() + 14);
const DATE = _futureDate.toISOString().slice(0, 10);

const TOUR = {
  tourId: 1,
  title: "Tour Hạ Long",
  providerProfileId: 9,
  coverImageUrl: "https://example.com/cover.jpg",
  prices: [
    { guestType: "ADULT", price: 500000 },
    { guestType: "CHILD", price: 300000 },
    { guestType: "TODDLER", price: 100000 },
    { guestType: "INFANT", price: 0 },
  ],
};

beforeEach(() => {
  window.__searchParams = `date=${DATE}&adult=1`;
  touristService.tourDetail.mockResolvedValue(TOUR);
  touristService.myVouchers.mockResolvedValue([]);
  touristService.createBooking.mockResolvedValue({ id: 555, bookingCode: "JG-555" });
  touristService.initPayment.mockResolvedValue({ paymentUrl: "https://vnpay.test/pay" });
  touristService.validateVoucher.mockResolvedValue({ valid: true });
});

afterEach(() => {
  vi.clearAllMocks();
});

/** Chờ form checkout render xong (đã có tiêu đề "Thông tin hành khách"). */
async function renderCheckout() {
  const user = userEvent.setup();
  const utils = render(<CheckoutScreen tourId="1" />);
  await screen.findByText("Thông tin hành khách");
  return { user, ...utils };
}

describe("CheckoutScreen — smoke", () => {
  it("hiển thị form với số hành khách và tổng tiền đúng", async () => {
    await renderCheckout();

    // 1 người lớn × 500.000đ (hiện ở cả dòng giá vé lẫn tổng thanh toán).
    expect(screen.getByText("Người lớn 1")).toBeInTheDocument();
    expect(screen.getAllByText("500.000đ").length).toBeGreaterThan(0);
  });

  it("nút thanh toán bị khoá cho tới khi tick xác nhận giấy tờ tùy thân", async () => {
    const { user } = await renderCheckout();

    const payBtn = screen.getByRole("button", { name: /xác nhận và thanh toán/i });
    expect(payBtn).toBeDisabled();

    await user.click(screen.getByLabelText(/mang theo/i));

    expect(payBtn).toBeEnabled();
  });

  it("khoá email người đặt từ tài khoản, cho sửa họ tên khớp CCCD và KHÔNG gọi API khi thiếu ngày sinh", async () => {
    const { user } = await renderCheckout();

    expect(screen.getByLabelText(/họ và tên/i)).toBeEnabled();
    expect(screen.getByLabelText(/email/i)).toBeDisabled();

    await user.click(screen.getByLabelText(/mang theo/i));
    await user.click(screen.getByRole("button", { name: /xác nhận và thanh toán/i }));

    await waitFor(() => {
      expect(touristService.createBooking).not.toHaveBeenCalled();
    });
    expect(screen.getByLabelText(/ngày sinh/i)).toHaveAttribute("aria-invalid", "true");
  });

  it("gọi API tạo đơn rồi khởi tạo thanh toán khi dữ liệu hợp lệ", async () => {
    const { user } = await renderCheckout();

    // Điền ngày sinh hợp lệ (trưởng thành) + CCCD + tick xác nhận.
    const birthInput = screen.getByLabelText(/ngày sinh/i);
    await user.type(birthInput, "1990-01-15");
    await user.type(screen.getByLabelText(/cccd/i), "079190001234");

    await user.click(screen.getByLabelText(/mang theo/i));
    await user.click(screen.getByRole("button", { name: /xác nhận và thanh toán/i }));

    await waitFor(() => {
      expect(touristService.createBooking).toHaveBeenCalledTimes(1);
    });

    const body = touristService.createBooking.mock.calls[0][0];
    expect(body.tourId).toBe(1);
    expect(body.experienceDate).toBe(DATE);
    expect(body.passengers).toHaveLength(1);
    expect(body.passengers[0]).toMatchObject({
      guestType: "ADULT",
      fullName: "Nguyễn Văn A",
      email: "a@example.com",
      identityNumber: "079190001234",
    });

    await waitFor(() => {
      expect(touristService.initPayment).toHaveBeenCalledWith(555);
    });
  });

  it("báo lỗi khi backend từ chối tạo đơn (VD: tour đã hết chỗ)", async () => {
    touristService.createBooking.mockRejectedValue(
      Object.assign(new Error("Tour đã hết chỗ ngày 2026-12-03"), {
        status: 409,
        code: "BOOKING_SLOT_FULL",
      })
    );

    const { user } = await renderCheckout();
    await user.type(screen.getByLabelText(/ngày sinh/i), "1990-01-15");
    await user.type(screen.getByLabelText(/cccd/i), "079190001234");
    await user.click(screen.getByLabelText(/mang theo/i));
    await user.click(screen.getByRole("button", { name: /xác nhận và thanh toán/i }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/tour đã hết chỗ/i)).toBeInTheDocument();
    expect(touristService.initPayment).not.toHaveBeenCalled();
  });

  it("áp voucher hợp lệ ⇒ trừ giảm giá khỏi tổng tiền", async () => {
    touristService.validateVoucher.mockResolvedValue({
      valid: true,
      voucherCode: "SAVE10",
      title: "Giảm 10%",
      discountAmount: 50000,
      originalPrice: 500000,
    });

    const { user } = await renderCheckout();

    await user.type(screen.getByLabelText(/mã ưu đãi \/ voucher/i), "SAVE10");
    await user.click(screen.getByRole("button", { name: /áp dụng/i }));

    await waitFor(() => {
      expect(touristService.validateVoucher).toHaveBeenCalledWith(
        expect.objectContaining({ userVoucherCode: "SAVE10", tourPrice: 500000 })
      );
    });

    // Tổng tiền mới = 500.000 - 50.000 = 450.000đ
    await waitFor(() => {
      expect(screen.getByText("450.000đ")).toBeInTheDocument();
    });
    // Vẫn hiện tổng gốc (gạch ngang) để minh bạch.
    expect(screen.getAllByText("500.000đ").length).toBeGreaterThan(0);
  });

  it("báo lỗi khi mã voucher không hợp lệ", async () => {
    touristService.validateVoucher.mockResolvedValue({
      valid: false,
      errorMessage: "Mã voucher không tồn tại",
    });

    const { user } = await renderCheckout();
    await user.type(screen.getByLabelText(/mã ưu đãi \/ voucher/i), "NOPE");
    await user.click(screen.getByRole("button", { name: /áp dụng/i }));

    expect(await screen.findByText(/mã voucher không tồn tại/i)).toBeInTheDocument();
  });

  it("báo lỗi khi thiếu tham số ngày khởi hành", async () => {
    window.__searchParams = "adult=1";
    render(<CheckoutScreen tourId="1" />);

    expect(
      await screen.findByText(/thiếu ngày khởi hành hoặc số khách/i)
    ).toBeInTheDocument();
  });
});
