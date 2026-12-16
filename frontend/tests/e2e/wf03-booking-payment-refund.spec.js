import { test as base, expect } from '@playwright/test';

/**
 * Playwright E2E quan sát luồng WF-03: Đặt tour → Thanh toán VNPay → Hoàn tiền → Admin duyệt hoàn.
 *
 * Gồm 4 kịch bản tách biệt rõ ràng (chạy tuần tự xong từng kịch bản trên 1 cửa sổ Chrome full màn hình):
 *  • Kịch bản 1 — Happy Case trọn luồng (Modal hành khách đồng bộ + kiểm tra nhanh lỗi ngày sinh/onBlur + Voucher + VNPay + Hoàn tiền + Admin duyệt 80% "hủy từ 7 ngày trở lên" & chuyển khoản thủ công)
 *  • Kịch bản 2 — Unhappy Case 1: Chặn đặt trùng tour khi đang có đơn giữ chỗ chưa thanh toán (1 khách dùng Modal đồng bộ)
 *  • Kịch bản 3 — Unhappy Case 2: Hủy ngang thanh toán VNPay (mã 24) → giữ chỗ 10 phút & nút Thanh toán lại ngay
 *  • Kịch bản 4 — Kiểm chứng tính năng nâng cấp: Giới hạn suất (toast nổi) + Tuổi qua sinh nhật + CCCD theo độ tuổi (12–13t không bắt buộc, Trẻ em ẩn CCCD) + Nhập Excel (> 3 khách)
 *
 * ── Cách chạy ──
 * 1. Chế độ quan sát chậm full màn hình (mặc định — giả lập API có trạng thái, không cần Backend):
 *      npm run test:e2e:wf03
 *
 * 2. Tuỳ chỉnh tốc độ chậm (ms giữa mỗi thao tác, mặc định 900ms):
 *      $env:SLOW_MO="1400"; npm run test:e2e:wf03
 *
 * 3. Chỉ chạy 1 kịch bản cụ thể (ví dụ chỉ Kịch bản 1 / Kịch bản 2 / Kịch bản 3 / Kịch bản 4):
 *      npx playwright test tests/e2e/wf03-booking-payment-refund.spec.js -g "Kịch bản 1" --headed --workers=1 --reporter=list --project="Google Chrome Fullscreen"
 *
 * 4. Chế độ kết nối Backend + VNPay Sandbox thật:
 *      $env:WF03_LIVE="1"; $env:TOUR_ID="1"; npm run test:e2e:wf03
 *    (Có thể truyền thêm: VOUCHER_CODE, TOURIST_EMAIL, TOURIST_PASSWORD, ADMIN_EMAIL, ADMIN_PASSWORD)
 */

const SLOW_MO = Number(process.env.SLOW_MO ?? 900);
const IS_LIVE = process.env.WF03_LIVE === '1' || process.env.WF03_LIVE === 'true';

const CONFIG = {
  tourId: Number(process.env.TOUR_ID ?? 101),
  voucherCode: process.env.VOUCHER_CODE || 'DISAN2026',
  touristEmail: process.env.TOURIST_EMAIL || 'tourist@journeygo.com',
  touristPassword: process.env.TOURIST_PASSWORD || 'Tourist@123',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@journeygo.com',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@123',
};

// Ảnh PNG 1×1 hợp lệ dùng để tải lên biên lai giao dịch & biên lai chuyển khoản.
const RECEIPT_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const RECEIPT_DATA_URL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">' +
      '<rect width="320" height="200" rx="16" fill="#0f766e"/>' +
      '<text x="50%" y="45%" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="bold">BIÊN LAI VNPAY</text>' +
      '<text x="50%" y="65%" text-anchor="middle" fill="#ccfbf1" font-family="monospace" font-size="13">2.200.000 VND • THÀNH CÔNG</text>' +
      '</svg>',
  );

// Mở trình duyệt toàn màn hình laptop:
// - `--start-maximized` phóng to cửa sổ Chrome kín màn hình thật.
// - Dùng custom `context` fixture với `viewport: null` để tránh xung đột `deviceScaleFactor: 1`
//   từ preset `devices['Desktop Chrome']`.
const test = base.extend({
  context: async ({ browser, baseURL }, provide) => {
    const context = await browser.newContext({
      viewport: null,
      deviceScaleFactor: undefined,
      baseURL,
    });
    await provide(context);
    await context.close();
  },
});

test.use({
  launchOptions: {
    slowMo: SLOW_MO,
    args: SLOW_MO > 0 ? ['--start-maximized'] : ['--start-maximized', '--window-size=1440,900'],
  },
});

/** Dừng thêm một nhịp khi chạy chế độ quan sát chậm để mắt kịp theo dõi kết quả. */
async function pause(page, ms = 1400) {
  if (SLOW_MO > 0) {
    await page.waitForTimeout(ms);
  }
}

/**
 * Tắt `scroll-behavior: smooth` mặc định của CSS trên `<html>` trong phiên Playwright để
 * không bị giật nhảy khi tương tác với phần tử `position: sticky`, đồng thời thêm viền nổi bật
 * nhẹ cho trường đang được nhập / bấm.
 */
async function stabilizeScrollBehavior(page) {
  await page.addInitScript(() => {
    const injectStyle = () => {
      if (document.getElementById('__wf03_scroll_fix__')) return;
      const style = document.createElement('style');
      style.id = '__wf03_scroll_fix__';
      style.textContent = `
        html, body { scroll-behavior: auto !important; }
        .__wf03-active-focus__ {
          outline: 3px solid rgba(13, 148, 136, 0.72) !important;
          outline-offset: 2px !important;
          box-shadow: 0 0 0 6px rgba(20, 184, 166, 0.18) !important;
          transition: outline-color 0.2s ease, box-shadow 0.2s ease !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    };
    if (document.head || document.documentElement) injectStyle();
    window.addEventListener('DOMContentLoaded', injectStyle);
  });
}

/**
 * Hiển thị thẻ chú thích nổi gọn ở góc dưới-trái (không che cột đặt tour/Checkout bên phải
 * và không che các nút Xác nhận ở chân modal Admin).
 */
async function showStepBanner(page, stepTitle, detail = '', badge = 'WF-03 • ĐẶT TOUR – THANH TOÁN – HOÀN TIỀN') {
  if (SLOW_MO <= 0) return;
  await page
    .evaluate(
      ({ title, desc, label }) => {
        const id = '__wf03_step_banner__';
        let el = document.getElementById(id);
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          Object.assign(el.style, {
            position: 'fixed',
            left: '16px',
            bottom: '16px',
            zIndex: '2147483647',
            maxWidth: '360px',
            padding: '10px 14px',
            borderRadius: '12px',
            background: 'rgba(15, 23, 42, 0.90)',
            backdropFilter: 'blur(6px)',
            color: '#f8fafc',
            boxShadow: '0 10px 26px rgba(0, 0, 0, 0.26)',
            border: '1px solid rgba(45, 212, 191, 0.5)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            pointerEvents: 'none',
            lineHeight: '1.4',
          });
          document.body.appendChild(el);
        }
        el.innerHTML =
          `<div style="font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#5eead4;">${label}</div>` +
          `<div style="margin-top:2px;font-size:13px;font-weight:800;color:#ffffff;">${title}</div>` +
          (desc ? `<div style="margin-top:2px;font-size:11.5px;color:#cbd5e1;">${desc}</div>` : '');
      },
      { title: stepTitle, desc: detail, label: badge },
    )
    .catch(() => {});
}

/**
 * Cuộn mượt phần tử vào ĐÚNG TRUNG TÂM màn hình (hoặc trung tâm vùng cuộn của modal / sidebar).
 *
 * - Nếu phần tử nằm trong khung `position: sticky` (khung Đặt tour / tóm tắt Checkout bên phải)
 *   và khung đó đang hiện rõ trên màn hình: chỉ cuộn riêng bên trong container đó, KHÔNG kéo giật trang chính.
 * - Đợi animation cuộn 60fps dừng hẳn rồi mới trả về để tránh giật khi thao tác.
 */
async function centerElement(page, locator, { durationMs = SLOW_MO > 0 ? 340 : 0, highlight = SLOW_MO > 0 } = {}) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await locator.evaluate(
    async (el, { duration, shouldHighlight }) => {
      const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

      const animateScroll = (container, targetTop, ms) =>
        new Promise((resolve) => {
          const isWin = container === window;
          const startTop = isWin ? window.scrollY : container.scrollTop;
          const maxTop = isWin
            ? Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
            : Math.max(0, container.scrollHeight - container.clientHeight);
          const clampedTarget = Math.max(0, Math.min(targetTop, maxTop));
          const delta = clampedTarget - startTop;

          if (Math.abs(delta) < 6 || ms <= 0) {
            if (isWin) window.scrollTo(0, clampedTarget);
            else container.scrollTop = clampedTarget;
            resolve();
            return;
          }

          const startTime = performance.now();
          const step = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(1, elapsed / ms);
            const nextTop = startTop + delta * easeInOutCubic(progress);
            if (isWin) window.scrollTo(0, nextTop);
            else container.scrollTop = nextTop;
            if (progress < 1) requestAnimationFrame(step);
            else resolve();
          };
          requestAnimationFrame(step);
        });

      let scrollParent = null;
      let isInsideSticky = false;
      let node = el.parentElement;
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        if (style.position === 'sticky') {
          isInsideSticky = true;
        }
        const overflowY = style.overflowY;
        const canScroll = (overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 4;
        if (canScroll && !scrollParent) {
          scrollParent = node;
        }
        node = node.parentElement;
      }

      if (scrollParent) {
        const parentRect = scrollParent.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const relativeTop = elRect.top - parentRect.top + scrollParent.scrollTop;
        const target = relativeTop - parentRect.height / 2 + elRect.height / 2;
        await animateScroll(scrollParent, target, duration);
      }

      const rect = el.getBoundingClientRect();
      const headerSafeTop = 88;
      const footerSafeBottom = window.innerHeight - 72;
      const comfortablyVisible = rect.top >= headerSafeTop && rect.bottom <= footerSafeBottom;

      if (!scrollParent && (!isInsideSticky || !comfortablyVisible)) {
        const targetY = window.scrollY + rect.top - window.innerHeight / 2 + rect.height / 2;
        await animateScroll(window, targetY, duration);
      }

      if (shouldHighlight) {
        document.querySelectorAll('.__wf03-active-focus__').forEach((prev) => {
          prev.classList.remove('__wf03-active-focus__');
        });
        el.classList.add('__wf03-active-focus__');
      }
    },
    { duration: durationMs, shouldHighlight: highlight },
  );
  if (SLOW_MO > 0) {
    await page.waitForTimeout(160);
  }
}

/**
 * Cuộn từ từ từng đoạn xuống hết trang chi tiết tour để người xem quan sát trọn vẹn:
 * ảnh bìa, album ảnh, giới thiệu, lịch khởi hành, lịch trình, các điểm dừng, giá bao gồm & chính sách.
 */
async function slowTourDetailShowcase(page) {
  if (SLOW_MO <= 0) return;

  await showStepBanner(
    page,
    'Bước 1/6 — Tham quan trọn vẹn thông tin tour',
    'Cuộn chậm xem ảnh bìa, giới thiệu, lịch trình, điểm dừng di sản, giá bao gồm & chính sách.',
  );
  await pause(page, 1200);

  await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const smoothTo = (targetY, durationMs) =>
      new Promise((resolve) => {
        const startY = window.scrollY;
        const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const clamped = Math.max(0, Math.min(targetY, maxY));
        const delta = clamped - startY;
        if (Math.abs(delta) < 10) {
          resolve();
          return;
        }
        const t0 = performance.now();
        const frame = (now) => {
          const p = Math.min(1, (now - t0) / durationMs);
          window.scrollTo(0, startY + delta * ease(p));
          if (p < 1) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxScroll <= 100) return;

    const stepSize = Math.max(420, Math.round(window.innerHeight * 0.72));
    let y = 0;
    while (y < maxScroll) {
      y = Math.min(maxScroll, y + stepSize);
      await smoothTo(y, 950);
      await wait(650);
    }
  });
}

/** Cuộn mượt đưa ô nhập vào giữa màn hình rồi mới điền giá trị. */
async function smoothFill(page, locator, value) {
  await centerElement(page, locator);
  await locator.fill(value);
}

/** Cuộn mượt đưa thẻ `<select>` vào giữa màn hình rồi mới chọn mục. */
async function smoothSelect(page, locator, value) {
  await centerElement(page, locator);
  await locator.selectOption(value);
}

/** Cuộn mượt đưa nút/label vào giữa màn hình rồi mới click. */
async function smoothClick(page, locator) {
  await centerElement(page, locator);
  await locator.click();
}

/** Cuộn mượt đưa checkbox vào giữa màn hình rồi mới tick chọn. */
async function smoothCheck(page, locator) {
  await centerElement(page, locator);
  await locator.check();
}

/** Mở Modal nhập thông tin hành khách (đồng bộ cho 1, 2, 3+ khách). */
async function openPassengerModal(page) {
  const rowBtn = page.getByRole('button', { name: /Nhập thông tin/i }).first();
  await expect(rowBtn).toBeVisible({ timeout: 15000 });
  await smoothClick(page, rowBtn);
  const dialog = page.getByRole('dialog', { name: /Thông tin hành khách/i });
  await expect(dialog).toBeVisible({ timeout: 10000 });
  return dialog;
}

/** Xác nhận và đóng Modal nhập thông tin hành khách. */
async function confirmPassengerModal(page, dialog) {
  await smoothClick(page, dialog.getByRole('button', { name: 'Xác nhận', exact: true }));
  await expect(dialog).toBeHidden({ timeout: 10000 });
}

/** Tạo ngày YYYY-MM-DD cách hiện tại N ngày. */
function futureIsoDate(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Bộ giả lập Backend có trạng thái (Stateful Mock) cho toàn bộ luồng WF-03:
 * - Tour đầy đủ ảnh địa phương (từ `/image/*.jpg`), album ảnh, nổi bật, lịch trình,
 *   3 điểm dừng di sản có ảnh/câu chuyện/quiz, giá bao gồm/chưa bao gồm & đầy đủ chính sách.
 * - Hỗ trợ đầy đủ Ví Voucher + Validate Voucher (`DISAN2026` giảm 200.000đ) đồng bộ
 *   từ Checkout → VNPay → Chi tiết đơn → Admin duyệt hoàn 80% trên số tiền thực trả.
 */
function createStatefulWf03Backend({ vnpResponseCode = '00', abandonAtGateway = false, firstDateSeats = 18 } = {}) {
  const departureDate = futureIsoDate(10); // +10 ngày → thỏa bậc 80% (>= 7 ngày)
  const departureDate2 = futureIsoDate(15);
  const departureDate3 = futureIsoDate(20);

  const users = {
    tourist: {
      id: 10,
      fullName: 'Nguyễn Văn A',
      email: CONFIG.touristEmail,
      phone: '0912345678',
      role: 'TOURIST',
      active: true,
      preferredLanguage: 'vi',
    },
    admin: {
      id: 1,
      fullName: 'Quản trị viên JourneyGo',
      email: CONFIG.adminEmail,
      phone: '0900000001',
      role: 'ADMIN',
      active: true,
      preferredLanguage: 'vi',
    },
  };

  const vouchers = [
    {
      id: 1,
      userVoucherCode: CONFIG.voucherCode,
      voucherTitle: 'Ưu đãi Hành trình Di sản – Giảm 200.000đ',
      voucherScope: 'PLATFORM',
      partnerId: null,
      partnerName: null,
      discountAmount: 200000,
      status: 'AVAILABLE',
      expiryDate: futureIsoDate(45),
    },
  ];

  const tour = {
    tourId: CONFIG.tourId,
    id: CONFIG.tourId,
    tourCode: 'TOUR-HN-101',
    title: 'Hành trình Di sản Văn Miếu – Làng gốm Bát Tràng',
    shortDescription: 'Trải nghiệm văn hóa truyền thống, nghe kể chuyện di sản và tự tay làm gốm cùng nghệ nhân.',
    description:
      'Hành trình một ngày đưa bạn trở về không gian hiếu học ngàn năm tại **Văn Miếu – Quốc Tử Giám**, ' +
      'sau đó xuôi dòng sông Hồng tới **Làng gốm cổ Bát Tràng** để lắng nghe câu chuyện giữ lửa của nghệ nhân ' +
      'và tự tay vuốt gốm mang về làm kỷ niệm.\n\n' +
      'Tại mỗi điểm dừng, du khách mở ứng dụng JourneyGo để check-in GPS/QR, mở khóa câu chuyện di sản ' +
      'và chinh phục câu đố tương tác tích điểm đổi voucher.',
    coverImageUrl: '/image/vanmieu-khuevancac.jpg',
    images: [
      '/image/vanmieu-khuevancac.jpg',
      '/image/vanmieu.jpg',
      '/image/hoian-pottery-craft.jpg',
      '/image/quangphucau-incense.jpg',
      '/image/trangan-boats.jpg',
    ],
    highlights: [
      'Tham quan Khuê Văn Các, 82 bia Tiến sĩ và nghe thuyết minh di sản chuyên sâu',
      'Trải nghiệm bàn xoay vuốt gốm trực tiếp cùng nghệ nhân làng cổ Bát Tràng',
      'Check-in tương tác trên app JourneyGo mở câu chuyện văn hóa & nhận tối đa 250 điểm thưởng',
      'Xe du lịch 29 chỗ đời mới đưa đón tận nơi, bữa trưa ẩm thực truyền thống Hà Nội',
    ],
    region: { id: 1, name: 'Hà Nội' },
    theme: { id: 1, name: 'Di sản & Làng nghề' },
    regionId: 1,
    regionName: 'Hà Nội',
    themeId: 1,
    themeName: 'Di sản & Làng nghề',
    providerId: 20,
    providerProfileId: 20,
    providerName: 'Di sản Việt Travel',
    durationDays: 1,
    tourFormat: 'SINGLE_DAY',
    format: 'GROUP',
    status: 'PUBLISHED',
    maxCapacity: 18,
    totalPoints: 250,
    departureTime: '07:30',
    meetingPoint: 'Cổng chính Văn Miếu – Quốc Tử Giám, Đống Đa, Hà Nội',
    transportation: 'Xe du lịch 29 chỗ máy lạnh đưa đón khứ hồi',
    pickupInfo: 'Đón khách từ 07:15 tại khu vực Phố Cổ & Cổng Văn Miếu',
    maxRewardPoints: 250,
    nextDepartureDate: departureDate,
    prices: [
      { guestType: 'ADULT', label: 'Người lớn', ageRange: 'Từ 12 tuổi trở lên', price: 1200000, countsTowardSlot: true },
      { guestType: 'CHILD', label: 'Trẻ em', ageRange: '5 – 11 tuổi', price: 650000, countsTowardSlot: true },
      { guestType: 'INFANT', label: 'Em bé', ageRange: 'Dưới 2 tuổi', price: 0, countsTowardSlot: false },
    ],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Văn Miếu – Quốc Tử Giám & Làng gốm cổ Bát Tràng',
        mainActivity: 'Check-in di sản Văn Miếu, giải mã câu chuyện bia Tiến sĩ và tự tay vuốt gốm cùng nghệ nhân.',
        content:
          '**07:30** Tập trung tại cổng Văn Miếu – Quốc Tử Giám, hướng dẫn viên đón đoàn & hướng dẫn mở hành trình trên app JourneyGo.\n' +
          '**08:00** Tham quan Đại Trung Môn, Khuê Văn Các, 82 bia Tiến sĩ và hoàn thành nhiệm vụ quiz di sản.\n' +
          '**10:30** Di chuyển sang Làng gốm cổ Bát Tràng, dạo ngõ cổ tường than và thăm Bảo tàng Gốm.\n' +
          '**12:00** Dùng bữa trưa đặc sản mâm cỗ truyền thống Bát Tràng.\n' +
          '**13:30** Trải nghiệm bàn xoay vuốt gốm, vẽ họa tiết cùng nghệ nhân địa phương.\n' +
          '**16:30** Xe đưa đoàn quay lại điểm hẹn ban đầu, kết thúc hành trình.',
      },
    ],
    stops: [
      {
        id: 1,
        sequenceOrder: 1,
        name: 'Văn Miếu – Quốc Tử Giám',
        shortDescription: 'Trường đại học đầu tiên của Việt Nam với kiến trúc Khuê Văn Các và 82 bia đá Tiến sĩ được UNESCO công nhận.',
        imageUrl: '/image/vanmieu.jpg',
        hasCulturalStory: true,
        quizCount: 3,
        activities: [{ activityName: 'Check-in GPS Khuê Văn Các' }, { activityName: 'Thuyết minh 82 Bia Tiến sĩ' }],
        guestNote: 'Trang phục lịch sự, mang theo CCCD/VNeID để đối chiếu vé.',
      },
      {
        id: 2,
        sequenceOrder: 2,
        name: 'Xưởng gốm cổ Bát Tràng',
        shortDescription: 'Ngồi bên bàn xoay đất sét cùng nghệ nhân, tìm hiểu quy trình tạo hình, tráng men và nung gốm truyền thống.',
        imageUrl: '/image/hoian-pottery-craft.jpg',
        hasCulturalStory: true,
        quizCount: 2,
        activities: [{ activityName: 'Vuốt gốm thủ công' }, { activityName: 'Quét QR mở câu chuyện làng nghề' }],
        guestNote: 'Đã chuẩn bị sẵn tạp dề và dụng cụ làm gốm cho từng khách.',
      },
      {
        id: 3,
        sequenceOrder: 3,
        name: 'Không gian làng nghề truyền thống Bắc Bộ',
        shortDescription: 'Chiêm ngưỡng sắc màu thủ công mỹ nghệ truyền thống và lưu giữ bộ ảnh di sản cùng hướng dẫn viên bản địa.',
        imageUrl: '/image/quangphucau-incense.jpg',
        hasCulturalStory: true,
        quizCount: 1,
        activities: [{ activityName: 'Giao lưu nghệ nhân' }, { activityName: 'Nhận huy hiệu Di sản' }],
        guestNote: 'Có thời gian tự do mua quà lưu niệm làng nghề.',
      },
    ],
    priceIncludes:
      'Xe du lịch 29 chỗ đời mới đưa đón theo lịch trình\n' +
      'Vé tham quan Văn Miếu – Quốc Tử Giám & Bảo tàng Gốm Bát Tràng\n' +
      'Hướng dẫn viên am hiểu văn hóa – lịch sử suốt tuyến\n' +
      '01 bữa trưa đặc sản truyền thống & nước uống trên xe\n' +
      'Chi phí trải nghiệm bàn xoay vuốt gốm và bảo hiểm du lịch',
    priceExcludes:
      'Chi phí cá nhân, đồ uống gọi thêm ngoài thực đơn\n' +
      'Chi phí nung & gửi chuyển phát sản phẩm gốm về nhà (nếu có nhu cầu)\n' +
      'Thuế VAT nếu xuất hóa đơn doanh nghiệp',
    cancellationPolicy:
      '• Hủy trước từ 7 ngày trở lên so với ngày khởi hành: hoàn 80% tổng tiền đã thanh toán.\n' +
      '• Hủy từ 3 đến 6 ngày (72 giờ – 6 ngày): hoàn 50% tổng tiền đã thanh toán.\n' +
      '• Hủy trong vòng 72 giờ trước giờ khởi hành hoặc không đến: hoàn 0%.',
    refundPolicy:
      '• Lỗi từ nền tảng hoặc đối tác (hủy chuyến, sự cố kỹ thuật): hoàn 100%.\n' +
      '• Ưu tiên hoàn tiền qua VNPay; trường hợp cổng thanh toán không hỗ trợ sẽ chuyển khoản thủ công có đối soát mã tham chiếu.',
    forceMajeure:
      'Trường hợp thiên tai, bão lũ, dịch bệnh hoặc lệnh cấm của cơ quan chức năng không thể lường trước: áp dụng chính sách bất khả kháng (0% hoặc hỗ trợ dời lịch theo thỏa thuận).',
    contactInfo: 'Hotline hỗ trợ Di sản Việt Travel: 1900 6868 · Email: support@journeygo.com',
  };

  const guestTypes = [
    { guestType: 'ADULT', label: 'Người lớn', minAge: 12, maxAge: null, ageRange: '12 tuổi trở lên', sortOrder: 3 },
    { guestType: 'CHILD', label: 'Trẻ em', minAge: 5, maxAge: 11, ageRange: '5 – 11 tuổi', sortOrder: 2 },
    { guestType: 'TODDLER', label: 'Trẻ nhỏ', minAge: 2, maxAge: 4, ageRange: '2 – 4 tuổi', sortOrder: 1 },
    { guestType: 'INFANT', label: 'Em bé', minAge: 0, maxAge: 1, ageRange: 'Dưới 2 tuổi', sortOrder: 0 },
  ];

  const reasonGroups = [
    {
      code: 'PERSONAL',
      name: 'Lỗi khách hàng',
      refundRate: 0.8,
      noShowWindowHours: 72,
      noShowRefundRate: 0,
      description: 'Hủy từ 7 ngày trở lên hoàn 80%; từ 3–6 ngày hoàn 50%; dưới 72 giờ hoàn 0%.',
      active: true,
      reasonCodes: [
        { id: 1, code: 'PERSONAL_SCHEDULE_CHANGE', name: 'Thay đổi kế hoạch cá nhân', active: true },
        { id: 2, code: 'PERSONAL_HEALTH', name: 'Lý do sức khỏe đột xuất', active: true },
      ],
    },
    {
      code: 'PLATFORM_FAULT',
      name: 'Lỗi nền tảng',
      refundRate: 1.0,
      description: 'Sự cố thanh toán hoặc lỗi kỹ thuật từ nền tảng JourneyGo — hoàn 100%.',
      active: true,
      reasonCodes: [
        { id: 3, code: 'PLATFORM_PAYMENT_ERROR', name: 'Lỗi hệ thống thanh toán', active: true },
      ],
    },
    {
      code: 'PROVIDER_FAULT',
      name: 'Lỗi đối tác',
      refundRate: 1.0,
      description: 'Nhà tour hủy chuyến hoặc không đảm bảo lịch trình — hoàn 100%.',
      active: true,
      reasonCodes: [
        { id: 4, code: 'PROVIDER_CANCELLED', name: 'Nhà tour hủy lịch khởi hành', active: true },
      ],
    },
    {
      code: 'FORCE_MAJEURE',
      name: 'Lỗi bất khả kháng',
      refundRate: 0.0,
      description: 'Thiên tai, bão lũ, lệnh cấm chính phủ — áp dụng chính sách bất khả kháng (0%).',
      active: true,
      reasonCodes: [
        { id: 5, code: 'FORCE_WEATHER', name: 'Thiên tai / thời tiết cực đoan', active: true },
      ],
    },
  ];

  const state = {
    remainingSeats: {
      [departureDate]: firstDateSeats,
      [departureDate2]: 14,
      [departureDate3]: 12,
    },
    nextBookingId: 5001,
    nextPaymentId: 7001,
    nextRefundId: 9001,
    bookings: [],
    payments: [],
    refunds: [],
  };

  function userFromAuthHeader(headers) {
    const auth = headers.authorization || headers.Authorization || '';
    if (auth.includes('admin-jwt-token')) return users.admin;
    return users.tourist;
  }

  function ok(data, status = 200) {
    return {
      status,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data }),
    };
  }

  function err(message, status = 400, code = 'BAD_REQUEST') {
    return {
      status,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, code, message }),
    };
  }

  async function install(page) {
    // Nếu kịch bản mô phỏng thoát ngang tại cổng VNPay (Unhappy 1), phục vụ 1 trang cổng thanh toán ảo
    await page.route('**/mock-vnpay-gateway**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `
          <!doctype html>
          <html lang="vi">
          <head><meta charset="utf-8"><title>Cổng thanh toán VNPay Sandbox (Mô phỏng)</title></head>
          <body style="margin:0;font-family:system-ui,sans-serif;background:#f1f5f9;display:grid;place-items:center;min-height:100vh;">
            <div style="background:#fff;border:1px solid #cbd5e1;border-radius:20px;padding:32px;max-width:460px;text-align:center;box-shadow:0 16px 40px rgba(15,23,42,.1);">
              <div style="font-size:12px;font-weight:800;letter-spacing:.08em;color:#0284c7;">VNPAY SANDBOX • MÔ PHỎNG</div>
              <h1 style="margin:10px 0 8px;font-size:20px;color:#0f172a;">Đang chờ khách thanh toán…</h1>
              <p style="margin:0;font-size:14px;color:#475569;line-height:1.5;">
                Đơn đặt tour đã được tạo và đang <b>giữ chỗ trong 10 phút</b>.<br/>
                Ở kịch bản Unhappy Case 1, du khách sẽ <b>thoát ra không thanh toán</b> rồi quay lại trang tour để thử đặt trùng lần nữa.
              </p>
            </div>
          </body>
          </html>
        `,
      });
    });

    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const method = req.method();
      const urlObj = new URL(req.url());
      const path = urlObj.pathname.replace(/^\/api(\/v\d+)?/, '');
      const currentUser = userFromAuthHeader(req.headers());

      let body = null;
      if (['POST', 'PUT', 'PATCH'].includes(method)) {
        try {
          body = req.postDataJSON();
        } catch {
          body = null;
        }
      }

      // ── 1. Auth ──────────────────────────────────────────────────────────
      if (path === '/auth/login' && method === 'POST') {
        const email = String(body?.email || '').toLowerCase();
        const isAdmin = email === CONFIG.adminEmail.toLowerCase() || email.includes('admin');
        const user = isAdmin ? users.admin : users.tourist;
        const token = isAdmin ? 'admin-jwt-token-wf03' : 'tourist-jwt-token-wf03';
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

      // ── 2. Tour, Availability, Guest Types & Vouchers ────────────────────
      if (path === `/tours/${CONFIG.tourId}/public-detail` && method === 'GET') {
        return route.fulfill(ok(tour));
      }

      if (path === `/tours/${CONFIG.tourId}/availability` && method === 'GET') {
        const dates = [departureDate, departureDate2, departureDate3].map((date) => ({
          date,
          remaining: state.remainingSeats[date],
          available: state.remainingSeats[date] > 0,
          capacity: tour.maxCapacity,
        }));
        return route.fulfill(ok({ tourId: tour.tourId, dates }));
      }

      if (path === '/guest-types' && method === 'GET') {
        return route.fulfill(ok(guestTypes));
      }

      if (path === '/gamification/vouchers/my' && method === 'GET') {
        return route.fulfill(ok(vouchers));
      }

      if (path === '/vouchers/validate-user-voucher' && method === 'POST') {
        const code = String(body?.userVoucherCode || '').trim().toUpperCase();
        const tourPrice = Number(body?.tourPrice || 0);
        const found = vouchers.find((v) => v.userVoucherCode.toUpperCase() === code && v.status === 'AVAILABLE');
        if (!found) {
          return route.fulfill(
            ok({
              valid: false,
              errorMessage: 'Mã voucher không hợp lệ hoặc đã hết lượt sử dụng.',
            }),
          );
        }
        const discount = Math.min(tourPrice, found.discountAmount);
        return route.fulfill(
          ok({
            valid: true,
            voucherCode: found.userVoucherCode,
            title: found.voucherTitle,
            originalPrice: tourPrice,
            discountAmount: discount,
            finalPrice: Math.max(0, tourPrice - discount),
          }),
        );
      }

      // ── 3. Bookings ──────────────────────────────────────────────────────
      if (path === '/bookings' && method === 'POST') {
        const expDate = body?.experienceDate || departureDate;
        const passengers = (body?.passengers || []).map((p, idx) => {
          const priceRow = tour.prices.find((pr) => pr.guestType === p.guestType) || tour.prices[0];
          return {
            id: 300 + idx,
            fullName: p.fullName,
            birthDate: p.birthDate,
            gender: p.gender,
            email: p.email || null,
            guestType: p.guestType,
            identityNumber: p.identityNumber || null,
            price: priceRow.price,
            isBooker: idx === 0,
            status: 'ACTIVE',
          };
        });
        const subtotal = passengers.reduce((sum, p) => sum + Number(p.price || 0), 0);
        const seats = passengers.filter((p) => p.guestType !== 'INFANT').length;

        const existingPending = state.bookings.find(
          (b) => b.tourId === tour.tourId && b.status === 'PENDING_PAYMENT',
        );
        if (existingPending) {
          return route.fulfill(
            err('Bạn đang có một đơn giữ chỗ cho tour này. Vui lòng tiếp tục thanh toán hoặc hủy đơn cũ.', 409, 'DUPLICATE_PENDING_BOOKING'),
          );
        }

        const voucherCode = body?.voucherCode ? String(body.voucherCode).trim().toUpperCase() : null;
        const matchedVoucher = voucherCode
          ? vouchers.find((v) => v.userVoucherCode.toUpperCase() === voucherCode && v.status === 'AVAILABLE')
          : null;
        const discountAmount = matchedVoucher ? Math.min(subtotal, matchedVoucher.discountAmount) : 0;
        const totalAmount = Math.max(0, subtotal - discountAmount);

        state.remainingSeats[expDate] = Math.max(0, (state.remainingSeats[expDate] ?? 18) - seats);

        const bookingId = state.nextBookingId++;
        const booking = {
          id: bookingId,
          bookingCode: `JG2026WF${String(bookingId).slice(-2)}`,
          tourId: tour.tourId,
          tourTitle: tour.title,
          tourCode: tour.tourCode,
          touristId: users.tourist.id,
          userId: users.tourist.id,
          ownerId: users.tourist.id,
          isOwner: true,
          experienceDate: expDate,
          daysUntilExperience: Math.max(
            1,
            Math.round((new Date(`${expDate}T00:00:00`).getTime() - Date.now()) / 86400000),
          ),
          status: 'PENDING_PAYMENT',
          totalAmount,
          netAmount: totalAmount,
          discountAmount,
          appliedVoucherCode: matchedVoucher ? matchedVoucher.userVoucherCode : null,
          appliedVoucherDescription: matchedVoucher ? matchedVoucher.voucherTitle : null,
          note: body?.note || null,
          departureTime: tour.departureTime,
          meetingPoint: tour.meetingPoint,
          transportation: tour.transportation,
          pickupInfo: tour.pickupInfo,
          paymentDeadline: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          createdAt: new Date().toISOString(),
          paidAt: null,
          passengers,
        };
        state.bookings.unshift(booking);
        return route.fulfill(ok(booking, 201));
      }

      if (path === '/bookings/my' && method === 'GET') {
        return route.fulfill(
          ok({
            content: state.bookings,
            totalElements: state.bookings.length,
            totalPages: 1,
            page: 0,
            size: 50,
          }),
        );
      }

      if (path === '/bookings/my/pending' && method === 'GET') {
        const pending = state.bookings.filter((b) => b.status === 'PENDING_PAYMENT');
        return route.fulfill(ok(pending));
      }

      const bookingPassengersMatch = path.match(/^\/bookings\/(\d+)\/passengers$/);
      if (bookingPassengersMatch && method === 'GET') {
        const id = Number(bookingPassengersMatch[1]);
        const booking = state.bookings.find((b) => b.id === id);
        return route.fulfill(ok(booking?.passengers || []));
      }

      const bookingDetailMatch = path.match(/^\/bookings\/(\d+)$/);
      if (bookingDetailMatch && method === 'GET') {
        const id = Number(bookingDetailMatch[1]);
        const booking = state.bookings.find((b) => b.id === id);
        if (!booking) return route.fulfill(err('Không tìm thấy đơn đặt tour', 404));
        return route.fulfill(ok(booking));
      }

      // ── 4. Payments (VNPay) ──────────────────────────────────────────────
      const initPayMatch = path.match(/^\/payments\/bookings\/(\d+)\/init$/);
      if (initPayMatch && method === 'POST') {
        const bookingId = Number(initPayMatch[1]);
        const booking = state.bookings.find((b) => b.id === bookingId);
        if (!booking) return route.fulfill(err('Không tìm thấy đơn đặt tour', 404));

        const paymentId = state.nextPaymentId++;
        const txnRef = `VNP${booking.bookingCode}${paymentId}`;
        const payment = {
          id: paymentId,
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          txnRef,
          transactionRef: txnRef,
          amount: booking.totalAmount,
          status: 'PENDING',
          vnpTransactionNo: null,
          paidAt: null,
          createdAt: new Date().toISOString(),
        };
        state.payments.push(payment);

        if (abandonAtGateway) {
          return route.fulfill(
            ok({
              paymentId,
              txnRef,
              paymentUrl: `/mock-vnpay-gateway?txnRef=${txnRef}`,
            }),
          );
        }

        const returnParams = new URLSearchParams({
          vnp_TxnRef: txnRef,
          vnp_Amount: String(booking.totalAmount * 100),
          vnp_ResponseCode: vnpResponseCode,
          vnp_TransactionStatus: vnpResponseCode === '00' ? '00' : '02',
          vnp_TransactionNo: `1498${paymentId}`,
          vnp_BankCode: 'NCB',
          vnp_SecureHash: 'wf03-mock-valid-hmac512',
        });

        return route.fulfill(
          ok({
            paymentId,
            txnRef,
            paymentUrl: `/payment/result?${returnParams.toString()}`,
          }),
        );
      }

      if (path === '/payments/return-result' && method === 'POST') {
        const txnRef = urlObj.searchParams.get('vnp_TxnRef');
        const respCode = urlObj.searchParams.get('vnp_ResponseCode') || '00';
        const vnpTxNo = urlObj.searchParams.get('vnp_TransactionNo') || '14987001';
        const payment = state.payments.find((p) => p.txnRef === txnRef) || state.payments[state.payments.length - 1];
        const booking = state.bookings.find((b) => b.id === payment?.bookingId);

        if (!payment || !booking) {
          return route.fulfill(err('Không tìm thấy giao dịch thanh toán', 404));
        }

        if (respCode === '00') {
          payment.status = 'SUCCESS';
          payment.vnpTransactionNo = vnpTxNo;
          payment.paidAt = new Date().toISOString();
          booking.status = 'CONFIRMED';
          booking.paidAt = payment.paidAt;
          return route.fulfill(
            ok({
              paymentId: payment.id,
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              bookingStatus: booking.status,
              status: 'SUCCESS',
              amount: payment.amount,
              vnpTransactionNo: vnpTxNo,
              vnpResponseCode: '00',
            }),
          );
        }

        payment.status = respCode === '24' ? 'CANCELLED' : 'FAILED';
        return route.fulfill(
          ok({
            paymentId: payment.id,
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            bookingStatus: booking.status,
            status: payment.status,
            amount: payment.amount,
            vnpResponseCode: respCode,
          }),
        );
      }

      const bookingPaymentsMatch = path.match(/^\/payments\/bookings\/(\d+)$/);
      if (bookingPaymentsMatch && method === 'GET') {
        const bookingId = Number(bookingPaymentsMatch[1]);
        const list = state.payments.filter((p) => p.bookingId === bookingId);
        return route.fulfill(ok(list));
      }

      // ── 5. Upload ảnh bằng chứng ─────────────────────────────────────────
      if (path === '/upload/image' && method === 'POST') {
        return route.fulfill(
          ok({
            url: RECEIPT_DATA_URL,
            secureUrl: RECEIPT_DATA_URL,
          }),
        );
      }

      // ── 6. Refunds (Tourist & Admin) ─────────────────────────────────────
      if (path === '/refund-reason-groups' && method === 'GET') {
        return route.fulfill(ok(reasonGroups));
      }

      if (path === '/refunds' && method === 'POST') {
        const payment = state.payments.find((p) => p.id === Number(body?.paymentId));
        const booking = state.bookings.find((b) => b.id === payment?.bookingId);
        if (!payment || !booking) {
          return route.fulfill(err('Không tìm thấy giao dịch cần hoàn tiền', 404));
        }

        const alreadyOpen = state.refunds.some(
          (r) =>
            r.paymentId === payment.id &&
            ['PENDING_REVIEW', 'APPROVED', 'VNPAY_PROCESSING', 'MANUAL_TRANSFER_PENDING', 'REFUNDED'].includes(r.status),
        );
        if (alreadyOpen) {
          return route.fulfill(err('Giao dịch này đã có yêu cầu hoàn tiền đang xử lý.', 409, 'REFUND_ALREADY_EXISTS'));
        }

        const refundId = state.nextRefundId++;
        const now = new Date().toISOString();
        const refund = {
          id: refundId,
          refundCode: `RF2026WF${String(refundId).slice(-2)}`,
          paymentId: payment.id,
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          tourId: booking.tourId,
          tourTitle: booking.tourTitle,
          experienceDate: booking.experienceDate,
          userId: users.tourist.id,
          userFullName: users.tourist.fullName,
          userEmail: users.tourist.email,
          paymentAmount: payment.amount,
          requestedAmount: payment.amount,
          approvedAmount: null,
          refundedAmount: null,
          status: 'PENDING_REVIEW',
          refundSource: 'USER_REQUEST',
          method: null,
          reason: null,
          reasonCode: null,
          reasonSummary: body?.reasonSummary || '',
          reasonDetail: body?.reasonDetail || '',
          evidenceAttachments: body?.evidenceAttachments || [],
          bankName: body?.bankName || '',
          bankAccountNumber: body?.bankAccountNumber || '',
          bankAccountName: body?.bankAccountName || '',
          contactPhone: body?.contactPhone || '',
          contactEmail: body?.contactEmail || '',
          createdAt: now,
          requestedAt: now,
          reviewedAt: null,
          transferredAt: null,
          auditLogs: [
            {
              id: 1,
              action: 'CREATED',
              toStatus: 'PENDING_REVIEW',
              actorName: users.tourist.fullName,
              detail: 'Du khách gửi yêu cầu hoàn tiền kèm ảnh biên lai giao dịch.',
              createdAt: now,
            },
          ],
        };
        state.refunds.unshift(refund);
        return route.fulfill(ok(refund, 201));
      }

      if (path === '/refunds/stats' && method === 'GET') {
        const refunded = state.refunds.filter((r) => r.status === 'REFUNDED');
        const pending = state.refunds.filter((r) =>
          ['PENDING_REVIEW', 'MANUAL_TRANSFER_PENDING', 'VNPAY_PROCESSING'].includes(r.status),
        );
        return route.fulfill(
          ok({
            totalCount: state.refunds.length,
            refundedCount: refunded.length,
            rejectedCount: state.refunds.filter((r) => r.status === 'REJECTED').length,
            pendingCount: pending.length,
            totalRefundedAmount: refunded.reduce((sum, r) => sum + Number(r.refundedAmount || 0), 0),
          }),
        );
      }

      if (path === '/refunds' && method === 'GET') {
        const statusFilter = urlObj.searchParams.get('status') || '';
        const search = (urlObj.searchParams.get('search') || '').toLowerCase();
        const filtered = state.refunds.filter((r) => {
          if (statusFilter && r.status !== statusFilter) return false;
          if (search) {
            const hay = `${r.refundCode} ${r.bookingCode} ${r.reasonSummary} ${r.userFullName}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });
        return route.fulfill(
          ok({
            content: filtered,
            totalElements: filtered.length,
            totalPages: 1,
            page: 0,
            size: 20,
          }),
        );
      }

      if (path === '/refunds/my' && method === 'GET') {
        return route.fulfill(ok({ content: state.refunds, totalElements: state.refunds.length, totalPages: 1 }));
      }

      const refundsByBookingMatch = path.match(/^\/refunds\/bookings\/(\d+)$/);
      if (refundsByBookingMatch && method === 'GET') {
        const bookingId = Number(refundsByBookingMatch[1]);
        return route.fulfill(ok(state.refunds.filter((r) => r.bookingId === bookingId)));
      }

      const refundsByPaymentMatch = path.match(/^\/refunds\/payments\/(\d+)$/);
      if (refundsByPaymentMatch && method === 'GET') {
        const paymentId = Number(refundsByPaymentMatch[1]);
        return route.fulfill(ok(state.refunds.filter((r) => r.paymentId === paymentId)));
      }

      const refundReviewMatch = path.match(/^\/refunds\/(\d+)\/review$/);
      if (refundReviewMatch && method === 'POST') {
        const id = Number(refundReviewMatch[1]);
        const refund = state.refunds.find((r) => r.id === id);
        if (!refund) return route.fulfill(err('Không tìm thấy yêu cầu hoàn tiền', 404));

        const now = new Date().toISOString();
        const reason = body?.reason || 'PERSONAL';
        const rate = reason === 'PERSONAL' ? 0.8 : reason === 'FORCE_MAJEURE' ? 0 : 1.0;
        const approvedAmount = Math.round(Number(refund.paymentAmount) * rate);

        refund.reason = reason;
        refund.reasonCode = body?.reasonCode || 'PERSONAL_SCHEDULE_CHANGE';
        refund.method = body?.method || 'MANUAL_BANK_TRANSFER';
        refund.approvedAmount = approvedAmount;
        refund.adminNote = body?.note || null;
        refund.reviewedAt = now;
        refund.reviewedByName = users.admin.fullName;
        refund.status =
          approvedAmount === 0
            ? 'REFUNDED'
            : refund.method === 'MANUAL_BANK_TRANSFER'
              ? 'MANUAL_TRANSFER_PENDING'
              : 'VNPAY_PROCESSING';

        refund.auditLogs.push(
          {
            id: refund.auditLogs.length + 1,
            action: 'APPROVED',
            toStatus: 'APPROVED',
            actorName: users.admin.fullName,
            detail: `Admin đã duyệt hoàn ${Math.round(rate * 100)}% (${approvedAmount.toLocaleString('vi-VN')}đ).`,
            createdAt: now,
          },
          {
            id: refund.auditLogs.length + 2,
            action: 'MANUAL_TRANSFER_RECORDED',
            toStatus: refund.status,
            actorName: users.admin.fullName,
            detail: 'Chờ quản trị viên thực hiện chuyển khoản thủ công và ghi nhận mã tham chiếu.',
            createdAt: now,
          },
        );

        return route.fulfill(ok(refund));
      }

      const refundTransferMatch = path.match(/^\/refunds\/(\d+)\/manual-transfer$/);
      if (refundTransferMatch && method === 'POST') {
        const id = Number(refundTransferMatch[1]);
        const refund = state.refunds.find((r) => r.id === id);
        if (!refund) return route.fulfill(err('Không tìm thấy yêu cầu hoàn tiền', 404));

        const now = new Date().toISOString();
        refund.status = 'REFUNDED';
        refund.refundedAmount = refund.approvedAmount;
        refund.transferReference = body?.transferReference || '';
        refund.transferEvidence = body?.transferEvidence || '';
        refund.transferNote = body?.transferNote || null;
        refund.transferredAt = body?.transferredAt || now;
        refund.auditLogs.push({
          id: refund.auditLogs.length + 1,
          action: 'MANUAL_TRANSFER_CONFIRMED',
          toStatus: 'REFUNDED',
          actorName: users.admin.fullName,
          detail: `Đã chuyển khoản hoàn ${Number(refund.refundedAmount).toLocaleString('vi-VN')}đ (Mã tham chiếu: ${refund.transferReference}).`,
          createdAt: now,
        });

        const booking = state.bookings.find((b) => b.id === refund.bookingId);
        if (booking) {
          booking.status = 'CANCELLED';
          booking.cancellationReason = `Đã hoàn tiền theo yêu cầu ${refund.refundCode}`;
          const seats = (booking.passengers || []).filter((p) => p.guestType !== 'INFANT').length;
          state.remainingSeats[booking.experienceDate] = Math.min(
            tour.maxCapacity,
            (state.remainingSeats[booking.experienceDate] ?? 0) + seats,
          );
        }

        return route.fulfill(ok(refund));
      }

      const refundDetailMatch = path.match(/^\/refunds\/(\d+)$/);
      if (refundDetailMatch && method === 'GET') {
        const id = Number(refundDetailMatch[1]);
        const refund = state.refunds.find((r) => r.id === id);
        if (!refund) return route.fulfill(err('Không tìm thấy yêu cầu hoàn tiền', 404));
        return route.fulfill(ok(refund));
      }

      // ── 7. Fallback an toàn cho các API phụ (thông báo, đánh giá, cộng đồng, chat…) ──
      if (path.includes('/notifications/unread-count')) {
        return route.fulfill(ok({ count: 0, unreadCount: 0 }));
      }
      if (path.includes('/dashboard/') || path.includes('/admin/summary')) {
        return route.fulfill(ok({ pendingRefunds: state.refunds.filter((r) => r.status === 'PENDING_REVIEW').length }));
      }
      if (path.includes('/reviews')) {
        return route.fulfill(ok({ content: [], totalElements: 0, averageRating: 4.9, totalReviews: 0 }));
      }
      return route.fulfill(ok([]));
    });
  }

  return { install, state, departureDate };
}

/** Đăng nhập qua trang /login với tốc độ quan sát rõ ràng. */
async function loginAs(page, email, password, roleLabel, badge) {
  await page.goto('/login');
  await showStepBanner(page, `Đăng nhập ${roleLabel}`, `Tài khoản: ${email}`, badge);
  const emailInput = page.locator('input[placeholder="email@journeygo.com"]');
  const passwordInput = page.locator('input[type="password"]').first();
  await smoothFill(page, emailInput, email);
  await smoothFill(page, passwordInput, password);
  await smoothClick(page, page.locator('form button[type="submit"]').first());
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
  await pause(page, 800);
}

/**
 * Ở chế độ LIVE (`WF03_LIVE=1`), tự động hỗ trợ điền thẻ NCB test trên VNPay Sandbox
 * hoặc chờ trình duyệt quay về `/payment/result`.
 */
async function completeVnPaySandboxIfLive(page) {
  await page.waitForURL(
    (url) => url.pathname.includes('/payment/result') || url.hostname.includes('vnpayment.vn'),
    { timeout: 30000 },
  );

  if (page.url().includes('vnpayment.vn')) {
    await showStepBanner(
      page,
      'Bước 3/6 — Thanh toán trên VNPay Sandbox',
      'Thẻ test NCB: 9704198526191432198 • NGUYEN VAN A • 07/15 • OTP: 123456',
    );
    const ncbBtn = page.locator('text=NCB').first();
    if (await ncbBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
      await smoothClick(page, ncbBtn);
    }
    const cardInput = page.locator('#card_number_mask, input[name="card_number"]').first();
    if (await cardInput.isVisible({ timeout: 5000 }).catch(() => false)) {
      await smoothFill(page, cardInput, '9704198526191432198');
      await smoothFill(page, page.locator('#cardHolder, input[name="cardHolder"]').first(), 'NGUYEN VAN A');
      await smoothFill(page, page.locator('#cardDate, input[name="cardDate"]').first(), '07/15');
      await smoothClick(page, page.locator('#btnContinue, button:has-text("Tiếp tục")').first());
      const agreeBtn = page.locator('#btnAgree, button:has-text("Đồng ý")').first();
      if (await agreeBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await smoothClick(page, agreeBtn);
      }
      const otpInput = page.locator('#otpvalue, input[name="otpvalue"]').first();
      if (await otpInput.isVisible({ timeout: 8000 }).catch(() => false)) {
        await smoothFill(page, otpInput, '123456');
        await smoothClick(page, page.locator('#btnConfirm, button:has-text("Thanh toán")').first());
      }
    }
    await page.waitForURL((url) => url.pathname.includes('/payment/result'), { timeout: 120000 });
  }
}

test.describe('WF-03 | Luồng Đặt tour – Thanh toán VNPay – Hoàn tiền (Chế độ quan sát chậm)', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(5 * 60 * 1000);

  // ==========================================================================
  // KỊCH BẢN 1 — HAPPY CASE TRỌN LUỒNG + MODAL ĐỒNG BỘ + VOUCHER + UNHAPPY 3a
  // ==========================================================================
  test('Kịch bản 1 (Happy Case) — Xem trọn tour → Modal hành khách & Voucher → VNPay → Hoàn tiền → Admin duyệt 80%', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 1 / 4 • HAPPY CASE TRỌN LUỒNG';
    await stabilizeScrollBehavior(page);
    const mock = IS_LIVE ? null : createStatefulWf03Backend({ vnpResponseCode: '00' });
    if (mock) await mock.install(page);

    // ── BƯỚC 0: Đăng nhập tài khoản Du khách ────────────────────────────────
    await loginAs(page, CONFIG.touristEmail, CONFIG.touristPassword, 'Du khách', BADGE);

    // ── BƯỚC 1: Mở trang chi tiết tour, cuộn chậm ngắm trọn tour rồi mới chọn ngày & đặt ──
    await page.goto(`/tours/${CONFIG.tourId}`);
    const increaseAdultBtn = page.locator('button[aria-label*="Thêm"]').first();
    await expect(increaseAdultBtn).toBeVisible({ timeout: 15000 });
    // Đảm bảo thẻ chào của AI Chatbot KHÔNG tự động bật lên che nội dung
    await expect(page.locator('.jg-hint-pop')).toHaveCount(0);

    // Cuộn từ từ xem trọn bộ ảnh, giới thiệu, lịch trình, điểm dừng, bao gồm & chính sách tour
    await slowTourDetailShowcase(page);

    // Cuộn mượt về mục Lịch khởi hành để chọn ngày còn chỗ
    await showStepBanner(
      page,
      'Bước 1/6 — Chọn ngày khởi hành & số lượng hành khách',
      'Chọn ngày khởi hành còn chỗ, tăng lên 2 Người lớn rồi bấm Đặt tour.',
      BADGE,
    );
    const scheduleSection = page.locator('#lich-khoi-hanh');
    if (await scheduleSection.isVisible().catch(() => false)) {
      await centerElement(page, scheduleSection, { highlight: false });
      const availableDateBtn = scheduleSection.locator('button[aria-pressed]:not([disabled])').first();
      if (await availableDateBtn.isVisible().catch(() => false)) {
        await smoothClick(page, availableDateBtn);
        await pause(page, 700);
      }
    }

    // Tăng số Người lớn (1 → 2) ngay trong khung sticky bên phải (không giật trang)
    await smoothClick(page, increaseAdultBtn);
    await pause(page, 800);

    const bookNowBtn = page.getByRole('button', { name: 'Đặt tour', exact: true });
    await expect(bookNowBtn).toBeEnabled();
    await smoothClick(page, bookNowBtn);

    // ── BƯỚC 2: Danh sách gọn + Modal đồng bộ (2 hành khách) + Voucher tại Checkout ──
    await page.waitForURL(/\/checkout\/\d+/, { timeout: 15000 });
    // 2 khách: dùng danh sách gọn đồng bộ (chưa hiện khối Excel vì Excel chỉ hiện khi > 3 khách)
    await expect(page.getByText(/Đã điền đủ\s*0\/2\s*hành khách/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Nhập Excel/i })).toHaveCount(0);

    await showStepBanner(
      page,
      'Bước 2/6 — Nhập thông tin hành khách trong Modal',
      'Mở Modal nhập 2 Người lớn; kiểm tra tự xóa ngay ngày sinh sai (11/11/1111) & báo lỗi onBlur tức thì.',
      BADGE,
    );

    const passengerDialog1 = await openPassengerModal(page);
    await expect(page.locator('#p0-name')).toBeVisible({ timeout: 15000 });
    // Banner xanh đầu Modal đã được gỡ bỏ theo yêu cầu
    await expect(passengerDialog1.getByText(/Độ tuổi tính tại ngày khởi hành/i)).toHaveCount(0);

    // Hành khách 1 (Người đặt): thử gõ ngày sinh sai 11/11/1111 → tự xóa ngay lập tức & hiện lỗi
    if (!(await page.locator('#p0-name').inputValue()).trim()) {
      await smoothFill(page, page.locator('#p0-name'), 'Nguyễn Văn A');
    } else {
      await centerElement(page, page.locator('#p0-name'));
    }
    await smoothFill(page, page.locator('#p0-birth'), '1111-11-11');
    await expect(page.locator('#p0-birth')).toHaveValue('');
    await expect(passengerDialog1.getByText(/Ngày sinh không hợp lệ/i)).toBeVisible();
    await pause(page, 900);

    await smoothFill(page, page.locator('#p0-birth'), '1998-05-15');
    await smoothClick(page, page.locator('input[name="p0-gender"][value="MALE"]').locator('..'));
    await smoothFill(page, page.locator('#p0-identity'), '001098012345');

    // Hành khách 2 (theo kịch bản demo WF-03): thử nhập email sai rồi rời ô → báo lỗi ngay
    await smoothFill(page, page.locator('#p1-name'), 'Nguyễn Văn B');
    await smoothFill(page, page.locator('#p1-birth'), '2000-11-11');
    await smoothClick(page, page.locator('input[name="p1-gender"][value="MALE"]').locator('..'));
    await smoothFill(page, page.locator('#p1-email'), 'email-sai-dinh-dang');
    await smoothClick(page, page.locator('#p1-identity'));
    await expect(passengerDialog1.getByText(/Email không hợp lệ/i)).toBeVisible();
    await pause(page, 800);

    await smoothFill(page, page.locator('#p1-email'), 'tourist2@journeygo.com');
    await smoothFill(page, page.locator('#p1-identity'), '001200012346');

    await confirmPassengerModal(page, passengerDialog1);
    await expect(page.getByText(/Đã điền đủ\s*2\/2\s*hành khách/i)).toBeVisible();
    await expect(page.getByText('Nguyễn Văn B')).toBeVisible();

    await smoothFill(page, page.locator('#booking-note'), 'Demo luồng WF-03 — Nhóm 2 người lớn có áp dụng voucher.');

    // Nhập mã voucher ưu đãi & bấm Áp dụng
    if (!IS_LIVE || process.env.VOUCHER_CODE) {
      await showStepBanner(
        page,
        'Bước 2/6 — Nhập mã Voucher ưu đãi',
        `Nhập mã "${CONFIG.voucherCode}" và bấm Áp dụng (2.400.000đ → giảm 200.000đ còn 2.200.000đ).`,
        BADGE,
      );
      const voucherInput = page.locator('#voucher-code-input');
      await smoothFill(page, voucherInput, CONFIG.voucherCode);
      const applyVoucherBtn = page.getByRole('button', { name: 'Áp dụng', exact: true });
      await smoothClick(page, applyVoucherBtn);
      await expect(page.getByText(new RegExp(`Đã áp dụng:\\s*${CONFIG.voucherCode}`, 'i'))).toBeVisible({
        timeout: 10000,
      });
      await pause(page, 1300);
    }

    await smoothCheck(page, page.locator('#docs-ack'));
    await pause(page, 800);

    await showStepBanner(
      page,
      'Bước 2/6 — Xác nhận giữ chỗ & chuyển sang VNPay',
      'Hệ thống giữ chỗ 10 phút với tổng tiền sau giảm giá và khởi tạo cổng VNPay.',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: /Xác nhận và thanh toán/i }));

    // ── BƯỚC 3: Thanh toán VNPay & xác nhận kết quả ─────────────────────────
    await completeVnPaySandboxIfLive(page);
    const successHeading = page.getByRole('heading', { name: 'Thanh toán thành công' });
    await expect(successHeading).toBeVisible({ timeout: 20000 });
    await centerElement(page, successHeading, { highlight: false });
    await showStepBanner(
      page,
      'Bước 3/6 — Thanh toán VNPay thành công!',
      'Đơn đã chuyển sang ĐÃ XÁC NHẬN. Bấm "Xem đơn" để vào chi tiết chuyến đi.',
      BADGE,
    );
    await pause(page, 1600);

    await smoothClick(page, page.getByRole('link', { name: 'Xem đơn' }));

    // ── BƯỚC 4: Chi tiết đơn → Gửi yêu cầu hoàn tiền (+ Unhappy 3a) ─────────
    await page.waitForURL(/\/trips\/\d+/, { timeout: 15000 });
    const tripDetailUrl = page.url();
    await showStepBanner(
      page,
      'Bước 4/6 — Tourist gửi yêu cầu hoàn tiền',
      'Mở form hoàn tiền, thử bấm Gửi KHI THIẾU ảnh biên lai để xem hệ thống chặn, sau đó đính kèm ảnh & gửi.',
      BADGE,
    );

    await smoothClick(page, page.getByRole('button', { name: 'Yêu cầu hoàn tiền' }));

    await smoothFill(page, page.locator('#refund-summary'), 'Thay đổi kế hoạch cá nhân');
    await smoothFill(
      page,
      page.locator('#refund-detail'),
      'Gia đình có việc đột xuất trước ngày đi nên xin hủy tour và hoàn tiền theo chính sách.',
    );

    // Unhappy Case 3a: Thử gửi khi chưa tải ảnh biên lai → phải bị chặn ngay!
    await smoothClick(page, page.getByRole('button', { name: 'Gửi yêu cầu hoàn tiền' }));
    const receiptAlert = page.locator('section[aria-labelledby="refund-title"] p[role="alert"]');
    await expect(receiptAlert).toContainText(/biên lai/i);
    await centerElement(page, receiptAlert);
    await showStepBanner(
      page,
      'Unhappy 3a — Đã chặn thiếu ảnh biên lai!',
      'Hệ thống báo lỗi bắt buộc đính kèm ảnh chụp biên lai giao dịch trước khi gửi.',
      BADGE,
    );
    await pause(page, 1600);

    // Tải lên ảnh biên lai PNG & điền đầy đủ thông tin nhận tiền
    await centerElement(page, page.getByRole('button', { name: /Thêm ảnh/i }));
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'bien-lai-vnpay.png',
      mimeType: 'image/png',
      buffer: RECEIPT_PNG_BUFFER,
    });
    await expect(page.locator('img[alt="Bằng chứng"]')).toBeVisible({ timeout: 10000 });

    await smoothFill(page, page.locator('#refund-contact-phone'), '0912345678');
    await smoothFill(page, page.locator('#refund-contact-email'), CONFIG.touristEmail);
    await smoothSelect(
      page,
      page.locator('#refund-bank-name'),
      'Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)',
    );
    await smoothFill(page, page.locator('#refund-bank-number'), '1234567890');
    await smoothFill(page, page.locator('#refund-bank-name-owner'), 'NGUYEN VAN A');
    await smoothCheck(page, page.locator('form input[type="checkbox"]').last());
    await pause(page, 800);

    await smoothClick(page, page.getByRole('button', { name: 'Gửi yêu cầu hoàn tiền' }));
    const submittedStatus = page.locator('section[aria-labelledby="refund-title"] p[role="status"]');
    await expect(submittedStatus).toContainText(/Đã gửi yêu cầu hoàn tiền/i, { timeout: 15000 });
    await centerElement(page, submittedStatus, { highlight: false });
    await expect(page.getByRole('button', { name: 'Yêu cầu hoàn tiền' })).toHaveCount(0);
    await showStepBanner(
      page,
      'Bước 4/6 — Đã gửi yêu cầu hoàn tiền thành công!',
      'Trạng thái: Chờ xét duyệt. Nút gửi trùng đã tự động ẩn. Chuyển sang phía Admin…',
      BADGE,
    );
    await pause(page, 1800);

    // ── BƯỚC 5: Đăng nhập Admin → Duyệt hoàn 80% & Chuyển khoản thủ công ───
    await page.evaluate(() => localStorage.clear());
    await loginAs(page, CONFIG.adminEmail, CONFIG.adminPassword, 'Quản trị viên (Admin)', BADGE);

    await page.goto('/admin/refunds');
    await showStepBanner(
      page,
      'Bước 5/6 — Admin xét duyệt yêu cầu hoàn tiền',
      'Chọn nhóm "Lỗi khách hàng" (hủy ≥ 7 ngày → tự tính 80% trên số tiền thực trả) & Chuyển khoản thủ công.',
      BADGE,
    );

    await smoothClick(page, page.getByRole('button', { name: 'Xử lý' }).first());

    const reviewForm = page.locator('#refund-review-form');
    await expect(reviewForm).toBeVisible({ timeout: 10000 });
    const selects = reviewForm.locator('select');
    await smoothSelect(page, selects.nth(0), 'PERSONAL');
    // Xác minh câu chính sách 80% đã bỏ phần "/ 168 giờ"
    await expect(reviewForm.getByText(/Áp dụng Hoàn 80% \(hủy từ 7 ngày trở lên\)/i)).toBeVisible();
    await expect(reviewForm.getByText(/168 giờ/i)).toHaveCount(0);
    await pause(page, 700);

    const reasonCodeSelect = selects.nth(1);
    const secondOptionVal = await reasonCodeSelect.locator('option').nth(1).getAttribute('value');
    if (secondOptionVal) {
      await smoothSelect(page, reasonCodeSelect, secondOptionVal);
    }

    await smoothSelect(page, selects.nth(2), 'MANUAL_BANK_TRANSFER');
    await centerElement(page, reviewForm.locator('input[type="number"]').first());
    await pause(page, 1200);

    await smoothClick(page, page.locator('button[type="submit"][form="refund-review-form"]'));
    const confirmApproveBtn = page.getByRole('button', { name: 'Duyệt & hoàn tiền' });
    await expect(confirmApproveBtn).toBeVisible({ timeout: 10000 });
    await pause(page, 800);
    await smoothClick(page, confirmApproveBtn);

    const transferBtn = page.getByRole('button', { name: 'Chuyển khoản' }).first();
    await expect(transferBtn).toBeVisible({ timeout: 15000 });
    await showStepBanner(
      page,
      'Bước 5/6 — Admin ghi nhận chuyển khoản thủ công',
      'Nhập mã tham chiếu FT12032026, tải biên lai chuyển khoản & xác nhận hoàn tất.',
      BADGE,
    );
    await pause(page, 800);
    await smoothClick(page, transferBtn);

    const transferForm = page.locator('#refund-manual-transfer-form');
    await expect(transferForm).toBeVisible({ timeout: 10000 });
    await smoothFill(page, transferForm.locator('input[placeholder="VD: FT20261114001"]'), 'FT12032026');

    await centerElement(page, transferForm.locator('label', { hasText: /Tải lên ảnh biên lai/i }));
    await transferForm.locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'bien-lai-chuyen-khoan-admin.png',
      mimeType: 'image/png',
      buffer: RECEIPT_PNG_BUFFER,
    });
    await smoothFill(
      page,
      transferForm.locator('textarea[placeholder*="Mô tả giao dịch chuyển khoản"]'),
      'Đã thực hiện chuyển khoản hoàn tiền 80% qua Vietcombank (mã FT12032026).',
    );
    await pause(page, 900);

    await smoothClick(page, page.locator('button[type="submit"][form="refund-manual-transfer-form"]'));
    const confirmTransferBtn = page.getByRole('button', { name: 'Xác nhận đã chuyển' }).last();
    await expect(confirmTransferBtn).toBeVisible({ timeout: 10000 });
    await pause(page, 800);
    await smoothClick(page, confirmTransferBtn);

    await expect(page.getByText('Đã hoàn tiền').first()).toBeVisible({ timeout: 15000 });
    await showStepBanner(
      page,
      'Bước 5/6 — Admin đã hoàn tất hoàn tiền!',
      'Trạng thái chuyển sang ĐÃ HOÀN TIỀN. Quay lại giao diện Du khách để đối chiếu cuối cùng…',
      BADGE,
    );
    await pause(page, 1600);

    // ── BƯỚC 6: Kiểm chứng cuối phía Du khách ───────────────────────────────
    await page.evaluate(() => localStorage.clear());
    await loginAs(page, CONFIG.touristEmail, CONFIG.touristPassword, 'Du khách (Kiểm chứng cuối)', BADGE);
    await page.goto(tripDetailUrl);

    const refundedStep = page.getByText(/Hoàn tất — đã hoàn tiền/i);
    await expect(refundedStep).toBeVisible({ timeout: 15000 });
    await centerElement(page, refundedStep, { highlight: false });
    await showStepBanner(
      page,
      'Bước 6/6 — HOÀN TẤT KỊCH BẢN 1 (HAPPY CASE)!',
      'Đơn hiển thị ĐÃ HOÀN TIỀN (80% = 1.760.000đ sau voucher) kèm toàn bộ lịch sử kiểm toán.',
      BADGE,
    );
    await pause(page, 2400);
  });

  // ==========================================================================
  // KỊCH BẢN 2 — UNHAPPY CASE 1 (TÁCH BIỆT): CHẶN ĐẶT TRÙNG ĐƠN ĐANG GIỮ CHỖ
  // ==========================================================================
  test('Kịch bản 2 (Unhappy Case 1) — Thoát ngang chưa thanh toán → Quay lại trang tour bị chặn đặt trùng', async ({
    page,
  }) => {
    test.skip(IS_LIVE, 'Kịch bản mô phỏng giữ chỗ chưa thanh toán chỉ chạy ở chế độ Mock để tránh tạo đơn rác trên DB thật.');

    const BADGE = 'KỊCH BẢN 2 / 4 • UNHAPPY CASE 1 (CHẶN ĐẶT TRÙNG)';
    await stabilizeScrollBehavior(page);
    const mock = createStatefulWf03Backend({ abandonAtGateway: true });
    await mock.install(page);

    await loginAs(page, CONFIG.touristEmail, CONFIG.touristPassword, 'Du khách', BADGE);

    // Bước 1: Tạo 1 đơn mới và đi đến cổng VNPay nhưng KHÔNG thanh toán
    await page.goto(`/tours/${CONFIG.tourId}`);
    await showStepBanner(
      page,
      'Unhappy 1 (Bước 1/3) — Tạo đơn giữ chỗ',
      'Đặt 1 người lớn (dùng Modal đồng bộ) để hệ thống tạo đơn Chờ thanh toán (giữ chỗ 10 phút).',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: 'Đặt tour', exact: true }));
    await page.waitForURL(/\/checkout\/\d+/, { timeout: 15000 });
    await expect(page.getByText(/Đã điền đủ\s*0\/1\s*hành khách/i)).toBeVisible({ timeout: 15000 });

    const passengerDialog2 = await openPassengerModal(page);
    await smoothFill(page, page.locator('#p0-birth'), '1998-05-15');
    await smoothClick(page, page.locator('input[name="p0-gender"][value="MALE"]').locator('..'));
    await smoothFill(page, page.locator('#p0-identity'), '001098012345');
    await confirmPassengerModal(page, passengerDialog2);
    await expect(page.getByText(/Đã điền đủ\s*1\/1\s*hành khách/i)).toBeVisible();
    await smoothCheck(page, page.locator('#docs-ack'));
    await smoothClick(page, page.getByRole('button', { name: /Xác nhận và thanh toán/i }));

    // Bước 2: Đã sang cổng VNPay nhưng khách thoát ngang không thanh toán
    await page.waitForURL(/mock-vnpay-gateway/, { timeout: 15000 });
    await showStepBanner(
      page,
      'Unhappy 1 (Bước 2/3) — Khách thoát ngang không thanh toán',
      'Đơn vẫn đang giữ chỗ 10 phút. Giờ quay lại chính trang tour này để thử đặt lần thứ 2…',
      BADGE,
    );
    await pause(page, 2200);

    // Bước 3: Quay lại đúng trang tour → bị chặn đặt trùng, hiện banner Bạn đang giữ chỗ
    await page.goto(`/tours/${CONFIG.tourId}`);
    const holdingBanner = page.getByText(/Bạn đang giữ chỗ/i);
    await expect(holdingBanner).toBeVisible({ timeout: 15000 });
    await centerElement(page, holdingBanner);
    await expect(page.getByRole('link', { name: 'Tiếp tục thanh toán', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Đặt tour', exact: true })).toHaveCount(0);

    await showStepBanner(
      page,
      'Unhappy 1 (Bước 3/3) — ĐÃ CHẶN ĐẶT TRÙNG THÀNH CÔNG!',
      'Nút "Đặt tour" biến mất; hệ thống hiện đồng hồ giữ chỗ 10 phút và nhắc tiếp tục thanh toán hoặc hủy đơn cũ.',
      BADGE,
    );
    await pause(page, 2500);
  });

  // ==========================================================================
  // KỊCH BẢN 3 — UNHAPPY CASE 2 (TÁCH BIỆT): HỦY THANH TOÁN VNPAY → THANH TOÁN LẠI
  // ==========================================================================
  test('Kịch bản 3 (Unhappy Case 2) — Hủy giao dịch trên VNPay (mã 24) → Giữ chỗ 10 phút & Thanh toán lại ngay', async ({
    page,
  }) => {
    test.skip(IS_LIVE, 'Kịch bản giả lập mã hủy VNPay (24) chỉ chạy ở chế độ Mock để tránh tạo đơn rác trên DB thật.');

    const BADGE = 'KỊCH BẢN 3 / 4 • UNHAPPY CASE 2 (HỦY THANH TOÁN VNPAY)';
    await stabilizeScrollBehavior(page);
    const mock = createStatefulWf03Backend({ vnpResponseCode: '24' });
    await mock.install(page);

    await loginAs(page, CONFIG.touristEmail, CONFIG.touristPassword, 'Du khách', BADGE);

    // Bước 1: Đặt tour và mô phỏng bấm Hủy giao dịch trên cổng VNPay (vnp_ResponseCode=24)
    await page.goto(`/tours/${CONFIG.tourId}`);
    await showStepBanner(
      page,
      'Unhappy 2 (Bước 1/3) — Đặt tour & giả lập hủy trên VNPay',
      'Đặt 1 người lớn rồi giả lập khách bấm Hủy giao dịch trên cổng VNPay (mã phản hồi 24).',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: 'Đặt tour', exact: true }));
    await page.waitForURL(/\/checkout\/\d+/, { timeout: 15000 });

    const passengerDialog3 = await openPassengerModal(page);
    await smoothFill(page, page.locator('#p0-birth'), '1998-05-15');
    await smoothClick(page, page.locator('input[name="p0-gender"][value="MALE"]').locator('..'));
    await smoothFill(page, page.locator('#p0-identity'), '001098012345');
    await confirmPassengerModal(page, passengerDialog3);
    await smoothCheck(page, page.locator('#docs-ack'));
    await smoothClick(page, page.getByRole('button', { name: /Xác nhận và thanh toán/i }));

    // Bước 2: Kiểm tra màn hình /payment/result hiển thị "Bạn đã hủy thanh toán" + nút "Thanh toán lại ngay"
    await page.waitForURL(/\/payment\/result/, { timeout: 15000 });
    const cancelledHeading = page.getByRole('heading', { name: 'Bạn đã hủy thanh toán' });
    await expect(cancelledHeading).toBeVisible({ timeout: 15000 });
    await centerElement(page, cancelledHeading, { highlight: false });
    const retryBtn = page.getByRole('button', { name: /Thanh toán lại ngay/i });
    await expect(retryBtn).toBeVisible();
    await centerElement(page, retryBtn);

    await showStepBanner(
      page,
      'Unhappy 2 (Bước 2/3) — Hủy VNPay nhưng đơn vẫn giữ chỗ!',
      'Hệ thống báo "Bạn đã hủy thanh toán" và cung cấp nút "Thanh toán lại ngay" trong thời hạn 10 phút.',
      BADGE,
    );
    await pause(page, 2200);

    // Bước 3: Bấm "Xem đơn" để xác nhận trạng thái Chờ thanh toán + nút Hủy đơn / Thanh toán lại
    await smoothClick(page, page.getByRole('link', { name: 'Xem đơn' }));
    await page.waitForURL(/\/trips\/\d+/, { timeout: 15000 });
    const cancelBookingBtn = page.getByRole('button', { name: /Hủy đơn/i });
    await expect(cancelBookingBtn).toBeVisible({ timeout: 15000 });
    await centerElement(page, cancelBookingBtn);

    await showStepBanner(
      page,
      'Unhappy 2 (Bước 3/3) — HOÀN TẤT KỊCH BẢN 3!',
      'Trong chi tiết đơn, khách vẫn có thể Thanh toán lại hoặc Hủy đơn trước khi hết hạn 10 phút.',
      BADGE,
    );
    await pause(page, 2500);
  });

  // ==========================================================================
  // KỊCH BẢN 4 — KIỂM CHỨNG CÁC TÍNH NĂNG NÂNG CẤP (GIỚI HẠN SUẤT, TUỔI QUA
  // SINH NHẬT, CCCD THEO ĐỘ TUỔI & NHẬP EXCEL CHO ĐOÀN > 3 KHÁCH)
  // ==========================================================================
  test('Kịch bản 4 (Nâng cấp UX & Validation) — Giới hạn suất + Tuổi qua sinh nhật + CCCD 12–13t + Nhập Excel (> 3 khách)', async ({
    page,
  }) => {
    test.skip(IS_LIVE, 'Kịch bản kiểm chứng các rule mới chạy trên Mock để chủ động giả lập ngày còn 4 suất & tuổi qua sinh nhật.');

    const BADGE = 'KỊCH BẢN 4 / 4 • KIỂM CHỨNG TÍNH NĂNG NÂNG CẤP';
    await stabilizeScrollBehavior(page);
    const mock = createStatefulWf03Backend({ vnpResponseCode: '00', firstDateSeats: 4 });
    await mock.install(page);

    await loginAs(page, CONFIG.touristEmail, CONFIG.touristPassword, 'Du khách', BADGE);

    // ── BƯỚC 1/3: Thông báo nổi khi bấm + vượt giới hạn suất còn nhận ──────
    await page.goto(`/tours/${CONFIG.tourId}`);
    await showStepBanner(
      page,
      'Nâng cấp (1/3) — Thông báo vượt giới hạn suất',
      'Ngày khởi hành đang chọn chỉ còn 4 suất: bấm + đến 4 rồi bấm thêm 1 lần để xem thông báo nổi chặn vượt chỗ.',
      BADGE,
    );

    const increaseAdultBtn = page.locator('button[aria-label*="Thêm"]').first();
    await expect(increaseAdultBtn).toBeVisible({ timeout: 15000 });
    // 1 → 2 → 3 → 4 (đạt giới hạn 4 suất)
    for (let step = 0; step < 3; step += 1) {
      await smoothClick(page, increaseAdultBtn);
    }
    // Bấm thêm 1 lần nữa → hiện toast nổi và giữ nguyên 4
    await smoothClick(page, increaseAdultBtn);
    const limitToast = page.getByText(/Rất tiếc, tour hiện tại số chỗ còn nhận chỉ còn:\s*4\s*chỗ/i);
    await expect(limitToast).toBeVisible({ timeout: 10000 });
    await pause(page, 1600);

    // ── BƯỚC 2/3: Tuổi qua sinh nhật & Quy tắc CCCD theo độ tuổi (2 NL + 1 TE = 3 khách) ──
    await page.goto(`/checkout/${CONFIG.tourId}?date=${mock.departureDate}&adult=2&child=1`);
    await expect(page.getByText(/Đã điền đủ\s*0\/3\s*hành khách/i)).toBeVisible({ timeout: 15000 });
    // Đúng 3 khách → KHÔNG hiện phần nhập Excel (chỉ hiện khi > 3 khách)
    await expect(page.getByRole('button', { name: /Tải mẫu/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Nhập Excel/i })).toHaveCount(0);

    await showStepBanner(
      page,
      'Nâng cấp (2/3) — Tuổi qua sinh nhật & CCCD theo độ tuổi',
      'Trẻ em ẩn CCCD + chặn 11t hôm nay qua sinh nhật 12t ngày đi; Người lớn 12–13t không bắt buộc CCCD.',
      BADGE,
    );

    const dialog4 = await openPassengerModal(page);
    // Trẻ em (#p2) KHÔNG có trường CCCD / Hộ chiếu
    await expect(page.locator('#p0-identity')).toBeVisible();
    await expect(page.locator('#p1-identity')).toBeVisible();
    await expect(page.locator('#p2-identity')).toHaveCount(0);

    // Tính ngày sinh khiến Trẻ em hôm nay 11 tuổi nhưng đến ngày đi (departureDate) tròn 12 tuổi (Người lớn)
    const crossDate = new Date(`${mock.departureDate}T00:00:00`);
    crossDate.setFullYear(crossDate.getFullYear() - 12);
    crossDate.setDate(crossDate.getDate() - 3);
    const birthdayCrossingIso = `${crossDate.getFullYear()}-${String(crossDate.getMonth() + 1).padStart(2, '0')}-${String(crossDate.getDate()).padStart(2, '0')}`;

    await smoothFill(page, page.locator('#p2-birth'), birthdayCrossingIso);
    await expect(page.locator('#p2-birth')).toHaveValue('');
    await expect(
      dialog4.getByText(/hiện 11 tuổi.*qua sinh nhật và tròn 12 tuổi.*thuộc loại vé Người lớn/i),
    ).toBeVisible();
    await expect(dialog4.getByRole('link', { name: /Quay lại trang tour để đổi loại vé/i })).toBeVisible();
    await pause(page, 1400);

    // Người lớn #2 tròn 13 tuổi tại ngày khởi hành → CCCD KHÔNG bắt buộc
    const teen13Date = new Date(`${mock.departureDate}T00:00:00`);
    teen13Date.setFullYear(teen13Date.getFullYear() - 13);
    teen13Date.setMonth(teen13Date.getMonth() - 2);
    const teen13Iso = `${teen13Date.getFullYear()}-${String(teen13Date.getMonth() + 1).padStart(2, '0')}-${String(teen13Date.getDate()).padStart(2, '0')}`;

    await smoothFill(page, page.locator('#p1-name'), 'Nguyễn Minh Anh');
    await smoothFill(page, page.locator('#p1-birth'), teen13Iso);
    await smoothFill(page, page.locator('#p1-email'), 'minhanh13@journeygo.com');
    await smoothClick(page, page.locator('#p1-identity'));
    await page.locator('#p1-identity').blur();
    await expect(dialog4.getByText(/Không bắt buộc với khách 12–13 tuổi/i)).toBeVisible();
    await expect(page.locator('#p1-identity')).toHaveAttribute('aria-invalid', 'false');
    await pause(page, 1200);

    await confirmPassengerModal(page, dialog4);

    // ── BƯỚC 3/3: Nhập nhanh danh sách từ Excel (> 3 khách: 4 Người lớn) ────
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`/checkout/${CONFIG.tourId}?date=${mock.departureDate}&adult=4`);
    await expect(page.getByText(/Đã điền đủ\s*0\/4\s*hành khách/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Tải mẫu/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Nhập Excel/i })).toBeVisible();

    await showStepBanner(
      page,
      'Nâng cấp (3/3) — Nhập nhanh danh sách Excel (> 3 khách)',
      'Thử tải file 5 khách (vượt 4 khách đã chọn) để xem hệ thống chặn, sau đó tải file đúng 4 khách hợp lệ.',
      BADGE,
    );

    const excelInput = page.locator('input[aria-label="Chọn file Excel danh sách hành khách"]');

    // Trường hợp lỗi: file có 5 khách > 4 khách đã chọn → chặn ngay
    const overCsv = [
      'STT,Loại khách,Họ và tên,Ngày sinh,Giới tính,Email,Số CCCD / Hộ chiếu',
      `1,Người lớn,Nguyễn Văn A,15/05/1995,Nam,${CONFIG.touristEmail},001095000011`,
      '2,Người lớn,Trần Thị Lan,20/08/1996,Nữ,lan.tran@journeygo.com,001096000012',
      '3,Người lớn,Lê Hoàng Nam,10/03/1992,Nam,nam.le@journeygo.com,001092000013',
      '4,Người lớn,Phạm Minh Châu,05/11/1998,Nữ,chau.pham@journeygo.com,001098000014',
      '5,Người lớn,Khách Dư Ra,01/01/1990,Nam,du.khach@journeygo.com,001090000015',
    ].join('\n');
    await excelInput.setInputFiles({
      name: 'danh-sach-5-khach-vuot-so-luong.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(overCsv, 'utf-8'),
    });
    const overAlert = page.getByText(/5 hành khách, vượt quá số lượng bạn đã chọn \(4 hành khách\)/i);
    await expect(overAlert).toBeVisible({ timeout: 10000 });
    await centerElement(page, overAlert);
    await pause(page, 1400);

    // Trường hợp hợp lệ: file đúng 4 khách → điền tự động đủ 4/4 hành khách
    const validCsv = [
      'STT,Loại khách,Họ và tên,Ngày sinh,Giới tính,Email,Số CCCD / Hộ chiếu',
      `1,Người lớn,Nguyễn Văn A,15/05/1995,Nam,${CONFIG.touristEmail},001095000011`,
      '2,Người lớn,Trần Thị Lan,20/08/1996,Nữ,lan.tran@journeygo.com,001096000012',
      '3,Người lớn,Lê Hoàng Nam,10/03/1992,Nam,nam.le@journeygo.com,001092000013',
      '4,Người lớn,Phạm Minh Châu,05/11/1998,Nữ,chau.pham@journeygo.com,001098000014',
    ].join('\n');
    await excelInput.setInputFiles({
      name: 'danh-sach-4-khach-hop-le.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(validCsv, 'utf-8'),
    });
    const importSuccess = page.getByText(/Đã nhập thành công 4\/4 hành khách từ file Excel/i);
    await expect(importSuccess).toBeVisible({ timeout: 10000 });
    await centerElement(page, importSuccess, { highlight: false });
    await expect(page.getByText(/Đã điền đủ\s*4\/4\s*hành khách/i)).toBeVisible();
    await expect(page.getByText('Trần Thị Lan')).toBeVisible();
    await expect(page.getByText('Phạm Minh Châu')).toBeVisible();

    await showStepBanner(
      page,
      'HOÀN TẤT KỊCH BẢN 4 / 4!',
      'Đã kiểm chứng đủ: Toast giới hạn suất, Tuổi qua sinh nhật, CCCD theo tuổi & Nhập Excel đoàn > 3 khách.',
      BADGE,
    );
    await pause(page, 2200);
  });
});
