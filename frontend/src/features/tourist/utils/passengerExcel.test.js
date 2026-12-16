import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import {
  EXCEL_MAX_FILE_BYTES,
  generatePassengerTemplateBuffer,
  parseAndValidatePassengerExcel,
  parseExcelBirthDate,
  parseExcelGender,
} from "./passengerExcel";

const GUEST_TYPES = [
  { type: "ADULT", label: "Người lớn", age: "12 tuổi trở lên", min: 12, max: 200 },
  { type: "CHILD", label: "Trẻ em", age: "5 – 11 tuổi", min: 5, max: 11 },
  { type: "TODDLER", label: "Trẻ nhỏ", age: "2 – 4 tuổi", min: 2, max: 4 },
  { type: "INFANT", label: "Em bé", age: "Dưới 2 tuổi", min: 0, max: 1 },
];

const EXP_DATE = "2026-12-25";

function makeExpectedPassengers({ adult = 4, child = 0 } = {}) {
  const list = [];
  for (let i = 0; i < adult; i++) {
    list.push({
      guestType: "ADULT",
      fullName: i === 0 ? "Nguyễn Văn A" : "",
      birthDate: "",
      gender: "MALE",
      email: i === 0 ? "booker@journeygo.com" : "",
      identityNumber: "",
      isBooker: i === 0,
    });
  }
  for (let i = 0; i < child; i++) {
    list.push({
      guestType: "CHILD",
      fullName: "",
      birthDate: "",
      gender: "MALE",
      email: "",
      identityNumber: "",
    });
  }
  return list;
}

async function buildXlsxFile(rows, { name = "passengers.xlsx", headers } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Danh sách hành khách");
  ws.addRow(
    headers || [
      "STT",
      "Loại khách (*)",
      "Họ và tên (*)",
      "Ngày sinh (*)",
      "Giới tính (*)",
      "Email",
      "Số CCCD / Hộ chiếu",
    ],
  );
  rows.forEach((r) => ws.addRow(r));
  const buffer = await wb.xlsx.writeBuffer();
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return {
    name,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

describe("passengerExcel — helpers & template + validation", () => {
  it("parseExcelBirthDate hỗ trợ DD/MM/YYYY, YYYY-MM-DD, Date, Excel serial và chặn ngày ảo 31/02", () => {
    expect(parseExcelBirthDate("11/11/2000").iso).toBe("2000-11-11");
    expect(parseExcelBirthDate("1998-05-15").iso).toBe("1998-05-15");
    expect(parseExcelBirthDate(new Date(Date.UTC(1995, 7, 20))).iso).toBe("1995-08-20");
    expect(parseExcelBirthDate(36841).iso).toBe("2000-11-11");
    expect(parseExcelBirthDate("31/02/2000").invalid).toBe(true);
    expect(parseExcelBirthDate("29/02/2001").invalid).toBe(true);
  });

  it("parseExcelGender chuẩn hóa Nam/Nữ/Khác không phân biệt dấu và chặn giá trị lạ", () => {
    expect(parseExcelGender("Nam").code).toBe("MALE");
    expect(parseExcelGender("nu").code).toBe("FEMALE");
    expect(parseExcelGender("Female").code).toBe("FEMALE");
    expect(parseExcelGender("Khác").code).toBe("OTHER");
    expect(parseExcelGender("XYZ").invalid).toBe(true);
  });

  it("sinh file mẫu .xlsx khớp cơ cấu 18 khách (15 Người lớn + 3 Trẻ em) và import hợp lệ 100%", async () => {
    const expected = makeExpectedPassengers({ adult: 15, child: 3 });
    const tplBuffer = await generatePassengerTemplateBuffer({
      passengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      tourTitle: "Tour Di sản Văn Miếu",
      bookerEmail: "booker@journeygo.com",
    });
    expect(tplBuffer.byteLength).toBeGreaterThan(2000);

    // Điền đủ 18 dòng hợp lệ (giữ số 0 đầu của CCCD)
    const rows = [];
    for (let i = 0; i < 15; i++) {
      rows.push([
        i + 1,
        "Người lớn",
        `Nguyễn Khách ${i + 1}`,
        "15/05/1995",
        i % 2 === 0 ? "Nam" : "Nữ",
        i === 0 ? "booker@journeygo.com" : `guest${i + 1}@journeygo.com`,
        `0010950000${String(i + 10)}`,
      ]);
    }
    for (let c = 0; c < 3; c++) {
      rows.push([16 + c, "Trẻ em", `Bé Minh ${c + 1}`, "10/06/2018", "Nam", "", ""]);
    }

    const file = await buildXlsxFile(rows);
    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      bookerEmail: "booker@journeygo.com",
      today: "2026-12-16",
    });

    expect(res.ok).toBe(true);
    expect(res.blockingErrors).toEqual([]);
    expect(res.rowErrors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.importedCount).toBe(18);
    expect(res.passengers).toHaveLength(18);
    expect(res.passengers[0].identityNumber).toBe("001095000010");
    expect(res.passengers[15].guestType).toBe("CHILD");
  });

  it("CHẶN khi chọn 18 khách nhưng file Excel điền 20 hành khách", async () => {
    const expected = makeExpectedPassengers({ adult: 18 });
    const rows = Array.from({ length: 20 }, (_, i) => [
      i + 1,
      "Người lớn",
      `Khách ${i + 1}`,
      "15/05/1995",
      "Nam",
      `k${i + 1}@example.com`,
      `0010950000${String(i + 10)}`,
    ]);
    const file = await buildXlsxFile(rows);
    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      today: "2026-12-16",
    });

    expect(res.ok).toBe(false);
    expect(res.blockingErrors[0]).toMatch(/20 hành khách.*vượt quá.*18/i);
  });

  it("CHẶN khi sai cơ cấu loại khách (đặt 3 Người lớn + 1 Trẻ em nhưng file có 4 Người lớn)", async () => {
    const expected = makeExpectedPassengers({ adult: 3, child: 1 });
    const rows = Array.from({ length: 4 }, (_, i) => [
      i + 1,
      "Người lớn",
      `Khách ${i + 1}`,
      "15/05/1995",
      "Nam",
      `k${i + 1}@example.com`,
      `0010950000${String(i + 10)}`,
    ]);
    const file = await buildXlsxFile(rows);
    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      today: "2026-12-16",
    });

    expect(res.ok).toBe(false);
    expect(res.blockingErrors[0]).toMatch(/Cơ cấu loại khách không khớp/i);
  });

  it("CHẶN file sai định dạng (.pdf, .xls), quá 5MB, thiếu cột bắt buộc và file hỏng", async () => {
    const expected = makeExpectedPassengers({ adult: 4 });

    const pdfRes = await parseAndValidatePassengerExcel({
      file: { name: "test.pdf", size: 100 },
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
    });
    expect(pdfRes.ok).toBe(false);
    expect(pdfRes.blockingErrors[0]).toMatch(/không hợp lệ/i);

    const xlsRes = await parseAndValidatePassengerExcel({
      file: { name: "old.xls", size: 100 },
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
    });
    expect(xlsRes.ok).toBe(false);
    expect(xlsRes.blockingErrors[0]).toMatch(/\.xlsx/i);

    const bigRes = await parseAndValidatePassengerExcel({
      file: { name: "big.xlsx", size: EXCEL_MAX_FILE_BYTES + 1 },
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
    });
    expect(bigRes.ok).toBe(false);
    expect(bigRes.blockingErrors[0]).toMatch(/5 MB/i);

    const corruptRes = await parseAndValidatePassengerExcel({
      file: { name: "broken.xlsx", size: 20, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer },
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
    });
    expect(corruptRes.ok).toBe(false);
    expect(corruptRes.blockingErrors[0]).toMatch(/Không đọc được file Excel/i);

    const missingColFile = await buildXlsxFile([["Người lớn", "Nguyễn Văn A"]], {
      headers: ["Loại khách", "Họ và tên"],
    });
    const missingColRes = await parseAndValidatePassengerExcel({
      file: missingColFile,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
    });
    expect(missingColRes.ok).toBe(false);
    expect(missingColRes.blockingErrors[0]).toMatch(/không khớp|thiếu các cột/i);
  });

  it("phát hiện đầy đủ lỗi từng dòng: mất số 0 đầu CCCD, trùng email, trùng CCCD, sai tuổi, ngày sinh ảo, và giữ email Người đặt", async () => {
    const expected = makeExpectedPassengers({ adult: 3, child: 1 });
    const file = await buildXlsxFile([
      // Dòng 2 (booker): cố tình đổi email → cảnh báo giữ cố định email tài khoản; CCCD mất số 0 (dạng number 11 chữ số)
      [1, "Người lớn", "Nguyễn Văn A", "15/05/1995", "Nam", "other@example.com", 79190001234],
      // Dòng 3: ngày sinh không tồn tại 31/02/2000 & trùng email với dòng 4
      [2, "Người lớn", "Trần Văn B", "31/02/2000", "Nam", "dup@example.com", "001200012345"],
      // Dòng 4: trùng email & trùng CCCD với dòng 3
      [3, "Người lớn", "Lê Thị C", "10/10/1998", "Nữ", "dup@example.com", "001200012345"],
      // Dòng 5: Trẻ em nhưng sinh năm 1990 (sai độ tuổi)
      [4, "Trẻ em", "Bé D", "01/01/1990", "Nam", "", ""],
    ]);

    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      bookerEmail: "booker@journeygo.com",
      today: "2026-12-16",
    });

    expect(res.ok).toBe(true);
    // Email Người đặt được bảo toàn
    expect(res.passengers[0].email).toBe("booker@journeygo.com");
    expect(res.warnings.some((w) => /giữ cố định theo tài khoản/i.test(w))).toBe(true);
    expect(res.rowErrors.some((e) => /mất số 0 ở đầu/i.test(e))).toBe(true);
    expect(res.rowErrors.some((e) => /31\/02\/2000.*không hợp lệ/i.test(e))).toBe(true);
    expect(res.rowErrors.some((e) => /Trùng email/i.test(e))).toBe(true);
    expect(res.rowErrors.some((e) => /Trùng số CCCD/i.test(e))).toBe(true);
    expect(res.rowErrors.some((e) => /Độ tuổi không khớp loại khách Trẻ em|không khớp loại khách Trẻ em/i.test(e))).toBe(true);
    expect(res.faultyIndexes).toEqual([0, 1, 2, 3]);
  });

  it("bắt lỗi qua sinh nhật trước ngày đi (11→12 tuổi) và cho phép Người lớn 12–13 tuổi để trống CCCD trong Excel", async () => {
    // Ngày đặt 2026-12-16, ngày khởi hành 2026-12-25:
    // • Sinh 20/12/2014 → ngày đặt 11 tuổi (Trẻ em), ngày đi tròn 12 tuổi (Người lớn) ⇒ phải báo lỗi qua sinh nhật!
    // • Sinh 10/06/2013 → ngày đi 13 tuổi (Người lớn 12–13 tuổi) ⇒ để trống CCCD vẫn hợp lệ!
    const expected = makeExpectedPassengers({ adult: 3, child: 1 });
    const file = await buildXlsxFile([
      [1, "Người lớn", "Nguyễn Văn A", "15/05/1995", "Nam", "booker@journeygo.com", "001095000011"],
      [2, "Người lớn", "Học sinh 13 tuổi", "10/06/2013", "Nam", "hs13@journeygo.com", ""],
      [3, "Người lớn", "Thiếu CCCD 20 tuổi", "10/06/2006", "Nữ", "adult20@journeygo.com", ""],
      [4, "Trẻ em", "Bé qua sinh nhật 12t", "20/12/2014", "Nam", "", ""],
    ]);

    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      bookerEmail: "booker@journeygo.com",
      today: "2026-12-16",
    });

    expect(res.ok).toBe(true);
    // Học sinh 13 tuổi (index 1) hợp lệ dù trống CCCD → không nằm trong faultyIndexes
    expect(res.faultyIndexes).toEqual([2, 3]);
    expect(res.rowErrors.some((e) => /Dòng 4:.*14 tuổi trở lên bắt buộc nhập số CCCD/i.test(e))).toBe(true);
    expect(res.rowErrors.some((e) => /Dòng 5:.*Hôm nay 11 tuổi.*qua sinh nhật và tròn 12 tuổi.*Người lớn/i.test(e))).toBe(true);
  });

  it("cảnh báo rõ khi file CSV chỉ có 2/4 hành khách nhưng vẫn điền đúng 2 hành khách đã có", async () => {
    const expected = makeExpectedPassengers({ adult: 4 });
    const csv = [
      "STT,Loại khách,Họ và tên,Ngày sinh,Giới tính,Email,Số CCCD / Hộ chiếu",
      "1,Người lớn,Nguyễn Văn A,15/05/1995,Nam,booker@journeygo.com,001095000011",
      "2,Người lớn,Nguyễn Văn B,20/08/1997,Nữ,b@journeygo.com,001097000022",
    ].join("\n");

    const file = {
      name: "group.csv",
      size: csv.length,
      text: async () => csv,
    };

    const res = await parseAndValidatePassengerExcel({
      file,
      expectedPassengers: expected,
      guestTypes: GUEST_TYPES,
      experienceDate: EXP_DATE,
      bookerEmail: "booker@journeygo.com",
      today: "2026-12-16",
    });

    expect(res.ok).toBe(true);
    expect(res.importedCount).toBe(2);
    expect(res.rowErrors).toEqual([]);
    expect(res.warnings[0]).toMatch(/chỉ có 2\/4 hành khách.*thiếu 2/i);
    expect(res.passengers[1].fullName).toBe("Nguyễn Văn B");
    expect(res.passengers[2].fullName).toBe("");
    expect(res.faultyIndexes).toEqual([2, 3]);
  });
});
