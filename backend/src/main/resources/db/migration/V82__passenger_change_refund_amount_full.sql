-- =====================================================================================
--  V82 - Sua so tien hoan cua yeu cau do DOI HANH KHACH ve dung 100% chenh lech
--
--  MUC DICH:
--    (BUG-REF-01) Yeu cau hoan sinh ra tu DOI HANH KHACH phai hoan DUNG 100%
--    phan chenh lech gia (khong ap bac thoi gian 80%/50%/0% cua nhom "Loi khach
--    hang" -- khach khong huy tour, ho van di tour, chi duoc giam gia).
--
--    Truoc day co ban build cu ap bac 50% len khoan chenh lech => so tien hoan bi
--    ghi nhan la 355.000d thay vi 710.000d (50% x 710.000d). Do do:
--      • Admin duyet 710.000d (tinh 100% o web) nhung khach/doi tac thay 355.000d
--        (doc so tien server tinh),
--      • So tien rong cua don bi tinh sai (thieu 355.000d).
--
--  BA BAT BIEN DUOC KHAI PHUC:
--    (I1) proposed_amount = policy_base_amount
--         -> so tien DE XUAT cua yeu cau doi hanh khach luon la 100% chenh lech.
--    (I2) approved_amount = policy_base_amount
--         -> so tien DA DUYET luon la 100% chenh lech (Admin duyet dung 710.000d).
--    (I3) refunded_amount = approved_amount
--         -> so tien DA HOAN luon bang so tien da duyet
--            (day la bat bien ma `RefundService.markRefunded(approvedAmount)` ap).
--
--  GHI CHU:
--    • Idempotent — moi lenh deu gan bang dieu kien "gia tri dang sai" => chay lai
--      khong lam thay doi gi.
--    • Chi sua dong da co `policy_base_amount` (khong co => khong xac dinh duoc goc
--      chenh lech => giu nguyen, khong doan).
--    • KHONG dung yeu cau hoan do khach TU HUY tour (`refund_source` null) —
--      nhom nay van ap bac thoi gian nhu chinh sach.
-- =====================================================================================

-- (I1) So tien DE XUAT cua yeu cau doi hanh khach = 100% phan chenh lech.
UPDATE refund_requests
SET proposed_amount = policy_base_amount,
    updated_at = NOW()
WHERE refund_source = 'PASSENGER_CHANGE'
  AND policy_base_amount IS NOT NULL
  AND policy_base_amount > 0
  AND proposed_amount IS DISTINCT FROM policy_base_amount;

-- (I2) So tien DA DUYET = 100% phan chenh lech (bo so tien 50%/80% bi ap nham).
UPDATE refund_requests
SET approved_amount = policy_base_amount,
    updated_at = NOW()
WHERE refund_source = 'PASSENGER_CHANGE'
  AND policy_base_amount IS NOT NULL
  AND policy_base_amount > 0
  AND approved_amount IS NOT NULL
  AND approved_amount <> policy_base_amount;

-- (I3) So tien DA HOAN = so tien DA DUYET.
--
-- ⚠️ CHI sua dong co ca hai dieu kien:
--   • `approved_amount` da khop 100% chenh lech (Admin da duyet dung so tien) — cai
--     nay chung minh so tien ghi nhan 355.000d la SAI DO DU LIEU, khong phai
--     chuyen khoan that su,
--   • `refunded_amount` khac NULL (da ghi nhan hoan xong).
--   ⇒ Nếu `approved_amount` cung sai (da duyet nho hon 100%) thi KHONG sua o day —
--     can doi so chieu thu cong truoc khi sua so tien da chuyen khoan that su.
UPDATE refund_requests
SET refunded_amount = policy_base_amount,
    updated_at = NOW()
WHERE refund_source = 'PASSENGER_CHANGE'
  AND policy_base_amount IS NOT NULL
  AND policy_base_amount > 0
  AND refunded_amount IS NOT NULL
  AND refunded_amount <> policy_base_amount
  AND approved_amount = policy_base_amount;
