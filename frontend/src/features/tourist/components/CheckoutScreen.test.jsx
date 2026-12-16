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
  window.sessionStorage.clear();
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
async function renderCheckout(searchParams) {
  if (searchParams) window.__searchParams = searchParams;
  const user = userEvent.setup();
  const utils = render(<CheckoutScreen tourId="1" />);
  await screen.findByText("Thông tin hành khách");
  return { user, ...utils };
}

/** Mở Modal nhập thông tin hành khách bằng cách bấm vào dòng hành khách thứ `rowIndex`. */
async function openPassengerModal(user, rowIndex = 0) {
  const rowButtons = screen.getAllByRole("button", { name: /nhập thông tin|đủ thông tin|cần kiểm tra/i });
  await user.click(rowButtons[rowIndex]);
  return screen.findByRole("dialog", { name: /thông tin hành khách/i });
}

/** Bấm nút "Xác nhận" trong Modal nhập hành khách và chờ đóng Modal. */
async function confirmPassengerModal(user, dialog) {
  await user.click(within(dialog).getByRole("button", { name: /^xác nhận$/i }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: /thông tin hành khách/i })).not.toBeInTheDocument();
  });
}

describe("CheckoutScreen — smoke", () => {
  it("hiển thị danh sách hành khách gọn, thanh tiến độ và tổng tiền đúng ngay cả với 1 khách", async () => {
    await renderCheckout();

    // 1 người lớn × 500.000đ — đồng bộ giao diện danh sách gọn + nút mở Modal giống đoàn nhiều khách.
    expect(screen.getByText("#1")).toBeInTheDocument();
    expect(screen.getByText("Nguyễn Văn A")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /nhập thông tin/i })).toBeInTheDocument();
    expect(document.getElementById("p0-name")).toBeNull();
    expect(screen.getAllByText("500.000đ").length).toBeGreaterThan(0);
  });

  it("nút thanh toán bị khoá cho tới khi tick xác nhận giấy tờ tùy thân", async () => {
    const { user } = await renderCheckout();

    const payBtn = screen.getByRole("button", { name: /xác nhận và thanh toán/i });
    expect(payBtn).toBeDisabled();

    await user.click(screen.getByLabelText(/mang theo/i));

    expect(payBtn).toBeEnabled();
  });

  it("khoá email người đặt từ tài khoản, cho sửa họ tên khớp CCCD và tự mở Modal báo lỗi (KHÔNG gọi API) khi thiếu ngày sinh", async () => {
    const { user } = await renderCheckout();

    await user.click(screen.getByLabelText(/mang theo/i));
    await user.click(screen.getByRole("button", { name: /xác nhận và thanh toán/i }));

    await waitFor(() => {
      expect(touristService.createBooking).not.toHaveBeenCalled();
    });

    const dialog = await screen.findByRole("dialog", { name: /thông tin hành khách/i });
    expect(within(dialog).getByLabelText(/họ và tên/i)).toBeEnabled();
    expect(within(dialog).getByLabelText(/email/i)).toBeDisabled();
    expect(within(dialog).getByLabelText(/ngày sinh/i)).toHaveAttribute("aria-invalid", "true");
  });

  it("gọi API tạo đơn rồi khởi tạo thanh toán khi dữ liệu hợp lệ", async () => {
    const { user } = await renderCheckout();

    // Mở Modal điền ngày sinh hợp lệ (trưởng thành) + CCCD rồi Xác nhận.
    const dialog = await openPassengerModal(user);
    await user.type(within(dialog).getByLabelText(/ngày sinh/i), "1990-01-15");
    await user.type(within(dialog).getByLabelText(/cccd/i), "079190001234");
    await confirmPassengerModal(user, dialog);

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
    const dialog = await openPassengerModal(user);
    await user.type(within(dialog).getByLabelText(/ngày sinh/i), "1990-01-15");
    await user.type(within(dialog).getByLabelText(/cccd/i), "079190001234");
    await confirmPassengerModal(user, dialog);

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

  it("báo lỗi NGAY khi rời khỏi ô nhập sai (onBlur) mà không cần bấm Xác nhận và thanh toán", async () => {
    const { user } = await renderCheckout(`date=${DATE}&adult=2`);
    await openPassengerModal(user);

    // Xóa họ tên hành khách 1 rồi tab/click sang ô ngày sinh → báo lỗi "Nhập họ và tên" ngay
    const nameInput = document.getElementById("p0-name");
    const birthInput = document.getElementById("p0-birth");
    await user.clear(nameInput);
    await user.click(birthInput);
    expect(screen.getByText(/nhập họ và tên/i)).toBeInTheDocument();

    // Rời khỏi ô ngày sinh đang trống sang ô CCCD → báo lỗi "Nhập ngày sinh" ngay
    const idInput = document.getElementById("p0-identity");
    await user.click(idInput);
    expect(screen.getByText(/nhập ngày sinh/i)).toBeInTheDocument();

    // Nhập CCCD sai định dạng rồi bấm ra ngoài → báo lỗi CCCD ngay, sửa đúng thì tự hết lỗi
    await user.type(idInput, "12345");
    await user.click(document.getElementById("p1-email"));
    expect(screen.getByText(/số cccd \(12 chữ số\) hoặc hộ chiếu/i)).toBeInTheDocument();

    await user.clear(idInput);
    await user.type(idInput, "079190001234");
    expect(screen.queryByText(/số cccd \(12 chữ số\) hoặc hộ chiếu/i)).not.toBeInTheDocument();

    // Nhập email sai định dạng ở hành khách 2 rồi rời ô → báo lỗi email ngay
    const p1Email = document.getElementById("p1-email");
    await user.type(p1Email, "sai-email");
    await user.tab();
    expect(screen.getByText(/email không hợp lệ/i)).toBeInTheDocument();
  });

  it("chỉ hiển thị trường CCCD / Hộ chiếu với Người lớn, không hiển thị với Trẻ em / Em bé", async () => {
    const { user } = await renderCheckout(`date=${DATE}&adult=1&child=1`);
    await openPassengerModal(user);

    expect(document.getElementById("p0-identity")).toBeInTheDocument();
    expect(document.getElementById("p1-identity")).toBeNull();
  });

  it("chặn và báo rõ khi hành khách qua sinh nhật trước ngày đi tour (VD: hôm nay 11 tuổi Trẻ em → ngày đi tròn 12 tuổi Người lớn)", async () => {
    const { user } = await renderCheckout(`date=${DATE}&adult=1&child=1`);
    await openPassengerModal(user, 1);

    // Ngày sinh cách ngày đi đúng 12 năm trừ 5 ngày → hôm nay (14 ngày trước ngày đi) vẫn 11 tuổi,
    // nhưng đến ngày khởi hành DATE đã qua sinh nhật tròn 12 tuổi (thuộc Người lớn).
    const b = new Date(`${DATE}T00:00:00`);
    b.setFullYear(b.getFullYear() - 12);
    b.setDate(b.getDate() - 5);
    const birthdayCrossingIso = b.toISOString().slice(0, 10);

    await user.type(document.getElementById("p1-birth"), birthdayCrossingIso);

    expect(
      await screen.findByText(/hiện 11 tuổi.*qua sinh nhật và tròn 12 tuổi.*thuộc loại vé Người lớn/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /quay lại trang tour để đổi loại vé/i })).toBeInTheDocument();
  });

  it("Người lớn 12–13 tuổi KHÔNG bắt buộc nhập CCCD/Hộ chiếu, còn từ 14 tuổi trở lên BẮT BUỘC nhập", async () => {
    const { user } = await renderCheckout(`date=${DATE}&adult=2`);
    await openPassengerModal(user);

    // Hành khách 1 (25 tuổi >= 14): để trống CCCD rồi rời ô → BẮT BUỘC, báo lỗi ngay
    const b25 = new Date(`${DATE}T00:00:00`);
    b25.setFullYear(b25.getFullYear() - 25);
    await user.type(document.getElementById("p0-birth"), b25.toISOString().slice(0, 10));
    await user.click(document.getElementById("p0-identity"));
    await user.click(document.getElementById("p1-name"));
    expect(screen.getByText(/người lớn từ 14 tuổi trở lên bắt buộc nhập số cccd/i)).toBeInTheDocument();

    // Hành khách 2 (13 tuổi — trong khoảng 12 đến trước 14 tuổi): để trống CCCD → KHÔNG báo lỗi, hiện gợi ý không bắt buộc
    const b13 = new Date(`${DATE}T00:00:00`);
    b13.setFullYear(b13.getFullYear() - 13);
    b13.setMonth(b13.getMonth() - 1);
    await user.type(document.getElementById("p1-name"), "Học sinh 13 tuổi");
    await user.type(document.getElementById("p1-birth"), b13.toISOString().slice(0, 10));
    await user.type(document.getElementById("p1-email"), "teen13@example.com");
    await user.click(document.getElementById("p1-identity"));
    await user.tab();

    expect(screen.getByText(/không bắt buộc với khách 12–13 tuổi/i)).toBeInTheDocument();
    expect(document.getElementById("p1-identity")).toHaveAttribute("aria-invalid", "false");
  });

  it("CHỈ hiện phần nhập Excel (Tải mẫu & Nhập Excel) khi đơn có trên 3 hành khách (> 3)", async () => {
    // 3 khách → KHÔNG hiện nút Tải mẫu / Nhập Excel
    const { unmount } = await renderCheckout(`date=${DATE}&adult=3`);
    expect(screen.queryByRole("button", { name: /tải mẫu/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /nhập excel/i })).not.toBeInTheDocument();
    unmount();

    // 4 khách (> 3) → HIỆN đủ 2 nút Tải mẫu & Nhập Excel
    await renderCheckout(`date=${DATE}&adult=4`);
    expect(screen.getByRole("button", { name: /tải mẫu/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /nhập excel/i })).toBeInTheDocument();

    // Thử tải file CSV có 5 khách (> 4 khách đã chọn) → chặn ngay và hiện thông báo lỗi
    const fileInput = screen.getByLabelText(/chọn file excel danh sách hành khách/i);
    const overCsv = [
      "STT,Loại khách,Họ và tên,Ngày sinh,Giới tính,Email,Số CCCD / Hộ chiếu",
      "1,Người lớn,Khách 1,15/05/1995,Nam,a@example.com,001095000011",
      "2,Người lớn,Khách 2,15/05/1995,Nam,b@example.com,001095000012",
      "3,Người lớn,Khách 3,15/05/1995,Nam,c@example.com,001095000013",
      "4,Người lớn,Khách 4,15/05/1995,Nam,d@example.com,001095000014",
      "5,Người lớn,Khách 5,15/05/1995,Nam,e@example.com,001095000015",
    ].join("\n");
    const overFile = new File([overCsv], "too-many.csv", { type: "text/csv" });
    Object.defineProperty(overFile, "text", { value: async () => overCsv });

    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(fileInput, { target: { files: [overFile] } });

    expect(
      await screen.findByText(/5 hành khách, vượt quá số lượng bạn đã chọn \(4 hành khách\)/i)
    ).toBeInTheDocument();
  });

  it("đồng bộ hiển thị danh sách gọn và mở Modal nhập thông tin cho cả 1, 2 và nhiều hành khách", async () => {
    // 2 khách: cũng hiển thị danh sách gọn + mở Modal giống 3+ khách (không đổ input trực tiếp ra trang)
    const { user: user2, unmount } = await renderCheckout(`date=${DATE}&adult=2`);
    expect(document.getElementById("p0-name")).toBeNull();
    expect(document.getElementById("p1-name")).toBeNull();
    const rowButtons2 = screen.getAllByRole("button", { name: /nhập thông tin/i });
    expect(rowButtons2).toHaveLength(2);

    await user2.click(rowButtons2[1]);
    const dialog2 = await screen.findByRole("dialog", { name: /thông tin hành khách/i });
    await user2.type(document.getElementById("p1-name"), "Trần Văn Hai");
    await confirmPassengerModal(user2, dialog2);
    expect(screen.getByText("Trần Văn Hai")).toBeInTheDocument();
    unmount();
    window.sessionStorage.clear();

    // 4 khách: cùng cơ chế danh sách gọn + Modal
    const { user: user4 } = await renderCheckout(`date=${DATE}&adult=4`);
    expect(document.getElementById("p1-name")).toBeNull();
    const rowButtons4 = screen.getAllByRole("button", { name: /nhập thông tin/i });
    expect(rowButtons4.length).toBeGreaterThanOrEqual(4);

    await user4.click(rowButtons4[1]);
    const dialog4 = await screen.findByRole("dialog", { name: /thông tin hành khách/i });
    await user4.type(document.getElementById("p1-name"), "Trần Văn Đoàn");
    await confirmPassengerModal(user4, dialog4);
    expect(screen.getByText("Trần Văn Đoàn")).toBeInTheDocument();
  });

  it("khi nhập ngày sinh sai (VD: 11/11/1111) thì TỰ XÓA NGAY LẬP TỨC không cần bấm ra ngoài và giữ lỗi 'Ngày sinh không hợp lệ'", async () => {
    const { user } = await renderCheckout(`date=${DATE}&adult=1`);
    await openPassengerModal(user);

    const birthInput = document.getElementById("p0-birth");
    await user.type(birthInput, "1111-11-11");

    // Xóa liền ngay sau khi nhập xong 11/11/1111 (chưa cần tab/blur ra ngoài) và hiện lỗi ngay
    expect(birthInput).toHaveValue("");
    expect(screen.getByText(/ngày sinh không hợp lệ/i)).toBeInTheDocument();

    // Khi nhập lại ngày sinh hợp lệ → giữ giá trị và lỗi biến mất ngay
    await user.type(birthInput, "1995-05-15");
    expect(birthInput).toHaveValue("1995-05-15");
    expect(screen.queryByText(/ngày sinh không hợp lệ/i)).not.toBeInTheDocument();
  });
});
