"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import {
  downloadImportTemplate,
  importExcel,
  previewImportExcel,
} from "@/features/partnerapplication/services/partnerApplicationService";
import { useT } from "@/i18n";

const MAX_BYTES = 5 * 1024 * 1024;

function formatWhere(issue, t) {
  return (
    [
      issue.sheet,
      issue.row ? `${t("home.pr.import.rowPrefix")} ${issue.row}` : null,
      issue.field,
    ]
      .filter(Boolean)
      .join(" · ") || t("home.pr.import.wholeFile")
  );
}

function IssueList({ items, tone, t }) {
  const cls =
    tone === "error"
      ? { box: "border-rose-200 bg-rose-50/70", where: "text-rose-700" }
      : { box: "border-amber-200 bg-amber-50/70", where: "text-amber-800" };
  return (
    <ul
      className={`max-h-48 divide-y divide-white/70 overflow-y-auto overscroll-contain rounded-xl border ${cls.box} [scrollbar-width:thin]`}
    >
      {items.map((issue, idx) => (
        <li key={idx} className="px-3.5 py-2.5 text-xs leading-relaxed">
          <span className={`font-bold ${cls.where}`}>
            {formatWhere(issue, t)}
          </span>
          <span className="text-slate-700"> — {issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Dialog nhập hồ sơ đăng ký đối tác từ file Excel (.xlsx):
 * tải file mẫu → chọn file (tự kiểm tra) → áp dụng vào biểu mẫu.
 */
export default function PartnerImportDialog({
  open,
  onClose,
  email,
  verificationToken,
  onImported,
}) {
  const t = useT();
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState(null); // "template" | "sample"
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");
  const busy = checking || importing;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, busy, onClose]);

  if (!open || typeof document === "undefined") return null;

  const reset = () => {
    setFile(null);
    setResult(null);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose?.();
  };

  const handleDownload = async (sample) => {
    setDownloading(sample ? "sample" : "template");
    setError("");
    try {
      await downloadImportTemplate({ sample });
    } catch (err) {
      setError(err?.message || t("home.pr.import.errDownload"));
    } finally {
      setDownloading(null);
    }
  };

  const handleChoose = async (picked) => {
    if (!picked || busy) return;
    setResult(null);
    setError("");
    if (!picked.name.toLowerCase().endsWith(".xlsx")) {
      setFile(null);
      setError(t("home.pr.import.errExtension"));
      return;
    }
    if (picked.size > MAX_BYTES) {
      setFile(null);
      setError(t("home.pr.import.errTooLarge"));
      return;
    }
    setFile(picked);
    setChecking(true);
    try {
      const previewRes = await previewImportExcel(
        picked,
        email,
        verificationToken
      );
      setResult(previewRes);
    } catch (err) {
      setError(err?.message || t("home.pr.import.errPreview"));
    } finally {
      setChecking(false);
    }
  };

  const handleApply = async () => {
    if (!file || !result?.valid || busy) return;
    setImporting(true);
    setError("");
    try {
      const importedRes = await importExcel(file, email, verificationToken);
      if (!importedRes?.valid) {
        setResult(importedRes);
        return;
      }
      reset();
      await onImported?.(importedRes.data, importedRes.warnings || []);
    } catch (err) {
      const payload = err?.payload?.data;
      if (payload && Array.isArray(payload.errors)) {
        setResult(payload);
      } else {
        setError(err?.message || t("home.pr.import.errApply"));
      }
    } finally {
      setImporting(false);
    }
  };

  const parsedData = result?.data;
  const errors = result?.errors || [];
  const warnings = result?.warnings || [];

  const summaryChips = parsedData
    ? [
        parsedData.representativeName && [
          t("home.pr.s1.repName"),
          parsedData.representativeName,
        ],
        parsedData.phone && [t("home.pr.s1.phone"), parsedData.phone],
        parsedData.businessName && [
          t("home.pr.s2.businessName"),
          parsedData.businessName,
        ],
        parsedData.taxCode && [t("home.pr.s2.taxCode"), parsedData.taxCode],
        parsedData.addressDetail && [
          t("home.pr.s2.addressDetail"),
          parsedData.addressDetail,
        ],
        parsedData.bankAccountNumber && [
          t("home.pr.s3.bankAccount"),
          parsedData.bankAccountNumber,
        ],
        parsedData.bankAccountHolder && [
          t("home.pr.s3.bankHolder"),
          parsedData.bankAccountHolder,
        ],
      ].filter(Boolean)
    : [];

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center p-4"
      role="presentation"
    >
      <div
        onClick={close}
        className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-import-title"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-[0_30px_80px_-20px_rgba(15,23,42,0.35)]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-6 pb-4 pt-5">
          <div>
            <h2
              id="partner-import-title"
              className="flex items-center gap-2 text-base font-bold text-slate-900"
            >
              <FileSpreadsheet size={18} className="text-emerald-700" />
              {t("home.pr.import.dialogTitle")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {t("home.pr.import.dialogDesc")}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label={t("common.close")}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Step 1: Download template */}
          <section className="space-y-2">
            <h3 className="text-[13px] font-bold text-slate-800">
              {t("home.pr.import.step1Title")}
            </h3>
            <p className="text-xs text-slate-500">
              {t("home.pr.import.step1Hint")}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownload(false)}
                disabled={Boolean(downloading)}
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 text-[13px] font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
              >
                {downloading === "template" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Download size={15} />
                )}
                {t("home.pr.import.downloadTemplateBtn")}
              </button>
              <button
                type="button"
                onClick={() => handleDownload(true)}
                disabled={Boolean(downloading)}
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                {downloading === "sample" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <FileText size={15} />
                )}
                {t("home.pr.import.downloadSampleBtn")}
              </button>
            </div>
          </section>

          {/* Step 2: Pick file */}
          <section className="space-y-2">
            <h3 className="text-[13px] font-bold text-slate-800">
              {t("home.pr.import.step2Title")}
            </h3>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleChoose(e.dataTransfer.files?.[0]);
              }}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                busy ? "cursor-wait" : "cursor-pointer"
              } ${
                dragOver
                  ? "border-emerald-400 bg-emerald-50/60"
                  : "border-slate-200 hover:border-emerald-300 hover:bg-slate-50"
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                className="sr-only"
                disabled={busy}
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => handleChoose(e.target.files?.[0])}
              />
              {checking ? (
                <Loader2 size={22} className="animate-spin text-emerald-600" />
              ) : (
                <UploadCloud size={22} className="text-slate-400" />
              )}
              <span className="text-[13px] font-semibold text-slate-700">
                {checking
                  ? t("home.pr.import.checking")
                  : file
                  ? file.name
                  : t("home.pr.import.dropzoneTitle")}
              </span>
              <span className="text-[11px] text-slate-400">
                {file && !checking
                  ? t("home.pr.import.dropzoneReplace")
                  : t("home.pr.import.dropzoneHint")}
              </span>
            </label>
          </section>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
              <XCircle size={15} className="mt-px shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Check result */}
          {result && !checking && (
            <section className="space-y-3">
              {result.valid ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-[13px] font-bold text-emerald-800">
                    <CheckCircle2 size={15} />
                    {t("home.pr.import.validTitle")}
                  </p>
                  {summaryChips.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {summaryChips.map(([k, v]) => (
                        <span
                          key={k}
                          className="max-w-full truncate rounded-md border border-emerald-100 bg-white px-2.5 py-1 text-[11px] text-slate-700"
                        >
                          <span className="font-medium text-slate-500">{k}:</span>{" "}
                          <span className="font-bold text-slate-800">{v}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[13px] font-bold text-rose-700">
                    <XCircle size={15} />
                    {t("home.pr.import.invalidTitle").replace(
                      "{count}",
                      String(errors.length)
                    )}
                  </p>
                  <IssueList items={errors} tone="error" t={t} />
                </div>
              )}

              {warnings.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-800">
                    <AlertTriangle size={15} />
                    {t("home.pr.import.warningTitle")}
                  </p>
                  <IssueList items={warnings} tone="warning" t={t} />
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!result?.valid || busy}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-[13px] font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing && <Loader2 size={15} className="animate-spin" />}
            {t("home.pr.import.applyBtn")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
