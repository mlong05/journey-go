import { test as base, expect } from '@playwright/test';

/**
 * Khung chuẩn Playwright E2E của JourneyGo (chuẩn hóa từ WF-03).
 *
 * Cung cấp trải nghiệm chạy đồng nhất cho mọi chức năng / workflow:
 * - Tự động mở Chrome toàn màn hình (`--start-maximized`, `viewport: null`).
 * - Hỗ trợ song song 2 chế độ:
 *   1. Quan sát chậm có HUD chú thích bước + highlight phần tử đang thao tác (`SLOW_MO > 0`).
 *   2. Chạy nhanh / CI không chậm (`SLOW_MO=0` hoặc `--fast`).
 * - Hỗ trợ song song 2 nguồn dữ liệu:
 *   1. Stateful Mock Backend (mặc định — chạy độc lập không cần bật Backend).
 *   2. Live Backend thật (`E2E_LIVE=1` hoặc `<WORKFLOW_CODE>_LIVE=1`).
 */

/** Ảnh PNG 1x1 hợp lệ dùng để test tải ảnh lên (biên lai, ảnh minh họa, ảnh bìa...). */
export const SAMPLE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** Tạo ảnh SVG dạng data URL để trả về từ mock `/upload/image` hiển thị rõ nét trên UI. */
export function makeMockSvgDataUrl(title = 'JOURNEYGO', subtitle = 'HÌNH ẢNH MÔ PHỎNG', bgHex = '#0f766e') {
  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">` +
        `<rect width="320" height="200" rx="16" fill="${bgHex}"/>` +
        `<text x="50%" y="45%" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="bold">${title}</text>` +
        `<text x="50%" y="65%" text-anchor="middle" fill="#ccfbf1" font-family="monospace" font-size="13">${subtitle}</text>` +
        `</svg>`,
    )
  );
}

/** Tạo chuỗi ngày `YYYY-MM-DD` cách hôm nay `daysAhead` ngày (có thể truyền số âm cho ngày quá khứ). */
export function futureIsoDate(daysAhead = 0) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Đọc biến môi trường chuẩn cho một workflow (VD: `workflowCode = 'WF04'`).
 * - `SLOW_MO`: tốc độ chậm giữa mỗi thao tác (ms), mặc định `900` (truyền `0` để chạy nhanh).
 * - `E2E_LIVE=1` hoặc `<WORKFLOW_CODE>_LIVE=1`: bật chế độ kết nối Backend thật.
 * - Tài khoản mẫu theo 4 vai trò chuẩn của JourneyGo (ghi đè qua biến môi trường khi cần).
 */
export function getWorkflowEnv(workflowCode = 'WF', overrides = {}) {
  const prefix = String(workflowCode || 'WF')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const rawSlowMo = process.env.SLOW_MO ?? process.env.E2E_SLOW_MO ?? overrides.defaultSlowMo ?? 900;
  const slowMo = Number.isFinite(Number(rawSlowMo)) ? Math.max(0, Number(rawSlowMo)) : 900;

  const liveFlag = process.env[`${prefix}_LIVE`] ?? process.env.E2E_LIVE ?? '';
  const isLive = liveFlag === '1' || String(liveFlag).toLowerCase() === 'true';

  return {
    workflowCode: prefix,
    slowMo,
    isLive,
    accounts: {
      tourist: {
        email: process.env.TOURIST_EMAIL || overrides.touristEmail || 'tourist@journeygo.com',
        password: process.env.TOURIST_PASSWORD || overrides.touristPassword || 'Tourist@123',
        roleLabel: 'Du khách',
      },
      provider: {
        email: process.env.PROVIDER_EMAIL || overrides.providerEmail || 'provider@journeygo.com',
        password: process.env.PROVIDER_PASSWORD || overrides.providerPassword || 'Provider@123',
        roleLabel: 'Đối tác',
      },
      moderator: {
        email: process.env.MODERATOR_EMAIL || overrides.moderatorEmail || 'moderator@journeygo.com',
        password: process.env.MODERATOR_PASSWORD || overrides.moderatorPassword || 'Moderator@123',
        roleLabel: 'Kiểm duyệt viên',
      },
      admin: {
        email: process.env.ADMIN_EMAIL || overrides.adminEmail || 'admin@journeygo.com',
        password: process.env.ADMIN_PASSWORD || overrides.adminPassword || 'Admin@123',
        roleLabel: 'Quản trị viên',
      },
    },
  };
}

/**
 * Tạo bộ công cụ đầy đủ cho một file spec Playwright theo đúng chuẩn WF-03.
 *
 * Ví dụ:
 *   const wf = createWorkflowKit({
 *     workflowCode: 'WF04',
 *     defaultBadge: 'WF-04 • QUẢN LÝ TOUR ĐỐI TÁC',
 *   });
 *   const { test, expect } = wf;
 */
export function createWorkflowKit({
  workflowCode = 'WF',
  defaultBadge = 'JOURNEYGO • KIỂM THỬ E2E',
  defaultSlowMo = 900,
  accountsOverrides = {},
} = {}) {
  const env = getWorkflowEnv(workflowCode, { defaultSlowMo, ...accountsOverrides });
  const { slowMo, isLive, accounts } = env;

  /**
   * Tắt `scroll-behavior: smooth` mặc định của CSS trên `<html>` để không bị giật nhảy
   * khi tương tác với phần tử `position: sticky`, đồng thời thêm viền nổi bật nhẹ
   * cho trường / nút đang được Playwright thao tác.
   */
  async function stabilizeScrollBehavior(page) {
    await page.addInitScript(() => {
      const injectStyle = () => {
        if (document.getElementById('__jg_e2e_scroll_fix__')) return;
        const style = document.createElement('style');
        style.id = '__jg_e2e_scroll_fix__';
        style.textContent = `
          html, body { scroll-behavior: auto !important; }
          .__jg-e2e-active-focus__ {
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

  // Mở trình duyệt toàn màn hình laptop (tránh xung đột deviceScaleFactor: 1 của preset Desktop Chrome)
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
    page: async ({ context }, provide) => {
      const page = await context.newPage();
      await stabilizeScrollBehavior(page);
      await provide(page);
    },
  });

  test.use({
    launchOptions: {
      slowMo,
      args: slowMo > 0 ? ['--start-maximized'] : ['--start-maximized', '--window-size=1440,900'],
    },
  });

  /** Dừng thêm một nhịp khi chạy chế độ quan sát chậm để mắt kịp theo dõi kết quả. */
  async function pause(page, ms = 1200) {
    if (slowMo > 0) {
      await page.waitForTimeout(ms);
    }
  }

  /** Hiển thị thẻ chú thích nổi gọn ở góc dưới-trái (không chặn click, không che nút hành động chính). */
  async function showStepBanner(page, stepTitle, detail = '', badge = defaultBadge) {
    if (slowMo <= 0) return;
    await page
      .evaluate(
        ({ title, desc, label }) => {
          const id = '__jg_e2e_step_banner__';
          let el = document.getElementById(id);
          if (!el) {
            el = document.createElement('div');
            el.id = id;
            Object.assign(el.style, {
              position: 'fixed',
              left: '16px',
              bottom: '16px',
              zIndex: '2147483647',
              maxWidth: '380px',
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

  /** Ẩn thẻ chú thích nổi (nếu cần chụp ảnh màn hình sạch). */
  async function hideStepBanner(page) {
    await page
      .evaluate(() => {
        document.getElementById('__jg_e2e_step_banner__')?.remove();
      })
      .catch(() => {});
  }

  /**
   * Cuộn mượt phần tử vào đúng trung tâm màn hình (hoặc trung tâm container cuộn / modal).
   * Tự nhận diện container `position: sticky` để không kéo giật trang chính.
   */
  async function centerElement(page, locator, { durationMs = slowMo > 0 ? 340 : 0, highlight = slowMo > 0 } = {}) {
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
          document.querySelectorAll('.__jg-e2e-active-focus__').forEach((prev) => {
            prev.classList.remove('__jg-e2e-active-focus__');
          });
          el.classList.add('__jg-e2e-active-focus__');
        }
      },
      { duration: durationMs, shouldHighlight: highlight },
    );
    if (slowMo > 0) {
      await page.waitForTimeout(160);
    }
  }

  /** Cuộn chậm từng đoạn hết trang để người xem quan sát toàn bộ nội dung (chỉ chạy khi `slowMo > 0`). */
  async function slowPageShowcase(page, { title = 'Quan sát tổng quan trang', detail = '', badge = defaultBadge } = {}) {
    if (slowMo <= 0) return;
    if (title) {
      await showStepBanner(page, title, detail, badge);
      await pause(page, 900);
    }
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
        await smoothTo(y, 900);
        await wait(600);
      }
    });
  }

  /** Cuộn mượt đưa ô nhập vào giữa màn hình rồi mới điền giá trị. */
  async function smoothFill(page, locator, value) {
    await centerElement(page, locator);
    await locator.fill(String(value));
  }

  /** Cuộn mượt đưa thẻ `<select>` vào giữa màn hình rồi mới chọn mục. */
  async function smoothSelect(page, locator, value) {
    await centerElement(page, locator);
    await locator.selectOption(value);
  }

  /** Cuộn mượt đưa nút/link vào giữa màn hình rồi mới click. */
  async function smoothClick(page, locator) {
    await centerElement(page, locator);
    await locator.click();
  }

  /** Cuộn mượt đưa checkbox/radio vào giữa màn hình rồi mới tick chọn. */
  async function smoothCheck(page, locator) {
    await centerElement(page, locator);
    await locator.check();
  }

  /** Xóa sạch phiên đăng nhập hiện tại trước khi chuyển sang vai trò khác trong cùng kịch bản. */
  async function clearSession(page) {
    await page.context().clearCookies();
    await page
      .evaluate(() => {
        try {
          window.localStorage.clear();
          window.sessionStorage.clear();
        } catch {
          // Bỏ qua khi đang ở about:blank
        }
      })
      .catch(() => {});
  }

  /**
   * Đăng nhập qua trang `/login` theo chuẩn JourneyGo.
   * Có thể truyền `role: 'tourist' | 'provider' | 'moderator' | 'admin'` hoặc truyền trực tiếp `{ email, password, roleLabel }`.
   */
  async function loginAs(page, { role, email, password, roleLabel, badge = defaultBadge, resetSession = false } = {}) {
    const preset = role ? accounts[role] : null;
    const finalEmail = email || preset?.email;
    const finalPassword = password || preset?.password;
    const finalRoleLabel = roleLabel || preset?.roleLabel || 'Người dùng';

    if (!finalEmail || !finalPassword) {
      throw new Error('loginAs: Cần truyền `role` (tourist/provider/moderator/admin) hoặc `email` và `password`.');
    }

    if (resetSession) {
      await clearSession(page);
    }

    await page.goto('/login');
    await showStepBanner(page, `Đăng nhập ${finalRoleLabel}`, `Tài khoản: ${finalEmail}`, badge);

    const emailInput = page.locator('input[placeholder="email@journeygo.com"], input[type="email"]').first();
    const passwordInput = page.locator('input[type="password"]').first();
    await smoothFill(page, emailInput, finalEmail);
    await smoothFill(page, passwordInput, finalPassword);
    await smoothClick(page, page.locator('form button[type="submit"]').first());
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
    await pause(page, 700);
  }

  return {
    test,
    expect,
    env,
    slowMo,
    isLive,
    accounts,
    stabilizeScrollBehavior,
    pause,
    showStepBanner,
    hideStepBanner,
    centerElement,
    slowPageShowcase,
    smoothFill,
    smoothSelect,
    smoothClick,
    smoothCheck,
    clearSession,
    loginAs,
    futureIsoDate,
    SAMPLE_PNG_BUFFER,
    makeMockSvgDataUrl,
  };
}
