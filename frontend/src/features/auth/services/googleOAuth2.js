/**
 * Dựng URL đăng nhập Google qua luồng OAuth2 chuẩn của backend (Spring Security).
 *
 * ── Vì sao KHÔNG dùng Google Identity Services (GIS) popup? ──
 * GSI `renderButton()` sinh ra một `<iframe>` cross-origin tới `accounts.google.com`.
 * Gọi `iframe.click()` bằng JS KHÔNG mở được popup (browser bỏ qua synthetic click
 * trên iframe ngoài origin) ⇒ rơi xuống fallback `google.accounts.id.prompt()`
 * (One Tap) — mà One Tap thì bị FedCM chặn / yêu cầu "user engagement" trước ⇒
 * bấm nút lần đầu KHÔNG hiện gì, không lỗi, không toast. Đúng triệu chứng
 * "bấm nút Google mà không có động thái gì".
 *
 * ⇒ Ta dùng luồng redirect chuẩn OAuth2: browser đi thẳng tới backend
 * (`/oauth2/authorization/google`), backend đàm phán với Google rồi chuyển hổi
 * về `/login/oauth2/code/google`, backend cấp mã một-lần và redirect về
 * `/oauth2/redirect?code=...` (frontend đổi mã lấy token).
 *
 * Ưu điểm: không phụ thuộc script bên thứ ba, không bị FedCM chặn, hoạt động
 * trên mọi trình duyệt, và đúng với cấu hình `redirect_uri` đã khai báo trong
 * Google Cloud Console cho client `345590364138-...`.
 */

/**
 * Gốc backend (không kèm `/api/v1`).
 *
 * `NEXT_PUBLIC_API_URL` có dạng `https://journeygo.id.vn/api/v1` ⇒ cắt hậu tố
 * `/api/v1` để ra `https://journeygo.id.vn`. Nếu chạy local (`http://localhost:8088/api/v1`)
 * thì ra `http://localhost:8088`.
 *
 * @param {string} [apiBaseUrl] Ghi đè giá trị `NEXT_PUBLIC_API_URL` (dùng cho test).
 */
export function backendOrigin(apiBaseUrl) {
  const raw = apiBaseUrl || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8088/api/v1";
  try {
    const url = new URL(raw);
    // Bỏ hậu tố `/api/v1` (hoặc `/api`) nếu có.
    url.pathname = url.pathname.replace(/\/api(\/v\d+)?\/?$/, "");
    return url.origin;
  } catch {
    // Không parse được ⇒ dùng chuỗi gốc, bỏ hậu tố `/api/v1` bằng regex.
    return raw.replace(/\/api(\/v\d+)?\/?$/, "");
  }
}

/**
 * URL bắt đầu luồng đăng nhập Google (redirect tới backend).
 *
 * ⚠️ `redirect_uri` phải là URL **TUYỆT ĐỐI** (có scheme + host), vì
 * `OAuth2RedirectUriValidator` so khớp scheme/host/port/path và từ chối URI
 * tương đối (chặn open redirect). Vì vậy ta ghép `redirect_uri` từ GỐC WEB
 * (origin của trang đang chạy) chứ không dùng đường dẫn tương đối.
 *
 * @param {string} [webOrigin] Origin của web (mặc định lấy từ `window.location`).
 * @param {string} [path] Đường dẫn nội bộ của web sau khi đăng nhập xong
 *   (mặc định `/oauth2/redirect` — trang của frontend đổi mã một-lần lấy token).
 * @param {string} [apiBaseUrl] Ghi đè `NEXT_PUBLIC_API_URL` (dùng cho test).
 * @returns {string} URL đầy đủ để `window.location.assign(...)`.
 */
export function buildGoogleOAuth2Url(webOrigin, path = "/oauth2/redirect", apiBaseUrl) {
  const origin = backendOrigin(apiBaseUrl);

  // Origin của web: ưu tiên truyền vào, không thì lấy từ trình duyệt.
  let webBase = webOrigin;
  if (!webBase && typeof window !== "undefined") {
    webBase = window.location.origin;
  }
  if (!webBase) webBase = origin;

  const redirectUri = `${String(webBase).replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
  const params = new URLSearchParams();
  params.set("redirect_uri", redirectUri);

  return `${origin}/oauth2/authorization/google?${params.toString()}`;
}

/**
 * Chuyển hướng trình duyệt sang trang đăng nhập Google của backend.
 *
 * @param {string} [webOrigin] Origin của web (mặc định lấy từ `window.location`).
 * @param {string} [path] Đường dẫn nội bộ của web sau khi đăng nhập xong.
 */
export function redirectToGoogleOAuth2(webOrigin, path = "/oauth2/redirect") {
  if (typeof window === "undefined") return;
  window.location.assign(buildGoogleOAuth2Url(webOrigin, path));
}
