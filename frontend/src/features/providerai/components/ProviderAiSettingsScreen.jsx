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
  Globe,
  Bot,
  Save,
  RefreshCw,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/DashboardUI";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DEFAULT_GEMINI_MODEL, GEMINI_MODEL_OPTIONS } from "../constants";
import { useProviderAi } from "../context/ProviderAiContext";
import { resolveActiveModel } from "../services/aiStorage";
import { listAvailableGeminiModels, testGeminiConnection } from "../services/geminiClient";

export default function ProviderAiSettingsScreen() {
  const ai = useProviderAi();
  const { confirm, confirmDialog } = useConfirm();

  const [apiKey, setApiKey] = useState(ai?.config?.apiKey || "");
  const [model, setModel] = useState(ai?.config?.model || DEFAULT_GEMINI_MODEL);
  const [customModel, setCustomModel] = useState(ai?.config?.customModel || "");
  const [useSearchGrounding, setUseSearchGrounding] = useState(Boolean(ai?.config?.useSearchGrounding));
  const [showKey, setShowKey] = useState(false);

  const [liveModels, setLiveModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null); // { ok, message }
  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef(null);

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

  const hasUnsavedChanges = (
    apiKey.trim() !== (ai?.config?.apiKey || "").trim()
    || model !== (ai?.config?.model || DEFAULT_GEMINI_MODEL)
    || customModel.trim() !== (ai?.config?.customModel || "").trim()
    || Boolean(useSearchGrounding) !== Boolean(ai?.config?.useSearchGrounding)
  );

  const configSignature = `${ai?.userId ?? "anon"}-${ai?.config?.updatedAt ?? "init"}-${ai?.config?.apiKey ? "1" : "0"}`;
  const [seenSignature, setSeenSignature] = useState(configSignature);
  if (configSignature !== seenSignature) {
    setSeenSignature(configSignature);
    setApiKey(ai?.config?.apiKey || "");
    setModel(ai?.config?.model || DEFAULT_GEMINI_MODEL);
    setCustomModel(ai?.config?.customModel || "");
    setUseSearchGrounding(Boolean(ai?.config?.useSearchGrounding));
  }

  const effectiveModel = resolveActiveModel({ model, customModel });

  // Gộp danh sách model live từ Google API (nếu đã tải) + danh sách mặc định + tùy chọn tự nhập
  const modelOptions = (() => {
    const customOpt = GEMINI_MODEL_OPTIONS.find((m) => m.id === "__custom__");
    const base = liveModels.length > 0
      ? liveModels
      : GEMINI_MODEL_OPTIONS.filter((m) => m.id !== "__custom__");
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
        setTestResult({
          ok: false,
          message: "Không tìm thấy model generateContent nào đang mở trên API Key này.",
        });
        return;
      }
      setLiveModels(list);
      // Nếu model đang chọn không nằm trong danh sách thực tế -> tự chọn model đầu tiên khả dụng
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
      setTestResult({
        ok: false,
        message: err?.message || "Không tải được danh sách model từ Gemini API.",
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!ai) return;
    setTestResult(null);
    ai.updateConfig({
      apiKey: apiKey.trim(),
      model,
      customModel: customModel.trim(),
      useSearchGrounding,
    });
    showNotice("Đã lưu cấu hình AI vào trình duyệt (localStorage). Bạn có thể mở Trợ lý AI ở góc dưới bên phải để bắt đầu.", 5000);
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
        // Tự cập nhật luôn cấu hình nếu người dùng đã lưu key trước đó
        ai?.updateConfig({
          apiKey: cleanKey,
          model: res.model,
          customModel: "",
          useSearchGrounding,
        });
        setTestResult({
          ok: true,
          message: `Model "${res.autoSwitchedFrom}" không còn hỗ trợ (404). Hệ thống đã tự dò, chuyển sang "${res.model}" và kết nối thành công (${res.latencyMs} ms)!`,
        });
      } else {
        setTestResult({
          ok: true,
          message: hasUnsavedChanges
            ? `Kết nối thành công tới ${res.model} (${res.latencyMs} ms). Hãy bấm "Lưu cấu hình" bên dưới để áp dụng.`
            : `Kết nối thành công tới ${res.model} (${res.latencyMs} ms).`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err?.message || "Không thể kết nối tới Gemini API.",
      });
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
    if (!ok || !ai) return;
    ai.removeConfig();
    setApiKey("");
    setTestResult(null);
    showNotice("Đã xóa API Key khỏi trình duyệt.", 4000);
  };

  const handleClearWorkspace = async () => {
    const ok = await confirm({
      tone: "warning",
      icon: "warning",
      title: "Xóa lịch sử chat & danh sách phiên AI?",
      description: "Chỉ xóa lịch sử hội thoại lưu cục bộ trên trình duyệt này. Các bản nháp tour đã lưu trong mục Quản lý Tour vẫn được giữ nguyên.",
      confirmLabel: "Xóa lịch sử cục bộ",
    });
    if (!ok || !ai) return;
    await ai.clearAllWorkspace();
    showNotice("Đã làm mới lịch sử hội thoại AI cục bộ.", 4000);
  };

  return (
    <div className="space-y-5 pb-6">
      {confirmDialog}

      <PageHeader
        compact
        title="Cấu hình Trợ lý AI (API Key)"
        subtitle="Tự nhập Google Gemini API Key để kích hoạt Trợ lý AI tạo bản nháp tour và tối ưu nội dung ngay trên máy của bạn."
      >
        <button
          type="button"
          onClick={() => ai?.openDrawer("chat")}
          className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition active:scale-[0.98]"
        >
          <Bot size={16} /> Mở Trợ lý AI
        </button>
      </PageHeader>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        {/* Form cấu hình chính */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                <KeyRound size={18} />
              </span>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Kết nối Google Gemini API</h2>
                <p className="text-xs text-slate-500">
                  Khóa API lưu trực tiếp trong <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700">localStorage</code> của trình duyệt này.
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                ai?.hasApiKey
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {ai?.hasApiKey ? "Đã cấu hình API Key" : "Chưa nhập API Key"}
            </span>
          </div>

          {/* Input API Key */}
          <div className="space-y-1.5">
            <label htmlFor="provider-gemini-api-key" className="block text-xs font-bold text-slate-700">
              Google Gemini API Key
            </label>
            <div className="relative flex items-center">
              <input
                id="provider-gemini-api-key"
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestResult(null);
                }}
                placeholder="AIzaSy..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 py-2.5 text-sm font-mono text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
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
              Lấy miễn phí tại{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-700 hover:underline inline-flex items-center gap-0.5"
              >
                Google AI Studio <ExternalLink size={11} />
              </a>
              . Nên dùng khóa riêng có giới hạn ngân sách.
            </p>
          </div>

          {/* Chọn model */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="provider-gemini-model" className="block text-xs font-bold text-slate-700">
                Model Gemini sử dụng
                {liveModels.length > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                    {liveModels.length} model khả dụng từ key
                  </span>
                )}
              </label>
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={loadingModels || !apiKey.trim()}
                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                {loadingModels ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                Tải model khả dụng
              </button>
            </div>
            <select
              id="provider-gemini-model"
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                setTestResult(null);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
            >
              {modelOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {model === "__custom__" ? (
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="Ví dụ: gemini-3.5-flash-lite"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
              />
            ) : (
              <p className="text-[11px] text-slate-500">
                {modelOptions.find((m) => m.id === model)?.description || "Bấm \"Tải model khả dụng\" để lấy đúng danh sách model đang bật trên API Key."}
              </p>
            )}
          </div>

          {/* Bật / tắt tra cứu thông tin bên ngoài */}
          <label className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={useSearchGrounding}
              onChange={(e) => setUseSearchGrounding(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Globe size={14} className="text-emerald-600" />
                Cho phép AI tra cứu thông tin thực tế bên ngoài (Google Search Grounding)
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                Khi tạo tour mới, AI sẽ tìm hiểu thêm dữ liệu địa danh, lịch sử bên ngoài. <b>Khuyên tắt khi dùng Free tier</b> để tiết kiệm lượt gọi và tránh lỗi giới hạn tốc độ (429); nếu bật mà chạm hạn mức, hệ thống sẽ tự bỏ qua bước tra cứu để tiếp tục tạo tour.
              </p>
            </div>
          </label>

          {/* Kết quả test kết nối */}
          {testResult && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 ${
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          {/* Nút hành động */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition active:scale-[0.98]"
              >
                <Save size={14} /> Lưu cấu hình
              </button>
              {hasUnsavedChanges && (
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
                {testing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} className="text-emerald-600" />}
                Kiểm tra kết nối
              </button>
            </div>

            {ai?.hasApiKey && (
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

        {/* Cột thông tin bảo mật & hướng dẫn */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-900">
              <ShieldCheck size={17} className="shrink-0 text-emerald-700" />
              <h3 className="text-xs font-bold uppercase tracking-wide">Chạy trực tiếp trên máy bạn</h3>
            </div>
            <ul className="text-xs text-emerald-950/85 space-y-1.5 list-disc pl-4 leading-relaxed">
              <li>API Key được lưu riêng theo tài khoản trong trình duyệt hiện tại, <b>không lưu vào cơ sở dữ liệu</b> JourneyGo.</li>
              <li>Mọi yêu cầu tạo nội dung đi thẳng từ trình duyệt tới Google Gemini API.</li>
              <li>Lịch sử chat và danh sách đợt tạo tour được lưu cục bộ trong <b>IndexedDB</b> để giữ ngữ cảnh khi bạn chuyển tab hoặc tải lại trang.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Cách dùng nhanh</h3>
            <ol className="text-xs text-slate-600 space-y-2 list-decimal pl-4 leading-relaxed">
              <li>Nhập <b>Gemini API Key</b> và bấm <b>Kiểm tra kết nối → Lưu cấu hình</b>.</li>
              <li>Bấm biểu tượng <b>Trợ lý AI</b> góc phải màn hình → chọn <b>Tạo tour bằng AI</b>.</li>
              <li>Ra lệnh ví dụ: <i>&ldquo;Tạo cho tôi 3 tour di sản ở Hội An, Huế, Ninh Bình&rdquo;</i>.</li>
              <li>AI tự tạo các <b>bản nháp</b>. Mở từng tour để xem lại, hỏi AI chỉnh sửa câu chữ từng trường, kiểm tra ảnh &amp; tọa độ GPS rồi gửi duyệt.</li>
            </ol>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Dữ liệu phiên cục bộ</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Đang lưu <b>{ai?.sessions?.length || 0}</b> phiên trò chuyện và <b>{ai?.batches?.length || 0}</b> đợt tạo tour trên trình duyệt này.
            </p>
            <button
              type="button"
              onClick={handleClearWorkspace}
              className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} /> Xóa lịch sử chat cục bộ
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
