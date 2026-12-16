/**
 * Tiện ích tạo file mẫu & nhập danh sách hành khách từ Excel (.xlsx / .csv) tại trang Checkout.
 *
 * Dùng cho đoàn đông (> 3 hành khách: 18, 20, 50 khách…) để du khách tải đúng file mẫu theo
 * cơ cấu loại khách đã chọn, điền thông tin rồi nhập lại vào form kèm kiểm tra chặt mọi ngoại lệ.
 */

import { ageAt, todayIso } from "../utils";

export const EXCEL_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const IDENTITY_REQUIRED_MIN_AGE = 14;
const IDENTITY_REGEX = /^(\d{12}|(?=.*[A-Z])[A-Z0-9]{6,20})$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME_LENGTH = 200;

const normalizeIdentity = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();

/** Bỏ dấu tiếng Việt + viết thường + gộp khoảng trắng để khớp tiêu đề / giá trị linh hoạt. */
function normalizeKey(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Chống Excel formula injection khi xuất giá trị văn bản ra file mẫu. */
function safeExcelText(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

/** Đọc giá trị thuần từ 1 ô ExcelJS (xử lý richText, formula, hyperlink, Date, số, lỗi công thức). */
function unwrapCellValue(raw) {
  if (raw == null) return "";
  if (raw instanceof Date) return raw;
  if (typeof raw === "object") {
    if ("error" in raw) return { __formulaError: String(raw.error || "#ERROR!") };
    if (Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part?.text || "").join("");
    }
    if ("result" in raw && raw.result !== undefined) {
      return unwrapCellValue(raw.result);
    }
    if (typeof raw.text === "string") return raw.text;
    if (typeof raw.hyperlink === "string") return raw.text || raw.hyperlink;
  }
  return raw;
}

/** Định dạng `YYYY-MM-DD` → `DD/MM/YYYY` để người dùng dễ đọc trong file mẫu Excel. */
function isoToVnDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Kiểm tra ngày lịch có thực sự tồn tại (chặn 31/02, 29/02 năm không nhuận…). */
function buildValidatedIsoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Chuẩn hóa nhiều kiểu ngày sinh từ Excel về `YYYY-MM-DD`:
 * - Date object (ExcelJS trả về khi ô định dạng Date)
 * - Số serial Excel (VD: 36841 → 2000-11-11)
 * - Chuỗi `DD/MM/YYYY`, `D/M/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`
 * - Chuỗi ISO `YYYY-MM-DD`, `YYYY/MM/DD`
 */
export function parseExcelBirthDate(raw) {
  if (raw == null || raw === "") return { iso: "", empty: true, invalid: false };
  if (typeof raw === "object" && raw.__formulaError) {
    return { iso: "", empty: false, invalid: true, rawDisplay: raw.__formulaError };
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    // ExcelJS tạo Date theo UTC cho ngày lịch trong worksheet
    const iso = buildValidatedIsoDate(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
    return iso
      ? { iso, empty: false, invalid: false }
      : { iso: "", empty: false, invalid: true, rawDisplay: raw.toISOString().slice(0, 10) };
  }

  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Excel serial date (epoch 1899-12-30, hỗ trợ mốc năm 1900–2100)
    if (raw >= 1 && raw <= 73415) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000;
      const dt = new Date(utcMs);
      const iso = buildValidatedIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      if (iso) return { iso, empty: false, invalid: false };
    }
    return { iso: "", empty: false, invalid: true, rawDisplay: String(raw) };
  }

  const text = String(raw).trim().replace(/^'/, "");
  if (!text) return { iso: "", empty: true, invalid: false };

  // ISO: YYYY-MM-DD hoặc YYYY/MM/DD (có thể kèm phần giờ)
  const isoMatch = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const iso = buildValidatedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return iso
      ? { iso, empty: false, invalid: false }
      : { iso: "", empty: false, invalid: true, rawDisplay: text };
  }

  // Việt Nam: DD/MM/YYYY, D/M/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const vnMatch = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (vnMatch) {
    const iso = buildValidatedIsoDate(Number(vnMatch[3]), Number(vnMatch[2]), Number(vnMatch[1]));
    return iso
      ? { iso, empty: false, invalid: false }
      : { iso: "", empty: false, invalid: true, rawDisplay: text };
  }

  return { iso: "", empty: false, invalid: true, rawDisplay: text };
}

/** Chuẩn hóa giới tính từ tiếng Việt / tiếng Anh sang mã `MALE` | `FEMALE` | `OTHER`. */
export function parseExcelGender(raw) {
  if (raw == null || raw === "") return { code: "", empty: true, invalid: false };
  if (typeof raw === "object" && raw.__formulaError) {
    return { code: "", empty: false, invalid: true, rawDisplay: raw.__formulaError };
  }
  const key = normalizeKey(raw);
  if (!key) return { code: "", empty: true, invalid: false };
  if (["nam", "male", "m", "trai", "ong"].includes(key)) return { code: "MALE", empty: false, invalid: false };
  if (["nu", "female", "f", "gai", "ba"].includes(key)) return { code: "FEMALE", empty: false, invalid: false };
  if (["khac", "other", "o"].includes(key)) return { code: "OTHER", empty: false, invalid: false };
  return { code: "", empty: false, invalid: true, rawDisplay: String(raw).trim() };
}

/** Chuẩn hóa loại khách (VD: "Người lớn", "ADULT", "Trẻ em", "CHILD"…) sang mã `guestType`. */
export function parseExcelGuestType(raw, guestTypes = []) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "object" && raw.__formulaError) return null;
  const key = normalizeKey(raw);
  if (!key) return null;

  for (const g of guestTypes) {
    if (normalizeKey(g.type) === key || normalizeKey(g.label) === key) {
      return g.type;
    }
  }
  const aliases = {
    "nguoi lon": "ADULT",
    adult: "ADULT",
    "tre em": "CHILD",
    child: "CHILD",
    "tre nho": "TODDLER",
    toddler: "TODDLER",
    "em be": "INFANT",
    infant: "INFANT",
  };
  return aliases[key] || null;
}

/**
 * Chuẩn hóa số CCCD / Hộ chiếu từ ô Excel.
 * Phát hiện riêng trường hợp Excel lưu CCCD thành kiểu số làm mất số 0 ở đầu (VD: 11 chữ số
 * hoặc dạng khoa học `1.20001E+11`) để cảnh báo rõ cho người dùng.
 */
function parseExcelIdentity(raw) {
  if (raw == null || raw === "") {
    return { value: "", empty: true, lostLeadingZero: false, formulaError: false };
  }
  if (typeof raw === "object" && raw.__formulaError) {
    return { value: "", empty: false, lostLeadingZero: false, formulaError: true, rawDisplay: raw.__formulaError };
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const asStr = Math.trunc(raw).toString();
    // CCCD Việt Nam có 12 chữ số và rất hay bắt đầu bằng 0 (001..., 079...).
    // Nếu Excel chuyển thành số thì sẽ bị tụt còn 9–11 chữ số.
    if (/^\d{9,11}$/.test(asStr)) {
      return { value: asStr, empty: false, lostLeadingZero: true, formulaError: false, rawDisplay: String(raw) };
    }
    return { value: asStr, empty: false, lostLeadingZero: false, formulaError: false, rawDisplay: String(raw) };
  }
  const str = String(raw).trim().replace(/^'/, "");
  if (!str) return { value: "", empty: true, lostLeadingZero: false, formulaError: false };
  if (/^\d+(?:\.\d+)?e\+\d+$/i.test(str)) {
    return { value: str, empty: false, lostLeadingZero: true, formulaError: false, rawDisplay: str };
  }
  return { value: normalizeIdentity(str), empty: false, lostLeadingZero: false, formulaError: false, rawDisplay: str };
}

/** Bộ parser CSV chuẩn RFC-4180 (hỗ trợ dấu ngoặc kép, UTF-8 BOM, dấu `,` hoặc `;`). */
function parseCsvToMatrix(text) {
  const cleaned = String(text || "").replace(/^\uFEFF/, "");
  if (!cleaned.trim()) return [];
  // Tự nhận diện dấu phân cách `,` hoặc `;` (Excel tiếng Việt trên Windows hay xuất `;`)
  const firstLine = cleaned.split(/\r?\n/)[0] || "";
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";

  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\r") {
      // bỏ qua CR trong CRLF
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Ánh xạ tên cột (linh hoạt tiếng Việt / tiếng Anh) về khóa chuẩn. */
function mapHeaderToField(headerText) {
  const k = normalizeKey(headerText);
  if (!k) return null;
  if (k === "stt" || k === "no" || k === "so thu tu") return "stt";
  if (k.includes("loai khach") || k.includes("loai ve") || k.includes("guest type")) return "guestType";
  if (k.includes("ho va ten") || k.includes("ho ten") || k.includes("full name") || k === "ten") return "fullName";
  if (k.includes("ngay sinh") || k.includes("birth") || k === "dob") return "birthDate";
  if (k.includes("gioi tinh") || k.includes("gender")) return "gender";
  if (k.includes("email") || k.includes("thu dien tu")) return "email";
  if (k.includes("cccd") || k.includes("cmnd") || k.includes("ho chieu") || k.includes("passport") || k.includes("identity")) {
    return "identityNumber";
  }
  return null;
}

const REQUIRED_COLUMNS = [
  { key: "guestType", label: "Loại khách" },
  { key: "fullName", label: "Họ và tên" },
  { key: "birthDate", label: "Ngày sinh" },
  { key: "gender", label: "Giới tính" },
  { key: "email", label: "Email" },
  { key: "identityNumber", label: "Số CCCD / Hộ chiếu" },
];

const GENDER_VN = {
  MALE: "Nam",
  FEMALE: "Nữ",
  OTHER: "Khác",
};

/** Tìm dòng tiêu đề trong 5 dòng đầu của bảng tính. */
function detectHeaderRow(matrix) {
  const maxScan = Math.min(5, matrix.length);
  let best = { rowIndex: -1, colMap: {}, matchCount: 0 };

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r] || [];
    const colMap = {};
    row.forEach((cellVal, colIdx) => {
      const field = mapHeaderToField(cellVal);
      if (field && colMap[field] === undefined) {
        colMap[field] = colIdx;
      }
    });
    const matchCount = REQUIRED_COLUMNS.filter((c) => colMap[c.key] !== undefined).length;
    if (matchCount > best.matchCount) {
      best = { rowIndex: r, colMap, matchCount };
    }
  }
  return best;
}

/** Tóm tắt cơ cấu loại khách (VD: "15 Người lớn, 3 Trẻ em"). */
export function formatGuestBreakdown(passengers, guestTypes) {
  const counts = {};
  passengers.forEach((p) => {
    counts[p.guestType] = (counts[p.guestType] || 0) + 1;
  });
  return guestTypes
    .filter((g) => counts[g.type] > 0)
    .map((g) => `${counts[g.type]} ${g.label}`)
    .join(", ");
}

/**
 * Sinh file Excel mẫu (.xlsx) đúng số lượng và cơ cấu loại khách của đơn đang đặt.
 * Có sẵn định dạng Text (`@`) cho cột Ngày sinh & CCCD để Excel không làm mất số 0 đầu.
 */
export async function generatePassengerTemplateBuffer({
  passengers,
  guestTypes,
  experienceDate = "",
  tourTitle = "",
  bookerEmail = "",
}) {
  const excelModule = await import("exceljs");
  const ExcelJS = excelModule.default || excelModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "JourneyGo";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Danh sách hành khách", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: "STT", key: "stt", width: 7 },
    { header: "Loại khách (*)", key: "guestType", width: 17 },
    { header: "Họ và tên (*)", key: "fullName", width: 28 },
    { header: "Ngày sinh (*) (DD/MM/YYYY)", key: "birthDate", width: 25 },
    { header: "Giới tính (*)", key: "gender", width: 15 },
    { header: "Email (bắt buộc Người lớn)", key: "email", width: 30 },
    { header: "Số CCCD / Hộ chiếu (Người lớn >= 14 tuổi)", key: "identityNumber", width: 36 },
  ];

  // Định dạng hàng tiêu đề
  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF0D9488" } },
      bottom: { style: "thin", color: { argb: "FF0D9488" } },
      left: { style: "thin", color: { argb: "FF0D9488" } },
      right: { style: "thin", color: { argb: "FF0D9488" } },
    };
  });

  // Định dạng cột Ngày sinh & CCCD là Text (`@`) để Excel giữ nguyên số 0 đầu của CCCD
  sheet.getColumn("birthDate").numFmt = "@";
  sheet.getColumn("identityNumber").numFmt = "@";

  const typeLabelOf = (type) => guestTypes.find((g) => g.type === type)?.label || type;
  const allowedTypeLabels = guestTypes.map((g) => g.label).join(",");

  passengers.forEach((p, idx) => {
    const row = sheet.addRow({
      stt: idx + 1,
      guestType: typeLabelOf(p.guestType),
      fullName: safeExcelText(p.fullName || ""),
      birthDate: isoToVnDate(p.birthDate),
      gender: GENDER_VN[p.gender] || "Nam",
      email: p.guestType === "ADULT" ? safeExcelText(p.isBooker && bookerEmail ? bookerEmail : p.email || "") : "",
      identityNumber: p.guestType === "ADULT" ? safeExcelText(p.identityNumber || "") : "",
    });
    row.height = 22;
    row.getCell("stt").alignment = { vertical: "middle", horizontal: "center" };
    row.getCell("birthDate").numFmt = "@";
    row.getCell("identityNumber").numFmt = "@";

    // Gắn dropdown chọn nhanh trong Excel cho Giới tính & Loại khách
    row.getCell("gender").dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: ['"Nam,Nữ,Khác"'],
      showErrorMessage: true,
      errorTitle: "Giới tính không hợp lệ",
      error: "Vui lòng chọn Nam, Nữ hoặc Khác.",
    };
    if (allowedTypeLabels) {
      row.getCell("guestType").dataValidation = {
        type: "list",
        allowBlank: false,
        formulae: [`"${allowedTypeLabels}"`],
      };
    }

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      if (idx === 0 && p.isBooker) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0FDFA" } };
      }
    });
  });

  // Sheet 2: Hướng dẫn điền biểu mẫu
  const guide = workbook.addWorksheet("Hướng dẫn");
  guide.columns = [
    { header: "Mục", key: "k", width: 28 },
    { header: "Quy định chi tiết", key: "v", width: 74 },
  ];
  const guideHeader = guide.getRow(1);
  guideHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  guideHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };

  const breakdown = formatGuestBreakdown(passengers, guestTypes);
  const guideRows = [
    ["Tour đang đặt", tourTitle || "—"],
    ["Ngày khởi hành", isoToVnDate(experienceDate) || experienceDate || "—"],
    ["Tổng số hành khách", `${passengers.length} hành khách (${breakdown})`],
    ["Số lượng dòng", `Chỉ điền tối đa đúng ${passengers.length} hành khách và đúng cơ cấu loại khách đã chọn. Không tự ý thêm dòng vượt quá số lượng.`],
    ["Hành khách dòng 1", "Là Người đặt tour — Email luôn được giữ cố định theo tài khoản đang đăng nhập."],
    ["Định dạng Ngày sinh", "Nhập dạng DD/MM/YYYY (VD: 15/05/1998) hoặc YYYY-MM-DD (VD: 1998-05-15). Độ tuổi tính tại ngày khởi hành phải khớp loại khách."],
    ["Giới tính", "Nhập một trong 3 giá trị: Nam, Nữ, Khác."],
    ["Email", "Bắt buộc với Người lớn, không được trùng nhau giữa các hành khách trong cùng đơn. Trẻ em / Em bé để trống."],
    ["Số CCCD / Hộ chiếu", "Chỉ áp dụng với Người lớn: từ đủ 14 tuổi trở lên bắt buộc nhập (CCCD 12 số hoặc Hộ chiếu 6–20 ký tự), 12–13 tuổi không bắt buộc. Không được trùng nhau. Trẻ em / Em bé để trống. Giữ định dạng Text để không mất số 0 đầu."],
  ];
  guideRows.forEach(([k, v]) => {
    const r = guide.addRow({ k, v });
    r.getCell("k").font = { bold: true };
    r.getCell("v").alignment = { wrapText: true };
  });

  return workbook.xlsx.writeBuffer();
}

/** Tải file Excel mẫu trực tiếp về máy người dùng. */
export async function downloadPassengerTemplate({
  tourId,
  passengers,
  guestTypes,
  experienceDate,
  tourTitle,
  bookerEmail,
}) {
  const buffer = await generatePassengerTemplateBuffer({
    passengers,
    guestTypes,
    experienceDate,
    tourTitle,
    bookerEmail,
  });
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeDate = String(experienceDate || "tour").replace(/[^0-9-]/g, "");
  a.href = url;
  a.download = `danh-sach-hanh-khach-tour-${tourId || "jg"}-${safeDate}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Đọc mảng 2 chiều [rows][cols] từ file `.xlsx` hoặc `.csv`. */
async function readSpreadsheetMatrix(file) {
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".csv")) {
    const text = typeof file.text === "function"
      ? await file.text()
      : new TextDecoder("utf-8").decode(await file.arrayBuffer());
    return parseCsvToMatrix(text);
  }

  const arrayBuffer = await file.arrayBuffer();
  const excelModule = await import("exceljs");
  const ExcelJS = excelModule.default || excelModule;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);

  // Ưu tiên sheet "Danh sách hành khách", fallback về sheet đầu tiên có dữ liệu
  const sheet =
    workbook.worksheets.find((ws) => normalizeKey(ws.name).includes("hanh khach")) ||
    workbook.worksheets[0];
  if (!sheet) return [];

  const matrix = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const maxCol = Math.max(row.cellCount, row.actualCellCount, 7);
    const values = [];
    for (let c = 1; c <= maxCol; c++) {
      values.push(unwrapCellValue(row.getCell(c).value));
    }
    matrix.push(values);
  });
  return matrix;
}

/**
 * Đọc & kiểm tra toàn diện file Excel danh sách hành khách.
 *
 * Trả về:
 *  - `ok`: `true` nếu cấu trúc, số lượng và cơ cấu loại khách hợp lệ (có thể điền vào form).
 *  - `blockingErrors`: lỗi nghiêm trọng chặn hoàn toàn việc nhập (sai định dạng file, quá 5MB,
 *    thiếu cột, vượt quá số lượng khách đã chọn, sai cơ cấu loại khách, loại khách không hợp lệ).
 *  - `passengers`: danh sách hành khách mới đã ánh xạ đúng vào từng vị trí của đơn.
 *  - `rowErrors`: danh sách lỗi từng dòng (sai ngày sinh, sai tuổi, trùng email, trùng CCCD,
 *    thiếu CCCD >= 14 tuổi, CCCD mất số 0 đầu…) — vẫn cho điền để khách sửa trực tiếp trên web.
 *  - `warnings`: cảnh báo nhẹ (thiếu dòng so với tổng số khách, giữ nguyên email Người đặt).
 *  - `faultyIndexes`: danh sách chỉ số hành khách trên form đang có lỗi cần mở rộng để sửa.
 */
export async function parseAndValidatePassengerExcel({
  file,
  expectedPassengers,
  guestTypes,
  experienceDate,
  bookerEmail = "",
  today = todayIso(),
}) {
  const expectedCount = expectedPassengers.length;
  const fail = (blockingErrors) => ({
    ok: false,
    passengers: null,
    blockingErrors,
    rowErrors: [],
    warnings: [],
    faultyIndexes: [],
    importedCount: 0,
    expectedCount,
  });

  if (!file) {
    return fail(["Không tìm thấy file tải lên. Vui lòng chọn lại file Excel."]);
  }

  const fileName = String(file.name || "");
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".xls")) {
    return fail([
      "Định dạng Excel cũ (.xls) chưa được hỗ trợ. Vui lòng mở file và lưu lại dưới dạng .xlsx (hoặc dùng nút \"Tải mẫu\").",
    ]);
  }
  if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".csv")) {
    return fail([
      `Định dạng file "${fileName}" không hợp lệ. Chỉ chấp nhận file Excel (.xlsx) hoặc CSV (.csv).`,
    ]);
  }
  if (Number(file.size || 0) > EXCEL_MAX_FILE_BYTES) {
    return fail(["File tải lên vượt quá dung lượng tối đa 5 MB. Vui lòng kiểm tra lại."]);
  }

  let matrix;
  try {
    matrix = await readSpreadsheetMatrix(file);
  } catch {
    return fail([
      "Không đọc được file Excel. Vui lòng kiểm tra file không bị hỏng hoặc đặt mật khẩu và thử lại bằng file mẫu.",
    ]);
  }

  if (!matrix.length) {
    return fail(["File Excel trống, không có dữ liệu. Vui lòng điền thông tin theo file mẫu rồi tải lên."]);
  }

  const { rowIndex: headerRowIndex, colMap, matchCount } = detectHeaderRow(matrix);
  if (headerRowIndex < 0 || matchCount < 3) {
    return fail([
      "Cấu trúc file không khớp file mẫu JourneyGo (không tìm thấy dòng tiêu đề hợp lệ). Vui lòng bấm \"Tải mẫu\" để lấy đúng biểu mẫu.",
    ]);
  }

  const missingCols = REQUIRED_COLUMNS.filter((c) => colMap[c.key] === undefined).map((c) => c.label);
  if (missingCols.length > 0) {
    return fail([
      `File Excel đang thiếu các cột bắt buộc: ${missingCols.join(", ")}. Vui lòng dùng đúng file mẫu của hệ thống.`,
    ]);
  }

  // Lọc các dòng có dữ liệu thật (bỏ dòng trống & dòng khung mẫu chưa điền tên/ngày sinh/email/CCCD)
  const rawRecords = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const cells = matrix[r] || [];
    const excelRow = r + 1;
    const rawGuestType = cells[colMap.guestType];
    const rawFullName = cells[colMap.fullName];
    const rawBirthDate = cells[colMap.birthDate];
    const rawGender = cells[colMap.gender];
    const rawEmail = cells[colMap.email];
    const rawIdentity = cells[colMap.identityNumber];

    const hasUserData = [rawFullName, rawBirthDate, rawEmail, rawIdentity].some((v) => {
      if (v == null) return false;
      if (v instanceof Date) return true;
      if (typeof v === "object" && v.__formulaError) return true;
      return String(v).trim() !== "";
    });

    if (!hasUserData) continue;

    rawRecords.push({
      excelRow,
      rawGuestType,
      rawFullName,
      rawBirthDate,
      rawGender,
      rawEmail,
      rawIdentity,
    });
  }

  if (rawRecords.length === 0) {
    return fail([
      "File chưa có thông tin hành khách nào. Vui lòng điền họ tên, ngày sinh, email/CCCD vào file mẫu rồi tải lên.",
    ]);
  }

  // ── Kiểm tra chặn cứng: VƯỢT QUÁ TỔNG SỐ LƯỢNG HÀNH KHÁCH ĐÃ CHỌN ─────────
  if (rawRecords.length > expectedCount) {
    const excess = rawRecords.length - expectedCount;
    return fail([
      `File Excel có ${rawRecords.length} hành khách, vượt quá số lượng bạn đã chọn (${expectedCount} hành khách). Vui lòng xóa bớt ${excess} dòng thừa trong file hoặc quay lại trang tour để tăng số khách.`,
    ]);
  }

  // ── Kiểm tra chặn cứng: LOẠI KHÁCH HỢP LỆ & ĐÚNG CƠ CẤU ĐÃ CHỌN ──────────
  const expectedByType = {};
  expectedPassengers.forEach((p) => {
    expectedByType[p.guestType] = (expectedByType[p.guestType] || 0) + 1;
  });

  const actualByType = {};
  const blockingErrors = [];
  const parsedRecords = rawRecords.map((rec) => {
    const guestType = parseExcelGuestType(rec.rawGuestType, guestTypes);
    if (!guestType) {
      const display =
        rec.rawGuestType && typeof rec.rawGuestType === "object" && rec.rawGuestType.__formulaError
          ? rec.rawGuestType.__formulaError
          : String(rec.rawGuestType ?? "").trim() || "(để trống)";
      blockingErrors.push(
        `Dòng ${rec.excelRow}: Loại khách "${display}" không hợp lệ (chỉ nhập: ${guestTypes.map((g) => g.label).join(", ")}).`,
      );
    } else {
      actualByType[guestType] = (actualByType[guestType] || 0) + 1;
    }
    return { ...rec, guestType };
  });

  if (blockingErrors.length > 0) {
    return fail(blockingErrors);
  }

  const breakdownText = formatGuestBreakdown(expectedPassengers, guestTypes);
  Object.entries(actualByType).forEach(([type, count]) => {
    const allowed = expectedByType[type] || 0;
    if (count > allowed) {
      const label = guestTypes.find((g) => g.type === type)?.label || type;
      blockingErrors.push(
        `Cơ cấu loại khách không khớp đơn đặt: file có ${count} ${label} nhưng đơn chỉ chọn ${allowed} ${label} (đơn hiện tại: ${breakdownText}).`,
      );
    }
  });

  if (blockingErrors.length > 0) {
    return fail(blockingErrors);
  }

  // ── Ánh xạ từng dòng Excel vào đúng vị trí theo loại khách & validate chi tiết ──
  const nextPassengers = expectedPassengers.map((p) => ({
    ...p,
    fullName: p.isBooker ? p.fullName : "",
    birthDate: "",
    gender: "MALE",
    email: p.isBooker && bookerEmail ? bookerEmail : "",
    identityNumber: "",
  }));

  const slotsByType = {};
  nextPassengers.forEach((p, idx) => {
    (slotsByType[p.guestType] ||= []).push(idx);
  });

  const rowErrors = [];
  const warnings = [];
  const faultySet = new Set();
  const seenEmails = new Map(); // email -> excelRow
  const seenIds = new Map(); // idNum -> excelRow

  parsedRecords.forEach((rec) => {
    const targetIdx = slotsByType[rec.guestType]?.shift();
    if (targetIdx === undefined) return;
    const slot = nextPassengers[targetIdx];
    const meta = guestTypes.find((g) => g.type === rec.guestType);
    const markFault = (msg) => {
      rowErrors.push(`Dòng ${rec.excelRow}: ${msg}`);
      faultySet.add(targetIdx);
    };

    // 1. Họ và tên
    let fullName = "";
    if (rec.rawFullName && typeof rec.rawFullName === "object" && rec.rawFullName.__formulaError) {
      markFault(`Ô Họ và tên chứa lỗi công thức (${rec.rawFullName.__formulaError}).`);
    } else {
      fullName = String(rec.rawFullName ?? "")
        .normalize("NFC")
        .replace(/\s+/g, " ")
        .trim();
      if (!fullName) {
        markFault("Thiếu họ và tên.");
      } else if (fullName.length > MAX_NAME_LENGTH) {
        markFault(`Họ và tên vượt quá ${MAX_NAME_LENGTH} ký tự (đã cắt bớt).`);
        fullName = fullName.slice(0, MAX_NAME_LENGTH);
      }
    }
    slot.fullName = fullName;
    if (slot.isBooker) slot.fullNameEdited = true;

    // 2. Ngày sinh & độ tuổi tại ngày khởi hành (phát hiện cả trường hợp qua sinh nhật trước ngày đi)
    const parsedDate = parseExcelBirthDate(rec.rawBirthDate);
    let computedAge = null;
    if (parsedDate.empty) {
      slot.birthDate = "";
      markFault("Thiếu ngày sinh.");
    } else if (parsedDate.invalid) {
      slot.birthDate = "";
      markFault(
        `Ngày sinh "${parsedDate.rawDisplay}" không hợp lệ (hãy nhập đúng dạng DD/MM/YYYY, VD: 15/05/1998).`,
      );
    } else {
      slot.birthDate = parsedDate.iso;
      if (parsedDate.iso > today) {
        markFault(`Ngày sinh (${isoToVnDate(parsedDate.iso)}) không được ở tương lai.`);
      } else {
        const ageOnTour = ageAt(parsedDate.iso, experienceDate);
        const ageToday = ageAt(parsedDate.iso, today);
        computedAge = ageOnTour;
        if (ageOnTour === null || ageOnTour < 0 || ageOnTour > 120) {
          markFault(`Ngày sinh (${isoToVnDate(parsedDate.iso)}) không hợp lệ.`);
        } else if (meta && (ageOnTour < meta.min || ageOnTour > meta.max)) {
          const actualMeta = guestTypes.find((g) => ageOnTour >= g.min && ageOnTour <= g.max);
          if (
            actualMeta &&
            ageToday !== null &&
            ageToday >= meta.min &&
            ageToday <= meta.max &&
            ageOnTour > meta.max
          ) {
            markFault(
              `Hôm nay ${ageToday} tuổi (${meta.label}) nhưng đến ngày đi ${isoToVnDate(experienceDate)} sẽ qua sinh nhật và tròn ${ageOnTour} tuổi — thuộc loại vé ${actualMeta.label} (${actualMeta.age}).`,
            );
          } else if (actualMeta && actualMeta.type !== meta.type) {
            markFault(
              `Vào ngày khởi hành ${isoToVnDate(experienceDate)}, hành khách ${ageOnTour} tuổi — thuộc loại vé ${actualMeta.label} (${actualMeta.age}), không khớp loại khách ${meta.label} (${meta.age}).`,
            );
          } else {
            markFault(
              `Độ tuổi không khớp loại khách ${meta.label} (${meta.age} vào ngày đi tour, hiện ${ageOnTour} tuổi).`,
            );
          }
        }
      }
    }

    // 3. Giới tính
    const parsedGender = parseExcelGender(rec.rawGender);
    if (parsedGender.empty) {
      slot.gender = "MALE";
      markFault("Thiếu giới tính (nhập Nam, Nữ hoặc Khác).");
    } else if (parsedGender.invalid) {
      slot.gender = "";
      markFault(`Giới tính "${parsedGender.rawDisplay}" không hợp lệ (chỉ nhập Nam, Nữ hoặc Khác).`);
    } else {
      slot.gender = parsedGender.code;
    }

    // 4. Email (chỉ áp dụng cho Người lớn)
    if (rec.guestType === "ADULT") {
      let emailRaw = "";
      if (rec.rawEmail && typeof rec.rawEmail === "object" && rec.rawEmail.__formulaError) {
        markFault(`Ô Email chứa lỗi công thức (${rec.rawEmail.__formulaError}).`);
      } else {
        emailRaw = String(rec.rawEmail ?? "").trim();
      }

      if (slot.isBooker && bookerEmail?.trim()) {
        const lockedEmail = bookerEmail.trim();
        if (emailRaw && emailRaw.toLowerCase() !== lockedEmail.toLowerCase()) {
          warnings.push(
            `Dòng ${rec.excelRow}: Email của Người đặt tour được giữ cố định theo tài khoản đang đăng nhập (${lockedEmail}).`,
          );
        }
        slot.email = lockedEmail;
      } else {
        slot.email = emailRaw;
        if (!emailRaw) {
          markFault("Người lớn bắt buộc nhập email để nhận vé.");
        } else if (!EMAIL_REGEX.test(emailRaw)) {
          markFault(`Email "${emailRaw}" không đúng định dạng.`);
        }
      }

      const normEmail = String(slot.email || "").trim().toLowerCase();
      if (normEmail && EMAIL_REGEX.test(normEmail)) {
        if (seenEmails.has(normEmail)) {
          markFault(`Trùng email "${slot.email}" với dòng ${seenEmails.get(normEmail)}.`);
        } else {
          seenEmails.set(normEmail, rec.excelRow);
        }
      }
    } else {
      slot.email = "";
    }

    // 5. Số CCCD / Hộ chiếu (chỉ áp dụng với Người lớn: >= 14 tuổi bắt buộc, 12–13 tuổi không bắt buộc)
    if (rec.guestType === "ADULT") {
      const parsedId = parseExcelIdentity(rec.rawIdentity);
      const idRequired = computedAge === null || computedAge >= IDENTITY_REQUIRED_MIN_AGE;
      if (parsedId.formulaError) {
        slot.identityNumber = "";
        markFault(`Ô CCCD / Hộ chiếu chứa lỗi công thức (${parsedId.rawDisplay}).`);
      } else if (parsedId.lostLeadingZero) {
        slot.identityNumber = parsedId.value;
        markFault(
          `Số CCCD "${parsedId.rawDisplay}" có thể đã bị Excel làm mất số 0 ở đầu. Hãy định dạng cột Text hoặc thêm dấu ' trước số CCCD (VD: '001200012345).`,
        );
      } else if (parsedId.empty) {
        slot.identityNumber = "";
        if (idRequired) {
          markFault("Người lớn từ 14 tuổi trở lên bắt buộc nhập số CCCD (12 số) hoặc Hộ chiếu.");
        }
      } else {
        slot.identityNumber = parsedId.value;
        if (!IDENTITY_REGEX.test(parsedId.value)) {
          markFault(`Số CCCD / Hộ chiếu "${parsedId.value}" không hợp lệ (CCCD 12 số hoặc Hộ chiếu 6–20 ký tự).`);
        } else if (seenIds.has(parsedId.value)) {
          markFault(`Trùng số CCCD / Hộ chiếu "${parsedId.value}" với dòng ${seenIds.get(parsedId.value)}.`);
        } else {
          seenIds.set(parsedId.value, rec.excelRow);
        }
      }
    } else {
      slot.identityNumber = "";
    }
  });

  // Nếu file có ít dòng hơn số hành khách đã chọn → cảnh báo & đánh dấu các vị trí còn trống
  const remainingCount = expectedCount - parsedRecords.length;
  if (remainingCount > 0) {
    warnings.unshift(
      `File Excel chỉ có ${parsedRecords.length}/${expectedCount} hành khách — còn thiếu ${remainingCount} hành khách chưa có dữ liệu. Vui lòng điền bổ sung các thẻ còn trống.`,
    );
    Object.values(slotsByType)
      .flat()
      .forEach((emptyIdx) => faultySet.add(emptyIdx));
  }

  return {
    ok: true,
    passengers: nextPassengers,
    blockingErrors: [],
    rowErrors,
    warnings,
    faultyIndexes: [...faultySet].sort((a, b) => a - b),
    importedCount: parsedRecords.length,
    expectedCount,
  };
}
