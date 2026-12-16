-- Mở rộng cột action và cập nhật CHECK constraint cho partner_application_histories
-- để hỗ trợ các hành động thẩm định pháp lý của luật sư (LEGAL_VERIFIED, LEGAL_FLAGGED_INVALID).

ALTER TABLE partner_application_histories
    ALTER COLUMN action TYPE VARCHAR(50);

ALTER TABLE partner_application_histories
    DROP CONSTRAINT IF EXISTS ck_partner_app_history_action;

ALTER TABLE partner_application_histories
    ADD CONSTRAINT ck_partner_app_history_action
        CHECK (action IN ('SUBMITTED', 'LEGAL_VERIFIED', 'LEGAL_FLAGGED_INVALID', 'APPROVED', 'REJECTED', 'RESUBMITTED'));
