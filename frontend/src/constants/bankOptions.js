/**
 * Danh sách ngân hàng kèm MÃ VIẾT TẮT — dùng cho ô chọn "Tên ngân hàng" có
 * tìm kiếm (gõ "V" ⇒ ra "VCB", gõ "tech" ⇒ ra "TECHCOMBANK").
 *
 * ── Vì sao không dùng {@link BANKS} (mảng chuỗi) ──
 * `BANKS` chỉ có tên đầy đủ ("Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)")
 * ⇒ không có mã ngắn để gõ nhanh, và không có nhãn hiển thị gọn trong dropdown.
 * Ở đây mỗi ngân hàng có:
 *   • `code` — mã viết tắt (VCB, BIDV, ACB…) dùng để tìm nhanh,
 *   • `name` — tên gọn hiển thị trong dropdown,
 *   • `value` — tên đầy đủ gửi lên backend (Admin đọc dễ hiểu khi chuyển khoản).
 *
 * Danh sách này GIỮ NGUYÊN với `mobile/lib/core/constants/bank_list.dart`
 * ⇒ web và mobile cho ra cùng một danh sách ngân hàng.
 */

/** Một ngân hàng trong dropdown. */
export const BANK_OPTIONS = [
  { code: "VCB", name: "Vietcombank", value: "Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)" },
  { code: "VTB", name: "VietinBank", value: "Ngân hàng TMCP Công thương Việt Nam (VietinBank)" },
  { code: "BIDV", name: "BIDV", value: "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV)" },
  { code: "BVH", name: "Bảo Việt", value: "Ngân hàng TMCP Bảo Việt" },
  { code: "VPB", name: "VPBank", value: "Ngân hàng TMCP Việt Nam Thương Tín (VPBank)" },
  { code: "MBB", name: "MB Bank", value: "Ngân hàng TMCP Quân đội (MB Bank)" },
  { code: "ACB", name: "ACB", value: "Ngân hàng TMCP Á Châu (ACB)" },
  { code: "TPB", name: "TPBank", value: "Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh (TPBank)" },
  { code: "TCB", name: "Techcombank", value: "Ngân hàng TMCP Kỹ thuật Việt Nam (Techcombank)" },
  { code: "VIB", name: "VIB", value: "Ngân hàng TMCP Quốc tế Việt Nam (VIB)" },
  { code: "HDB", name: "HDBank", value: "Ngân hàng TMCP Phát triển TP. Hồ Chí Minh (HDBank)" },
  { code: "SHB", name: "SHB", value: "Ngân hàng TMCP Sài Gòn - Hà Nội (SHB)" },
  { code: "EIB", name: "Eximbank", value: "Ngân hàng TMCP Xuất nhập khẩu Việt Nam (Eximbank)" },
  { code: "MSB", name: "MSB", value: "Ngân hàng TMCP Hàng Hải Việt Nam (MSB)" },
  { code: "OCB", name: "OCB", value: "Ngân hàng TMCP Đông Á Việt Nam (OCB)" },
  { code: "LPB", name: "LPBank", value: "Ngân hàng TMCP Bưu điện Liên Việt (LPBank)" },
  { code: "CTB", name: "CTBank", value: "Ngân hàng TMCP Công thương Việt Nam (CTBank)" },
  { code: "PGB", name: "PGBank", value: "Ngân hàng TMCP Đầu tư và Phát triển (PGBank)" },
  { code: "AGR", name: "Agribank", value: "Ngân hàng Nông nghiệp và Thực phẩm Việt Nam (Agribank)" },
  { code: "NCB", name: "NCB", value: "Ngân hàng TMCP Quốc tế Bắc Á (NCB)" },
  { code: "IB", name: "IB", value: "Ngân hàng Quốc tế (IB)" },
  { code: "DAB", name: "Đông Á Bank", value: "Ngân hàng TMCP Đông Á (DongA Bank)" },
];

/**
 * Bỏ dấu tiếng Việt + ký tự đặc biệt, chuyển về chữ thường.
 * Giữ lại khoảng trắng để "viet combank" vẫn so khớp "Vietcombank".
 */
export function normalizeBankText(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Xếp hạng ngân hàng theo mức độ khớp với từ khoá.
 * Số nhỏ = khớp tốt hơn.
 */
function scoreBank(option, query) {
  const code = normalizeBankText(option.code);
  const name = normalizeBankText(option.name);
  const value = normalizeBankText(option.value);
  if (code === query) return 0;
  if (code.startsWith(query)) return 1;
  if (name === query) return 2;
  if (name.startsWith(query)) return 3;
  if (name.includes(query)) return 4;
  if (value.includes(query)) return 5;
  return -1;
}

/**
 * Lọc danh sách ngân hàng theo từ khoá (mã, tên gọn hoặc tên đầy đủ).
 *
 * @param {string} query từ khoá người dùng gõ
 * @param {Array<{code: string, name: string, value: string}>} [options]
 * @returns {Array} các ngân hàng khớp, tốt nhất đứng đầu
 */
export function filterBankOptions(query, options = BANK_OPTIONS) {
  const q = normalizeBankText(query);
  if (!q) return options;
  return options
    .map((option) => ({ option, score: scoreBank(option, q) }))
    .filter((row) => row.score >= 0)
    .sort((a, b) => a.score - b.score)
    .map((row) => row.option);
}

/**
 * Tìm một ngân hàng theo tên đầy đủ đã lưu (VD khi mở lại form cũ).
 *
 * @param {string} value tên ngân hàng đầy đủ
 * @param {Array} [options]
 * @returns {object|null}
 */
export function findBankOption(value, options = BANK_OPTIONS) {
  if (!value) return null;
  const target = normalizeBankText(value);
  return (
    options.find((o) => normalizeBankText(o.value) === target) ??
    options.find((o) => normalizeBankText(o.name) === target) ??
    options.find((o) => normalizeBankText(o.code) === target) ??
    null
  );
}
