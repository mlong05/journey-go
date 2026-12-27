/**
 * Service cho luồng "Đăng ký trở thành đối tác" + Admin quản lý đơn đăng ký.
 *
 * ── Contract (public) ──
 *  • POST /partner-applications/otp/send    → gửi OTP 6 số (hạn 5', 3 lần/ngày)
 *  • POST /partner-applications/otp/verify  → xác minh OTP → biết email đã có tài khoản chưa
 *  • POST /partner-applications/draft       → lưu nháp (tự động lưu dần theo từng giai đoạn)
 *  • GET  /partner-applications/draft       → lấy bản nháp đã lưu
 *  • GET  /partner-applications/import/template → tải file mẫu Excel (.xlsx)
 *  • POST /partner-applications/import/preview  → kiểm tra file Excel
 *  • POST /partner-applications/import          → nhập file Excel vào bản nháp
 *  • POST /partner-applications/submit      → gửi đơn (backend kiểm tra lại toàn bộ dữ liệu)
 *  • GET  /partner-applications/mine        → đơn của tôi (mới nhất)
 *
 * ── Contract (moderator — legal review) ──
 *  • GET   /partner-applications/moderator/queue
 *  • GET   /partner-applications/moderator/stats
 *  • GET   /partner-applications/moderator/{id}
 *  • PATCH /partner-applications/moderator/{id}/legal-review
 *
 * ── Contract (admin) ──
 *  • GET  /partner-applications/queue       → hàng đợi duyệt
 *  • GET  /partner-applications/stats       → thống kê theo trạng thái
 *  • PATCH /partner-applications/{id}/approve
 *  • PATCH /partner-applications/{id}/reject
 */
import { apiClient } from "@/services/apiClient";

const ENDPOINT = "/partner-applications";

/** Gửi OTP xác minh email. */
export async function sendOtp(email) {
  const res = await apiClient.post(`${ENDPOINT}/otp/send`, { email });
  return res?.data ?? res;
}


/** Xác minh OTP → trả về { email, accountExists, message }. */
export async function verifyOtp(email, otp) {
  const res = await apiClient.post(`${ENDPOINT}/otp/verify`, { email, otp });
  return res?.data ?? res;
}

/** Lưu nháp đơn đăng ký. */
export async function saveDraft(payload) {
  const res = await apiClient.post(`${ENDPOINT}/draft`, payload);
  return res?.data ?? res;
}

/** Lấy bản nháp đơn đăng ký (khôi phục khi reload). */
export async function getDraft(email, verificationToken) {
  const res = await apiClient.get(`${ENDPOINT}/draft`, {
    params: {
      email,
      ...(verificationToken ? { verificationToken } : {}),
    },
  });
  return res?.data ?? res;
}

/** Tải file mẫu Excel (.xlsx) đăng ký đối tác. */
export async function downloadImportTemplate({ sample = false } = {}) {
  const url = `${apiClient.baseUrl}${ENDPOINT}/import/template?sample=${Boolean(sample)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || "Không tải được file mẫu.");
  }
  const blob = await res.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = sample
    ? "vi-du-dang-ky-doi-tac.xlsx"
    : "mau-dang-ky-doi-tac.xlsx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Kiểm tra file Excel đăng ký đối tác (chưa lưu). */
export async function previewImportExcel(file, email, verificationToken) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("email", email);
  if (verificationToken) fd.append("verificationToken", verificationToken);
  const res = await apiClient.upload(`${ENDPOINT}/import/preview`, fd);
  return res?.data ?? res;
}

/** Nhập dữ liệu từ file Excel vào bản nháp. */
export async function importExcel(file, email, verificationToken) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("email", email);
  if (verificationToken) fd.append("verificationToken", verificationToken);
  const res = await apiClient.upload(`${ENDPOINT}/import`, fd);
  return res?.data ?? res;
}

/** Gửi đơn đăng ký để duyệt. */
export async function submitApplication(payload) {
  const res = await apiClient.post(`${ENDPOINT}/submit`, payload);
  return res?.data ?? res;
}

/** Đơn đăng ký của tôi (mới nhất). */
export async function getMyApplication() {
  const res = await apiClient.get(`${ENDPOINT}/mine`);
  return res?.data ?? res;
}

/** Kiểm tra activation token có còn hợp lệ (chưa dùng, chưa hết hạn) không. */
export async function checkActivationToken(token) {
  const res = await apiClient.get(`${ENDPOINT}/activate/check`, {
    params: { token },
  });
  return res?.data ?? res;
}

/** Thiết lập mật khẩu bằng activation token nhận được qua email duyệt. */
export async function activateAccount(token, newPassword, confirmPassword) {
  const res = await apiClient.post(`${ENDPOINT}/activate`, {
    token,
    newPassword,
    confirmPassword,
  });
  return res?.data ?? res;
}

/**
 * Tải lên tài liệu hồ sơ (giấy phép, GPKD, giấy ký quỹ).
 *
 * Người đăng ký CHƯA có tài khoản ⇒ chưa có JWT ⇒ endpoint upload chung
 * (`/upload/image`) sẽ trả 401. Endpoint riêng của luồng đăng ký yêu cầu
 * `verificationToken` — bằng chứng "email đã xác minh OTP" do server cấp.
 *
 * @param {File} file
 * @param {string} email
 * @param {string} verificationToken
 * @returns {Promise<string>} URL của tài liệu
 */
export async function uploadDocument(file, email, verificationToken) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("email", email);
  fd.append("verificationToken", verificationToken);
  const res = await apiClient.upload(`${ENDPOINT}/documents`, fd);
  return res?.data?.url || res?.url || res?.data?.fileUrl || "";
}

/** Danh sách hồ sơ chờ thẩm định pháp lý (Kiểm duyệt viên). */
export async function getPartnerLegalReviewQueue({ legalStatus, page = 0, size = 20 } = {}) {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (legalStatus) params.append("legalStatus", legalStatus);
  const res = await apiClient.get(`${ENDPOINT}/moderator/queue?${params.toString()}`);
  return res?.data ?? res;
}

/** Thống kê số hồ sơ theo trạng thái thẩm định pháp lý (Kiểm duyệt viên). */
export async function getPartnerLegalReviewStats() {
  const res = await apiClient.get(`${ENDPOINT}/moderator/stats`);
  return res?.data ?? res;
}

/** Chi tiết 2 nhóm thông tin người đại diện & doanh nghiệp (Kiểm duyệt viên). */
export async function getPartnerLegalReviewById(id) {
  const res = await apiClient.get(`${ENDPOINT}/moderator/${id}`);
  return res?.data ?? res;
}

/** Kiểm duyệt viên gửi kết quả thẩm định giấy tờ (hợp lệ / không hợp lệ) về cho Admin. */
export async function submitLegalReview(id, { valid, note }) {
  const res = await apiClient.patch(`${ENDPOINT}/moderator/${id}/legal-review`, {
    valid: Boolean(valid),
    note: note || null,
  });
  return res?.data ?? res;
}

/** Hàng đợi duyệt (Admin). */
export async function getQueue({ status, page = 0, size = 20 } = {}) {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (status) params.append("status", status);
  const res = await apiClient.get(`${ENDPOINT}/queue?${params.toString()}`);
  return res?.data ?? res;
}

/** Thống kê số đơn theo trạng thái (Admin). */
export async function getStats() {
  const res = await apiClient.get(`${ENDPOINT}/stats`);
  return res?.data ?? res;
}

/** Chi tiết đơn kèm lịch sử kiểm duyệt. */
export async function getById(id) {
  const res = await apiClient.get(`${ENDPOINT}/${id}`);
  return res?.data ?? res;
}

/** Admin duyệt đơn. */
export async function approveApplication(id, note) {
  const res = await apiClient.patch(`${ENDPOINT}/${id}/approve`, { note: note || null });
  return res?.data ?? res;
}

/** Admin từ chối đơn — bắt buộc có lý do. */
export async function rejectApplication(id, reason) {
  const res = await apiClient.patch(`${ENDPOINT}/${id}/reject`, { reason });
  return res?.data ?? res;
}
