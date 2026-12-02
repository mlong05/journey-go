-- ═══════════════════════════════════════════════════════════════════════════════
-- V85 — Phương tiện di chuyển của tour (dùng chung cho mọi ngày khởi hành)
--
-- Đối tác nhập dạng chữ tự do ở bước "Lịch khởi hành":
--   transportation  phương tiện di chuyển, ví dụ "Xe du lịch 29 chỗ máy lạnh" (bắt buộc khi gửi duyệt)
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE tours ADD COLUMN IF NOT EXISTS transportation VARCHAR(300);
