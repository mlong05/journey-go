/**
 * Test cho chế độ XEM TRƯỚC (preview) ở trang chi tiết tour.
 *
 * ⚠️ BUG-BIZ-06: người được MỜI vào "Lời mời tham gia tour" → "Xem đơn" →
 * "Xem chi tiết tour" phải CHỈ XEM — KHÔNG có nút "Đặt tour".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// ── Mock các phụ thuộc nặng / cần network ──────────────────────────────────
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.__searchParams || ""),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/tours/1",
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

vi.mock("@/features/tourist/components/TouristShell", () => ({
  default: ({ children }) => <div data-testid="tourist-shell">{children}</div>,
}));

vi.mock("@/features/tourist/components/Breadcrumbs", () => ({
  default: () => <nav data-testid="breadcrumbs" />,
}));

vi.mock("@/features/tourist/components/PendingBooking", () => ({
  PaymentCountdown: () => <span data-testid="countdown" />,
  usePendingBooking: () => ({ pending: null, reload: vi.fn(), clear: vi.fn() }),
}));

vi.mock("@/features/tourist/components/LoginRequiredModal", () => ({
  default: () => null,
}));

vi.mock("@/features/tourist/components/DepartureSchedule", () => ({
  default: () => <div data-testid="departure-schedule" />,
}));

vi.mock("@/features/tourreviews", () => ({
  TourReviewsSection: () => <div data-testid="reviews" />,
}));

// ── Mock session + hook mua tour (điều khiển qua biến trong test) ──────────
const session = { ready: true, isTourist: true, isStaff: false, isLoggedIn: true, role: "tourist", user: { id: 7, email: "invitee@example.com" } };
vi.mock("@/features/tourist/hooks/useTouristSession", () => ({
  useTouristSession: () => globalThis.__session,
}));

const purchased = { booking: null, loading: false, preview: false };
vi.mock("@/features/tourist/hooks/usePurchasedBooking", () => ({
  usePurchasedBooking: () => globalThis.__purchased,
}));

const TOUR = {
  tourId: 1,
  title: "Tour Hạ Long",
  providerName: "Nhà tour",
  coverImageUrl: "https://example.com/cover.jpg",
  prices: [{ guestType: "ADULT", label: "Người lớn", ageRange: "Từ 12 tuổi", price: 500000, countsTowardSlot: true }],
  dates: [
    { date: "2099-12-03", available: true, remaining: 5 },
    { date: "2099-12-05", available: true, remaining: 3 },
  ],
};

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    tourDetail: vi.fn(),
    availability: vi.fn(),
    communityPosts: vi.fn(),
    startConversation: vi.fn(),
  },
  getTourPreview: vi.fn(() => null),
}));

const { touristService } = await import("@/features/tourist/services/touristService");
const TourDetailScreen = (await import("@/features/tourist/components/TourDetailScreen")).default;

beforeEach(() => {
  globalThis.__session = session;
  globalThis.__purchased = { booking: null, loading: false, preview: false };
  window.__searchParams = "";
  touristService.tourDetail.mockResolvedValue(TOUR);
  touristService.availability.mockResolvedValue(TOUR.dates);
  touristService.communityPosts.mockResolvedValue({ content: [] });
});

/** Nhãn nút "Đặt tour" (tiếng Việt). */
const BOOK_NOW = "Đặt tour";

describe("TourDetailScreen — chế độ xem trước cho người được mời", () => {
  it("hiện nút Đặt tour khi người dùng KHÔNG phải người được mời (bình thường)", async () => {
    render(<TourDetailScreen tourId={1} />);
    await waitFor(() => expect(screen.getByRole("button", { name: BOOK_NOW })).toBeTruthy());
  });

  it("KHÔNG hiện nút Đặt tour khi người dùng là người được mời (chỉ xem trước)", async () => {
    globalThis.__purchased = {
      booking: { id: 99, tourId: 1, bookingCode: "ABC123", status: "CONFIRMED", experienceDate: "2099-12-03", passengers: [] },
      loading: false,
      preview: true,
    };
    render(<TourDetailScreen tourId={1} />);
    await waitFor(() => expect(screen.getByTestId("tourist-shell")).toBeTruthy());
    expect(screen.queryByRole("button", { name: BOOK_NOW })).toBeNull();
    // Có nút khoá (chỉ xem) thay thế.
    expect(screen.getByRole("button", { name: /Chỉ xem/i })).toBeTruthy();
  });

  it("khoá nút Đặt tour khi đã mua tour (đơn của chính mình) — không phải preview", async () => {
    globalThis.__purchased = {
      booking: { id: 99, tourId: 1, bookingCode: "ABC123", status: "CONFIRMED", experienceDate: "2099-12-03", passengers: [] },
      loading: false,
      preview: false,
    };
    render(<TourDetailScreen tourId={1} />);
    await waitFor(() => expect(screen.getByTestId("tourist-shell")).toBeTruthy());
    // Đã mua ⇒ KHÔNG có nút "Đặt tour", mà là nút khoá "Đã thanh toán".
    expect(screen.queryByRole("button", { name: BOOK_NOW })).toBeNull();
    expect(screen.getByRole("button", { name: /Đã thanh toán/i })).toBeTruthy();
    // KHÔNG phải chế độ chỉ xem của người được mời.
    expect(screen.queryByRole("button", { name: /Chỉ xem/i })).toBeNull();
  });

  it("hiện thông báo nổi khi bấm + vượt quá giới hạn suất còn nhận, giữ nguyên số chỗ và tự ẩn sau 5 giây", async () => {
    const { fireEvent, act } = await import("@testing-library/react");
    render(<TourDetailScreen tourId={1} />);

    const plusBtn = await screen.findByRole("button", { name: /Thêm Người lớn/i });
    vi.useFakeTimers();
    try {
      // TOUR.dates[0].remaining = 5; mặc định ADULT = 1 → bấm + 4 lần để lên 5, bấm lần thứ 5 phải báo giới hạn
      for (let k = 0; k < 5; k++) {
        fireEvent.click(plusBtn);
      }

      const alert = screen.getByRole("alert");
      expect(alert.textContent).toMatch(/số chỗ còn nhận chỉ còn:\s*5 chỗ/i);
      // Số khách vẫn giữ nguyên 5, không tăng lên 6
      expect(screen.getByText("5")).toBeInTheDocument();

      // Trước 5 giây vẫn còn hiển thị
      act(() => {
        vi.advanceTimersByTime(4900);
      });
      expect(screen.getByRole("alert")).toBeInTheDocument();

      // Đủ 5 giây tự động ẩn đi
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
