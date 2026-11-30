-- =====================================================================================
--  V70 - Khoa OTP khoi phuc mat khau (Batch 1.2.3)
--
--  MUC DO:
--    1. `attempt_count` — dem so lan nguoi dung nhap SAI OTP. Truoc day khong co
--       dem => co the do vo han so lan doan 6 chu so (1.000.000 kha nang / ma).
--    2. `last_sent_at` — moc thoi gian gui moi nhat, dung cho cooldown giua 2 lan
--       gui OTP (chong spam email + chong khoi tao OTP de lam nong).
--
--  Idempotent: ADD COLUMN IF NOT EXISTS.
-- =====================================================================================

ALTER TABLE password_reset_otps
    ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE password_reset_otps
    ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ;

-- Index phuc vu dem so lan gui OTP trong ngay (rate limit) va tim OTP gan nhat.
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email_created
    ON password_reset_otps (email, created_at DESC);
