-- ============================================================================
-- Seed 9 đơn đặt tour CONFIRMED (đã thanh toán) cho tourist1@journeygo.com
-- Ngày trải nghiệm: 27/11/2026 (tự động tạo tour_slots nếu tour chưa có ngày này)
--
-- Cách chạy trên máy chủ Docker production (PowerShell, tại thư mục gốc repo):
--   Get-Content .\scripts\seed-tourist1-27-11.sql -Encoding UTF8 -Raw | docker compose exec -T postgres psql -U journeygo -d journeygo_db
--
-- Lưu ý:
--   - Nếu DB của bạn dùng POSTGRES_USER / POSTGRES_DB khác trong .env thì thay vào -U và -d.
--   - Nếu muốn lấy đúng ngày hiện tại của máy chủ thay vì cố định 27/11/2026,
--     đổi `DATE '2026-11-27'` thành `CURRENT_DATE`.
--   - Script an toàn (idempotent): chạy lại nhiều lần sẽ bỏ qua đơn đã có.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_target_email    CONSTANT TEXT := 'tourist1@journeygo.com';
    v_experience_date CONSTANT DATE := DATE '2026-11-27';

    v_user_id         BIGINT;
    v_user_name       TEXT;
    v_tour_titles     TEXT[] := ARRAY[
        'Khám phá bến nhà rồng',
        'khám phá fsoft',
        'Khám phá văn hóa cà phê Việt tại Trung Nguyên Ftown1',
        'Hành trình cà phê sáng tạo tại Trung Nguyên Ftown1',
        'Cố đô Hoa Lư, danh thắng Tràng An & non thiêng Bái Đính',
        'F TOWN 2: Cần Thơ sông nước: chợ nổi Cái Răng và nhà cổ Bình Thủy',
        'F Town 2: Kinh Bắc ngàn năm: Làng tranh Đông Hồ, Chùa Dâu & Đền Đô',
        'Ftown 1: Đà Lạt chậm: Ga cổ, làng K''Ho và đồi chè Cầu Đất',
        'FTOWN 1: Đêm rằm Phố Hội: Chùa Cầu, Hội quán & hoa đăng sông Hoài'
    ];

    v_title           TEXT;
    v_tour            RECORD;
    v_slot_id         BIGINT;
    v_price           NUMERIC(14,2);
    v_booking_id      BIGINT;
    v_booking_code    TEXT;
    v_txn_ref         TEXT;
    v_now             TIMESTAMPTZ := NOW();
    v_idx             INT := 0;
BEGIN
    SELECT id, COALESCE(NULLIF(TRIM(full_name), ''), 'Tourist 1')
    INTO v_user_id, v_user_name
    FROM users
    WHERE LOWER(TRIM(email)) = LOWER(v_target_email)
    LIMIT 1;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Không tìm thấy tài khoản % trong bảng users!', v_target_email;
    END IF;

    RAISE NOTICE 'Đang tạo đơn cho user_id=% (%) — ngày trải nghiệm: %',
        v_user_id, v_target_email, v_experience_date;

    FOREACH v_title IN ARRAY v_tour_titles LOOP
        v_idx := v_idx + 1;

        SELECT t.tour_id, t.title
        INTO v_tour
        FROM tours t
        WHERE t.deleted = FALSE
          AND LOWER(TRIM(t.title)) = LOWER(TRIM(v_title))
        ORDER BY t.tour_id DESC
        LIMIT 1;

        IF v_tour.tour_id IS NULL THEN
            RAISE WARNING '[#%] KHÔNG TÌM THẤY TOUR: "%"', v_idx, v_title;
            CONTINUE;
        END IF;

        -- Bỏ qua nếu tourist1 đã có đơn CONFIRMED cho tour này vào đúng ngày trải nghiệm
        IF EXISTS (
            SELECT 1
            FROM bookings b
            WHERE b.tourist_id = v_user_id
              AND b.tour_id = v_tour.tour_id
              AND b.experience_date = v_experience_date
              AND b.status IN ('CONFIRMED', 'COMPLETED')
        ) THEN
            RAISE NOTICE '[#%] Đã có đơn CONFIRMED/COMPLETED cho tour_id=% ("%") ngày % — bỏ qua.',
                v_idx, v_tour.tour_id, v_tour.title, v_experience_date;
            CONTINUE;
        END IF;

        -- 1. Đảm bảo có tour_slots cho ngày 27/11 (tạo mới nếu tour chưa có slot ngày này)
        INSERT INTO tour_slots (tour_id, slot_date, capacity, booked_count, status, created_at)
        VALUES (v_tour.tour_id, v_experience_date, 30, 0, 'OPEN', v_now)
        ON CONFLICT (tour_id, slot_date) DO NOTHING;

        SELECT id INTO v_slot_id
        FROM tour_slots
        WHERE tour_id = v_tour.tour_id
          AND slot_date = v_experience_date;

        -- Tăng booked_count (nếu đầy thì nới capacity để không vi phạm ràng buộc)
        UPDATE tour_slots
        SET capacity = GREATEST(capacity, booked_count + 1),
            booked_count = booked_count + 1,
            status = 'OPEN'
        WHERE id = v_slot_id;

        -- 2. Lấy giá Người lớn của tour (mặc định 500.000đ nếu chưa cấu hình)
        SELECT COALESCE(
            (SELECT tp.price FROM tour_prices tp WHERE tp.tour_id = v_tour.tour_id AND tp.guest_type = 'ADULT' LIMIT 1),
            500000
        ) INTO v_price;

        v_booking_code := 'JGTEST2711' || LPAD(v_tour.tour_id::TEXT, 5, '0') || v_idx::TEXT;
        v_txn_ref := 'TXN2711' || LPAD(v_tour.tour_id::TEXT, 5, '0') || v_idx::TEXT || EXTRACT(EPOCH FROM v_now)::BIGINT::TEXT;

        -- 3. Tạo Booking trạng thái CONFIRMED (đã thanh toán)
        INSERT INTO bookings (
            booking_code, tourist_id, tour_id, experience_date,
            total_amount, discount_amount, currency, status,
            created_at, payment_deadline, paid_at, confirmed_at, updated_at, slot_count
        )
        VALUES (
            v_booking_code, v_user_id, v_tour.tour_id, v_experience_date,
            v_price, 0, 'VND', 'CONFIRMED',
            v_now, v_now + INTERVAL '10 minutes', v_now, v_now, v_now, 1
        )
        RETURNING id INTO v_booking_id;

        -- 4. Tạo hành khách (chính tourist1 là người đặt tour)
        INSERT INTO booking_passengers (
            booking_id, full_name, birth_date, gender, email,
            guest_type, price, counts_toward_slot, is_booking_customer,
            linked_user_id, status, attendance_status, created_at, updated_at
        )
        VALUES (
            v_booking_id, v_user_name, DATE '1998-01-01', 'MALE', v_target_email,
            'ADULT', v_price, TRUE, TRUE,
            v_user_id, 'ACTIVE', 'UNMARKED', v_now, v_now
        );

        -- 5. Tạo bản ghi giữ chỗ (booking_slot_holds)
        INSERT INTO booking_slot_holds (
            booking_id, tour_slot_id, slot_type, slot_date,
            slot_count, released, held_at
        )
        VALUES (
            v_booking_id, v_slot_id, 'TOUR', v_experience_date,
            1, FALSE, v_now
        );

        -- 6. Tạo bản ghi thanh toán SUCCESS để Web & Mobile xác nhận đã trả tiền thật
        INSERT INTO payments (
            booking_id, txn_ref, vnp_transaction_no, bank_code, card_type,
            method, status, amount, currency,
            created_at, expires_at, paid_at, resolved_at,
            vnp_response_code, vnp_transaction_status, vnp_message,
            duplicate_payment, ipn_count, query_count, note, updated_at
        )
        VALUES (
            v_booking_id, v_txn_ref, 'VNP' || v_booking_id::TEXT, 'NCB', 'ATM',
            'VNPAY', 'SUCCESS', v_price, 'VND',
            v_now, v_now + INTERVAL '10 minutes', v_now, v_now,
            '00', '00', 'Seeded for 27/11 experience test',
            FALSE, 1, 0, 'Seed test 27/11', v_now
        );

        RAISE NOTICE '[#%] OK: booking_id=%, code=%, tour_id=% ("%"), price=%',
            v_idx, v_booking_id, v_booking_code, v_tour.tour_id, v_tour.title, v_price;
    END LOOP;
END $$;

COMMIT;

-- Kiểm tra kết quả sau khi chèn:
SELECT b.id AS booking_id,
       b.booking_code,
       b.status,
       b.experience_date,
       b.total_amount,
       t.tour_id,
       t.title
FROM bookings b
JOIN tours t ON t.tour_id = b.tour_id
JOIN users u ON u.id = b.tourist_id
WHERE LOWER(u.email) = 'tourist1@journeygo.com'
  AND b.experience_date = DATE '2026-11-27'
ORDER BY b.id DESC;
