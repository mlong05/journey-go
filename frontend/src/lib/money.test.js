import { describe, it, expect } from "vitest";
import { personalRefundTier, refundAmountForReasonAt } from "@/lib/money";

describe("Chính sách hoàn tiền 3 bậc (UTC+7 / Asia/Ho_Chi_Minh)", () => {
  // Ngày khởi hành: 2026-12-20 00:00:00+07:00 = 2026-12-19T17:00:00Z
  const EXP_DATE = "2026-12-20";

  it("hủy từ 7 ngày (168 giờ) trở lên ⇒ bậc EARLY (80%)", () => {
    // 2026-12-12 10:00+07:00 (còn > 7 ngày)
    const reqAt = "2026-12-12T03:00:00Z";
    const tier = personalRefundTier(EXP_DATE, reqAt);
    expect(tier.id).toBe("EARLY");
    expect(tier.rate).toBe(0.8);
    expect(refundAmountForReasonAt(1_000_000, "PERSONAL", {}, EXP_DATE, reqAt)).toBe(800_000);
  });

  it("hủy trong khoảng 72 giờ đến dưới 7 ngày ⇒ bậc MID (50%)", () => {
    // 2026-12-15 10:00+07:00 (còn ~4.5 ngày)
    const reqAt = "2026-12-15T03:00:00Z";
    const tier = personalRefundTier(EXP_DATE, reqAt);
    expect(tier.id).toBe("MID");
    expect(tier.rate).toBe(0.5);
    expect(refundAmountForReasonAt(1_000_000, "PERSONAL", {}, EXP_DATE, reqAt)).toBe(500_000);
  });

  it("hủy trong vòng dưới 72 giờ trước 00:00 UTC+7 ngày đi ⇒ bậc LATE (0%)", () => {
    // 2026-12-18 10:00+07:00 (còn 38 giờ < 72 giờ)
    const reqAt = "2026-12-18T03:00:00Z";
    const tier = personalRefundTier(EXP_DATE, reqAt);
    expect(tier.id).toBe("LATE");
    expect(tier.rate).toBe(0);
    expect(refundAmountForReasonAt(1_000_000, "PERSONAL", {}, EXP_DATE, reqAt)).toBe(0);
  });

  it("PLATFORM_FAULT / PROVIDER_FAULT hoàn 100%, FORCE_MAJEURE hoàn 0%", () => {
    const reqAt = "2026-12-19T10:00:00Z";
    expect(refundAmountForReasonAt(1_000_000, "PLATFORM_FAULT", {}, EXP_DATE, reqAt)).toBe(1_000_000);
    expect(refundAmountForReasonAt(1_000_000, "PROVIDER_FAULT", {}, EXP_DATE, reqAt)).toBe(1_000_000);
    expect(refundAmountForReasonAt(1_000_000, "FORCE_MAJEURE", {}, EXP_DATE, reqAt)).toBe(0);
  });
});
