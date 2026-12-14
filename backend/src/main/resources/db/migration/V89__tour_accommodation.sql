-- ═══════════════════════════════════════════════════════════════════════════════
-- V88 — Lưu trú qua đêm cho tour nhiều ngày (cột riêng)
--
--   accommodation_included  true = đã bao gồm lưu trú, false = khách tự túc (bắt buộc với MULTI_DAY)
--   accommodation           loại hình lưu trú (vd: "Khách sạn 3 sao hoặc tương đương (...)")
--                           bắt buộc khi accommodation_included = true
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE tours ADD COLUMN IF NOT EXISTS accommodation_included BOOLEAN;
ALTER TABLE tours ADD COLUMN IF NOT EXISTS accommodation VARCHAR(200);
