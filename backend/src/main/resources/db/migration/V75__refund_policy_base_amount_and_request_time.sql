-- =====================================================================================
--  V75 - Gốc tiền & mốc thời gian áp chính sách hoàn tiền (BUG-FIN-01)
--
--  MUC DO:
--    1. `policy_base_amount` — số tiền GỐC dùng để áp chính sách hoàn, KHÁC với
--       `payment.amount` khi yêu cầu hoàn chỉ là phần CHÊNH LỆCH (VD: đổi hành
--       khách giảm giá 400.000đ trong khi khách đã trả 2.000.000đ).
--       NULL ⇒ yêu cầu hoàn thông thường ⇒ dùng `payment.amount`.
--    2. `policy_request_time` — mốc thời gian xếp BẬC chính sách cá nhân
--       (80% / 50% / 0%) theo SỐ GIỜ còn lại tới ngày trải nghiệm.
--       Phải là thời điểm KHÁCH GỞI YÊU CẦU, KHÔNG phải lúc Admin duyệt
--       (nếu dùng lúc Admin duyệt thì một yêu cầu hợp lệ gửi từ 7 ngày trước
--        sẽ bị tính thành 0% chỉ vì Admin duyệt chậm).
--       NULL ⇒ dùng `refund_requests.created_at`.
--
--  Idempotent: ADD COLUMN IF NOT EXISTS (không mất dữ liệu cũ).
-- =====================================================================================

ALTER TABLE refund_requests
    ADD COLUMN IF NOT EXISTS policy_base_amount NUMERIC(14, 2);

ALTER TABLE refund_requests
    ADD COLUMN IF NOT EXISTS policy_request_time TIMESTAMPTZ;
