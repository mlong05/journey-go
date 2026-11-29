-- =====================================================================================
--  V76 - Idempotency khoản điều chỉnh tài chính (BUG-FIN-04)
--
--  MUC DO:
--    `FinancialAdjustmentService.createAdjustmentForRefund` tạo khoản điều chỉnh
--    (phiếu trừ doanh thu đối tác) cho mỗi Refund phát sinh SAU khi Settlement đã
--    duyệt. Trước đây hàm này KHÔNG idempotent: nếu được gọi lại (retry, replay
--    sự kiện, admin bấm 2 lần) ⇒ tạo 2 phiếu trừ tiền TRÙNG NHAU ⇒ sai sổ
--    sách doanh thu.
--
--    ⇒ Thêm UNIQUE constraint theo (refund_request_id, provider_profile_id):
--      • 1 Refund × 1 đối tác ⇒ chỉ có DUY NHẤT 1 khoản điều chỉnh.
--      • 1 Refund × N đối tác ⇒ N khoản điều chỉnh (mỗi đối tác 1 dòng).
--
--    Cột `refund_request_id` có thể NULL (khoản điều chỉnh thủ công của Admin) —
--    trong PostgreSQL, NULL trong UNIQUE không bị coi là trùng nhau ⇒ các dòng
--    thủ công vẫn tạo được vô hạn. Đây là hành vi mong muốn.
--
--  Idempotent: dùng DO $$ để chỉ tạo constraint khi chưa có.
--  LƯU Ý: trước khi tạo constraint, cần DỌN dữ liệu trùng (nếu có) do các
--  lần gọi lặp trước đây — giữ lại bản ghi CŨ NHẤT, xoá các bản ghi thừa.
-- =====================================================================================

-- ── 1. Dọn dữ liệu trùng (giữ bản ghi đầu tiên theo id) ──────────────────────────
-- Chỉ áp dụng cho các cặp (refund_request_id, provider_profile_id) bị trùng.
-- GIỮ bản ghi có id NHỎ NHẤT (bản ghi tạo đầu tiên — hợp lệ nhất).
DELETE FROM financial_adjustments fa
    USING financial_adjustments fb
    WHERE fa.refund_request_id IS NOT NULL
      AND fb.refund_request_id IS NOT NULL
      AND fa.refund_request_id = fb.refund_request_id
      AND fa.provider_profile_id = fb.provider_profile_id
      AND fa.id > fb.id;

-- ── 2. Unique constraint (refund_request_id, provider_profile_id) ─────────────────
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uk_fin_adj_refund_provider'
          AND conrelid = 'financial_adjustments'::regclass
    ) THEN
        ALTER TABLE financial_adjustments
            ADD CONSTRAINT uk_fin_adj_refund_provider
            UNIQUE (refund_request_id, provider_profile_id);
    END IF;
END $$;
