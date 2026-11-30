"use client";

/**
 * PassengerChangeRefundPolicy — bảng CHÍNH SÁCH HOÀN TIỀN áp dụng cho yêu cầu
 * ĐỔI HÀNH KHÁCH.
 *
 * ⚠️ Vì sao cần hiển thị?
 * Khi khách đổi hành khách sang loại rẻ hơn (VD: người lớn → trẻ em) thì phần
 * chênh lệch được HOÀN qua đúng luồng hoàn tiền hiện tại:
 *   • Gốc tiền = KHOẢN CHÊNH LỆCH (không phải tổng tiền khách đã trả).
 *   • Hoàn 100% phần chênh lệch — KHÔNG áp bậc thời gian 80%/50%/0% (bậc đó dành
 *     cho khách HỦY tour; khách đổi hành khách VẪN ĐI TOUR, chỉ được giảm giá).
 *   • Nhà tour duyệt số tiền hoàn thực tế (không tự động trả ngay).
 *
 * ⇒ Hiện bảng chính sách + chính sách riêng của tour (nếu đối tác có khai báo) để cả
 * khách lẫn đối tác đều thấy ĐÚNG quy tắc áp dụng trước khi bấm Duyệt.
 *
 * ⚠️ Tỷ lệ ở đây phải KHỚP với backend `RefundService.calculatePassengerChangeRefundAmount`
 * (Java) — luôn = 100%.
 */

import { Info, ShieldCheck } from "lucide-react";

/**
 * Bảng chính sách hoàn tiền cho đổi hành khách.
 *
 * @param {{ highlightTier?: string }} props
 *        highlightTier: giữ lại để tương thích với nơi gọi cũ — đổi hành khách luôn
 *        hoàn 100% nên không còn bậc để đánh dấu.
 */
export function PassengerChangeRefundPolicy({ highlightTier = null, className = "" }) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white p-3 ${className}`}
      aria-label="Chính sách hoàn tiền khi đổi hành khách"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
        <ShieldCheck size={13} className="text-teal-700" /> Chính sách hoàn tiền khi đổi hành khách
      </p>
      <ul className="mt-1.5 space-y-1">
        <li className="flex items-center justify-between gap-2 rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-bold text-teal-800">
          <span>Hoàn 100% phần chênh lệch giá</span>
          <span className="shrink-0 tabular-nums">100%</span>
        </li>
      </ul>
      <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-slate-500">
        <Info size={12} className="mt-0.5 shrink-0" />
        <span>
          Bạn vẫn đi tour như bình thường, chỉ được giảm giá ⇒ phần chênh lệch được
          hoàn đúng 100%, không áp mức giảm theo thời điểm gửi yêu cầu. Số tiền thực
          nhận do nhà tour duyệt và chuyển về tài khoản ngân hàng đã khai báo.
        </span>
      </p>
    </div>
  );
}

export default PassengerChangeRefundPolicy;
