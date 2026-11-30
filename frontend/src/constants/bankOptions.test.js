import { describe, it, expect } from "vitest";
import {
  BANK_OPTIONS,
  filterBankOptions,
  findBankOption,
  normalizeBankText,
} from "@/constants/bankOptions";

describe("bankOptions — lọc ngân hàng theo từ khoá", () => {
  it("gõ 'V' ⇒ ngân hàng có mã bắt đầu bằng V đứng đầu", () => {
    const hits = filterBankOptions("V");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].code).toBe("VCB");
  });

  it("gõ 'vietcom' ⇒ tìm thấy Vietcombank", () => {
    const hits = filterBankOptions("vietcom");
    expect(hits.map((h) => h.code)).toContain("VCB");
  });

  it("gõ 'tech' ⇒ tìm thấy Techcombank", () => {
    const hits = filterBankOptions("tech");
    expect(hits.map((h) => h.code)).toContain("TCB");
  });

  it("không phân biệt hoa thường và dấu tiếng Việt", () => {
    expect(normalizeBankText("Ngân hàng TMCP Á Châu (ACB)")).toBe(
      normalizeBankText("ngan hang tmcp a chau (acb)"),
    );
    expect(filterBankOptions("ACB").map((h) => h.code)).toContain("ACB");
  });

  it("từ khoá rỗng ⇒ trả về toàn bộ danh sách", () => {
    expect(filterBankOptions("")).toHaveLength(BANK_OPTIONS.length);
  });

  it("mã khớp chính xác được xếp hạng cao hơn tên chứa từ khoá", () => {
    const hits = filterBankOptions("ACB");
    expect(hits[0].code).toBe("ACB");
  });

  it("tìm ngân hàng theo tên đầy đủ đã lưu", () => {
    const vcb = BANK_OPTIONS.find((b) => b.code === "VCB");
    expect(findBankOption(vcb.value)?.code).toBe("VCB");
  });

  it("tìm ngân hàng theo mã viết tắt", () => {
    expect(findBankOption("BIDV")?.name).toBe("BIDV");
  });

  it("trả về null khi không tìm thấy", () => {
    expect(findBankOption("Ngân hàng không tồn tại")).toBeNull();
    expect(findBankOption("")).toBeNull();
  });
});
