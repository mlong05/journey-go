-- =====================================================================================
--  V71 - Bang khoa phan tan cho ShedLock (Batch 2.6)
--
--  MUC DO:
--    Khi backend chay nhieu instance (Docker Compose / Kubernetes), moi instance
--    deu co @Scheduled task ⇒ cung mot tac vu chay trung lap:
--      - Quet booking het han (BookingExpiryScheduler)  -> giai phong slot 2 lan
--      - Quet payment het han (PaymentExpiryScheduler)  -> doi trang thai 2 lan
--      - Refresh refund (RefundStatusScheduler)         -> goi VNPay 2 lan
--      - Doi soat payment (PaymentReconciliationScheduler)
--      - Nhac nho truoc han (BookingReminderScheduler)   -> gui email 2 lan
--      - Tao dot tat toan (SettlementAutoCreateScheduler)
--
--    ShedLock dung bang nay de chi MOT instance chay tai mot thoi diem.
--
--  LUU Y:
--    - ShedLock tu tao bang `shedlock` neu chua co (createIfMissing) — bang nay
--      duoc tao san cho san so `ddl-auto=validate` (prod) khong that bai.
--    - Khoa duoc giu bang `locked_until` timestamp: mot instance giu khoa toi
--      het chu ky (lockAtMostFor) thi instance do bi "reaper" va viec co the
--      chay lai — day la han vi thoi (at-least-once) chu khong phai exactly-once.
--      Cac tac vu deu idempotent nen chay lai khong lam sai du lieu.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS shedlock (
    name       VARCHAR(64)  NOT NULL,
    locked_at  TIMESTAMPTZ  NOT NULL,
    locked_by  VARCHAR(255) NOT NULL,
    locked_until TIMESTAMPTZ NOT NULL,
    CONSTRAINT shedlock_pk PRIMARY KEY (name)
);

COMMENT ON TABLE shedlock IS 'ShedLock - khoa phan tan cho cac tac vu @Scheduled (Batch 2.6)';
COMMENT ON COLUMN shedlock.name IS 'Ten tac vu (ten method duoc khoa)';
COMMENT ON COLUMN shedlock.locked_by IS 'Ten instance dang giu khoa';
COMMENT ON COLUMN shedlock.locked_until IS 'Thoi diem het han cua khoa';
