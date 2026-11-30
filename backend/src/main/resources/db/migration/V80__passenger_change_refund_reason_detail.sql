-- =====================================================================================
--  V80 - Nội dung lý do "đàng hoàng" cho yêu cầu hoàn do đổi hành khách (WORKFLOW-02)
--
--  MỤC ĐÍCH:
--    Yêu cầu hoàn sinh ra từ ĐỔI HÀNH KHÁCH không do khách tự bấm "Yêu cầu hoàn
--    tiền" ⇒ KHÔNG có "lý do do khách khai báo". Nếu để trống hoặc ghi chung chung,
--    Admin mở modal "Xử lý" mà không hiểu đang duyệt cái gì.
--
--    V80 backfill 2 ô trong modal Admin:
--      • "Lý do ngắn gọn (khách khai báo)" ⇒
--          "Yêu cầu đổi N hành khách của tour X.
--           Yêu cầu đã được đối tác duyệt, chờ quản trị viên duyệt hoàn tiền."
--      • "Chi tiết lý do" ⇒ ghi rõ:
--          Hoàn tiền do khách có yêu cầu thay đổi hành khách của tour X.
--
--          Khách thay đổi:
--          • <tên cũ> (Người lớn, 1.500.000 đ) → <tên mới> (Trẻ em, 780.000 đ) (giảm 720.000 đ)
--
--          Lý do khách ghi kèm: <lý do khách nhập>      (nếu có)
--
--          Phần chênh lệch giá cần hoàn: 720.000 đ.
--          Yêu cầu đã được đối tác duyệt, chờ quản trị viên duyệt hoàn tiền.
--
--  Liên kết yêu cầu hoàn ⇄ yêu cầu đổi hành khách: khớp theo SỐ TIỀN CHÊNH LỆCH
--  (−price_delta = proposed_amount) trên cùng một đơn.
--
--  Định dạng tiền: dấu chấm phân tách nghìn kiểu Việt Nam (1.500.000 đ) — khớp với
--  NotificationPublisher.money() ở backend.
--
--  Idempotent: chỉ cập nhật dòng có refund_source = 'PASSENGER_CHANGE' mà nội dung
--  hiện tại VẪN LÀ BẢN RÚT GỌN (không ghi đè nội dung đã sửa tay).
-- =====================================================================================

WITH target AS (
    -- Ghép mỗi yêu cầu hoàn với yêu cầu đổi hành khách tương ứng.
    SELECT
        r.id                AS refund_id,
        r.proposed_amount   AS amount,
        b.id                AS booking_id,
        COALESCE(NULLIF(TRIM(t.title), ''), 'không xác định') AS tour_title,
        ch.id               AS change_id,
        ch.reason           AS change_reason
    FROM refund_requests r
    JOIN payments p ON p.id = r.payment_id
    JOIN bookings b ON b.id = p.booking_id
    JOIN tours t ON t.tour_id = b.tour_id
    JOIN LATERAL (
        SELECT c.*
        FROM booking_passenger_changes c
        WHERE c.booking_id = b.id
          AND c.status = 'APPROVED'
          AND c.price_delta < 0
          AND -c.price_delta = r.proposed_amount
        ORDER BY c.created_at DESC
        LIMIT 1
    ) ch ON TRUE
    WHERE r.refund_source = 'PASSENGER_CHANGE'
      -- Chỉ ghi đè nội dung CŨ (bản rút gọn / bản cũ chưa có dấu) — không đụng
      -- nội dung đã sửa tay.
      AND (r.reason_summary IS NULL
           OR r.reason_summary IN ('Đổi hành khách (giảm giá)',
                                   'Doi hanh khach (giam gia)')
           OR r.reason_summary LIKE 'Yêu cầu đổi%hành khách của tour%')
      AND (r.reason_detail IS NULL
           OR r.reason_detail NOT LIKE '%Yêu cầu đã được đối tác duyệt%'
           OR r.reason_summary LIKE 'Yêu cầu đổi%hành khách của tour%')
),
items_agg AS (
    -- Gom danh sách hành khách bị thay của từng lô thay đổi thành 1 chuỗi.
    SELECT
        i.change_id,
        COUNT(*) AS item_count,
        STRING_AGG(
            E'\n• ' || COALESCE(i.old_data::jsonb ->> 'fullName', 'hành khách không xác định')
            || ' (' || CASE i.old_data::jsonb ->> 'guestType'
                            WHEN 'ADULT'   THEN 'Người lớn'
                            WHEN 'CHILD'   THEN 'Trẻ em'
                            WHEN 'TODDLER' THEN 'Trẻ nhỏ'
                            WHEN 'INFANT'  THEN 'Em bé'
                            ELSE COALESCE(i.old_data::jsonb ->> 'guestType', '-')
                       END
                   || ', '
                   || regexp_replace(replace(to_char((i.old_data::jsonb ->> 'price')::numeric,
                                                     'FM999G999G999G999G999G999D00'), ',', '.'),
                                    '\.00$', '') || ' đ)'
            || ' → '
            || COALESCE(i.new_data::jsonb ->> 'fullName', 'hành khách không xác định')
            || ' (' || CASE i.new_data::jsonb ->> 'guestType'
                            WHEN 'ADULT'   THEN 'Người lớn'
                            WHEN 'CHILD'   THEN 'Trẻ em'
                            WHEN 'TODDLER' THEN 'Trẻ nhỏ'
                            WHEN 'INFANT'  THEN 'Em bé'
                            ELSE COALESCE(i.new_data::jsonb ->> 'guestType', '-')
                       END
                   || ', '
                   || regexp_replace(replace(to_char((i.new_data::jsonb ->> 'price')::numeric,
                                                     'FM999G999G999G999G999G999D00'), ',', '.'),
                                    '\.00$', '') || ' đ)'
            || CASE WHEN i.price_delta < 0
                    THEN ' (giảm ' || regexp_replace(replace(to_char(ABS(i.price_delta),
                                                             'FM999G999G999G999G999G999D00'), ',', '.'),
                                                     '\.00$', '') || ' đ)'
                    WHEN i.price_delta > 0
                    THEN ' (tăng ' || regexp_replace(replace(to_char(i.price_delta,
                                                             'FM999G999G999G999G999G999D00'), ',', '.'),
                                                     '\.00$', '') || ' đ)'
                    ELSE '' END,
            '' ORDER BY i.id) AS items_text
    FROM booking_passenger_change_items i
    WHERE i.change_id IN (SELECT change_id FROM target)
    GROUP BY i.change_id
)
UPDATE refund_requests r
SET reason_summary = 'Yêu cầu đổi hành khách tour '
        || tg.tour_title
        || '.',
    reason_detail =
        'Hoàn tiền do khách có yêu cầu thay đổi hành khách của tour '
        || tg.tour_title
        || '.'
        || CASE WHEN ia.items_text IS NOT NULL
               THEN E'\n\nKhách thay đổi:' || ia.items_text
               ELSE '' END
        || CASE WHEN NULLIF(TRIM(tg.change_reason), '') IS NOT NULL
               THEN E'\n\nLý do khách ghi kèm: ' || TRIM(tg.change_reason)
               ELSE '' END
        || E'\n\nPhần chênh lệch giá cần hoàn: '
        || regexp_replace(replace(to_char(tg.amount, 'FM999G999G999G999G999G999D00'), ',', '.'),
                          '\.00$', '') || ' đ.'
        || E'\nYêu cầu đã được đối tác duyệt, chờ quản trị viên duyệt hoàn tiền.'
FROM target tg
LEFT JOIN items_agg ia ON ia.change_id = tg.change_id
WHERE r.id = tg.refund_id;
