-- Xóa CHECK constraint cũ do Hibernate tự sinh (chỉ gồm 4 action trước đây) trên partner_application_histories.
ALTER TABLE partner_application_histories
    DROP CONSTRAINT IF EXISTS partner_application_histories_action_check;
