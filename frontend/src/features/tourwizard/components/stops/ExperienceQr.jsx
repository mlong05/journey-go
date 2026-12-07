"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, QrCode } from "lucide-react";

/** Mã QR mới cho trải nghiệm (cùng định dạng backend TourStopExperience.newQrToken): JGE- + 16 ký tự hex in hoa. */
export const newExperienceQrToken = () => {
  const hex = (globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^0-9a-f]/gi, "");
  return `JGE-${hex.padEnd(16, "0").slice(0, 16).toUpperCase()}`;
};

/** Mã QR check-in trạm (cùng định dạng backend TourStop.newQrToken): JGS- + 16 ký tự hex in hoa. */
export const newStopQrToken = () => newExperienceQrToken().replace(/^JGE-/, "JGS-");

const fileName = (label) => `QR-${(label || "trai-nghiem").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "trai-nghiem"}.png`;

/** Gỡ tiền tố kỹ thuật "check-in " khỏi tên hiển thị trên poster QR khi in. */
const displaySubject = (label) => String(label || "").replace(/^check-in\s+/i, "").trim();

/** Ngắt dòng chữ cho vừa bề rộng khung canvas (tối đa maxLines dòng). */
function wrapText(ctx, text, maxWidth, maxLines = 2) {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  const last = lines.length - 1;
  if (last >= 0 && ctx.measureText(lines[last]).width > maxWidth) {
    let s = lines[last];
    while (s.length > 3 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
    lines[last] = `${s}…`;
  }
  return lines;
}

/**
 * Dựng ảnh PNG hoàn chỉnh để in dán tại điểm:
 * - Dòng tiêu đề nổi bật phía trên mã QR ("MÃ QR CHECK-IN ĐIỂM ĐẾN" / "MÃ QR XÁC NHẬN HOÀN THÀNH NHIỆM VỤ")
 * - Tên điểm đến / tên nhiệm vụ ngay dưới tiêu đề
 * - Mã QR sắc nét + mã token & hướng dẫn quét bằng ứng dụng JourneyGo phía dưới
 */
async function buildPrintableQrDataUrl({ qrDataUrl, token, label, heading }) {
  const isStopCheckIn = String(token || "").startsWith("JGS-");
  const bannerText = heading || (isStopCheckIn ? "MÃ QR CHECK-IN ĐIỂM ĐẾN" : "MÃ QR XÁC NHẬN HOÀN THÀNH NHIỆM VỤ");
  const accent = isStopCheckIn ? "#0F766E" : "#C2410C";
  const subject = displaySubject(label);

  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = qrDataUrl;
  });

  const W = 800;
  const qrSize = 540;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  // Đo trước số dòng tên điểm / nhiệm vụ để tính chiều cao cân đối
  ctx.font = "700 28px 'Segoe UI', Roboto, Arial, sans-serif";
  const subjectLines = subject ? wrapText(ctx, subject, W - 96, 2) : [];
  const headerH = 92;
  const subjectH = subjectLines.length > 0 ? subjectLines.length * 38 + 26 : 16;
  const footerH = 112;
  const H = headerH + subjectH + qrSize + footerH;

  canvas.width = W;
  canvas.height = H;

  // Nền trắng + viền ngoài sắc nét để dễ cắt khi in
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  // Dải tiêu đề trên cùng
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, headerH);
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 30px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(bannerText, W / 2, headerH / 2 + 1, W - 48);

  // Tên điểm đến / tên nhiệm vụ ngay trên mã QR
  let y = headerH + 22;
  if (subjectLines.length > 0) {
    ctx.fillStyle = "#0F172A";
    ctx.font = "700 28px 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.textBaseline = "top";
    for (const line of subjectLines) {
      ctx.fillText(line, W / 2, y);
      y += 38;
    }
    y += 6;
  }

  // Mã QR chính giữa
  const qrX = (W - qrSize) / 2;
  ctx.drawImage(img, qrX, y, qrSize, qrSize);
  y += qrSize + 14;

  // Mã token + hướng dẫn ngắn phía dưới
  ctx.fillStyle = "#334155";
  ctx.textBaseline = "top";
  ctx.font = "700 24px Consolas, 'Courier New', monospace";
  ctx.fillText(token, W / 2, y);
  y += 36;
  ctx.fillStyle = "#64748B";
  ctx.font = "600 21px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("Quét mã bằng ứng dụng JourneyGo", W / 2, y);

  return canvas.toDataURL("image/png");
}

/**
 * Mã QR xác nhận hoàn thành trải nghiệm: đối tác in và dán tại điểm. Trên app, hết giờ đếm ngược khách quét mã
 * này rồi mới hiện câu hỏi sau trải nghiệm.
 * compact: ảnh nhỏ + mã + nút tải (dùng trong màn xem lại / duyệt và khi tour đã bán, nội dung chỉ xem).
 */
export default function ExperienceQr({
  token, label, compact = false,
  title = "Mã QR xác nhận hoàn thành",
  description = "In và dán mã này tại điểm trải nghiệm. Hết giờ đếm ngược, khách quét mã để xác nhận đã trải nghiệm xong rồi mới hiện câu hỏi. Mã được giữ nguyên khi bạn sửa trải nghiệm.",
  emptyText = "Mã QR sẽ được tạo khi lưu điểm đến.",
  printHeading,
}) {
  const [src, setSrc] = useState("");
  const [printSrc, setPrintSrc] = useState("");

  useEffect(() => {
    let alive = true;
    if (!token) return undefined;
    QRCode.toDataURL(token, { width: 540, margin: 2, errorCorrectionLevel: "M" })
      .then(async (url) => {
        if (!alive) return;
        setSrc(url);
        try {
          const poster = await buildPrintableQrDataUrl({
            qrDataUrl: url,
            token,
            label,
            heading: printHeading,
          });
          if (alive) setPrintSrc(poster);
        } catch {
          if (alive) setPrintSrc(url);
        }
      })
      .catch(() => {
        if (alive) {
          setSrc("");
          setPrintSrc("");
        }
      });
    return () => { alive = false; };
  }, [token, label, printHeading]);

  if (!token) {
    return <p className="text-[11px] text-slate-400 italic">{emptyText}</p>;
  }

  const downloadHref = printSrc || src;

  if (compact) {
    return (
      <span className="inline-flex items-center gap-2.5">
        {src
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={src} alt={`Mã QR ${token}`} className="w-16 h-16 rounded border border-slate-200 bg-white" />
          : <span className="w-16 h-16 rounded border border-slate-200 bg-slate-50" />}
        <span className="text-[11px] text-slate-500">
          <span className="block font-bold text-slate-700">{title}</span>
          <span className="block font-mono">{token}</span>
          {downloadHref && (
            <a href={downloadHref} download={fileName(label)}
              className="mt-1 inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline">
              <Download size={11} /> Tải ảnh QR
            </a>
          )}
        </span>
      </span>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl border border-slate-200 bg-white">
      {src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt={`Mã QR ${token}`} className="w-28 h-28 rounded-lg border border-slate-200 shrink-0" />
        : <span className="w-28 h-28 rounded-lg border border-slate-200 bg-slate-50 shrink-0 inline-flex items-center justify-center text-slate-300"><QrCode size={32} /></span>}
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs font-bold text-slate-800">{title}</p>
        <p className="text-[11px] text-slate-500 leading-relaxed">{description}</p>
        <p className="font-mono text-xs font-bold text-slate-700">{token}</p>
        {downloadHref && (
          <a href={downloadHref} download={fileName(label)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100">
            <Download size={13} /> Tải ảnh QR để in
          </a>
        )}
      </div>
    </div>
  );
}
