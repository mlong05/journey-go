import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mockNotifyPaymentCompleted = vi.fn();

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => {
    if (href === undefined) throw new Error("Next Link href must not be undefined");
    return <a href={href} {...rest}>{children}</a>;
  },
}));

vi.mock("@/features/tourist/components/TouristShell", () => ({
  default: ({ children }) => <div data-testid="tourist-shell">{children}</div>,
}));

vi.mock("@/features/tourist/components/PendingBooking", () => ({
  notifyPaymentCompleted: (...args) => mockNotifyPaymentCompleted(...args),
}));

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    verifyReturn: vi.fn(),
    booking: vi.fn(),
    initPayment: vi.fn(),
  },
}));

const PaymentResultScreen = (await import("@/features/tourist/components/PaymentResultScreen")).default;
const { touristService } = await import("@/features/tourist/services/touristService");

beforeEach(() => {
  window.history.replaceState({}, "", "/payment/result?vnp_TxnRef=JG123&vnp_ResponseCode=00");
  vi.clearAllMocks();
});

afterEach(() => {
  window.history.replaceState({}, "", "/");
});

describe("PaymentResultScreen — WF-03 thanh toán VNPay", () => {
  it("hiển thị thành công và bắn notifyPaymentCompleted khi VNPay trả SUCCESS", async () => {
    touristService.verifyReturn.mockResolvedValue({
      bookingId: 10,
      bookingCode: "JG-010",
      amount: 1000000,
      status: "SUCCESS",
      bookingStatus: "CONFIRMED",
      vnpTransactionNo: "14567890",
    });
    touristService.booking.mockResolvedValue({ id: 10, status: "CONFIRMED" });

    render(<PaymentResultScreen />);

    expect(await screen.findByText("JG-010")).toBeInTheDocument();
    expect(mockNotifyPaymentCompleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Thanh toán lại ngay/i })).not.toBeInTheDocument();
  });

  it("hiện nút 'Thanh toán lại ngay' khi khách hủy giao dịch (CANCELLED) và đơn vẫn PENDING_PAYMENT", async () => {
    const user = userEvent.setup();
    touristService.verifyReturn.mockResolvedValue({
      bookingId: 22,
      bookingCode: "JG-022",
      amount: 800000,
      status: "CANCELLED",
      bookingStatus: "PENDING_PAYMENT",
    });
    touristService.booking.mockResolvedValue({ id: 22, status: "PENDING_PAYMENT" });
    touristService.initPayment.mockResolvedValue({ paymentUrl: "https://sandbox.vnpayment.vn/pay" });

    render(<PaymentResultScreen />);

    const retryBtn = await screen.findByRole("button", { name: /Thanh toán lại ngay/i });
    await user.click(retryBtn);

    await waitFor(() => {
      expect(touristService.initPayment).toHaveBeenCalledWith(22);
    });
  });

  it("hiển thị cảnh báo NEEDS_REFUND và link tới /trips?tab=refunds (không crash) khi thanh toán trùng hoặc hết chỗ", async () => {
    touristService.verifyReturn.mockResolvedValue({
      bookingId: 33,
      bookingCode: "JG-033",
      amount: 1000000,
      status: "SUCCESS",
      bookingStatus: "CONFIRMED",
      duplicatePayment: true,
      requiresRefund: true,
      message: "Giao dịch thanh toán trùng lặp — hệ thống đã tạo yêu cầu hoàn tiền.",
    });
    touristService.booking.mockResolvedValue({ id: 33, status: "CONFIRMED" });

    render(<PaymentResultScreen />);

    expect(await screen.findByText(/cần đối soát hoàn tiền/i)).toBeInTheDocument();
    expect(screen.getByText(/Giao dịch thanh toán trùng lặp/i)).toBeInTheDocument();
    const refundLink = screen.getByRole("link", { name: /Theo dõi hoàn tiền/i });
    expect(refundLink).toHaveAttribute("href", "/trips?tab=refunds");
  });
});
