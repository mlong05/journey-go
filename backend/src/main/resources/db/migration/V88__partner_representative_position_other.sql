-- Thêm cột tên chức vụ cụ thể khi người đại diện chọn chức vụ "Khác" (OTHER).
ALTER TABLE partner_applications
    ADD COLUMN IF NOT EXISTS representative_position_other VARCHAR(100);
