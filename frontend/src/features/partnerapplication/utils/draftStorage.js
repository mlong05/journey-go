/**
 * Lưu trữ và khôi phục bản nháp đăng ký đối tác trong localStorage,
 * kèm chuẩn hoá payload trước khi đồng bộ lên backend.
 */

export const PARTNER_DRAFT_STORAGE_KEY = "journeygo:partner-register:draft:v1";

/**
 * Đọc bản nháp đã lưu từ localStorage (an toàn cho SSR và dữ liệu hỏng).
 */
export function loadLocalDraft() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PARTNER_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      step: typeof parsed.step === "number" ? parsed.step : 1,
      maxReachedStep:
        typeof parsed.maxReachedStep === "number" ? parsed.maxReachedStep : 1,
      verificationToken:
        typeof parsed.verificationToken === "string"
          ? parsed.verificationToken
          : "",
      form: parsed.form && typeof parsed.form === "object" ? parsed.form : {},
      fileNames:
        parsed.fileNames && typeof parsed.fileNames === "object"
          ? parsed.fileNames
          : {},
      savedAt: parsed.savedAt || null,
    };
  } catch {
    return null;
  }
}

/**
 * Ghi bản nháp hiện tại xuống localStorage.
 */
export function saveLocalDraft(snapshot) {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(
      PARTNER_DRAFT_STORAGE_KEY,
      JSON.stringify({
        step: snapshot?.step ?? 1,
        maxReachedStep: snapshot?.maxReachedStep ?? 1,
        verificationToken: snapshot?.verificationToken ?? "",
        form: snapshot?.form ?? {},
        fileNames: snapshot?.fileNames ?? {},
        savedAt: snapshot?.savedAt ?? new Date().toISOString(),
      })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Xoá bản nháp khỏi localStorage (khi đã gửi đơn hoặc hồ sơ không còn sửa được).
 */
export function clearLocalDraft() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PARTNER_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Kiểm tra form có dữ liệu đáng lưu hay không (tránh ghi đè bằng form trống).
 */
export function hasMeaningfulDraftData(form, verificationToken) {
  if (verificationToken) return true;
  if (!form || typeof form !== "object") return false;
  return Object.values(form).some((value) => {
    if (typeof value === "boolean") return value;
    return typeof value === "string" && value.trim().length > 0;
  });
}

/**
 * Làm sạch các trường có @Pattern phía backend khi người dùng đang gõ dở
 * để lệnh lưu nháp lên server không bị từ chối với HTTP 400.
 * Dữ liệu đang gõ dở vẫn được giữ nguyên trong localStorage.
 */
export function sanitizeDraftPayloadForBackend(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const next = { ...payload };

  if (next.phone && !/^0\d{9,10}$/.test(String(next.phone).trim())) {
    next.phone = "";
  }
  if (next.taxCode && !/^\d{10}$/.test(String(next.taxCode).trim())) {
    next.taxCode = "";
  }
  if (
    next.bankAccountNumber &&
    !/^[0-9A-Z]{6,20}$/.test(String(next.bankAccountNumber).trim())
  ) {
    next.bankAccountNumber = "";
  }
  return next;
}
