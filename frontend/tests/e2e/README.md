# Khung chuẩn Playwright E2E — JourneyGo (Chuẩn hóa từ WF-03)

Khung này đóng gói toàn bộ cơ chế chạy trực quan của **WF-03** (Chrome toàn màn hình, cuộn mượt vào giữa khung nhìn, thẻ HUD chú thích từng bước, highlight ô đang thao tác, hỗ trợ song song **Mock API** không cần Backend và **Backend thật**) để bất kỳ thành viên nào cũng có thể viết & chạy test cho chức năng khác chỉ trong vài phút.

---

## 1. Cấu trúc thư mục

```text
frontend/tests/e2e/
├── README.md                              # Tài liệu hướng dẫn này
├── wf03-booking-payment-refund.spec.js    # File tham chiếu đầy đủ (WF-03)
└── framework/
    ├── workflowTestKit.js                 # Core harness: Chrome fullscreen, HUD banner, smooth actions, loginAs
    ├── mockApiRouter.js                   # Stateful Mock API dùng chung (có sẵn Auth 4 vai trò + Upload ảnh)
    ├── run-workflow.mjs                   # Trình chạy CLI thống nhất cho mọi file spec
    └── wf-template.example.js             # File mẫu copy-paste để tạo workflow mới
```

---

## 2. Cách chạy nhanh cho mọi chức năng (từ thư mục `frontend/`)

```powershell
# Xem danh sách tất cả file test hiện có
npm run test:e2e:wf -- --list

# Chạy có giao diện Chrome toàn màn hình, quan sát chậm (mặc định, không cần Backend)
npm run test:e2e:wf -- wf03

# Chạy nhanh không mở cửa sổ Chrome (headless, SLOW_MO=0)
npm run test:e2e:wf:fast -- wf03

# Chạy chỉ 1 kịch bản cụ thể + chỉnh tốc độ chậm (ms)
npm run test:e2e:wf -- wf03 --grep "Kịch bản 1" --slow 1200

# Chạy với Backend thật (bật tự động E2E_LIVE=1 và WFXX_LIVE=1)
npm run test:e2e:wf -- wf03 --live

# Trỏ vào web đang chạy sẵn (VD: Docker ở cổng 8080)
npm run test:e2e:wf -- wf03 --live --base-url http://localhost:8080
```

> Lưu ý: Không cần thêm script mới vào `package.json` mỗi khi tạo file test mới — chỉ cần đặt tên file trong `tests/e2e/` dạng `wfXX-<ten-chuc-nang>.spec.js` rồi gọi `npm run test:e2e:wf -- wfXX`.

---

## 3. Tạo bài test mới tương đồng WF-03 trong 3 bước

### Bước 1: Copy file mẫu ra `tests/e2e/`
```powershell
Copy-Item tests/e2e/framework/wf-template.example.js tests/e2e/wf04-tour-moderation.spec.js
```

### Bước 2: Khởi tạo bộ công cụ & mock API nghiệp vụ
```js
import { createWorkflowKit } from './framework/workflowTestKit.js';
import { createStatefulApiMock } from './framework/mockApiRouter.js';

const wf = createWorkflowKit({
  workflowCode: 'WF04',
  defaultBadge: 'WF-04 • THẨM ĐỊNH TOUR',
});

const { test, expect, isLive, showStepBanner, smoothClick, smoothFill, loginAs, pause } = wf;
```

- `createStatefulApiMock` đã mock sẵn:
  - `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` cho cả 4 vai trò (`tourist`, `provider`, `moderator`, `admin`).
  - `POST /upload/image` (trả về SVG ảnh mô phỏng hiển thị được ngay trên UI).
  - Các API phụ (`/notifications/unread-count`, `/reviews`, ...).
- Bạn **chỉ cần viết `handlers`** cho các API riêng của chức năng mình test, dùng sẵn helper `ok(data)`, `err(msg, status, code)`, `paged(items)`.

### Bước 3: Viết kịch bản theo đúng chuẩn trình diễn WF-03
- Nhóm các kịch bản trong `test.describe` có `test.describe.configure({ mode: 'serial' })` để chạy tuần tự từng kịch bản trên 1 cửa sổ Chrome duy nhất.
- Mỗi file nên tách rõ:
  - **Kịch bản 1 (Happy Case)**: Luồng chính thành công từ đầu tới cuối.
  - **Kịch bản 2+ (Unhappy Case)**: Validate form, chặn thao tác sai, lỗi nghiệp vụ / phân quyền.
- Luôn ưu tiên dùng các helper mượt thay vì gọi trực tiếp `click()` / `fill()`:
  - `loginAs(page, { role: 'provider', badge })` (thêm `resetSession: true` khi chuyển sang vai trò thứ 2 trong cùng kịch bản).
  - `showStepBanner(page, 'Bước 1/3 — ...', 'Mô tả ngắn', badge)` để hiện thẻ chú thích góc dưới-trái.
  - `slowPageShowcase(page, { title, detail, badge })` để cuộn chậm giới thiệu trang dài.
  - `smoothFill`, `smoothClick`, `smoothSelect`, `smoothCheck`, `centerElement`, `pause`.

---

## 4. Biến môi trường tùy chọn khi chạy Live Backend

| Biến môi trường | Ý nghĩa | Mặc định |
| --- | --- | --- |
| `SLOW_MO` | Độ trễ giữa mỗi thao tác (ms); `0` = chạy nhanh | `900` |
| `E2E_LIVE` / `<WF>_LIVE` | `1` để tắt Mock API và gọi Backend thật | `0` (Mock) |
| `PLAYWRIGHT_BASE_URL` | URL frontend đang chạy sẵn (bỏ qua tự khởi động `npm run dev`) | `http://localhost:3000` |
| `TOURIST_EMAIL` / `TOURIST_PASSWORD` | Tài khoản Du khách | `tourist@journeygo.com` / `Tourist@123` |
| `PROVIDER_EMAIL` / `PROVIDER_PASSWORD` | Tài khoản Đối tác | `provider@journeygo.com` / `Provider@123` |
| `MODERATOR_EMAIL` / `MODERATOR_PASSWORD` | Tài khoản Kiểm duyệt viên | `moderator@journeygo.com` / `Moderator@123` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Tài khoản Quản trị viên | `admin@journeygo.com` / `Admin@123` |
