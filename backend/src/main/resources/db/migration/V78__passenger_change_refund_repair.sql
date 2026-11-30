-- =====================================================================================
--  V78 - Sua du lieu hoan tien cho yeu cau doi hanh khach (BUG-FIN-02)
--
--  MUC DO:
--    Khi doi tac duyet yeu cau doi hanh khach lam GIAM GIA, he thong phai tao mot
--    RefundRequest (PENDING_REVIEW) va ban giao cho Admin xet duyet o /admin/refunds.
--
--    Bug: ham `createPriceReductionRefund` chi loc giao dich co `status = SUCCESS`.
--    Do race condition giua tac vu doi soa (QueryDR) va luong IPN/Return, mot giao
--    dich da thanh toan thanh cong bi ghi de trang thai thanh `SUPERSEDED` va mat
--    `paid_at` ⇒ ham loc ra 0 dong ⇒ KHONG tao duoc yeu cau hoan ⇒
--      • khach da tra tien nhung khong co yeu cau hoan nao ton tai,
--      • Admin khong thay yeu cau hoan o /admin/refunds,
--      • khach mat tien ma khong ai xu ly.
--
--  GIAI PHAP (migration nay):
--    1. KHOI PHUC giao dich da thu tien bi ghi de sai: neu Booking da CONFIRMED/COMPLETED
--       VA co bang ghi doanh thu (provider_revenues) gan voi giao dich ⇒ do la bang
--       chung nghien tieng da thu tien ⇒ khoi phuc `status = 'SUCCESS'`.
--    2. Them cot `refund_source` — khoa MAY (dung cho idempotency + phan loai) tach
--       khoi `reason_summary` — CHUOI HIEN THI cho Admin.
--    3. Tao bo sung yeu cau hoan cho cac yeu cau doi hanh khach da duyet lam giam gia
--       nhung chua co yeu cau hoan nao ⇒ dua vao hang doi duyet cua Admin.
--
--  Idempotent:
--    • Buoc 1 chi sua dong co bang ghi doanh thu ⇒ chay lai nhieu lan cung an toan.
--    • Buoc 2 `ADD COLUMN IF NOT EXISTS` + backfill co dieu kien ⇒ chay lai an toan.
--    • Buoc 3 co `NOT EXISTS` ⇒ khong tao trung yeu cau hoan.
-- =====================================================================================

-- ── 2. Cot `refund_source` (khoa may) ───────────────────────────────────────────
ALTER TABLE refund_requests
    ADD COLUMN IF NOT EXISTS refund_source VARCHAR(40);

-- Backfill: yeu cau hoan sinh ra tu doi hanh khach (dung khoa cu trong code).
UPDATE refund_requests
SET refund_source = 'PASSENGER_CHANGE'
WHERE reason_summary = 'PASSENGER_CHANGE'
  AND refund_source IS NULL;

-- ── 1. Khoi phuc giao dich bi ghi de trang thai ─────────────────────────────────
UPDATE payments p
SET status = 'SUCCESS',
    paid_at = COALESCE(p.paid_at, b.paid_at, b.confirmed_at, p.created_at),
    updated_at = NOW()
FROM bookings b
WHERE p.booking_id = b.id
  AND b.status IN ('CONFIRMED', 'COMPLETED')
  AND p.status <> 'SUCCESS'
  AND p.duplicate_payment = FALSE
  AND EXISTS (
        SELECT 1 FROM provider_revenues pr
        WHERE pr.payment_id = p.id
  );

-- ── 3. Tao bo sung yeu cau hoan cho yeu cau doi hanh khach da duyet ─────────────
INSERT INTO refund_requests (
    refund_code, payment_id, tourist_id, status, declared_reason,
    refund_source, reason_summary, reason_detail, proposed_amount,
    policy_base_amount, policy_request_time, currency,
    bank_account_number, bank_account_name, bank_name, created_at, updated_at
)
SELECT
    'RFPC' || TO_CHAR(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
        || LPAD(c.id::TEXT, 6, '0'),
    pr.payment_id,
    b.tourist_id,
    'PENDING_REVIEW',
    'PERSONAL',
    'PASSENGER_CHANGE',
    'Doi hanh khach (giam gia)',
    'Hoan phan chenh lech gia do doi hanh khach — yeu cau da duoc doi tac duyet, '
        || 'cho quan tri vien duyet hoan tien.',
    -c.price_delta,
    -c.price_delta,
    c.created_at,
    b.currency,
    c.bank_account_number,
    c.bank_account_name,
    c.bank_name,
    NOW(),
    NOW()
FROM booking_passenger_changes c
JOIN bookings b ON b.id = c.booking_id
JOIN provider_revenues pr ON pr.booking_id = b.id
WHERE c.status = 'APPROVED'
  AND c.price_delta < 0
  AND NOT EXISTS (
        SELECT 1 FROM refund_requests r
        WHERE r.payment_id = pr.payment_id
          AND r.refund_source = 'PASSENGER_CHANGE'
          AND r.proposed_amount = -c.price_delta
  );
