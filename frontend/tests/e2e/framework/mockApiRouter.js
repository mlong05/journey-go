import { makeMockSvgDataUrl } from './workflowTestKit.js';

/**
 * Bộ tạo Stateful Mock API chuẩn cho Playwright E2E của JourneyGo.
 *
 * Giúp người viết test KHÔNG cần lặp lại phần giả lập đăng nhập 4 vai trò
 * (`TOURIST`, `PROVIDER`, `MODERATOR`, `ADMIN`), `/auth/me`, `/auth/logout`,
 * `/upload/image` và các API nền (thông báo, đánh giá...).
 * Chỉ cần khai báo `handlers` riêng cho nghiệp vụ của chức năng cần test.
 */

export const DEFAULT_DEMO_USERS = {
  tourist: {
    id: 10,
    fullName: 'Nguyễn Văn A',
    email: 'tourist@journeygo.com',
    phone: '0912345678',
    role: 'TOURIST',
    active: true,
    preferredLanguage: 'vi',
  },
  provider: {
    id: 20,
    providerProfileId: 20,
    fullName: 'Di sản Việt Travel',
    email: 'provider@journeygo.com',
    phone: '0900000020',
    role: 'PROVIDER',
    active: true,
    preferredLanguage: 'vi',
  },
  moderator: {
    id: 5,
    fullName: 'Chuyên Viên Thẩm Định',
    email: 'moderator@journeygo.com',
    phone: '0900000005',
    role: 'MODERATOR',
    active: true,
    preferredLanguage: 'vi',
  },
  admin: {
    id: 1,
    fullName: 'Quản trị viên JourneyGo',
    email: 'admin@journeygo.com',
    phone: '0900000001',
    role: 'ADMIN',
    active: true,
    preferredLanguage: 'vi',
  },
};

/** Trả về response JSON thành công đúng chuẩn `{ success: true, data }` của Backend JourneyGo. */
export function ok(data, status = 200) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data }),
  };
}

/** Trả về response JSON lỗi đúng chuẩn `{ success: false, code, message }` của Backend JourneyGo. */
export function err(message, status = 400, code = 'BAD_REQUEST') {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: false, code, message }),
  };
}

/** Trả về response phân trang đúng chuẩn Spring Page của Backend JourneyGo. */
export function paged(items = [], { page = 0, size = 20, totalElements = items.length } = {}) {
  const totalPages = Math.max(1, Math.ceil(totalElements / Math.max(1, size)));
  return ok({
    content: items,
    totalElements,
    totalPages,
    page,
    number: page,
    size,
  });
}

/**
 * Khởi tạo router mock có trạng thái (Stateful Mock API) gắn vào `page.route('**\/api\/**')`.
 *
 * @param {object} options
 * @param {object} [options.users] Ghi đè danh sách tài khoản mẫu theo vai trò.
 * @param {object} [options.initialState] Trạng thái ban đầu dùng chung giữa các API trong 1 kịch bản.
 * @param {string} [options.uploadDataUrl] Ảnh data URL trả về khi frontend gọi `POST /upload/image`.
 * @param {Array<function>} [options.handlers] Danh sách hàm `(ctx) => response | undefined | Promise<...>`.
 *   Nếu handler trả về object response (`ok(...)` / `err(...)`), router lập tức `route.fulfill(res)`.
 *   Nếu trả về `undefined` / `null`, router tiếp tục thử handler kế tiếp rồi tới fallback an toàn.
 * @param {function} [options.fallback] Hàm fallback tuỳ chỉnh nếu không khớp handler nào.
 */
export function createStatefulApiMock({
  users: customUsers = {},
  initialState = {},
  uploadDataUrl = makeMockSvgDataUrl('JOURNEYGO', 'TẢI ẢNH THÀNH CÔNG'),
  handlers = [],
  fallback = null,
} = {}) {
  const users = {
    tourist: { ...DEFAULT_DEMO_USERS.tourist, ...(customUsers.tourist || {}) },
    provider: { ...DEFAULT_DEMO_USERS.provider, ...(customUsers.provider || {}) },
    moderator: { ...DEFAULT_DEMO_USERS.moderator, ...(customUsers.moderator || {}) },
    admin: { ...DEFAULT_DEMO_USERS.admin, ...(customUsers.admin || {}) },
  };

  const state = structuredClone(initialState);

  function resolveUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    for (const key of ['admin', 'moderator', 'provider', 'tourist']) {
      if (users[key]?.email?.toLowerCase() === normalized) {
        return { key, user: users[key] };
      }
    }
    if (normalized.includes('admin')) return { key: 'admin', user: users.admin };
    if (normalized.includes('moderator') || normalized.includes('mod')) return { key: 'moderator', user: users.moderator };
    if (normalized.includes('provider') || normalized.includes('partner')) return { key: 'provider', user: users.provider };
    return { key: 'tourist', user: users.tourist };
  }

  function resolveUserFromAuthHeader(headers) {
    const auth = String(headers.authorization || headers.Authorization || '');
    if (auth.includes('admin-jwt-token')) return users.admin;
    if (auth.includes('moderator-jwt-token')) return users.moderator;
    if (auth.includes('provider-jwt-token')) return users.provider;
    return users.tourist;
  }

  async function install(page) {
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const method = req.method();
      const urlObj = new URL(req.url());
      const path = urlObj.pathname.replace(/^\/api(\/v\d+)?/, '');
      const currentUser = resolveUserFromAuthHeader(req.headers());

      let body = null;
      if (['POST', 'PUT', 'PATCH'].includes(method)) {
        try {
          body = req.postDataJSON();
        } catch {
          body = null;
        }
      }

      const ctx = {
        route,
        req,
        method,
        path,
        urlObj,
        searchParams: urlObj.searchParams,
        body,
        currentUser,
        users,
        state,
        ok,
        err,
        paged,
      };

      // 1. Ưu tiên chạy các handler nghiệp vụ do file spec định nghĩa
      for (const handler of handlers) {
        const result = await handler(ctx);
        if (result === true) return; // Handler đã tự gọi route.fulfill / route.continue
        if (result && typeof result === 'object' && 'status' in result) {
          return route.fulfill(result);
        }
      }

      // 2. Các API Auth chuẩn dùng chung cho cả 4 vai trò
      if (path === '/auth/login' && method === 'POST') {
        const { key, user } = resolveUserByEmail(body?.email);
        const token = `${key}-jwt-token-e2e`;
        return route.fulfill(
          ok({
            token,
            accessToken: token,
            refreshToken: `${token}-refresh`,
            user,
          }),
        );
      }

      if (path === '/auth/me' && method === 'GET') {
        return route.fulfill(ok(currentUser));
      }

      if (path === '/auth/logout' && method === 'POST') {
        return route.fulfill(ok({ loggedOut: true }));
      }

      // 3. Upload ảnh mặc định
      if (path === '/upload/image' && method === 'POST') {
        return route.fulfill(ok({ url: uploadDataUrl, secureUrl: uploadDataUrl }));
      }

      // 4. Fallback tuỳ chỉnh (nếu có)
      if (typeof fallback === 'function') {
        const customRes = await fallback(ctx);
        if (customRes === true) return;
        if (customRes && typeof customRes === 'object' && 'status' in customRes) {
          return route.fulfill(customRes);
        }
      }

      // 5. Fallback an toàn cho các API phụ (thông báo, đánh giá, thống kê nhỏ...)
      if (path.includes('/notifications/unread-count')) {
        return route.fulfill(ok({ count: 0, unreadCount: 0 }));
      }
      if (path.includes('/notifications')) {
        return route.fulfill(paged([]));
      }
      if (path.includes('/reviews')) {
        return route.fulfill(ok({ content: [], totalElements: 0, averageRating: 4.9, totalReviews: 0 }));
      }

      return route.fulfill(ok([]));
    });
  }

  return { install, state, users };
}
