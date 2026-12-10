"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ExternalLink, Loader2, X } from "lucide-react";
import { apiClient } from "@/services/apiClient";

/**
 * Kiểm tra URL tài liệu có phải định dạng PDF không (hỗ trợ URL Cloudinary, raw upload và Base64 data URL).
 */
export function isPdfDocumentUrl(url) {
  if (!url) return false;
  return (
    /\.pdf(\?|#|$)/i.test(url) ||
    /^data:application\/pdf/i.test(url) ||
    /\/raw\/upload\//i.test(url)
  );
}

/**
 * Chuyển URL PDF trên Cloudinary sang endpoint backend proxy để tránh bị Cloudinary
 * chặn delivery PDF (401 Unauthorized) trên tài khoản miễn phí.
 */
export function getDocumentPreviewUrl(url) {
  if (!url) return "";
  if (url.startsWith("https://res.cloudinary.com/") && isPdfDocumentUrl(url)) {
    return `${apiClient.baseUrl}/partner-applications/documents/preview?url=${encodeURIComponent(url)}`;
  }
  return url;
}

function PdfFrame({ previewUrl, title, isDataUrl }) {
  const [state, setState] = useState({ blobUrl: "", error: "" });

  useEffect(() => {
    if (!previewUrl) return undefined;
    const controller = new AbortController();
    let createdUrl = "";

    fetch(previewUrl, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const blob = await res.blob();
        const pdfBlob =
          blob.type === "application/pdf"
            ? blob
            : new Blob([blob], { type: "application/pdf" });
        createdUrl = URL.createObjectURL(pdfBlob);
        setState({ blobUrl: createdUrl, error: "" });
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setState({
          blobUrl: "",
          error: "Không thể tải bản xem trước PDF trực tiếp.",
        });
      });

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [previewUrl]);

  if (state.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <AlertTriangle size={28} className="text-amber-500" />
        <p className="text-sm font-medium text-slate-700">{state.error}</p>
        {!isDataUrl && (
          <a
            href={previewUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <ExternalLink size={14} />
            Mở tab mới
          </a>
        )}
      </div>
    );
  }

  if (!state.blobUrl) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2.5 text-slate-500">
        <Loader2 size={24} className="animate-spin text-emerald-600" />
        <p className="text-xs font-medium">Đang tải tài liệu PDF...</p>
      </div>
    );
  }

  return (
    <iframe
      src={state.blobUrl}
      title={title || "Xem trước tài liệu PDF"}
      className="h-full w-full border-0"
    />
  );
}

/**
 * Hộp thoại xem trước tài liệu đính kèm (ảnh hoặc PDF) ngay trong trang.
 */
export default function DocumentPreviewModal({ open, onClose, title, url }) {
  const isPdf = useMemo(() => isPdfDocumentUrl(url), [url]);
  const previewUrl = useMemo(() => getDocumentPreviewUrl(url), [url]);
  const isDataUrl = Boolean(url && url.startsWith("data:"));

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !url) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Xem tài liệu"}
    >
      <div
        className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <h3 className="min-w-0 truncate text-sm font-bold text-slate-900">
            {title || "Tài liệu đính kèm"}
          </h3>
          <div className="flex shrink-0 items-center gap-2">
            {!isDataUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                <ExternalLink size={12} />
                Mở tab mới
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-slate-50">
          {isPdf ? (
            <PdfFrame
              key={previewUrl}
              previewUrl={previewUrl}
              title={title}
              isDataUrl={isDataUrl}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt={title || "Tài liệu đính kèm"}
              className="mx-auto max-h-full max-w-full object-contain"
            />
          )}
        </div>
      </div>
    </div>
  );
}
