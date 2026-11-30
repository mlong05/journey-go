/**
 * Test cho `usePurchasedBooking` — quyết định chế độ XEM TRƯỚC (preview).
 *
 * ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận lời mời) mở trang tour ⇒ PHẢI ở
 * chế độ chỉ xem (KHÔNG có nút "Đặt tour") — kể cả khi KHÔNG có query
 * `?bookingId=` (điều hướng client-side không luôn mang theo query param).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const session = {
  ready: true,
  isTourist: true,
  isStaff: false,
  isLoggedIn: true,
  role: "tourist",
  user: { id: 7, email: "invitee@example.com" },
};
vi.mock("@/features/tourist/hooks/useTouristSession", () => ({
  useTouristSession: () => globalThis.__session,
}));

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    myBookings: vi.fn(),
    booking: vi.fn(),
    myInvitations: vi.fn(),
  },
}));

const { touristService } = await import("@/features/tourist/services/touristService");
const { usePurchasedBooking } = await import("@/features/tourist/hooks/usePurchasedBooking");

/** Đơn của CHỦ đơn (người khác) — người được mời xem trước. */
const SPECIFIED = {
  id: 99,
  tourId: 1,
  touristId: 42, // ≠ myId (7) ⇒ người được mời
  bookingCode: "ABC123",
  status: "CONFIRMED",
  experienceDate: "2099-12-03",
  passengers: [
    { id: 1, email: "owner@example.com", status: "ACTIVE", invitationStatus: null },
    { id: 2, email: "invitee@example.com", status: "ACTIVE", invitationStatus: "PENDING" },
  ],
};

/** Lời mời đang chờ xác nhận của tôi cho tour 1. */
const PENDING_INVITATION = {
  id: 5,
  bookingId: 99,
  tourId: 1,
  status: "PENDING",
  usable: true,
};

beforeEach(() => {
  globalThis.__session = session;
  touristService.myBookings.mockResolvedValue([]);
  touristService.booking.mockResolvedValue(SPECIFIED);
  touristService.myInvitations.mockResolvedValue([]);
});

describe("usePurchasedBooking — chế độ xem trước", () => {
  it("người được mời (chưa xác nhận) + ?bookingId ⇒ preview = true", async () => {
    touristService.myInvitations.mockResolvedValue([PENDING_INVITATION]);
    const { result } = renderHook(() => usePurchasedBooking(1, "99"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(true);
  });

  it("người được mời (chưa xác nhận) KHÔNG có ?bookingId ⇒ vẫn preview = true", async () => {
    // ⚠️ Đây là ca lỗi thật: điều hướng client-side không mang query param
    // ⇒ trước đây trang tour hiện nút "Đặt tour" (bấm được) ⇒ SAI.
    touristService.myInvitations.mockResolvedValue([PENDING_INVITATION]);
    const { result } = renderHook(() => usePurchasedBooking(1, ""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(true);
    // Không có nút "Đặt tour" ⇒ phải nạp được đơn của lời mời.
    expect(result.current.booking?.id).toBe(99);
  });

  it("chủ đơn xem đơn của chính mình + ?bookingId ⇒ preview = false", async () => {
    globalThis.__session = {
      ...session,
      user: { id: 42, email: "owner@example.com" },
    };
    const { result } = renderHook(() => usePurchasedBooking(1, "99"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(false);
  });

  it("người được mời ĐÃ xác nhận ⇒ preview = false", async () => {
    touristService.myInvitations.mockResolvedValue([]);
    touristService.booking.mockResolvedValue({
      ...SPECIFIED,
      passengers: [
        { id: 1, email: "owner@example.com", status: "ACTIVE", invitationStatus: null },
        { id: 2, email: "invitee@example.com", status: "ACTIVE", invitationStatus: "ACCEPTED" },
      ],
    });
    const { result } = renderHook(() => usePurchasedBooking(1, "99"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(false);
  });

  it("lời mời CHƯA xác nhận nhưng backend ẩn PII (email = null) ⇒ vẫn preview = true", async () => {
    // Backend: người xem trước chỉ thấy PII của chính mình (khớp email được mời).
    // Nếu hành khách được mời KHÔNG có linkedUserId ⇒ email có thể bị ẩn.
    touristService.myInvitations.mockResolvedValue([PENDING_INVITATION]);
    touristService.booking.mockResolvedValue({
      ...SPECIFIED,
      passengers: [
        { id: 1, email: null, status: "ACTIVE", invitationStatus: null },
        { id: 2, email: null, status: "ACTIVE", invitationStatus: "PENDING" },
      ],
    });
    const { result } = renderHook(() => usePurchasedBooking(1, "99"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(true);
  });

  it("không có lời mời nào ⇒ preview = false (khách bình thường vẫn đặt tour được)", async () => {
    const { result } = renderHook(() => usePurchasedBooking(1, ""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.preview).toBe(false);
  });
});
