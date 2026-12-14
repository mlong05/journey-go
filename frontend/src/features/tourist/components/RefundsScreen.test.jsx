import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    bookingPayments: vi.fn(),
    refundsForPayment: vi.fn(),
    me: vi.fn(),
    uploadImage: vi.fn(),
    createRefund: vi.fn(),
  },
}));

const { RefundPanel } = await import("@/features/tourist/components/RefundsScreen");
const { touristService } = await import("@/features/tourist/services/touristService");

const futureIso = () => {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  return d.toISOString().slice(0, 10);
};

const BOOKING = {
  id: 100,
  bookingCode: "JG-100",
  status: "CONFIRMED",
  experienceDate: futureIso(),
  paidAt: new Date().toISOString(),
};

beforeEach(() => {
  vi.clearAllMocks();
  touristService.me.mockResolvedValue({
    fullName: "Nguyễn Văn A",
    email: "tourist@journeygo.com",
    phone: "0912345678",
  });
});

describe("RefundPanel — WF-03 yêu cầu hoàn tiền", () => {
  it("Unhappy 3a: chặn gửi khi thiếu ảnh chụp biên lai giao dịch và KHÔNG gọi API", async () => {
    const user = userEvent.setup();
    touristService.bookingPayments.mockResolvedValue([
      { id: 1, txnRef: "TXN-001", status: "SUCCESS", amount: 1000000, duplicatePayment: false },
    ]);
    touristService.refundsForPayment.mockResolvedValue([]);

    render(<RefundPanel booking={BOOKING} />);

    await user.click(await screen.findByRole("button", { name: /Yêu cầu hoàn tiền/i }));
    await user.type(screen.getByLabelText(/Lý do ngắn gọn/i), "Thay đổi kế hoạch cá nhân");
    await user.type(screen.getByLabelText(/Mô tả chi tiết/i), "Gia đình có việc đột xuất không thể đi tour.");
    await user.click(screen.getByRole("button", { name: /Gửi yêu cầu/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/biên lai/i);
    expect(touristService.createRefund).not.toHaveBeenCalled();
  });

  it("Unhappy 3b: ẩn nút 'Yêu cầu hoàn tiền' khi giao dịch đã có yêu cầu PENDING_REVIEW", async () => {
    touristService.bookingPayments.mockResolvedValue([
      { id: 1, txnRef: "TXN-001", status: "SUCCESS", amount: 1000000, duplicatePayment: false },
    ]);
    touristService.refundsForPayment.mockResolvedValue([
      {
        id: 55,
        paymentId: 1,
        refundCode: "RF-55",
        status: "PENDING_REVIEW",
        reasonSummary: "Bận việc",
        reasonDetail: "Không thể tham gia chuyến đi như kế hoạch.",
        createdAt: new Date().toISOString(),
      },
    ]);

    render(<RefundPanel booking={BOOKING} />);

    expect(await screen.findByText(/RF-55/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Yêu cầu hoàn tiền/i })).not.toBeInTheDocument();
  });

  it("hiển thị dropdown chọn giao dịch theo txnRef khi đơn có nhiều giao dịch SUCCESS (thanh toán trùng)", async () => {
    const user = userEvent.setup();
    touristService.bookingPayments.mockResolvedValue([
      { id: 1, txnRef: "TXN-MAIN-01", status: "SUCCESS", amount: 1000000, duplicatePayment: false },
      { id: 2, txnRef: "TXN-DUP-02", status: "SUCCESS", amount: 1000000, duplicatePayment: true },
    ]);
    touristService.refundsForPayment.mockResolvedValue([]);

    render(<RefundPanel booking={BOOKING} />);

    await user.click(await screen.findByRole("button", { name: /Yêu cầu hoàn tiền/i }));
    const select = screen.getByLabelText(/Chọn giao dịch cần hoàn tiền/i);
    expect(select).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /TXN-DUP-02/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /TXN-MAIN-01/ })).toBeInTheDocument();
  });
});
