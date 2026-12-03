"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CARD } from "@/app/admin/overview.tokens";
import Hint from "./Hint";

/**
 * Thẻ KPI của Trang Tổng quan vận hành.
 *
 * Gồm: icon màu, tiêu đề, tooltip giải thích nghiệp vụ (icon "i"), giá trị lớn,
 * badge % thay đổi so với kỳ trước và sparkline mini.
 *
 * @param {object}   props
 * @param {import("lucide-react").LucideIcon} props.icon
 * @param {string}   props.label        tên chỉ số
 * @param {string}   props.tooltip      giải thích nghiệp vụ (hiện khi hover icon "i")
 * @param {string}   props.value        giá trị đã định dạng
 * @param {string}   [props.valueTitle] tooltip của ô giá trị — dùng để hiện SỐ ĐẦY ĐỦ
 *                              khi giá trị hiển thị bị rút gọn (VD "9,6 tỷ" ⇒
 *                              "9.595.682.200 đ")
 * @param {string}   [props.unit]       đơn vị hiển thị NGAY SAU số (VD: "đ", "lượt")
 * @param {string}   [props.sub]        thông tin bổ sung nằm DƯỚI số (VD: "6.7% GMV")
 * @param {number}   [props.change]     % thay đổi so với kỳ trước (null = không so sánh được)
 * @param {number[]} [props.sparkline]  chuỗi số liệu rút gọn để vẽ sparkline
 * @param {string}   [props.tone]       màu nhấn: indigo | emerald | amber | rose | sky | slate
 * @param {boolean}  [props.loading]    hiển thị khung xương khi đang tải
 */
const TONES = {
  indigo: { chip: "bg-indigo-50 text-indigo-600", stroke: "#4f46e5" },
  emerald: { chip: "bg-emerald-50 text-emerald-600", stroke: "#10b981" },
  amber: { chip: "bg-amber-50 text-amber-600", stroke: "#f59e0b" },
  rose: { chip: "bg-rose-50 text-rose-600", stroke: "#f43f5e" },
  sky: { chip: "bg-sky-50 text-sky-600", stroke: "#0ea5e9" },
  slate: { chip: "bg-slate-100 text-slate-600", stroke: "#64748b" },
};

export function KpiCard({
  icon: Icon,
  label,
  tooltip,
  value,
  valueTitle,
  unit,
  sub,
  change,
  sparkline,
  tone = "indigo",
  loading = false,
  href,
  hrefLabel = "Xem chi tiết",
}) {
  const t = TONES[tone] || TONES.indigo;
  const hasChange = typeof change === "number" && Number.isFinite(change);
  const positive = hasChange && change >= 0;


  return (
    <div className={KPI_CARD}>
      {/* ── Hàng tiêu đề + badge % ──
          * ⚠️ "min-h-[34px]" ⇒ mọi thẻ có hàng này CAO BẰNG NHAU, kể cả khi nhãn
          * xuống 2 dòng (nhãn dài ở viewport hẹp) hay 1 dòng.
          * Không có nó ⇒ hàng "giá trị" bị đẩy xuống không đều ở 5 thẻ ⇒ đường
          * sparkline lệch hàng ⇒ trông "lộn xộn" (rõ trên production khi số liệu
          * dài làm nhãn khác nhau xuống dòng).
          */}
      <div className="flex items-start justify-between gap-2 min-h-[34px]">
        <div className="flex items-start gap-2 min-w-0">
          {Icon && (
            <span
              className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${t.chip}`}
            >
              <Icon size={17} strokeWidth={1.9} />
            </span>
          )}
          <div className="min-w-0">
            <p className={`${KPI_LABEL} truncate`}>
              <Hint text={tooltip}>{label}</Hint>
            </p>
          </div>
        </div>

        {hasChange ? (
          <span
            className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg text-[10.5px] font-bold ${
              positive
                ? "bg-emerald-50 text-emerald-700"
                : "bg-rose-50 text-rose-700"
            }`}
            title={`So với kỳ trước: ${change > 0 ? "+" : ""}${change.toFixed(1)}%`}
          >
            {positive ? "▲" : "▼"} {Math.abs(change).toFixed(1)}%
          </span>
        ) : (
          <span className="shrink-0 px-1.5 py-0.5 rounded-lg text-[10.5px] font-bold bg-slate-100 text-slate-500">
            —
          </span>
        )}
      </div>

      {/* ⚠️ "min-h-[44px]" ⇒ hàng giá trị cao BẰNG NHAU ở cả 5 thẻ ⇒ đường
          * sparkline nằm trên CÙNG một đường thẳng (trước đây số liệu dài ở
          * production làm các thẻ cao khác nhau ⇒ sparkline lệch hàng).
          *
          * ⚠️ "min-w-0" ở khối chứa giá trị là BẮT BUỘC: nó là flex item, mặc
          * định `min-width: auto` ⇒ KHÔNG bao giờ co lại được ⇒ chuỗi số dài
          * kiểu "1.234.567.890" tràn ra, đẩy cả sparkline ra ngoài thẻ (đúng
          * lỗi "tràn đường biểu đồ" bạn thấy trên production).
          *
          * ⚠️ ĐƯỜNG DẪN GIÁ TRỊ PHẢI CÓ "leading-tight" (KHÔNG dùng "leading-none")!
          * Lý do (đã ĐO trên trình duyệt):
          *   - "leading-none" ⇒ line-height = 22px, ĐÚNG BẰNG font-size 22px.
          *   - Nhưng khung CHỮ THẬT của font 22px cao 25–26px (đo bằng
          *     `scrollHeight` = 25 vs `clientHeight` = 22 ⇒ dính 3px).
          *   - `truncate` = `overflow:hidden` ⇒ 3px đó bị CẮT ⇒ chữ ở đáy bị mất
          *     (đúng hiện tượng "chữ V bị che mất 1/3" bạn báo ở ô Hoàn tiền).
          *   - "leading-tight" (1.25) ⇒ 22 * 1.25 = 27.5 ≈ 28px > 26px ⇒ KHÔNG
          *     còn phần nào bị cắt ⇒ chữ hiện trọn vẹn.
          *
          * ⚠️ ĐƠN VỊ ("đ", "lượt", "đối tác") ĐỨNG NGAY SAU SỐ, CÙNG MỘT DÒNG:
          *   - `unit` = đơn vị chính, nằm NGAY SAU số ⇒ "81.685.300đ".
          *   - `shrink-0` ⇒ đơn vị KHÔNG BAO GIỜ bị cắt/cuốn, dù số dài thế nào.
          *     Nếu số dài tới mức không đủ chỗ ⇒ SỐ bị "truncate" (thêm "…"),
          *     còn "đ" vẫn hiện đầy đủ ⇒ không bao giờ mất đơn vị.
          *   - `sub` = thông tin bổ sung, nằm DƯỚI một dòng ("6.7% GMV",
          *     "646 lượt · 96%") ⇒ không còn giành chỗ với số ⇒ số không bị cắt
          *     ngang giữa "GMV" như trước đây.
          *   - Hàng "sub" LUÔN được render (kể cả khi rỗng) + `min-h` cố định
          *     ⇒ cả 5 thẻ có CÙNG cấu trúc ⇒ sparkline & liên kết đáy thẻ
          *     vẫn thẳng hàng.
          */}
      <div className="flex items-start justify-between gap-3 min-h-[44px]">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-[3px] min-w-0">
            <p
              className={`${KPI_VALUE} min-w-0 truncate`}
              // ⚠️ Khi số bị RÚT GỌN (VD "9,6 tỷ") ⇒ tooltip hiện SỐ ĐẦY ĐỦ
              // ("9.595.682.200 đ") để Admin vẫn đọc được con số chính xác
              // mà không phải mở sang trang khác.
              title={!loading && valueTitle ? valueTitle : undefined}
            >
              {loading ? "…" : value}
            </p>
            {!loading && unit ? <span className={`${KPI_UNIT} shrink-0`}>{unit}</span> : null}
          </div>
          <p className={`${KPI_SUB} truncate`}>{loading ? "" : sub || ""}</p>
        </div>
        <Sparkline data={sparkline} stroke={t.stroke} />
      </div>

      {/* ── Hàng drill-down — LUÔN chiếm chỗ, đẩy xuống đáy thẻ ──
          *
          * ⚠️ Vì sao phải render CẨ khi không có `href`?
          * Trước đây chỉ render khi có `href` ⇒ 2 thẻ không có (thành công, giá trị
          * đơn TB) ⇒ chiều cao nội dung KHÁC nhau ⇒ các liên kết hành động ở đáy thẻ
          * lệch hàng (đúng lỗi bạn thấy trên production).
          *
          * ⇒ Dùng `mt-auto` để đẩy hàng này xuống ĐÁY thẻ, và luôn render (kể cả
          *   bản rỗng) ⇒ cả 5 thẻ có CÙNG cấu trúc ⇒ liên kết nằm trên 1 đường thẳng.
          */}
      <div className="mt-auto flex items-center gap-1 min-h-[16px]">
        {href ? (
          <Link
            href={href}
            className="inline-flex items-center gap-1 text-[10.5px] font-bold text-indigo-600 hover:text-indigo-700 transition-colors"
          >
            {hrefLabel}
            <ArrowUpRight size={11} />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

// Class lấy từ tokens để Tailwind quét được class động.
// ⚠️ "h-full" + "items-stretch" của grid ⇒ cả 5 thẻ KPI cao BẰNG NHAU.
// "mt-auto" ở hàng drill-down ⇒ liên kết nằm sát đáy, thẳng hàng giữa các thẻ.
const KPI_CARD = "h-full bg-white border border-slate-200/80 rounded-2xl shadow-sm p-4 flex flex-col gap-3 transition-colors hover:border-slate-300";
const KPI_LABEL = "text-[11.5px] font-semibold text-slate-500 leading-snug";
// ⚠️ "leading-tight" (KHÔNG phải "leading-none") — xem giải thích ở hàng giá trị.
// "leading-none" ⇒ line-height 22px = font-size 22px, nhưng khung chữ thật cao
// 25–26px ⇒ "truncate" (overflow:hidden) cắt mất 3px ở đáy ⇒ chữ bị đứt
// (VD: chữ "V" trong "GMV" mất 1/3). "leading-tight" = 27.5px ⇒ còn dư.
const KPI_VALUE = "text-[22px] font-bold tracking-tight text-slate-900 tabular-nums leading-tight";
// ⚠️ Đơn vị chính — đứng NGAY SAU số, CÙNG DÒNG ("81.685.300 đ").
// "shrink-0" ⇒ KHÔNG BAO GIỜ bị cắt, dù số dài thế nào.
// Khoảng cách do "gap-[3px]" trên hàng chứa (không dùng "ml-*" trên span) ⇒
// đơn vị dính sát số nhưng VẪN CÓ 1 KHOẢNG HỞ nhỏ, đúng như "81.685.300 đ".
const KPI_UNIT = "text-[13px] font-semibold text-slate-500 shrink-0";
// ⚠️ Thông tin bổ sung — dòng RIÊNG bên dưới ("6.7% GMV", "646 lượt · 96%").
// Nhờ vậy nó không giành chỗ với số ⇒ số không bị cắt ngang giữa "GMV".
const KPI_SUB = "text-[11px] font-medium text-slate-400 mt-0.5 leading-tight";

/**
 * Sparkline mini — vẽ bằng SVG thuần (không phụ thuộc thư viện chart).
 *
 * @param {number[]} data chuỗi giá trị
 * @param {string}   stroke màu đường
 */
export function Sparkline({ data, stroke = "#4f46e5", width = 72, height = 26 }) {
  const points = (data || []).map((v) => Number(v) || 0);
  if (points.length < 2) {
    return <span className="w-[72px] h-[26px] shrink-0" aria-hidden="true" />;
  }

  // ⚠️ TRỤC Y BẰNG 0 (zero-based) — KHÔNG chuẩn hoá theo min/max của riêng nó.
  //
  // Vì sao? Trước đây chuẩn hoá theo (max - min) ⇒ mọi sparkline đều bị kéo căng
  // đầy khung, kể cả khi biến động rất nhỏ. Hậu quả trên production (dữ liệu lớn,
  // nhiều tháng): chuỗi "Booking thành công" (đếm số lượt, dao động nhỏ quanh 0)
  // bị kéo dẹp sát ĐÁY khung, còn chuỗi tiền (GMV/doanh thu) vẫn nhô cao ⇒ người
  // đọc tưởng "booking thấp hơn doanh thu" — một so sánh VÔ NGHĨA giữa 2 đơn vị
  // khác nhau (số lượt vs VND) nhưng lại GỢI Ý một kết luận sai.
  //
  // ⇒ Vẽ trên trục Y bắt đầu từ 0 ⇒ chiều cao đường phản ánh đúng độ lớn tương
  //   đối của chính chuỗi đó, không bị phóng đại.
  const max = Math.max(...points, 0);
  const span = max || 1;

  // ⚠️ Đệm trong khung: nét vẽ dày 1.75px + chấm cuối r=2 ⇒ cần chừa chỗ
  // ở CẢ 4 cạnh, nếu không đường sẽ bị cắt cụt (overflow-hidden) hoặc lọt ra
  // ngoài khung. `PAD` = bán kính lớn nhất (chấm) + nửa bề dày nét.
  //
  // ⚠️ Bước nhảy X PHẢI tính trên `plotW` (chiều rộng TRONG đệm), không phải
  // trên `width` — nếu không điểm cuối rơi vào x = PAD + width = 75 > 72 ⇒
  // vượt ra ngoài khung SVG (đây chính là lỗi "tràn đường biểu đồ").
  const PAD = 3;
  const plotW = Math.max(1, width - PAD * 2);
  const plotH = Math.max(1, height - PAD * 2);
  const step = plotW / (points.length - 1);

  const coords = points.map((value, index) => {
    const x = PAD + index * step;
    // Neo đáy = đáy khung ⇒ giá trị 0 nằm đúng đáy, giá trị max nằm đúng đỉnh.
    const y = height - PAD - (Math.max(0, value) / span) * plotH;
    return [x, y];
  });

  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${(PAD + plotW).toFixed(1)},${height} L${PAD},${height} Z`;
  const last = coords[coords.length - 1];
  const gradientId = `spark-${stroke.replace("#", "")}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      // ⚠️ KHÔNG dùng "overflow-visible": nét vẽ + chấm cuối có thể tràn ra
      // ngoài khung SVG ⇒ chồng lên viền thẻ / lọt ra ngoài thẻ (lỗi "tràn
      // đường biểu đồ" trên production). "overflow-hidden" ⇒ mọi nét vẽ bị cắt
      // gọn trong khung ⇒ không bao giờ tràn ra ngoài thẻ.
      className="shrink-0 overflow-hidden"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2" fill={stroke} />
    </svg>
  );
}

/** Khung xương khi đang tải — giữ nguyên chiều cao để trang không nhảy layout. */
export function Skeleton({ className = "h-4 w-24 rounded-md bg-slate-100" }) {
  return <div className={`animate-pulse ${className}`} />;
}

/**
 * Tiêu đề một khối (card) kèm mô tả và nút hành động bên phải.
 */
export function CardHeader({ icon: Icon, title, titleHint, subtitle, tone = "slate", action, children }) {
  const chip =
    {
      indigo: "bg-indigo-50 text-indigo-600",
      emerald: "bg-emerald-50 text-emerald-600",
      amber: "bg-amber-50 text-amber-600",
      rose: "bg-rose-50 text-rose-600",
      sky: "bg-sky-50 text-sky-600",
      slate: "bg-slate-100 text-slate-600",
    }[tone] || "bg-slate-100 text-slate-600";

  return (
    <div className={CARD.header}>
      <div className="flex items-center gap-2.5 min-w-0">
        {Icon && (
          <span className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center ${chip}`}>
            <Icon size={16} strokeWidth={1.9} />
          </span>
        )}
        <div className="min-w-0">
          <h2 className={CARD.title}>
            <Hint text={titleHint || subtitle}>{title}</Hint>
          </h2>
          {subtitle && <p className={CARD.subtitle}>{subtitle}</p>}
        </div>
      </div>
      <div className="shrink-0 flex items-center gap-2">
        {children}
        {action}
      </div>
    </div>
  );
}

/** Ô chỉ số nhỏ dùng trong các card tài chính / đối tác. */
export function MetricTile({ label, value, unit, tone = "slate", hint }) {
  const dot = {
    indigo: "bg-indigo-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    sky: "bg-sky-500",
    slate: "bg-slate-400",
  }[tone];

  return (
    <div className="p-3 rounded-xl bg-slate-50/70 border border-slate-100">
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
        <p className="text-[11px] font-semibold text-slate-500 truncate">
          <Hint text={hint}>{label}</Hint>
        </p>
      </div>
      <p className="mt-1 text-[15px] font-bold tracking-tight text-slate-900 tabular-nums leading-tight">
        {value}
        {unit && <span className="text-[10.5px] font-semibold text-slate-400 ml-1">{unit}</span>}
      </p>
    </div>
  );
}

/** Thanh tiến trọng số có nhãn phần trăm. */
export function ProgressRow({ label, value, percent, tone = "indigo", hint }) {
  const bar = {
    indigo: "bg-indigo-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    sky: "bg-sky-500",
  }[tone];

  const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-[11.5px] font-semibold text-slate-600 truncate">
          <Hint text={hint}>{label}</Hint>
        </span>
        <span className="text-[11px] font-bold text-slate-900 tabular-nums shrink-0">{value}</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${safePercent}%` }} />
      </div>
    </div>
  );
}
