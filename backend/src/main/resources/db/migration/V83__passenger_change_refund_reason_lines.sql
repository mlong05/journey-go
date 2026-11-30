-- V83 - Format passenger-change refund reason detail: one item per line
--
-- Muc dich:
--   "Chi tiet ly do" cua yeu cau hoan do DOI HANH KHACH duoc viet nhieu dong
--   (danh sach khach thay doi, so tien chenh lech, trang thai) nhung truoc day
--   nhung phan cach nhau bang 2 xuong dong => khoi text rat lo, doc rat kho.
--
--   Format moi (moi phan 1 dong, danh sach "Khach thay doi" danh dau •):
--     Hoan tien do khach co yeu cau thay doi hanh khach cua tour X.
--     Khach thay doi: • A (Nguoi lon, 1.500.000 d) -> B (Tre em, 780.000 d) (giam 720.000 d)
--     Phan chenh lech gia can hoan: 720.000 d.
--     Yeu cau da duoc doi tac duyet, cho quan tri vien duyet hoan tien.
--
--   Idempotent: chi ghi de dong PASSENGER_CHANGE co "Khach thay doi:",
--   va chi rut 1 xuong dong trong (2 xuong dong -> 1 xuong dong).
UPDATE refund_requests r
SET reason_detail = replace(
        replace(
            replace(r.reason_detail, E'\n\n', E'\n'),
            E'\nKhách thay đổi:\n• ',
            E'\nKhách thay đổi: • '
        ),
        E'\n• ',
        E'\n• '
    ),
    updated_at = NOW()
WHERE r.refund_source = 'PASSENGER_CHANGE'
  AND r.reason_detail LIKE '%Khách thay đổi:%';
