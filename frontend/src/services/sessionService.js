/**
 * ⚠️ SECURITY (SESSION-01): heartbeat kiểm tra phiên đăng nhập còn hiệu lực hay không.
 *
 * <p><b>Vì sao cần?</b> Backend chỉ "đá" phiên cũ khi có request mang access token
 * cũ tới. Nếu người dùng để tab nằm im, KHÔNG có request nào ⇒ frontend không biết
 * phiên đã bị thu hồi ⇒ vẫn hiển thị giao diện đã đăng nhập tới lần tương tác kế
 * tiếp (và lúc đó mới bị đá, có thể mất dữ liệu form đang nhập).
 *
 * <p>Heartbeat gọi {@code GET /session/ping} định kỳ. Nếu phiên đã bị đá, backend
 * trả 401 kèm header {@code X-Session-Revoked: true} ⇒ {@link apiClient} tự xoá phiên
 * cục bộ và chuyển người dùng về {@code /login?reason=revoked}.
 */
import { apiClient } from "./apiClient";

/** Khoảng thời gian giữa 2 lần kiểm tra (ms). */
export const SESSION_PING_INTERVAL_MS = 30_000;

/**
 * Gọi endpoint ping. KHÔNG dùng `silentAuth` ⇒ khi phiên bị đá, `apiClient` sẽ tự
 * xoá phiên cục bộ + chuyển về trang đăng nhập kèm lý do đúng.
 */
export function pingSession() {
  return apiClient.get("/session/ping");
}

/** Người dùng có đang đăng nhập (theo localStorage) hay không. */
export function hasLocalSession() {
  if (typeof window === "undefined") return false;
  if (localStorage.getItem("jg_access_token")) return true;
  try {
    const auth = JSON.parse(localStorage.getItem("journey_go_auth") || "{}");
    return Boolean(auth?.token || auth?.accessToken);
  } catch {
    return false;
  }
}
