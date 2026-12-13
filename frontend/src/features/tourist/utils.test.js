import { describe, it, expect } from "vitest";
import { durationLabel } from "./utils";

const MESSAGES = {
  "duration.dayTrip": "Trong ngày",
  "duration.daysNights": ({ days, nights }) => `${days} ngày ${nights} đêm`,
};

const t = (key, params = {}) => {
  const entry = MESSAGES[key];
  return typeof entry === "function" ? entry(params) : entry || key;
};

describe("durationLabel", () => {
  it("luôn hiển thị 'Trong ngày' cho tour trong ngày kể cả khi có durationMinutes", () => {
    expect(durationLabel(t, { tourFormat: "DAY_TRIP", durationMinutes: 210 })).toBe("Trong ngày");
    expect(durationLabel(t, { tourFormat: "DAY_TRIP", durationMinutes: 390 })).toBe("Trong ngày");
    expect(durationLabel(t, { tourFormat: "DAY_TRIP", durationMinutes: null })).toBe("Trong ngày");
    expect(durationLabel(t, { durationDays: 1, durationMinutes: 180 })).toBe("Trong ngày");
  });

  it("hiển thị số ngày và đêm cho tour nhiều ngày", () => {
    expect(durationLabel(t, { tourFormat: "MULTI_DAY", durationDays: 2, durationNights: 1 })).toBe("2 ngày 1 đêm");
    expect(durationLabel(t, { tourFormat: "MULTI_DAY", durationDays: 3 })).toBe("3 ngày 2 đêm");
    expect(durationLabel(t, { durationDays: 3 })).toBe("3 ngày 2 đêm");
  });
});
