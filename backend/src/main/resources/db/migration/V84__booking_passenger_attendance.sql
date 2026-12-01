-- Bổ sung cột điểm danh hành khách (PRESENT / ABSENT / UNMARKED) cho đối tác
-- điểm danh trong ngày tour đang tiến hành. Tách riêng khỏi cột status (ACTIVE/REPLACED/REVOKED).

ALTER TABLE booking_passengers
    ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(20) NOT NULL DEFAULT 'UNMARKED',
    ADD COLUMN IF NOT EXISTS attendance_marked_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS attendance_marked_by BIGINT NULL;
