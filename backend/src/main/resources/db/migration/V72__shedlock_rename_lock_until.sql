-- =====================================================================================
--  V72 - Doi ten cot `shedlock.locked_until` -> `lock_until` (fix ShedLock 5.16)
--
--  VUA DOI:
--    V71 tao bang `shedlock` voi cot `locked_until`. Nhung ShedLock 5.16
--    (`shedlock-provider-jdbc`) thuc te gui SQL voi cot `lock_until`:
--        INSERT INTO shedlock (name, lock_until, locked_at, locked_by) VALUES (?, ?, ?, ?)
--        UPDATE shedlock SET lock_until = ?, locked_at = ?, locked_by = ?
--              WHERE name = ? AND lock_until <= ?
--        UPDATE shedlock SET lock_until = ? WHERE name = ? AND locked_by = ? AND lock_until > ?
--    => moi task @Scheduled deu nem:
--        PSQLException: column "lock_until" does not exist
--        Hint: Perhaps you meant to reference the column "shedlock.locked_until".
--
--  SUA DUNG:
--    ALTER TABLE ... RENAME COLUMN ... giu nguyen du lieu (keo da giu khoa) va
--    giu PRIMARY KEY `shedlock_pk` nguyen ven.
--    `IF EXISTS` ⇒ an toan cho DB moi (V71 da tao dung ten cot) va DB cu.
--
--  ⚠️ Neu DB cu DA co cot `lock_until` (da ai do tu tao bang ShedLock `createIfMissing`)
--    ⇒ `RENAME COLUMN` se fail. Vì vậy dùng DO block de kiem tra truoc:
--       - co `locked_until` va khong co `lock_until`  -> RENAME
--       - co ca hai                                 -> bo cot `locked_until` (thua)
--       - chi co `lock_until`                        -> khong can lam gi
-- =====================================================================================

DO $$
DECLARE
    has_locked_until BOOLEAN;
    has_lock_until   BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'shedlock' AND column_name = 'locked_until'
    ) INTO has_locked_until;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'shedlock' AND column_name = 'lock_until'
    ) INTO has_lock_until;

    IF has_locked_until AND NOT has_lock_until THEN
        ALTER TABLE shedlock RENAME COLUMN locked_until TO lock_until;
        RAISE NOTICE 'V72: renamed shedlock.locked_until -> shedlock.lock_until';
    ELSIF has_locked_until AND has_lock_until THEN
        -- Ca hai cùng tồn tại (DB bị sửa tay) ⇒ giữ `lock_until` ( ShedLock dùng),
        -- xoá cột thừa `locked_until`.
        ALTER TABLE shedlock DROP COLUMN locked_until;
        RAISE NOTICE 'V72: dropped redundant shedlock.locked_until';
    ELSE
        RAISE NOTICE 'V72: shedlock schema already correct, nothing to do';
    END IF;
END $$;

COMMENT ON COLUMN shedlock.lock_until IS 'Thoi diem het han cua khoa';
