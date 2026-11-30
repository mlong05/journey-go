-- =====================================================================================
--  V77 - Yêu cầu đổi hành khách theo LÔ (batch) + thông tin tài khoản ngân hàng
--
--  MUC DO:
--    Trước đây mỗi yêu cầu đổi hành khách chỉ đổi được 1 người (booking_passenger_changes
--    là 1 bản ghi = 1 hành khách). Người đặt muốn đổi nhiều người trong 1 lần ⇒ phải
--    gửi nhiều yêu cầu ⇒ đối tác phải duyệt nhiều lần, dễ lệch trạng thái, dễ quên
--    chỗ (slot) và dễ tính sai tổng chênh lệch giá.
--
--    ⇒ CHUYỂN sang mô hình HEADER + ITEMS:
--       • HEADER : booking_passenger_changes  (1 yêu cầu = 1 lô đổi hành khách)
--       • ITEMS  : booking_passenger_change_items (1..N hành khách bị đổi trong lô)
--
--    ⇒ BỔ SUNG thông tin tài khoản ngân hàng nhận tiền hoàn (khi đổi hành khách làm
--      GIẢM giá ⇒ phần chênh lệch được hoàn qua RefundRequest).
--
--  AN TOAN & IDEMPOTENT:
--    -- ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS.
--    -- Đọc lại định nghĩa CHECK constraint cũ (V23 chỉ cho PENDING/APPROVED/REJECTED)
--       rồi thêm 'CANCELLED' ⇒ khách có thể HỦY yêu cầu khi đối tác chưa duyệt.
--    -- Backfill: các yêu cầu cũ (đơn lẻ) được tạo 1 item tương ứng để dữ liệu lịch sử
--       không bị mất khi đọc qua API mới.
-- =====================================================================================

-- ── 1. Header: thêm thông tin tài khoản ngân hàng ───────────────────────────────
ALTER TABLE booking_passenger_changes
    ADD COLUMN IF NOT EXISTS bank_account_number VARCHAR(50),
    ADD COLUMN IF NOT EXISTS bank_account_name  VARCHAR(150),
    ADD COLUMN IF NOT EXISTS bank_name           VARCHAR(150);

-- ── 2. Header: cho phép trạng thái CANCELLED ────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_booking_passenger_change_status'
          AND conrelid = 'booking_passenger_changes'::regclass
    ) THEN
        ALTER TABLE booking_passenger_changes
            DROP CONSTRAINT ck_booking_passenger_change_status;
    END IF;
END $$;

ALTER TABLE booking_passenger_changes
    ADD CONSTRAINT ck_booking_passenger_change_status
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'));

-- ── 3. Items: chi tiết từng hành khách trong lô đổi ────────────────────────────
CREATE TABLE IF NOT EXISTS booking_passenger_change_items (
    id            BIGSERIAL PRIMARY KEY,
    change_id     BIGINT       NOT NULL,
    passenger_id  BIGINT       NOT NULL,
    old_data      TEXT,
    new_data      TEXT,
    price_delta   NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_bpci_change
        FOREIGN KEY (change_id) REFERENCES booking_passenger_changes (id) ON DELETE CASCADE,
    CONSTRAINT fk_bpci_passenger
        FOREIGN KEY (passenger_id) REFERENCES booking_passengers (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bpci_change
    ON booking_passenger_change_items (change_id);
CREATE INDEX IF NOT EXISTS idx_bpci_passenger
    ON booking_passenger_change_items (passenger_id);

-- ── 4. Backfill: yêu cầu cũ (đơn lẻ) → 1 item ─────────────────────────────────
INSERT INTO booking_passenger_change_items (change_id, passenger_id, old_data, new_data, price_delta)
SELECT c.id, c.passenger_id, c.old_data, c.new_data, c.price_delta
FROM booking_passenger_changes c
WHERE NOT EXISTS (
    SELECT 1 FROM booking_passenger_change_items i WHERE i.change_id = c.id
);
