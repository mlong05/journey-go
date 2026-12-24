/**
 * MẪU CHUẨN PLAYWRIGHT E2E JOURNEYGO (tương đồng 100% trải nghiệm WF-03).
 *
 * ── Cách dùng để tạo test cho chức năng mới ──
 * 1. Sao chép file này ra thư mục `tests/e2e/` và đổi tên thành `wfXX-<ten-chuc-nang>.spec.js`
 *    (Ví dụ: `tests/e2e/wf04-tour-moderation.spec.js`).
 * 2. Thay `WFXX`, tiêu đề `defaultBadge`, mock API handlers và các bước kiểm thử của bạn.
 * 3. Chạy thử ngay (mặc định không cần bật Backend):
 *      npm run test:e2e:wf -- wf04
 *    Chạy nhanh headless:
 *      npm run test:e2e:wf:fast -- wf04
 *    Chạy riêng 1 kịch bản:
 *      npm run test:e2e:wf -- wf04 --grep "Kịch bản 1"
 *    Chạy kết nối Backend thật:
 *      npm run test:e2e:wf -- wf04 --live
 */
import { createWorkflowKit } from './framework/workflowTestKit.js';
import { createStatefulApiMock } from './framework/mockApiRouter.js';

const wf = createWorkflowKit({
  workflowCode: 'WFXX', // Đổi thành mã chức năng của bạn (VD: 'WF04', 'WF05'...)
  defaultBadge: 'WF-XX • TÊN CHỨC NĂNG CỦA BẠN',
});

const {
  test,
  expect,
  isLive,
  pause,
  showStepBanner,
  slowPageShowcase,
  loginAs,
  // Các helper tương tác mượt khác sẵn có trên `wf`:
  // smoothFill, smoothClick, smoothSelect, smoothCheck, centerElement,
  // hideStepBanner, clearSession, futureIsoDate, SAMPLE_PNG_BUFFER, makeMockSvgDataUrl
} = wf;

/**
 * Khai báo dữ liệu & API giả lập có trạng thái (Stateful Mock) cho chức năng của bạn.
 * Lưu ý: `/auth/login`, `/auth/me`, `/auth/logout`, `/upload/image` đã được mock sẵn cho 4 vai trò
 * (`tourist`, `provider`, `moderator`, `admin`) — bạn CHỈ cần viết API đặc thù của chức năng.
 */
function createFeatureMock() {
  return createStatefulApiMock({
    initialState: {
      items: [
        { id: 1, title: 'Dữ liệu mẫu #1', status: 'PENDING' },
      ],
    },
    handlers: [
      // Ví dụ: GET danh sách
      ({ path, method, state, paged }) => {
        if (path === '/your-feature/items' && method === 'GET') {
          return paged(state.items);
        }
      },

      // Ví dụ: POST tạo mới hoặc cập nhật trạng thái
      ({ path, method, body, state, ok, err }) => {
        if (path === '/your-feature/items' && method === 'POST') {
          if (!body?.title) {
            return err('Tiêu đề không được để trống', 400, 'VALIDATION_ERROR');
          }
          const created = {
            id: state.items.length + 1,
            title: body.title,
            status: 'CREATED',
          };
          state.items.unshift(created);
          return ok(created, 201);
        }
      },
    ],
  });
}

test.describe('WF-XX | Tên luồng chức năng (Chế độ quan sát chậm chuẩn WF-03)', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(5 * 60 * 1000);

  // ==========================================================================
  // KỊCH BẢN 1 — HAPPY CASE TRỌN LUỒNG
  // ==========================================================================
  test('Kịch bản 1 (Happy Case) — Mô tả ngắn luồng thành công', async ({ page }) => {
    const BADGE = 'KỊCH BẢN 1 / 2 • HAPPY CASE';
    const mock = isLive ? null : createFeatureMock();
    if (mock) await mock.install(page);

    // ── BƯỚC 1: Đăng nhập (chọn 1 trong 4 vai trò: tourist | provider | moderator | admin) ──
    await loginAs(page, { role: 'provider', badge: BADGE });

    // ── BƯỚC 2: Mở trang chức năng & quan sát tổng quan ──
    await page.goto('/provider/tours');
    await slowPageShowcase(page, {
      title: 'Bước 1/3 — Mở màn hình chức năng',
      detail: 'Quan sát giao diện và dữ liệu khởi tạo.',
      badge: BADGE,
    });

    // ── BƯỚC 3: Thực hiện thao tác nghiệp vụ chính ──
    await showStepBanner(
      page,
      'Bước 2/3 — Nhập thông tin & gửi yêu cầu',
      'Sử dụng smoothFill / smoothClick để tự động cuộn giữa màn hình và làm nổi bật trường đang thao tác.',
      BADGE,
    );

    // Ví dụ minh họa (thay bằng locator thật của chức năng bạn):
    // await smoothFill(page, page.getByPlaceholder('...'), 'Nội dung kiểm thử');
    // await smoothClick(page, page.getByRole('button', { name: /Lưu/i }));
    await expect(page).not.toHaveURL(/\/login/);
    await pause(page, 800);

    // ── BƯỚC 4: (Tuỳ chọn) Chuyển sang vai trò thứ 2 để duyệt / kiểm tra ──
    // await loginAs(page, { role: 'moderator', badge: BADGE, resetSession: true });
    // await showStepBanner(page, 'Bước 3/3 — Kiểm duyệt viên xác nhận', 'Kiểm tra kết quả hiển thị.', BADGE);
  });

  // ==========================================================================
  // KỊCH BẢN 2 — UNHAPPY CASE (VALIDATE / LỖI NGHIỆP VỤ)
  // ==========================================================================
  test('Kịch bản 2 (Unhappy Case) — Kiểm tra thông báo lỗi khi thiếu dữ liệu hoặc vi phạm điều kiện', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 2 / 2 • UNHAPPY CASE';
    const mock = isLive ? null : createFeatureMock();
    if (mock) await mock.install(page);

    await loginAs(page, { role: 'provider', badge: BADGE });
    await page.goto('/provider/tours');

    await showStepBanner(
      page,
      'Kiểm tra trường hợp ngoại lệ',
      'Xác nhận hệ thống hiển thị thông báo lỗi rõ ràng và không lưu dữ liệu sai.',
      BADGE,
    );

    // Ví dụ: bấm nút gửi khi bỏ trống input rồi assert thông báo lỗi
    await expect(page).not.toHaveURL(/\/login/);
    await pause(page, 800);
  });
});
