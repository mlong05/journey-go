/**
 * Service cho ProviderProfile (đối tác cung cấp nội dung) — dùng cho khu vực
 * `/provider` và `/provider/finance` trên Web.
 *
 * ── Contract ──
 *  • GET /provider-profiles/by-user/{userId} → ProviderProfileResponse { id, providerName, commissionRate, ... }
 *  • GET /provider-profiles/{providerProfileId}
 *  • GET /provider-profiles/active
 *  • GET /provider-profiles?active=true&page=0&size=10 → PageResponse<ProviderProfileResponse>
 *
 * ── Ghi chú ──
 *  Người dùng đăng nhập với role CONTENT_PROVIDER cần `providerProfileId` để gọi
 *  các API ví / doanh thu / settlement. `providerProfileId` KHÔNG bằng `userId` —
 *  nó là ID của bản ghi ProviderProfile. Vì vậy luôn lấy qua
 *  `/provider-profiles/by-user/{userId}`.
 */
import { apiClient } from "@/services/apiClient";

const ENDPOINT = "/provider-profiles";

/** Tìm hồ sơ đối tác theo user hiện tại — cách duy nhất để lấy `providerProfileId` của chính mình. */
export async function getProviderProfileByUserId(userId) {
  const res = await apiClient.get(`${ENDPOINT}/by-user/${userId}`);
  return res?.data ?? res;
}

/** Chi tiết hồ sơ đối tác. */
export async function getProviderProfileById(providerProfileId) {
  const res = await apiClient.get(`${ENDPOINT}/${providerProfileId}`);
  return res?.data ?? res;
}

/** Danh sách hồ sơ đối tác đang hoạt động. */
export async function getActiveProviderProfiles() {
  const res = await apiClient.get(`${ENDPOINT}/active`);
  return res?.data ?? res;
}

/**
 * Danh sách hồ sơ đối tác CÓ PHÂN TRANG — dùng cho tab "Đối tác đang hoạt động"
 * ở trang `/admin/partners`.
 *
 * <p>⚠️ Đây là nguồn số liệu KHỚP với KPI "Đối tác đang hoạt động" trên trang
 * `/admin` (cùng đếm `ProviderProfile.active = true`) ⇒ con số ở thẻ KPI và
 * con số ở bảng bên dưới luôn là MỘT.
 *
 * @param {object}  opts
 * @param {boolean} [opts.active] chỉ lấy đối tác đang hoạt động (mặc định true)
 * @param {number}  [opts.page]   trang (bắt đầu từ 0)
 * @param {number}  [opts.size]   số dòng mỗi trang
 */
export async function getProviderProfiles({ active, page = 0, size = 10 } = {}) {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (active !== undefined && active !== null) {
    params.append("active", String(active));
  }
  const res = await apiClient.get(`${ENDPOINT}?${params.toString()}`);
  return res?.data ?? res;
}
