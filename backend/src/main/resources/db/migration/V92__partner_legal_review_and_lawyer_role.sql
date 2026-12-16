-- Bổ sung vai trò LAWYER và các cột thẩm định pháp lý của luật sư trên hồ sơ đăng ký đối tác.

INSERT INTO roles (name, description, is_system, created_at)
VALUES ('LAWYER', 'Luật sư thẩm định hồ sơ pháp lý đối tác', true, NOW())
ON CONFLICT (name) DO NOTHING;

ALTER TABLE partner_applications
    ADD COLUMN IF NOT EXISTS legal_review_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS legal_review_note TEXT,
    ADD COLUMN IF NOT EXISTS legal_reviewer_id BIGINT REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS legal_reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_partner_applications_legal_status
    ON partner_applications (status, legal_review_status);
