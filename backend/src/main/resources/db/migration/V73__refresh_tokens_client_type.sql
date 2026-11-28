-- =====================================================================================
--  V73 - Phien dang nhap Web cho moi tai khoan (SESSION-01)
--
--  MUC DO:
--    1. `refresh_tokens.client_type` — phan biet phien dang nhap WEB voi MOBILE.
--       Chinh sach: 1 tai khoan chi duoc co 1 phien WEB active tai mot thoi diem.
--       Dang nhap o noi khac => phien WEB cu bi thu hoi ngay.
--       Phien MOBILE van dang nhap doc lap (nhieu thiet bi) => khong bi anh huong.
--    2. `users.web_session_id` — sessionId cua phien WEB DANG HOAT DONG.
--       Day la nguon su that BEN VUNG (khong phu thuoc Redis nen khong the "mat
--       phien" khi Redis restart). Access token mang claim `sid`; khi request den,
--       server so sanh `sid` voi `users.web_session_id`:
--         - khop  -> token hop le
--         - lech  -> phien da bi da => tra 401 (SESSION_REVOKED)
--
--  GHI CHU:
--    - Idempotent: ADD COLUMN IF NOT EXISTS.
--    - Du lieu cu gia tri 'UNKNOWN' => client khong khai bao => KHONG ap dung
--      chinh sach thu hoi (fail-safe, khong da ngung nhieu nguoi dung o cap nhat).
-- =====================================================================================

ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS client_type VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';

-- Index phuc vu truy van "phien WEB cua user nao" (WHERE revoked = FALSE).
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_client
    ON refresh_tokens (user_id, client_type)
    WHERE revoked = FALSE;

COMMENT ON COLUMN refresh_tokens.client_type IS 'Loai client cap phien: WEB | MOBILE | UNKNOWN (SESSION-01)';

-- ── users.web_session_id ───────────────────────────────────────────────────────
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS web_session_id VARCHAR(64);

COMMENT ON COLUMN users.web_session_id IS 'SessionId cua phien WEB dang hoat dong (SESSION-01); NULL = chua co phien Web';
