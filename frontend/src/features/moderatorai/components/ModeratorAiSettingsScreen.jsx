"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Trash2,
  ShieldCheck,
  ExternalLink,
  Save,
  RefreshCw,
  FileText,
  Upload,
  Download,
  RotateCcw,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/DashboardUI";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useAuth } from "@/features/auth";
import { listAvailableGeminiModels, testGeminiConnection } from "@/features/providerai/services/geminiClient";
import {
  DEFAULT_MOD_GEMINI_MODEL,
  DEFAULT_MODERATION_RUBRIC,
  MAX_RUBRIC_CHARS,
  MAX_RUBRIC_FILE_BYTES,
  MOD_GEMINI_MODEL_OPTIONS,
} from "../constants";
import {
  clearModeratorAiConfig,
  loadModeratorAiConfig,
  loadModeratorRubric,
  resetModeratorRubric,
  resolveModActiveModel,
  saveModeratorAiConfig,
  saveModeratorRubric,
  validateRubricContent,
} from "../services/moderatorAiStorage";

export default function ModeratorAiSettingsScreen() {
  const { user } = useAuth();
  const userId = user?.id ?? user?.userId ?? user?.email ?? null;
  const { confirm, confirmDialog } = useConfirm();

  const [savedConfig, setSavedConfig] = useState(() => ({
    apiKey: "",
    model: DEFAULT_MOD_GEMINI_MODEL,
    customModel: "",
    updatedAt: null,
  }));
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(DEFAULT_MOD_GEMINI_MODEL);
  const [customModel, setCustomModel] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [savedRubric, setSavedRubric] = useState(() => ({
    content: DEFAULT_MODERATION_RUBRIC,
    fileName: "tieu-chuan-kiem-duyet-journeygo.md",
    isCustom: false,
    updatedAt: null,
  }));
  const [rubricText, setRubricText] = useState(DEFAULT_MODERATION_RUBRIC);
  const [rubricFileName, setRubricFileName] = useState("tieu-chuan-kiem-duyet-journeygo.md");
  const [rubricError, setRubricError] = useState("");

  const [liveModels, setLiveModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef(null);
  const fileInputRef = useRef(null);

  const showNotice = (msg, durationMs = 4500) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNotice(msg);
    noticeTimerRef.current = setTimeout(() => {
      setNotice("");
      noticeTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => () => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
  }, []);

  // Nạp cấu hình & bộ quy tắc từ localStorage sau khi client hydrate (tránh lỗi SSR hydration mismatch)
  useEffect(() => {
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      const cfg = loadModeratorAiConfig(userId);
      const rub = loadModeratorRubric(userId);
      setSavedConfig(cfg);
      setApiKey(cfg.apiKey);
      setModel(cfg.model);
      setCustomModel(cfg.customModel);
      setSavedRubric(rub);
      setRubricText(rub.content);
      setRubricFileName(rub.fileName);
    });
    return () => { alive = false; };
  }, [userId]);

  const effectiveModel = resolveModActiveModel({ model, customModel });
  const hasApiKey = Boolean(savedConfig?.apiKey?.trim());
  const hasUnsavedConfig = (
    apiKey.trim() !== (savedConfig?.apiKey || "").trim()
    || model !== (savedConfig?.model || DEFAULT_MOD_GEMINI_MODEL)
    || customModel.trim() !== (savedConfig?.customModel || "").trim()
  );
  const hasUnsavedRubric = rubricText.trim() !== (savedRubric?.content || "").trim();
  const rubricValidation = validateRubricContent(rubricText);
  const missingKeySet = new Set(rubricValidation.missingCriteria.map((c) => c.key));

  const handleInsertDefaultCriteriaSection = () => {
    const marker = "\n---\n\n## II.";
    const idx = DEFAULT_MODERATION_RUBRIC.indexOf(marker);
    const sectionI = idx > 0 ? DEFAULT_MODERATION_RUBRIC.slice(0, idx).trim() : DEFAULT_MODERATION_RUBRIC;
    const combined = `${sectionI}\n\n---\n\n${rubricText.trim()}`.slice(0, MAX_RUBRIC_CHARS);
    setRubricText(combined);
    setRubricError("");
  };

  const modelOptions = (() => {
    const customOpt = MOD_GEMINI_MODEL_OPTIONS.find((m) => m.id === "__custom__");
    const base = liveModels.length > 0
      ? liveModels
      : MOD_GEMINI_MODEL_OPTIONS.filter((m) => m.id !== "__custom__");
    const exists = model === "__custom__" || base.some((m) => m.id === model);
    const withCurrent = exists
      ? base
      : [{ id: model, label: model, description: "Model đã lưu trước đó." }, ...base];
    return customOpt ? [...withCurrent, customOpt] : withCurrent;
  })();

  const handleFetchModels = async () => {
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setTestResult({ ok: false, message: "Vui lòng nhập Gemini API Key trước khi tải danh sách model." });
      return;
    }
    setLoadingModels(true);
    setTestResult(null);
    try {
      const list = await listAvailableGeminiModels({ apiKey: cleanKey, forceRefresh: true });
      if (list.length === 0) {
        setTestResult({ ok: false, message: "Không tìm thấy model generateContent nào khả dụng trên API Key này." });
        return;
      }
      setLiveModels(list);
      const currentValid = list.some((m) => m.id === effectiveModel);
      if (!currentValid) {
        setModel(list[0].id);
        setCustomModel("");
      }
      setTestResult({
        ok: true,
        message: `Đã tải ${list.length} model khả dụng từ Google AI Studio${!currentValid ? ` và tự chọn "${list[0].id}"` : ""}.`,
      });
    } catch (err) {
      setTestResult({ ok: false, message: err?.message || "Không tải được danh sách model từ Gemini API." });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveConfig = (e) => {
    e.preventDefault();
    setTestResult(null);
    const next = saveModeratorAiConfig(userId, {
      apiKey: apiKey.trim(),
      model,
      customModel: customModel.trim(),
    });
    setSavedConfig(next);
    showNotice("Đã lưu cấu hình Gemini API Key thành công.");
  };

  const handleTest = async () => {
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setTestResult({ ok: false, message: "Vui lòng nhập Gemini API Key trước khi kiểm tra." });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testGeminiConnection({ apiKey: cleanKey, model: effectiveModel });
      if (Array.isArray(res.availableModels) && res.availableModels.length > 0) {
        setLiveModels(res.availableModels);
      }
      if (res.autoSwitchedFrom && res.model) {
        setModel(res.model);
        setCustomModel("");
        const next = saveModeratorAiConfig(userId, { apiKey: cleanKey, model: res.model, customModel: "" });
        setSavedConfig(next);
        setTestResult({
          ok: true,
          message: `Model "${res.autoSwitchedFrom}" không còn hỗ trợ (404). Hệ thống đã tự chuyển sang "${res.model}" và kết nối thành công (${res.latencyMs} ms)!`,
        });
      } else {
        setTestResult({
          ok: true,
          message: hasUnsavedConfig
            ? `Kết nối thành công tới ${res.model} (${res.latencyMs} ms). Hãy bấm "Lưu cấu hình" bên dưới để áp dụng.`
            : `Kết nối thành công tới ${res.model} (${res.latencyMs} ms).`,
        });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err?.message || "Không thể kết nối tới Gemini API." });
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveKey = async () => {
    const ok = await confirm({
      tone: "danger",
      icon: "trash",
      title: "Xóa API Key khỏi trình duyệt?",
      description: "Khóa API trên máy này sẽ bị xóa. Bạn có thể nhập lại bất cứ lúc nào.",
      confirmLabel: "Xóa API Key",
    });
    if (!ok) return;
    const cleared = clearModeratorAiConfig(userId);
    setSavedConfig(cleared);
    setApiKey("");
    setTestResult(null);
    showNotice("Đã xóa Gemini API Key khỏi trình duyệt.");
  };

  const handleUploadRubricFile = async (e) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;
    setRubricError("");

    if (!/\.(md|txt|markdown)$/i.test(file.name)) {
      setRubricError("Chỉ hỗ trợ file văn bản chuẩn .md hoặc .txt.");
      return;
    }
    if (file.size > MAX_RUBRIC_FILE_BYTES) {
      setRubricError(`File quá lớn (tối đa ${Math.round(MAX_RUBRIC_FILE_BYTES / 1024)} KB).`);
      return;
    }
    try {
      const content = await file.text();
      const check = validateRubricContent(content);
      if (!check.valid) {
        setRubricError(check.errors.join(" "));
        return;
      }
      const saved = saveModeratorRubric(userId, { content, fileName: file.name });
      setSavedRubric(saved);
      setRubricText(saved.content);
      setRubricFileName(saved.fileName);
      showNotice(`Đã nạp và lưu bộ quy tắc từ file "${file.name}".`);
    } catch {
      setRubricError("Không đọc được nội dung file. Hãy thử lại với file UTF-8 (.md / .txt).");
    }
  };

  const handleSaveRubric = () => {
    setRubricError("");
    const check = validateRubricContent(rubricText);
    if (!check.valid) {
      setRubricError(check.errors.join(" "));
      return;
    }
    const saved = saveModeratorRubric(userId, { content: rubricText, fileName: rubricFileName });
    setSavedRubric(saved);
    setRubricText(saved.content);
    setRubricFileName(saved.fileName);
    showNotice("Đã lưu bộ quy tắc kiểm duyệt. Trợ lý AI kiểm duyệt sẽ áp dụng ngay quy tắc mới.");
  };

  const handleExportRubric = () => {
    const blob = new Blob([rubricText], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = rubricFileName || "tieu-chuan-kiem-duyet-journeygo.md";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleResetRubric = async () => {
    const ok = await confirm({
      tone: "warning",
      icon: "warning",
      title: "Khôi phục bộ quy tắc mặc định JourneyGo?",
      description: "Các chỉnh sửa tùy chỉnh hiện tại trên bộ quy tắc sẽ được thay bằng bộ tiêu chuẩn 5 tiêu chí mặc định.",
      confirmLabel: "Khôi phục mặc định",
    });
    if (!ok) return;
    const restored = resetModeratorRubric(userId);
    setSavedRubric(restored);
    setRubricText(restored.content);
    setRubricFileName(restored.fileName);
    setRubricError("");
    showNotice("Đã khôi phục bộ quy tắc kiểm duyệt mặc định của JourneyGo.");
  };

  return (
    <div className="space-y-5 pb-6">
      {confirmDialog}

      <PageHeader
        compact
        title="Cấu hình Trợ lý AI Kiểm duyệt"
        subtitle="Thiết lập Google Gemini API Key và bộ tiêu chuẩn kiểm duyệt tour để Trợ lý AI tự động rà lỗi, gắn cờ và soạn ghi chú gửi đối tác."
      />

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-semibold text-indigo-900 flex items-center gap-2"
        >
          <CheckCircle2 size={16} className="shrink-0 text-indigo-600" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          {/* Thẻ 1: Cấu hình Gemini API Key */}
          <form
            onSubmit={handleSaveConfig}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                  <KeyRound size={18} />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">1. Kết nối Google Gemini API</h2>
                  <p className="text-xs text-slate-500">
                    Khóa API được bảo mật trực tiếp trên thiết bị của bạn và kết nối thẳng tới Google Gemini.
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  hasApiKey
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                }`}
              >
                {hasApiKey ? "Đã cấu hình API Key" : "Chưa nhập API Key"}
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mod-gemini-api-key" className="block text-xs font-bold text-slate-700">
                Google Gemini API Key
              </label>
              <div className="relative flex items-center">
                <input
                  id="mod-gemini-api-key"
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    setTestResult(null);
                  }}
                  placeholder="AIzaSy..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 py-2.5 text-sm font-mono text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? "Ẩn API Key" : "Hiện API Key"}
                  className="absolute right-2.5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Lấy khóa tại{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-indigo-700 hover:underline inline-flex items-center gap-0.5"
                >
                  Google AI Studio <ExternalLink size={11} />
                </a>
                .
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="mod-gemini-model" className="block text-xs font-bold text-slate-700">
                  Model Gemini sử dụng
                  {liveModels.length > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                      {liveModels.length} model khả dụng
                    </span>
                  )}
                </label>
                <button
                  type="button"
                  onClick={handleFetchModels}
                  disabled={loadingModels || !apiKey.trim()}
                  className="text-[11px] font-bold text-indigo-700 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  {loadingModels ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                  Tải model khả dụng
                </button>
              </div>
              <select
                id="mod-gemini-model"
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setTestResult(null);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              >
                {modelOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {model === "__custom__" && (
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="Ví dụ: gemini-3.5-flash-lite"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              )}
            </div>

            {testResult && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 ${
                  testResult.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {testResult.ok
                  ? <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                  : <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition active:scale-[0.98]"
                >
                  <Save size={14} /> Lưu cấu hình
                </button>
                {hasUnsavedConfig && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                    Chưa lưu thay đổi
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !apiKey.trim()}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {testing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} className="text-indigo-600" />}
                  Kiểm tra kết nối
                </button>
              </div>

              {hasApiKey && (
                <button
                  type="button"
                  onClick={handleRemoveKey}
                  className="h-9 px-3 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100/70 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={14} /> Xóa key
                </button>
              )}
            </div>
          </form>

          {/* Thẻ 2: File / Bộ quy tắc tiêu chuẩn kiểm duyệt */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                  <FileText size={18} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900">2. Bộ quy tắc / File tiêu chuẩn kiểm duyệt</h2>
                  <p className="text-xs text-slate-500 truncate">
                    Đang áp dụng: <b className="text-slate-700">{rubricFileName}</b>
                    {savedRubric.isCustom ? " (tùy chỉnh)" : " (mặc định JourneyGo)"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.txt,.markdown,text/plain,text/markdown"
                  onChange={handleUploadRubricFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={13} /> Tải file (.md / .txt)
                </button>
                <button
                  type="button"
                  onClick={handleExportRubric}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download size={13} /> Xuất file
                </button>
              </div>
            </div>

            {rubricError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 flex items-center gap-2">
                <AlertCircle size={14} className="shrink-0" />
                <span>{rubricError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <label htmlFor="mod-rubric-editor" className="font-bold text-slate-700">
                  Nội dung tiêu chuẩn AI dùng để đánh giá tour
                </label>
                <span className="tabular-nums">
                  {rubricText.length.toLocaleString("vi-VN")} / {MAX_RUBRIC_CHARS.toLocaleString("vi-VN")} ký tự
                </span>
              </div>
              <textarea
                id="mod-rubric-editor"
                rows={14}
                maxLength={MAX_RUBRIC_CHARS}
                value={rubricText}
                onChange={(e) => {
                  setRubricText(e.target.value);
                  setRubricError("");
                }}
                placeholder="Nhập các quy tắc để một tour đạt chuẩn kiểm duyệt…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white p-3.5 text-xs font-mono leading-relaxed text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 [scrollbar-width:thin]"
              />
              {/* Thanh kiểm tra độ phủ 5 tiêu chí bắt buộc theo thời gian thực */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    ["interactive", "Tính tương tác"],
                    ["localExpertise", "Tính bản địa"],
                    ["storytelling", "Tính câu chuyện"],
                    ["culturalRatio", "Tỷ trọng văn hóa"],
                    ["authenticMedia", "Hình ảnh / video"],
                  ].map(([key, label]) => {
                    const missing = missingKeySet.has(key);
                    return (
                      <span
                        key={key}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${
                          missing
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {missing ? <AlertCircle size={11} /> : <CheckCircle2 size={11} />}
                        {label}
                      </span>
                    );
                  })}
                </div>
                {rubricValidation.missingCriteria.length > 0 && (
                  <button
                    type="button"
                    onClick={handleInsertDefaultCriteriaSection}
                    className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    + Chèn nhanh 5 tiêu chí bắt buộc
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveRubric}
                  className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition active:scale-[0.98]"
                >
                  <Save size={14} /> Lưu bộ quy tắc
                </button>
                {hasUnsavedRubric && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                    Chưa lưu bộ quy tắc
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleResetRubric}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={13} /> Khôi phục mặc định
              </button>
            </div>
          </section>
        </div>

        {/* Cột hướng dẫn */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/60 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-indigo-950">
              <ShieldCheck size={17} className="shrink-0 text-indigo-700" />
              <h3 className="text-xs font-bold uppercase tracking-wide">Trợ lý AI kiểm duyệt an toàn</h3>
            </div>
            <ul className="text-xs text-indigo-950/85 space-y-1.5 list-disc pl-4 leading-relaxed">
              <li>Kết nối trực tiếp tới <b>Google Gemini</b> bằng khóa API của bạn, đảm bảo riêng tư ngay trên thiết bị làm việc.</li>
              <li>Chỉ gửi <b>đúng hồ sơ tour đang mở</b> + <b>bộ quy tắc kiểm duyệt</b>, không đọc hay làm lộ dữ liệu tour của đối tác khác.</li>
              <li>AI chỉ đề xuất tích tiêu chí, gắn cờ &amp; soạn note — <b>Kiểm duyệt viên luôn là người xác nhận và ra quyết định cuối cùng</b>.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Quy trình dùng nhanh</h3>
            <ol className="text-xs text-slate-600 space-y-2 list-decimal pl-4 leading-relaxed">
              <li>Nhập <b>Gemini API Key</b> → bấm <b>Kiểm tra kết nối</b> → <b>Lưu cấu hình</b>.</li>
              <li>Tải lên file <b>.md / .txt</b> chứa bộ tiêu chuẩn kiểm duyệt (hoặc chỉnh trực tiếp bộ mặc định JourneyGo) → <b>Lưu bộ quy tắc</b>.</li>
              <li>Mở một tour chờ duyệt trong mục <b>Thẩm định tour</b> → bấm nút <b>Trợ lý AI kiểm duyệt</b> ở thanh trên cùng.</li>
              <li>Xem đánh giá 5 tiêu chí, bấm <b>Nhảy tới vị trí</b> / <b>Gắn cờ &amp; thêm note</b> cho những lỗi bạn đồng ý rồi gửi kết quả.</li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
