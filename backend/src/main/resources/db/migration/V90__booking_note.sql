-- Bổ sung cột ghi chú của khách gửi cho đối tác khi đặt tour.
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS note TEXT;
