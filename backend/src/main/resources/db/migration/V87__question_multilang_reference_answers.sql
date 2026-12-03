-- Bổ sung đáp án chấp nhận bằng tiếng Anh (EN) và tiếng Nhật (JA) cho câu hỏi tự luận / sau trải nghiệm thực tế
ALTER TABLE tour_stop_questions
    ADD COLUMN IF NOT EXISTS reference_answer_en TEXT NULL,
    ADD COLUMN IF NOT EXISTS reference_answer_ja TEXT NULL;
