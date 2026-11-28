/**
 * Test hồi quy cho thẻ KPI của Trang Tổng quan vận hành (Admin).
 *
 * ── VÌ SAO CÓ FILE NÀY? ──────────────────────────────────────────────────
 * Trên production, Admin báo 3 lỗi mà localhost (dữ liệu ít) không thấy:
 *
 *  1. "Đường biểu đồ" của thẻ KPI vỡ/tràn ⇒ do `ResponsiveContainer` có
 *     `minHeight` LỚN HƠN `min-h` của phần chứa ⇒ SVG tràn ra ngoài card.
 *
 *  2. "Booking thành công" thấp hơn "Doanh thu nền tảng"/"GMV" ⇒ do sparkline
 *     chuẩn hoá theo (max - min) của RIÊNG nó ⇒ mọi chuỗi bị kéo căng đầy khung,
 *     kể cả chuỗi biến động nhỏ. Đã sửa thành trục Y bắt đầu từ 0.
 *
 *  3. Liên kết hành động ở đáy thẻ lệch hàng, và 2 thẻ thiếu hẳn nút ⇒ do
 *     hàng drill-down chỉ render khi có `href` + không được đẩy xuống đáy.
 *
 *  4. Ô "Hoàn tiền" hiển thị khó hiểu: chữ "V" trong "GMV" bị che mất 1/3 khi
 *     chuyển bộ lọc (Hôm nay/Tuần…) ⇒ do "leading-none" (line-height 22px =
 *     font-size 22px) nhưng khung chữ thật cao 25–26px ⇒ "truncate"
 *     (overflow:hidden) cắt mất 3px ở đáy. Đồng thời đơn vị "đ · 0,0% GMV"
 *     dính chung dòng với số nên bị cắt ngang giữa "GMV".
 *
 * ⇒ Test dưới đây chốt lại 4 hành vi này để không tái phát.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

const { KpiCard, Sparkline } = await import("@/app/admin/overview/KpiCard");

/** Trích `d` của path đường đầu tiên trong SVG sparkline. */
function sparklinePath(container) {
  const paths = container.querySelectorAll("svg path");
  // path[0] = vùng tô, path[1] = đường.
  return paths[1]?.getAttribute("d") || "";
}

/** Lấy mảng toạ độ Y từ chuỗi "M x,y L x,y …". */
function parseYs(d) {
  return d
    .split(/[ML]/)
    .map((seg) => seg.trim())
    .filter(Boolean)
    .map((seg) => {
      const [, y] = seg.split(",");
      return Number(y);
    });
}

describe("KpiCard — bố cục & sparkline", () => {
  it("luôn render hàng drill-down (kể cả khi không có href) để các thẻ cao bằng nhau", () => {
    const { container: withHref } = render(
      <KpiCard icon={() => null} label="Có nút" value="1" href="/admin/finance" hrefLabel="Xem" />
    );
    const { container: withoutHref } = render(
      <KpiCard icon={() => null} label="Không nút" value="1" />
    );

    const rowWith = withHref.querySelector(".mt-auto");
    const rowWithout = withoutHref.querySelector(".mt-auto");

    // Hàng drill-down phải TỒN TẠI ở cả 2 thẻ (kể cả thẻ không có href).
    expect(rowWith).not.toBeNull();
    expect(rowWithout).not.toBeNull();

    // Thẻ không có href ⇒ hàng rỗng (không có liên kết) nhưng vẫn chiếm chỗ.
    expect(rowWithout.querySelector("a")).toBeNull();

    // Hàng drill-down phải được đẩy xuống đáy (mt-auto) để thẳng hàng giữa các thẻ.
    expect(rowWith.className).toContain("mt-auto");
    expect(rowWithout.className).toContain("mt-auto");
  });

  it("thẻ có h-full để grid kéo dài đều chiều cao", () => {
    const { container } = render(
      <KpiCard icon={() => null} label="Nhãn" value="1" href="/admin/finance" />
    );
    expect(container.firstChild.className).toContain("h-full");
  });

  it("hàng tiêu đề và hàng giá trị có min-height cố định để không lệch hàng", () => {
    const { container } = render(
      <KpiCard icon={() => null} label="Nhãn" value="1" href="/admin/finance" />
    );
    const root = container.firstChild;

    // Hàng tiêu đề (chứa badge %) và hàng giá trị (chứa sparkline).
    const header = root.querySelector(".min-h-\\[34px\\]");
    const valueRow = root.querySelector(".min-h-\\[44px\\]");
    expect(header).not.toBeNull();
    expect(valueRow).not.toBeNull();
  });

  it("sparkline dùng trục Y bắt đầu từ 0 (không kéo căng theo max-min)", () => {
    // Chuỗi biến động rất nhỏ quanh 0: [0, 1, 0, 1]
    // Trước đây (max-min) ⇒ đường bị kéo từ đáy lên đỉnh khung (biến động giả).
    // Sau khi sửa (zero-based) ⇒ giá trị 0 nằm đúng đáy khung, 1 nằm ở đỉnh khung
    // NHƯNG chỉ chiếm 1 phần (vì max = 1 ⇒ đỉnh là 3, đáy là 23).
    const { container } = render(<Sparkline data={[0, 1, 0, 1]} stroke="#4f46e5" />);
    const ys = parseYs(sparklinePath(container));

    expect(ys.length).toBe(4);
    // height = 26, padding 3px ⇒ đáy khung = 23 (giá trị 0), đỉnh khung = 3 (giá trị max).
    // Vì trục Y trong SVG tăng XUỐNG ⇒ giá trị 0 ⇒ y = 23 (số lớn nhất).
    const yForZero = Math.max(...ys);
    const yForMax = Math.min(...ys);

    expect(yForZero).toBeCloseTo(23, 1);
    expect(yForMax).toBeCloseTo(3, 1);

    // ⚠️ Điểm mấu chốt: trục PHẢI bắt đầu từ 0 ⇒ giá trị 0 nằm ĐÚNG ĐÁY khung.
    // Nếu quay lại chuẩn hoá (max-min) thì giá trị 0 cũng rơi vào đáy — nhưng khi
    // đó giá trị 1 sẽ nằm ở ĐỈNH và mọi biến động nhỏ cũng bị kéo căng đầy khung.
    // Với dữ liệu thật (VD [5, 7, 6]) ⇒ zero-based giữ 3 giá trị gần đáy.
    const { container: c2 } = render(<Sparkline data={[5, 7, 6]} stroke="#4f46e5" />);
    const ys2 = parseYs(sparklinePath(c2));
    // max = 7 ⇒ đỉnh khung = 3; giá trị 5 ⇒ y = 23 - (5/7)*20 ≈ 8.71
    expect(Math.min(...ys2)).toBeCloseTo(3, 1);
    expect(Math.max(...ys2)).toBeCloseTo(23 - (5 / 7) * 20, 1);
  });

  it("sparkline toàn 0 vẽ đường nằm sát đáy, không vỡ", () => {
    const { container } = render(<Sparkline data={[0, 0, 0]} stroke="#4f46e5" />);
    const ys = parseYs(sparklinePath(container));
    expect(ys.length).toBe(3);
    ys.forEach((y) => expect(y).toBeCloseTo(23, 1));
  });

  /**
   * ⚠️ Hồi quy (lỗi "tràn đường biểu đồ" trên production):
   * Mọi toạ độ của đường PHẢI nằm trong khung SVG ⇒ không có nét vẽ nào lọt
   * ra ngoài thẻ (SVG đang dùng "overflow-hidden" để cắt gọn).
   */
  it("mọi toạ độ sparkline đều nằm TRONG khung SVG (không tràn ra ngoài)", () => {
    const W = 72;
    const H = 26;

    const cases = [
      [0, 1, 0, 1],
      [5, 7, 6],
      [0, 0, 0],
      [1, 100, 3, 250, 7],
      [1000, 999, 1001],
    ];

    for (const data of cases) {
      const { container } = render(<Sparkline data={data} stroke="#4f46e5" />);
      const d = sparklinePath(container);

      // Mọi cặp "x,y" trong path đều phải nằm trong khung.
      const coords = d
        .split(/[ML]/)
        .map((seg) => seg.trim())
        .filter(Boolean)
        .map((seg) => seg.split(",").map(Number));

      expect(coords.length).toBeGreaterThan(0);
      for (const [x, y] of coords) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(W);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(H);
      }
    }
  });

  it("SVG sparkline dùng overflow-hidden để nét vẽ không lọt ra ngoài thẻ", () => {
    const { container } = render(<Sparkline data={[1, 5, 3]} stroke="#4f46e5" />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg.getAttribute("class")).toContain("overflow-hidden");
    // KHÔNG được dùng overflow-visible (nguyên nhân gốc của lỗi tràn).
    expect(svg.getAttribute("class")).not.toContain("overflow-visible");
  });

  /**
   * ⚠️ Hồi quy (lỗi tràn ngang trên production): giá trị dài (VD "1.234.567.890đ")
   * là flex item với `min-width: auto` mặc định ⇒ KHÔNG co lại được ⇒ đẩy
   * sparkline tràn ra ngoài thẻ.
   *
   * ⇒ Khối chứa giá trị phải có `min-w-0` + `truncate`.
   */
  it("ô giá trị có min-w-0 + truncate để số dài không đẩy sparkline ra ngoài thẻ", () => {
    const { container } = render(
      <KpiCard
        icon={() => null}
        label="Doanh thu nền tảng"
        value="1.234.567.890"
        unit="đ"
        href="/admin/finance"
      />
    );

    // Ô giá trị = <p> CHỨA số (không phải <p> chứa nhãn).
    // Nhãn nằm trong <p> đầu tiên; ô giá trị là <p> có class tabular-nums.
    const valueEl = container.querySelector("p.tabular-nums");
    expect(valueEl).not.toBeNull();
    expect(valueEl.className).toContain("truncate");
    // Ô số phải có min-w-0 ⇒ co lại được (không đẩy sparkline ra ngoài thẻ).
    expect(valueEl.className).toContain("min-w-0");

    // Hàng chứa số + đơn vị cũng phải có min-w-0.
    const row = valueEl.parentElement;
    expect(row.className).toContain("min-w-0");
  });

  /**
   * ⚠️ Hồi quy (lỗi "chữ V trong GMV bị che mất 1/3" trên production):
   * "leading-none" ⇒ line-height = font-size = 22px, nhưng khung chữ thật cao
   * 25–26px ⇒ "truncate" (overflow:hidden) cắt mất 3px ở đáy ⇒ chữ đứt.
   *
   * ⇒ Bắt buộc "leading-tight" (1.25 ⇒ ~27.5px > 26px).
   */
  it("dòng giá trị dùng leading-tight để KHÔNG bị cắt chữ ở đáy", () => {
    const { container } = render(
      <KpiCard icon={() => null} label="Nhãn" value="1.234.567.890" href="/admin/finance" />
    );
    const valueEl = container.querySelector("p.tabular-nums");
    expect(valueEl.className).toContain("leading-tight");
    expect(valueEl.className).not.toContain("leading-none");
  });

  /**
   * ⚠️ Hồi quy: đơn vị chính phải đứng NGAY SAU số, CÙNG DÒNG.
   * "81.685.300đ", "622 lượt", "8 đối tác" — đúng như bạn mong muốn.
   *
   * ⇒ `unit` là <span> (inline) ngay sau <p> số, có "shrink-0" ⇒ KHÔNG BAO GIỜ
   *   bị cắt, dù số dài đến đâu.
   */
  it("đơn vị chính đứng NGAY SAU số, cùng dòng và không bao giờ bị cắt", () => {
    const { container } = render(
      <KpiCard
        icon={() => null}
        label="Doanh thu nền tảng"
        value="81.685.300"
        unit="đ"
        href="/admin/finance"
      />
    );

    const valueEl = container.querySelector("p.tabular-nums");
    expect(valueEl.textContent).toBe("81.685.300");

    const unitEl = [...container.querySelectorAll("span")].find(
      (s) => s.textContent === "đ",
    );
    expect(unitEl).not.toBeNull();
    // Cùng dòng với số (cùng cha) và có "shrink-0" để không bị cắt.
    expect(valueEl.parentElement.contains(unitEl)).toBe(true);
    expect(unitEl.className).toContain("shrink-0");
  });

  /**
   * ⚠️ Hồi quy: thông tin bổ sung phải nằm DƯỚI số (dòng riêng), để không
   * giành chỗ với số ⇒ số không bị cắt ngang giữa "GMV" trên production.
   */
  it("thông tin bổ sung nằm ở dòng RIÊNG bên dưới số", () => {
    const { container } = render(
      <KpiCard
        icon={() => null}
        label="Hoàn tiền"
        value="64.053.500"
        unit="đ"
        sub="6.7% GMV"
        href="/admin/refunds"
      />
    );

    // "GMV" nằm trong dòng phụ, KHÔNG phải trong dòng số.
    const subEl = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "6.7% GMV",
    );
    expect(subEl).not.toBeNull();

    const valueEl = container.querySelector("p.tabular-nums");
    expect(valueEl.textContent).toBe("64.053.500");
    // Dòng số KHÔNG chứa "GMV" ⇒ không thể bị cắt cụt chữ.
    expect(valueEl.textContent).not.toContain("GMV");
    expect(valueEl.contains(subEl)).toBe(false);
  });

  /**
   * ⚠️ Hồi quy: đơn vị phải DÍNH SÁT số nhưng VẪN có 1 khoảng hở nhỏ
   * (không dính liền kiểu "81.685.300đ", cũng không tách xa kiểu "81.685.300 đ").
   * ⇒ Khoảng cách do "gap-[3px]" trên hàng chứa ⇒ giữ được ở mọi kích thước.
   */
  it("đơn vị nằm sát số nhưng có khoảng hở nhỏ (gap-[3px])", () => {
    const { container } = render(
      <KpiCard
        icon={() => null}
        label="Doanh thu nền tảng"
        value="81.685.300"
        unit="đ"
        href="/admin/finance"
      />
    );

    const valueEl = container.querySelector("p.tabular-nums");
    const row = valueEl.parentElement;

    // Khoảng cách nằm ở HÀNG chứa (gap), không phải margin trên span.
    expect(row.className).toContain("gap-[3px]");
    // Đơn vị không tự thêm margin (tránh cộng dồn khoảng cách).
    const unitEl = [...container.querySelectorAll("span")].find(
      (s) => s.textContent === "đ",
    );
    expect(unitEl.className).not.toMatch(/\bml-/);
    expect(unitEl.className).not.toMatch(/\bmr-/);
  });
});
