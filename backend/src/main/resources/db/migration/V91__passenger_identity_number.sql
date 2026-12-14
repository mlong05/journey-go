-- Bổ sung số CCCD / Hộ chiếu cho hành khách để đối tác đối chiếu khi điểm danh ngày khởi hành.
ALTER TABLE booking_passengers
    ADD COLUMN IF NOT EXISTS identity_number VARCHAR(30);
