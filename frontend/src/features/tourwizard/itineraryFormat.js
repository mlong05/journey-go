/**
 * Tiện ích chuẩn hóa, phân tách và ghép nội dung lịch trình theo mốc thời gian.
 *
 * Định dạng lưu trữ ở backend vẫn giữ nguyên chuỗi `content` (mỗi mốc một dòng,
 * vd. "**07:30** Tập trung tại cổng chính **Dinh Độc Lập**...") để tương thích
 * 100% với API, ứng dụng mobile, nhập Excel và các tour cũ.
 */

const TIME_PREFIX_RE = /^(?:\*\*([^*]{1,24})\*\*\s+|(\d{1,2}[:hH]\d{2}(?:\s*[-–]\s*\d{1,2}[:hH]\d{2})?)\s*[:–-]?\s+)/;
const LOWERCASE_START_RE = /^\p{Ll}/u;

/** Đếm số lần xuất hiện dấu `**` trong chuỗi (lẻ ⇒ đang mở in đậm chưa đóng). */
const hasUnclosedBold = (s) => ((String(s).match(/\*\*/g) || []).length % 2) === 1;

/**
 * Tách nội dung lịch trình thành từng mốc sạch:
 *  • Bỏ gạch đầu dòng thừa ("-", "•", "* ") nhưng giữ nguyên "**in đậm**".
 *  • Tự động gộp dòng bị lỡ bấm Enter giữa câu (dòng bắt đầu bằng chữ thường
 *    không có mốc giờ, hoặc dòng trước đang mở dở `**`) vào mốc ngay phía trên.
 */
export function parseItineraryLines(content) {
  const rawLines = String(content || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-•]\s+|\*\s+)/, "").trim())
    .filter(Boolean);

  if (rawLines.length <= 1) return rawLines;

  const merged = [];
  for (const line of rawLines) {
    if (merged.length > 0) {
      const prev = merged[merged.length - 1];
      const startsWithMilestone = TIME_PREFIX_RE.test(line);
      const isAccidentalWrap =
        hasUnclosedBold(prev) ||
        (!startsWithMilestone && LOWERCASE_START_RE.test(line));

      if (isAccidentalWrap) {
        merged[merged.length - 1] = `${prev} ${line}`.replace(/\s{2,}/g, " ");
        continue;
      }
    }
    merged.push(line);
  }
  return merged;
}

/**
 * Chuyển chuỗi `content` thành danh sách mốc `{ time, text }` để sửa trực quan.
 */
export function parseItineraryEntries(content) {
  const lines = parseItineraryLines(content);
  return lines.map((line) => {
    const boldTime = line.match(/^\*\*([^*]{1,24})\*\*\s+(.*)$/);
    if (boldTime) {
      return { time: boldTime[1].trim(), text: boldTime[2].trim() };
    }
    const plainTime = line.match(/^(\d{1,2}[:hH]\d{2}(?:\s*[-–]\s*\d{1,2}[:hH]\d{2})?)\s*[:–-]?\s+(.*)$/);
    if (plainTime) {
      return { time: plainTime[1].trim(), text: plainTime[2].trim() };
    }
    return { time: "", text: line };
  });
}

/**
 * Ghép danh sách mốc `{ time, text }` ngược lại thành chuỗi `content` chuẩn.
 * Mọi xuống dòng bên trong mô tả của 1 mốc được chuẩn hóa thành khoảng trắng
 * để không bao giờ bị tách thành mốc lỗi ở web hoặc mobile.
 */
export function serializeItineraryEntries(entries) {
  return (entries || [])
    .map((e) => {
      const time = String(e?.time || "").replace(/\r?\n+/g, " ").replace(/\*\*/g, "").trim();
      const text = String(e?.text || "").replace(/\r?\n+/g, " ").replace(/\s{2,}/g, " ").trim();
      if (!time && !text) return "";
      if (time && text) return `**${time}** ${text}`;
      return time ? `**${time}**` : text;
    })
    .filter(Boolean)
    .join("\n");
}
