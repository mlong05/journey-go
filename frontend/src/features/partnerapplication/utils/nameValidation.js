const REPRESENTATIVE_NAME_PATTERN = /^[\p{L}\s'.-]+$/u;
const POSITION_OTHER_PATTERN = /^[\p{L}\s'.,/()-]+$/u;
const UNICODE_LETTER_PATTERN = /\p{L}/gu;

export const REPRESENTATIVE_NAME_MAX_LENGTH = 150;
export const REPRESENTATIVE_NAME_MIN_LETTERS = 2;
export const POSITION_OTHER_MAX_LENGTH = 100;

/**
 * Cắt khoảng trắng đầu/cuối và gom nhiều khoảng trắng liên tiếp thành một dấu cách.
 */
export function normalizeRepresentativeName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function hasAtLeastLetters(text, minLetters) {
  const letters = text.match(UNICODE_LETTER_PATTERN);
  return Boolean(letters && letters.length >= minLetters);
}

/**
 * Kiểm tra họ tên người đại diện: chỉ chứa chữ cái Unicode, khoảng trắng và dấu
 * `' . -`; không chứa chữ số hay ký tự đặc biệt; có tối thiểu 2 chữ cái
 * và tối đa 150 ký tự sau chuẩn hóa.
 */
export function isValidRepresentativeName(value) {
  const normalized = normalizeRepresentativeName(value);
  if (!normalized || normalized.length > REPRESENTATIVE_NAME_MAX_LENGTH) {
    return false;
  }
  if (!REPRESENTATIVE_NAME_PATTERN.test(normalized)) {
    return false;
  }
  return hasAtLeastLetters(normalized, REPRESENTATIVE_NAME_MIN_LETTERS);
}

/**
 * Chuẩn hóa tên chức vụ cụ thể (khi chọn "Khác").
 */
export function normalizePositionOther(value) {
  return normalizeRepresentativeName(value);
}

/**
 * Kiểm tra tên chức vụ cụ thể: tối đa 100 ký tự, không chứa số hay ký tự đặc biệt,
 * cho phép chữ cái Unicode, khoảng trắng và các dấu `' . , / ( ) -`, tối thiểu 2 chữ cái.
 */
export function isValidPositionOther(value) {
  const normalized = normalizePositionOther(value);
  if (!normalized || normalized.length > POSITION_OTHER_MAX_LENGTH) {
    return false;
  }
  if (!POSITION_OTHER_PATTERN.test(normalized)) {
    return false;
  }
  return hasAtLeastLetters(normalized, REPRESENTATIVE_NAME_MIN_LETTERS);
}
