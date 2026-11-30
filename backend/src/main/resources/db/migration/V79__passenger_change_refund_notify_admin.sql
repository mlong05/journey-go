-- =====================================================================================
--  V79 - Bàn giao yêu cầu hoàn tiền của đổi hành khách cho Admin (WORKFLOW-01)
--
--  MỤC ĐÍCH:
--    V78 đã tạo bổ sung yêu cầu hoàn (PENDING_REVIEW) cho các yêu cầu đổi hành khách
--    đã duyệt làm giảm giá — nhưng bằng SQL thuần nên KHÔNG tạo THÔNG BÁO cho Admin
--    ⇒ Admin không biết có việc mới ⇒ "bên admin không thấy yêu cầu hoàn tiền".
--
--    Đồng thời thông báo cho KHÁCH cũng chưa nhắc phần hoàn (chỉ nói "đã duyệt đổi
--    người"), trong khi nghiệp vụ yêu cầu:
--      • Provider duyệt ⇒ "ĐÃ DUYỆT YÊU CẦU ĐỔI NGƯỜI" + "đã tạo yêu cầu hoàn, CHỜ
--        ADMIN xét duyệt" — CHƯA phải "đã hoàn tiền".
--      • Admin duyệt    ⇒ mới là "đã hoàn tiền" (thông báo riêng từ RefundService).
--
--  V79 làm 2 việc (idempotent):
--    1. Tạo thông báo REFUND_REQUESTED cho các tài khoản ADMIN cho mỗi yêu cầu hoàn
--       PENDING_REVIEW sinh từ đổi hành khách (refund_source = 'PASSENGER_CHANGE')
--       chưa có thông báo — trỏ tới /admin/refunds (nơi Admin duyệt hoàn).
--    2. Bổ sung phần "đã tạo yêu cầu hoàn, chờ quản trị viên duyệt" vào thông báo
--       PASSENGER_CHANGE_APPROVED đã gửi cho khách (nếu nội dung thiếu).
--
--  Idempotent: cả 2 đều dùng NOT EXISTS / điều kiện kiểm tra nội dung ⇒ chạy lại
--  nhiều lần không tạo trùng.
-- =====================================================================================

-- ── 1. Thông báo cho Admin về yêu cầu hoàn do đổi hành khách ───────────────────
INSERT INTO notifications (recipient_id, type, title, body, link, ref_type, ref_id, created_at)
SELECT
    u.id,
    'REFUND_REQUESTED',
    'Yêu cầu hoàn tiền do đổi hành khách',
    'Đơn ' || b.booking_code || ' đổi hành khách làm giảm giá '
        || TO_CHAR(r.proposed_amount, 'FM999G999G999D00') || ' đ — cần quản trị viên duyệt hoàn tiền.',
    '/admin/refunds',
    'REFUND',
    r.id,
    NOW()
FROM refund_requests r
JOIN payments p ON p.id = r.payment_id
JOIN bookings b ON b.id = p.booking_id
JOIN roles ro ON ro.name = 'ADMIN'
JOIN users u ON u.role_id = ro.id AND u.active = TRUE
WHERE r.status = 'PENDING_REVIEW'
  AND r.refund_source = 'PASSENGER_CHANGE'
  AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.recipient_id = u.id
          AND n.type = 'REFUND_REQUESTED'
          AND n.ref_type = 'REFUND'
          AND n.ref_id = r.id
  );

-- ── 3. Sửa link thông báo hoàn cũ: /admin/finance → /admin/refunds ───────────
-- /admin/finance là SỔ GIAO DỊCH (không có giao diện duyệt hoàn) ⇒ bấm link cũ
-- sẽ không thấy yêu cầu hoàn. Đã sửa trong code, nhưng các thông báo đã gửi
-- trước đó vẫn giữ link cũ ⇒ sửa nốt cho dữ liệu cũ.
UPDATE notifications
SET link = '/admin/refunds'
WHERE type = 'REFUND_REQUESTED'
  AND link = '/admin/finance';

-- ── 2. Bổ sung thông báo cho KHÁCH ─────────────────────────────────────────────
-- Chỉ thêm vào thông báo của lần duyệt ĐỔI HÀNH KHÁCH (PASSENGER_CHANGE_APPROVED)
-- mà chưa nhắc phần hoàn ⇒ không nhân bản khi chạy lại.
UPDATE notifications n
SET body = n.body
    || ' Phần giảm giá ' || TO_CHAR(r.proposed_amount, 'FM999G999G999D00')
    || ' đ đã được tạo yêu cầu hoàn tiền (mã ' || r.refund_code
    || ') — chờ quản trị viên duyệt và chuyển về tài khoản của bạn. Bạn sẽ nhận được thông báo khi tiền được hoàn.'
FROM refund_requests r
JOIN payments p ON p.id = r.payment_id
JOIN bookings b ON b.id = p.booking_id
WHERE n.type = 'PASSENGER_CHANGE_APPROVED'
  AND n.ref_type = 'BOOKING'
  AND n.ref_id = b.id
  AND r.refund_source = 'PASSENGER_CHANGE'
  AND r.status = 'PENDING_REVIEW'
  AND (n.body IS NULL OR n.body NOT LIKE '%đã được tạo yêu cầu hoàn tiền%');
