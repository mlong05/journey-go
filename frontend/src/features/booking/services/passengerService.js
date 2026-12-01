/**
 * Service cho các API liên quan tới HÀNH KHÁCH & LỜI MỜI trong booking.
 *
 * ── Contract ──
 *  • GET  /bookings/{id}/passengers                              → BookingPassenger[]
 *  • POST /bookings/{id}/passengers/{pid}/invitations[?email=]  → InvitationResponse
 *  • GET  /bookings/invitations/{token}                          → InvitationResponse
 *  • POST /bookings/invitations/{token}/accept                   → InvitationResponse
 *  • POST /bookings/{id}/passengers/{pid}/change-requests        → PassengerChangeResponse
 *  • GET  /bookings/{id}/change-requests                         → PassengerChangeResponse[]
 *  • POST /bookings/{id}/change-requests/{cid}/approve?acceptPriceDifference=
 *  • POST /bookings/{id}/change-requests/{cid}/reject?reason=
 *  • GET  /bookings/{id}/messages                                → BookingMessage[]
 *  • POST /bookings/{id}/messages                                → BookingMessage
 *
 * ── Quy tắc nghiệp vụ (theo tài liệu "Đặt - Thanh toán tour") ──
 *  • Chỉ người đặt tour được gửi lời mời / gửi yêu cầu thay đổi hành khách.
 *  • Lời mời hết hạn sau 24 giờ, chỉ dùng được một lần, bị thu hồi khi hủy booking.
 *  • Đối tác sở hữu tour mới được duyệt / từ chối yêu cầu thay đổi.
 *  • Nếu đổi loại khách làm chênh lệch giá, đối tác phải xác nhận đã xử lý chênh lệch.
 */
import { apiClient } from "@/services/apiClient";

const ENDPOINT = "/bookings";

// ── Hành khách ─────────────────────────────────────────────────────────────

/** Danh sách hành khách trong một booking. */
export async function getBookingPassengers(bookingId) {
  const res = await apiClient.get(`${ENDPOINT}/${bookingId}/passengers`);
  return res?.data ?? res;
}

// ── Lời mời ────────────────────────────────────────────────────────────────

/** Người đặt gửi lời mời cho một hành khách. */
export async function sendPassengerInvitation(bookingId, passengerId, email) {
  const query = email ? `?email=${encodeURIComponent(email)}` : "";
  const res = await apiClient.post(
    `${ENDPOINT}/${bookingId}/passengers/${passengerId}/invitations${query}`,
  );
  return res?.data ?? res;
}

/** Xem thông tin lời mời (trước khi xác nhận). */
export async function getInvitation(token) {
  const res = await apiClient.get(`${ENDPOINT}/invitations/${encodeURIComponent(token)}`);
  return res?.data ?? res;
}

/** Xác nhận lời mời — email đang đăng nhập phải trùng email được mời. */
export async function acceptInvitation(token) {
  const res = await apiClient.post(
    `${ENDPOINT}/invitations/${encodeURIComponent(token)}/accept`,
  );
  return res?.data ?? res;
}

// ── Thay đổi hành khách ────────────────────────────────────────────────────

/**
 * Người đặt gửi yêu cầu đổi MỘT hành khách (wrapper của lô 1 người).
 * @deprecated Dùng {@link requestBatchPassengerChange} — cho phép đổi 1..N hành khách.
 */
export async function requestPassengerChange(bookingId, passengerId, payload) {
  const res = await apiClient.post(
    `${ENDPOINT}/${bookingId}/passengers/${passengerId}/change-requests`,
    payload,
  );
  return res?.data ?? res;
}

/**
 * Người đặt gửi yêu cầu đổi NHIỀU hành khách trong MỘT lô.
 *
 * @param {number} bookingId
 * @param {{items: Array, reason?: string, bankAccountNumber?: string,
 *          bankAccountName?: string, bankName?: string}} payload
 *
 * ⚠️ Server luôn tính lại loại khách từ `birthDate` (không tin giá trị client gửi).
 * ⚠️ Yêu cầu làm TĂNG giá bị server từ chối ngay; yêu cầu làm GIẢM giá bắt buộc
 *    có `bankAccountNumber` + `bankAccountName`.
 */
export async function requestBatchPassengerChange(bookingId, payload) {
  const res = await apiClient.post(`${ENDPOINT}/${bookingId}/change-requests`, payload);
  return res?.data ?? res;
}

/** Người đặt tự hủy yêu cầu thay đổi (chỉ khi còn PENDING). */
export async function cancelPassengerChange(bookingId, changeId) {
  const res = await apiClient.delete(`${ENDPOINT}/${bookingId}/change-requests/${changeId}`);
  return res?.data ?? res;
}

/** Lịch sử yêu cầu thay đổi hành khách. */
export async function getPassengerChanges(bookingId) {
  const res = await apiClient.get(`${ENDPOINT}/${bookingId}/change-requests`);
  return res?.data ?? res;
}

/** Đối tác duyệt yêu cầu thay đổi. */
export async function approvePassengerChange(bookingId, changeId, acceptPriceDifference = false) {
  const query = `?acceptPriceDifference=${acceptPriceDifference}`;
  const res = await apiClient.post(
    `${ENDPOINT}/${bookingId}/change-requests/${changeId}/approve${query}`,
  );
  return res?.data ?? res;
}

/** Đối tác từ chối yêu cầu thay đổi. */
export async function rejectPassengerChange(bookingId, changeId, reason) {
  const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  const res = await apiClient.post(
    `${ENDPOINT}/${bookingId}/change-requests/${changeId}/reject${query}`,
  );
  return res?.data ?? res;
}

// ── Chat hỗ trợ ────────────────────────────────────────────────────────────

/** Danh sách tin nhắn hỗ trợ của booking. */
export async function getBookingMessages(bookingId) {
  const res = await apiClient.get(`${ENDPOINT}/${bookingId}/messages`);
  return res?.data ?? res;
}

/**
 * Trang tin nhắn MỚI NHẤT của booking — dùng cho phân trang "cuộn lên để load thêm".
 *
 * @param {number} bookingId
 * @param {number} limit        số tin mỗi trang (mặc định 10)
 * @param {number|null} cursor  id tin cũ nhất đã tải — lấy tin có id nhỏ hơn
 */
export async function getBookingMessagesPage(bookingId, limit = 10, cursor = null) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor != null) query.set("beforeId", String(cursor));
  const res = await apiClient.get(`${ENDPOINT}/${bookingId}/messages/page?${query.toString()}`);
  const payload = res?.data ?? res;
  return {
    items: Array.isArray(payload?.items) ? payload.items : (payload?.items?.content ?? []),
    hasMore: Boolean(payload?.hasMore),
    nextCursor: payload?.nextCursor ?? null,
    totalCount: Number(payload?.totalCount ?? 0),
  };
}

/** Gửi tin nhắn hỗ trợ. */
export async function sendBookingMessage(bookingId, body) {
  const res = await apiClient.post(`${ENDPOINT}/${bookingId}/messages`, { body });
  return res?.data ?? res;
}

// ── Góc nhìn đối tác ───────────────────────────────────────────────────────

/** Booking của các tour đối tác tạo (CONTENT_PROVIDER). */
export async function getProviderBookings({ tourId, date, statuses, page = 0, size = 20 } = {}) {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (tourId) query.set("tourId", String(tourId));
  if (date) query.set("date", date);
  (statuses || []).forEach((s) => query.append("status", s));
  const res = await apiClient.get(`/provider/bookings?${query.toString()}`);
  return res?.data ?? res;
}

/**
 * Lịch khởi hành (tour × ngày) của đối tác kèm số khách đã đăng ký và tiến độ điểm danh.
 * scope: "ONGOING" | "UPCOMING" | "ENDED" | "ALL"; includeEmpty = hiện cả ngày chưa có đơn.
 */
export async function getProviderDepartures({
  tourId,
  scope = "ONGOING",
  includeEmpty = false,
  page = 0,
  size = 20,
} = {}) {
  const query = new URLSearchParams({
    page: String(page),
    size: String(size),
    scope,
    includeEmpty: String(includeEmpty),
  });
  if (tourId) query.set("tourId", String(tourId));
  const res = await apiClient.get(`/provider/bookings/departures?${query.toString()}`);
  return res?.data ?? res;
}

/**
 * Đối tác điểm danh một hành khách (PRESENT | ABSENT | UNMARKED).
 * Chỉ hoạt động khi chuyến đi đang tiến hành (date <= today <= endDate).
 */
export async function updatePassengerAttendance(bookingId, passengerId, attendanceStatus) {
  const res = await apiClient.patch(
    `/provider/bookings/${bookingId}/passengers/${passengerId}/attendance`,
    { attendanceStatus },
  );
  return res?.data ?? res;
}

/**
 * Đối tác điểm danh hàng loạt tất cả hành khách hợp lệ của một lịch khởi hành.
 */
export async function bulkUpdateDepartureAttendance({ tourId, date, attendanceStatus }) {
  const res = await apiClient.patch(`/provider/bookings/departures/attendance/bulk`, {
    tourId,
    date,
    attendanceStatus,
  });
  return res?.data ?? res;
}

/** Chi tiết booking (kèm hành khách) từ góc nhìn đối tác. */
export async function getProviderBooking(bookingId) {
  const res = await apiClient.get(`/provider/bookings/${bookingId}`);
  return res?.data ?? res;
}

/**
 * Yêu cầu đổi hành khách của các tour đối tác tạo — dùng cho màn "Xét duyệt".
 *
 * @param {{status?: string, tourId?: number|string, page?: number, size?: number}} params
 *        status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" (bỏ trống = tất cả)
 * @returns {{content: Array, totalElements: number, totalPages: number, page: number}}
 */
export async function getProviderPassengerChanges({
  status,
  tourId,
  page = 0,
  size = 20,
} = {}) {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (status) query.set("status", status);
  if (tourId) query.set("tourId", String(tourId));
  const res = await apiClient.get(`/provider/bookings/change-requests?${query.toString()}`);
  return res?.data ?? res;
}
