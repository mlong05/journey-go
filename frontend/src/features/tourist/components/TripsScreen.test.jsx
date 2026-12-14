import { describe, it, expect } from "vitest";
import { refundStateOf, refundStateForList, tripGroupOf } from "@/features/tourist/components/TripsScreen";

describe("TripsScreen — phân loại trạng thái hoàn tiền & tab chuyến đi", () => {
  const TODAY = "2026-12-15";

  it("yêu cầu hoàn bị REJECTED / FAILED / CANCELLED KHÔNG chuyển đơn CONFIRMED khỏi tab 'Đã mua'", () => {
    for (const status of ["REJECTED", "FAILED", "CANCELLED"]) {
      const state = refundStateOf({ status });
      expect(state).toBe("none");
      expect(
        tripGroupOf({ status: "CONFIRMED", experienceDate: "2026-12-25" }, TODAY, state)
      ).toBe("purchased");
    }
  });

  it("hoàn chênh lệch PASSENGER_CHANGE và hoàn thanh toán trùng DUPLICATE_PAYMENT giữ đơn ở tab 'Đã mua'", () => {
    expect(refundStateOf({ status: "REFUNDED", refundSource: "PASSENGER_CHANGE" })).toBe("none");
    expect(refundStateOf({ status: "PENDING_REVIEW", refundSource: "DUPLICATE_PAYMENT" })).toBe("none");
  });

  it("refundStateForList không bị DUPLICATE_PAYMENT mới hơn che khuất trạng thái REFUNDED của hoàn hủy tour", () => {
    const list = [
      { id: 1, status: "REFUNDED", refundSource: null, createdAt: "2026-12-10T10:00:00Z" },
      { id: 2, status: "REFUNDED", refundSource: "DUPLICATE_PAYMENT", createdAt: "2026-12-11T10:00:00Z" },
    ];
    expect(refundStateForList(list)).toBe("resolved");
    expect(
      tripGroupOf({ status: "CANCELLED", experienceDate: "2026-12-25" }, TODAY, refundStateForList(list))
    ).toBe("refunded");
  });

  it("refund đang PENDING_REVIEW (kể cả LATE_PAYMENT_NO_CAPACITY trên đơn EXPIRED) nằm ở nhóm 'refunding'", () => {
    const list = [{ id: 3, status: "PENDING_REVIEW", refundSource: "LATE_PAYMENT_NO_CAPACITY" }];
    expect(refundStateForList(list)).toBe("processing");
    expect(
      tripGroupOf({ status: "EXPIRED", experienceDate: "2026-12-25" }, TODAY, refundStateForList(list))
    ).toBe("refunding");
  });
});
