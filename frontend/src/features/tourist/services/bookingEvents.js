/**
 * Tín hiệu "đơn đặt tour của tôi đã thay đổi" (dùng chung giữa các màn).
 *
 * ── Vì sao cần? ──
 * ⚠️ BUG-BIZ-06: sau khi bấm "Xác nhận lời mời", màn "Chuyến đi của tôi" (`/trips`) vẫn
 * hiện danh sách CŨ ⇒ phải F5 mới thấy tour mới, và bấm vào tour thì báo
 * "Bạn không có quyền truy cập Booking này".
 *
 * ⇒ Sau khi xác nhận lời mời (hoặc bất kỳ thao tác nào làm đơn thay đổi), ta PHÁT tín
 * hiệu này ⇒ các màn đang mở tự tải lại danh sách ⇒ không cần reload trang.
 *
 * Dùng `window` event (CustomEvent) ⇒ không cần React Context (màn có thể nằm ở cây
 * component khác nhau, kể cả sau khi điều hướng).
 */

/** Tên sự kiện khi danh sách đơn của tôi cần tải lại. */
export const BOOKINGS_CHANGED_EVENT = "journeygo:bookings-changed";

/**
 * Phát tín hiệu "đơn của tôi đã thay đổi" ⇒ các màn đang mở tự tải lại.
 *
 * @param {object} [detail] thông tin thêm (vd. `{ bookingId }`).
 */
export function emitBookingsChanged(detail = {}) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(BOOKINGS_CHANGED_EVENT, { detail }));
  } catch {
    // Trình duyệt cũ không có CustomEvent ⇒ bỏ qua (không nên làm hỏng luồng).
  }
}

/**
 * Đăng ký lắng nghe tín hiệu "đơn của tôi đã thay đổi".
 *
 * @param {Function} handler hàm được gọi khi có tín hiệu.
 * @returns {Function} hàm huỷ đăng ký (dùng trong `useEffect`).
 */
export function onBookingsChanged(handler) {
  if (typeof window === "undefined") return () => {};
  const listener = (e) => handler(e?.detail || {});
  window.addEventListener(BOOKINGS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(BOOKINGS_CHANGED_EVENT, listener);
}
