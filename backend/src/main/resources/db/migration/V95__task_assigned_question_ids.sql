-- Ngân hàng câu hỏi cho Trải nghiệm thực tế (rút 1 câu / du khách) và Câu đố văn hóa (rút 2 câu / du khách).
-- Lưu cố định danh sách questionId đã rút (cách nhau bằng dấu phẩy, ví dụ "51,56" hoặc "128")
-- để du khách thoát ra vào lại vẫn gặp đúng bộ câu hỏi đó.
ALTER TABLE journey_task_progress
    ADD COLUMN IF NOT EXISTS assigned_question_ids VARCHAR(255);
