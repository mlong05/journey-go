import { describe, expect, it } from "vitest";
import { optimizeImageUrl } from "./imageUrl";

describe("imageUrl — optimizeImageUrl", () => {
  it("chèn transform f_auto,q_auto,w_<width>,c_limit cho ảnh Cloudinary chưa tối ưu", () => {
    const url = "https://res.cloudinary.com/demo/image/upload/v1700000/tours/hoian.jpg";
    expect(optimizeImageUrl(url, 320)).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_320,c_limit/v1700000/tours/hoian.jpg",
    );
  });

  it("không chèn trùng transform nếu Cloudinary URL đã có tham số resize", () => {
    const url = "https://res.cloudinary.com/demo/image/upload/w_400,c_fill/v1700000/tours/hoian.jpg";
    expect(optimizeImageUrl(url, 320)).toBe(url);
  });

  it("hạ độ phân giải hợp lý cho ảnh Unsplash và Wikimedia thumbnail", () => {
    const unsplash = optimizeImageUrl("https://images.unsplash.com/photo-123?w=1200&q=80", 480);
    expect(unsplash).toContain("w=480");
    expect(unsplash).toContain("auto=format");

    const wiki = optimizeImageUrl(
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Chua_Linh_Ung.jpg/1200px-Chua_Linh_Ung.jpg",
      300,
    );
    expect(wiki).toContain("/330px-Chua_Linh_Ung.jpg");

    const wikiTiny = optimizeImageUrl(
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Chua_Linh_Ung.jpg/1200px-Chua_Linh_Ung.jpg",
      64,
    );
    expect(wikiTiny).toContain("/120px-Chua_Linh_Ung.jpg");

    // Không phóng to vượt quá kích thước thumbnail gốc
    const wikiKeep = optimizeImageUrl(
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Chua_Linh_Ung.jpg/1200px-Chua_Linh_Ung.jpg",
      1100,
    );
    expect(wikiKeep).toContain("/1200px-Chua_Linh_Ung.jpg");
  });

  it("giữ nguyên đường dẫn cục bộ hoặc URL nguồn khác", () => {
    expect(optimizeImageUrl("/image/hero/mucangchai.jpg", 400)).toBe("/image/hero/mucangchai.jpg");
    expect(optimizeImageUrl("https://example.com/pic.jpg", 400)).toBe("https://example.com/pic.jpg");
    expect(optimizeImageUrl("", 400)).toBe("");
  });
});
