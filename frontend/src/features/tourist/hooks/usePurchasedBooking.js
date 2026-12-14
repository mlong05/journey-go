"use client";

import { useEffect, useState } from "react";
import { touristService } from "../services/touristService";
import { useTouristSession } from "./useTouristSession";
import { todayIso } from "../utils";

/**
 * Trạng thái booking ĐÃ THANH TOÁN — dùng cho logic "tour đã mua rồi không đặt lại được".
 *
 * ⚠️ CHỈ {@code CONFIRMED} chặn đặt lại — booking {@code COMPLETED} (tour đã đi
 * xong) KHÔNG chặn ⇒ du khách muốn thì đặt tiếp tour đó cho lần sau
 * (xem `BookingService.validateTourNotAlreadyPurchased` ở backend).
 *
 * ⚠️ Booking {@code PENDING_PAYMENT} (chưa thanh toán), {@code EXPIRED} hay
 * {@code CANCELLED} cũng không chặn đặt lại.
 */
export const PURCHASED_BOOKING_STATUSES = new Set(["CONFIRMED"]);

/**
 * Đơn có còn CHẶN đặt lại tour không?
 *
 * ⚠️ Cần khớp với backend (`BookingService.validateTourNotAlreadyPurchased`):
 * backend chặn khi còn booking `CONFIRMED`. Nhưng backend KHÔNG biết "ngày đi
 * đã qua" — còn frontend thì biết. Nếu frontend chặn theo status thô thì:
 *   • đơn `CONFIRMED` có NGÀY ĐI ĐÃ QUA (backend chưa kịp đánh dấu `COMPLETED`)
 *     ⇒ frontend khoá ⇒ người dùng không đặt lại được,
 *   • trong khi backend vẫn cho đặt ⇒ lệch logic, lỗi "không cho mua lại".
 *
 * ⇒ Đơn `CONFIRMED` mà ngày đi đã qua được coi như ĐÃ HOÀN THÀNH ⇒ không chặn.
 *
 * @param {object} booking  đơn cần kiểm tra
 * @param {string} today     ngày hôm nay (yyyy-MM-dd, giờ Việt Nam)
 * @returns {boolean} true nếu đơn này CÒN CHẶN đặt lại
 */
export function blocksRebook(booking, today = todayIso()) {
  if (!booking) return false;
  if (!PURCHASED_BOOKING_STATUSES.has(booking.status)) return false;
  // Ngày đi đã qua ⇒ tour đã đi xong ⇒ không còn chặn.
  const date = String(booking.experienceDate || "").slice(0, 10);
  if (date && date < today) return false;
  return true;
}

/**
 * Lời mời của tôi (hành khách được mời) đã được XÁC NHẬN chưa?
 *
 * <p>⚠️ BUG-BIZ-06: sau khi xác nhận, hành khách đã tham gia tour ⇒ xem vé /
 * bắt đầu trải nghiệm như bình thường, KHÔNG còn ở chế độ "xem trước".
 *
 * @param {object} booking  đơn đang xem
 * @param {string} myEmail  email người đang đăng nhập (đã lowercase)
 * @returns {boolean} true nếu lời mời của tôi đã được xác nhận
 */
function invitationAccepted(booking, myEmail) {
  if (!booking) return false;
  const mine = (booking.passengers || []).filter(
    (p) => myEmail && String(p.email || "").trim().toLowerCase() === myEmail,
  );
  if (!mine.length) return false;
  return mine.some((p) => p.invitationStatus === "ACCEPTED");
}

/**
 * Lời mời đang chờ xác nhận của tôi cho CHÍNH tour này (nếu có).
 *
 * <p>⚠️ BUG-BIZ-06: KHÔNG được phụ thuộc vào query `?bookingId=` để biết mình là
 * người được mời. Lý do:
 * <ul>
 *   <li>điều hướng client-side (`<Link>` / `router.push`) có thể KHÔNG kịp đọc
 *       query param của trang đích ⇒ trang tour hiện nút "Đặt tour" ⇒ bấm được
 *       ⇒ SAI;</li>
 *   <li>chỉ khi F5 (tải lại toàn trang) mới chắc chắn query param còn đó.</li>
 * </ul>
 * ⇒ Nguồn quyết định đáng tin cậy là API `/bookings/my-invitations` (lời mời đang
 * chờ xác nhận của TÔI) — luôn có `tourId` + `bookingId` + `status`.
 *
 * @param {Array<{tourId:number, bookingId:number, status:string, usable:boolean}>} invitations
 * @param {number|string} tourId
 * @returns {number|null} bookingId của lời mời đang chờ (null = không có)
 */
function pendingInvitationBookingId(invitations, tourId) {
  if (!Array.isArray(invitations) || tourId == null) return null;
  const hit = invitations.find(
    (inv) =>
      inv &&
      inv.tourId != null &&
      Number(inv.tourId) === Number(tourId) &&
      inv.status === "PENDING" &&
      inv.usable !== false,
  );
  return hit && hit.bookingId != null ? hit.bookingId : null;
}

/**
 * Tìm booking ĐÃ MUA của du khách cho một tour.
 *
 * <p>Dùng để:
 * <ul>
 *   <li>khóa khung đặt tour (ngày khởi hành + số khách) khi xem lại tour đã mua;</li>
 *   <li>chặn đặt lại một tour đã mua ("tour nào đã mua rồi thì không thể đặt tour được nữa").</li>
 * </ul>
 *
 * ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận lời mời) mở trang tour bằng
 * `?bookingId=<id>` cũng phải bị khoá khung đặt tour (chỉ XEM, không đặt được).
 * ⇒ Ta nạp thêm danh sách lời mời đang chờ của tôi (`/bookings/my-invitations`)
 * để biết tour nào mình đang được mời — không phụ thuộc query param.
 *
 * @param {number|string} tourId ID tour cần kiểm tra
 * @param {number|string} [bookingId] ID đơn cụ thể (VD: đến từ "Chuyến đi của tôi") —
 *        nếu có, ưu tiên đơn này để hiển thị đúng ngày/số khách đã chọn.
 * @returns {{ booking: object|null, loading: boolean, preview: boolean }}
 *   `preview` = true ⇒ người xem là người được mời CHƯA xác nhận ⇒ chỉ được XEM.
 */
export function usePurchasedBooking(tourId, bookingId) {
  const { ready, isTourist, user } = useTouristSession();
  const [state, setState] = useState({ booking: null, preview: false, loadedKey: null });
  // Khoá theo cặp (tourId, bookingId) để khi đổi tour thì `loaded` được tính lại.
  const key = `${tourId ?? ""}|${bookingId ?? ""}`;
  const loading = Boolean(ready && isTourist && tourId) && state.loadedKey !== key;
  const myId = user?.id ?? null;
  const myEmail = (user?.email || "").trim().toLowerCase();

  useEffect(() => {
    if (!ready || !isTourist || !tourId) return undefined;
    let alive = true;

    (async () => {
      // ⚠️ BUG-BIZ-06: lấy lời mời đang chờ xác nhận của TÔI — nguồn quyết định
      // ĐÁNG TIN CẬY cho chế độ "xem trước" (không phụ thuộc query `?bookingId=`).
      const invitations = await touristService.myInvitations().catch(() => []);
      if (!alive) return;

      // Lời mời đang chờ xác nhận của tôi cho tour này (nếu có).
      const invBookingId = pendingInvitationBookingId(invitations, tourId);
      // Đơn cần hiển thị: ưu tiên đơn chỉ định (`?bookingId=`); không có thì dùng
      // đơn của lời mời (để biết đúng ngày / số khách đã chọn của nhóm).
      const targetBookingId = bookingId || invBookingId;

      const [list, target] = await Promise.all([
        touristService.myBookings({ size: 100 }).catch(() => []),
        targetBookingId
          ? touristService.booking(targetBookingId)
              .then((b) => (b && Number(b.tourId) === Number(tourId) ? b : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!alive) return;

      // ⚠️ Chỉ đơn CÒN CHẶN đặt lại mới khoá khung đặt tour. Đơn `CONFIRMED`
      // có ngày đi đã qua (hoặc `COMPLETED`) không chặn ⇒ người dùng đặt lại được.
      const paid = (list || []).filter(
        (b) => Number(b.tourId) === Number(tourId) && blocksRebook(b),
      );
      // Đơn có phải của CHÍNH MÌNH không?
      //  • Có `touristId` ⇒ so với id người đang đăng nhập.
      //  • Không có `touristId` ⇒ coi như của mình (dự phòng).
      const targetIsMine = target
        ? target.touristId == null || myId == null
          ? true
          : String(target.touristId) === String(myId)
        : false;
      // ⚠️ BUG-BIZ-06: có lời mời đang chờ xác nhận cho tour này ⇒ tôi là người
      // được mời ⇒ CHỈ XEM (không đặt tour được). Nếu lời mời ĐÃ được xác nhận
      // ⇒ đã tham gia tour ⇒ không còn ở chế độ xem trước.
      const preview = Boolean(invBookingId)
        && !targetIsMine
        && !invitationAccepted(target, myEmail);
      if (!paid.length) {
        // Chỉ khoá khung đặt tour khi đơn đích thực sự còn chặn đặt lại (CONFIRMED còn hạn)
        // hoặc người dùng đang ở chế độ xem trước lời mời. Đơn CANCELLED/EXPIRED/COMPLETED KHÔNG khoá.
        const blockingTarget = target && (blocksRebook(target) || preview) ? target : null;
        setState({ booking: blockingTarget, preview, loadedKey: key });
        return;
      }
      // Ưu tiên đơn của tôi / đơn chỉ định, nếu không thì đơn đầu tiên.
      const picked = targetBookingId
        ? paid.find((b) => String(b.id) === String(targetBookingId)) || paid[0]
        : paid[0];
      setState({ booking: picked || null, preview, loadedKey: key });
    })().catch(() => {
      if (alive) setState({ booking: null, preview: false, loadedKey: key });
    });
    return () => { alive = false; };
  }, [ready, isTourist, tourId, bookingId, key, myId, myEmail]);

  return { booking: state.booking, loading, preview: state.preview };
}

export default usePurchasedBooking;
