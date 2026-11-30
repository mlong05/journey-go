-- =====================================================================================
--  V81 - Nhóm lý do của yêu cầu hoàn do ĐỔI HÀNH KHÁCH do HỆ THỐNG xác định
--
--  MỤC ĐÍCH:
--    (BUG-REF-01) Yêu cầu hoàn sinh ra từ ĐỔI HÀNH KHÁCH không cần Admin chọn
--    "Nhóm lý do" / "Lý do cụ thể" — hệ thống đã xác định sẵn:
--      • Nhóm lý do ⇒ luôn PROVIDER_FAULT (hoàn 100% phần chênh lệch giá).
--      • Lý do cụ thể ⇒ không có (đổi hành khách không có mã lý do chi tiết).
--
--    Trước đây `declared_reason` để trống "PERSONAL" ⇒ Admin thấy "Lỗi khách
--    hàng" — SAI ngữ nghĩa (khách không sai: họ vẫn đi tour, chỉ được giảm giá),
--    và buộc Admin phải chọn lại nhóm khi duyệt ⇒ dễ chọn nhầm.
--
--  Ghi chú:
--    • Idempotent — chỉ cập nhật dòng đang để PERSONAL.
--    • Không đụng `declared_reason_code` của yêu cầu khách tự hủy.
-- =====================================================================================

UPDATE refund_requests
SET declared_reason = 'PROVIDER_FAULT',
    updated_at = NOW()
WHERE refund_source = 'PASSENGER_CHANGE'
  AND declared_reason = 'PERSONAL';

-- Dọn mã lý do chi tiết khai báo sẵn của đổi hành khách (nếu có) — mã này thuộc
-- nhóm cũ nên không dùng được với nhóm PROVIDER_FAULT.
UPDATE refund_requests
SET declared_reason_code = NULL,
    updated_at = NOW()
WHERE refund_source = 'PASSENGER_CHANGE'
  AND declared_reason_code IS NOT NULL;
