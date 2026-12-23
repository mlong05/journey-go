/**
 * Tự động tối ưu URL ảnh theo kích thước hiển thị thực tế để giảm mạnh dung lượng tải & thời gian giải mã trên trình duyệt:
 * - Cloudinary: chèn `f_auto,q_auto,w_<width>,c_limit` (chỉ khi URL chưa có tham số resize).
 * - Unsplash: chuẩn hóa `w=<width>&q=75&auto=format`.
 * - Wikimedia Commons thumbnail: hạ độ phân giải `1200px` xuống mức cần thiết cho thumbnail nhỏ.
 * Các nguồn khác giữ nguyên URL gốc an toàn.
 */
export function optimizeImageUrl(rawUrl, width = 640) {
  if (typeof rawUrl !== "string") return rawUrl || "";
  const url = rawUrl.trim();
  if (!url || !/^https?:\/\//i.test(url)) return url;

  const targetW = Math.max(64, Math.min(1600, Math.round(Number(width) || 640)));

  // 1. Cloudinary: https://res.cloudinary.com/<cloud>/image/upload/v123/path.jpg
  if (/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//i.test(url)) {
    const marker = "/image/upload/";
    const idx = url.toLowerCase().indexOf(marker);
    if (idx !== -1) {
      const rest = url.slice(idx + marker.length);
      // Nếu đã có transform (vd w_400, c_fill, f_auto...) thì giữ nguyên để không làm hỏng URL sẵn có
      const firstSeg = rest.split("/")[0] || "";
      const hasTransform = /(^|,)(w_|h_|c_|f_|q_|dpr_|ar_)/.test(firstSeg);
      if (!hasTransform) {
        return `${url.slice(0, idx + marker.length)}f_auto,q_auto,w_${targetW},c_limit/${rest}`;
      }
    }
    return url;
  }

  // 2. Unsplash: https://images.unsplash.com/photo-...?w=1200&q=80
  if (/^https:\/\/images\.unsplash\.com\//i.test(url)) {
    try {
      const parsed = new URL(url);
      const currentW = Number(parsed.searchParams.get("w") || 0);
      if (!currentW || currentW > targetW) {
        parsed.searchParams.set("w", String(targetW));
      }
      if (!parsed.searchParams.get("auto")) {
        parsed.searchParams.set("auto", "format");
      }
      parsed.searchParams.set("q", String(targetW <= 320 ? 70 : 78));
      return parsed.toString();
    } catch {
      return url;
    }
  }

  // 3. Wikimedia Commons thumbnail: .../thumb/a/ab/File.jpg/1200px-File.jpg
  if (/^https:\/\/upload\.wikimedia\.org\/.*\/thumb\//i.test(url)) {
    return url.replace(/\/(\d+)px-([^/]+)$/i, (full, pxStr, rest) => {
      const currentPx = Number(pxStr);
      if (!Number.isFinite(currentPx) || currentPx <= targetW) return full;
      // BẮT BUỘC dùng đúng bậc chuẩn $wgThumbnailSteps của Wikimedia production;
      // các cỡ tùy ý như 240px/320px/480px/640px có thể bị upload.wikimedia.org trả 400/429.
      const buckets = [120, 250, 330, 500, 960, 1280];
      const snapped = buckets.find((b) => b >= targetW) || currentPx;
      if (snapped >= currentPx) return full;
      return `/${snapped}px-${rest}`;
    });
  }

  return url;
}
