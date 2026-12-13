import { describe, it, expect } from "vitest";
import {
  parseItineraryEntries,
  parseItineraryLines,
  serializeItineraryEntries,
} from "./itineraryFormat";

describe("itineraryFormat", () => {
  it("tự gộp dòng bị lỡ bấm Enter giữa câu vào mốc phía trên", () => {
    const raw = [
      "**07:30** Tập trung tại cổng chính **Dinh Độc Lập** (135 Nam Kỳ Khởi Nghĩa), tham",
      "quan phòng Khánh tiết, hầm chỉ huy, ngắm hiện vật xe tăng lịch sử.",
      "**09:30** Tản bộ qua Công viên 30/4 đến **Nhà thờ Đức Bà**.",
    ].join("\n");

    const lines = parseItineraryLines(raw);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "**07:30** Tập trung tại cổng chính **Dinh Độc Lập** (135 Nam Kỳ Khởi Nghĩa), tham quan phòng Khánh tiết, hầm chỉ huy, ngắm hiện vật xe tăng lịch sử.",
    );
    expect(lines[1]).toBe("**09:30** Tản bộ qua Công viên 30/4 đến **Nhà thờ Đức Bà**.");
  });

  it("tự gộp dòng khi lỡ xuống dòng ngay giữa cặp dấu **in đậm**", () => {
    const raw = "**09:30** Tham quan **Bưu\nđiện Trung tâm Sài Gòn**, ngắm bản đồ cổ.";
    expect(parseItineraryLines(raw)).toEqual([
      "**09:30** Tham quan **Bưu điện Trung tâm Sài Gòn**, ngắm bản đồ cổ.",
    ]);
  });

  it("parse và serialize 2 chiều chuẩn tương thích backend", () => {
    const raw = [
      "**07:30** Tập trung tại cổng chính **Dinh Độc Lập**",
      "**11:00** Kết thúc chương trình",
    ].join("\n");

    const entries = parseItineraryEntries(raw);
    expect(entries).toEqual([
      { time: "07:30", text: "Tập trung tại cổng chính **Dinh Độc Lập**" },
      { time: "11:00", text: "Kết thúc chương trình" },
    ]);

    expect(serializeItineraryEntries([
      { time: "07:30", text: "Tập trung tại cổng chính\n**Dinh Độc Lập**" },
      { time: "", text: "Nghỉ trưa tự do" },
    ])).toBe("**07:30** Tập trung tại cổng chính **Dinh Độc Lập**\nNghỉ trưa tự do");
  });
});
