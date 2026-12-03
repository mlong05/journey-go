import { test, expect } from '@playwright/test';

const USER_COUNT = Number(process.env.CONCURRENT_USERS || 10);

async function runUserSession(browser, userIndex) {
  const startedAt = Date.now();
  const pageErrors = [];
  const serverErrors = [];
  const steps = [];

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    // 1. Trang chủ — danh sách tour
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await expect(page.locator('body')).toBeVisible();
    steps.push('home');

    // 2. Mở 1 tour bất kỳ từ trang chủ (xoay vòng theo userIndex để trải tải đều)
    const tourLinks = page.locator('a[href^="/tours/"]');
    const tourCount = await tourLinks.count();
    if (tourCount > 0) {
      const targetHref = await tourLinks.nth((userIndex - 1) % tourCount).getAttribute('href');
      if (targetHref) {
        await page.goto(targetHref, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(800);
        steps.push(`tour(${targetHref})`);
      }
    }

    // 3. Mở trang Cộng đồng và vào 1 bài viết (nếu có)
    await page.goto('/community', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(800);
    steps.push('community');

    const postLinks = page.locator('a[href^="/community/"]');
    const postCount = await postLinks.count();
    if (postCount > 0) {
      const postHref = await postLinks.nth((userIndex - 1) % postCount).getAttribute('href');
      if (postHref) {
        await page.goto(postHref, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(600);
        steps.push(`post(${postHref})`);
      }
    }

    // 4. Xem trang chương trình đối tác / đăng nhập
    const extraPath = userIndex % 2 === 0 ? '/partner-program' : '/login';
    await page.goto(extraPath, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(500);
    steps.push(extraPath);

    return {
      user: `User-${String(userIndex).padStart(2, '0')}`,
      ok: pageErrors.length === 0 && serverErrors.length === 0,
      durationMs: Date.now() - startedAt,
      steps: steps.join(' -> '),
      pageErrors,
      serverErrors,
    };
  } finally {
    await context.close();
  }
}

test.describe('Concurrent 10 Users on Google Chrome', () => {
  test('10 users browse JourneyGo simultaneously without 5xx or JS errors', async ({ browser }) => {
    test.setTimeout(180000);

    const indices = Array.from({ length: USER_COUNT }, (_, i) => i + 1);
    const results = await Promise.all(indices.map((idx) => runUserSession(browser, idx)));

    const totalMs = results.reduce((sum, r) => sum + r.durationMs, 0);
    const avgMs = Math.round(totalMs / results.length);
    const maxMs = Math.max(...results.map((r) => r.durationMs));
    const passed = results.filter((r) => r.ok).length;

    console.log('\n=== KET QUA CHAY DONG THOI 10 USER ===');
    for (const r of results) {
      console.log(
        `${r.user} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.durationMs}ms | 5xx=${r.serverErrors.length} | jsErr=${r.pageErrors.length} | ${r.steps}`
      );
    }
    console.log(`TONG KET: ${passed}/${results.length} PASS | avg=${avgMs}ms | max=${maxMs}ms\n`);

    for (const r of results) {
      expect(r.pageErrors, `${r.user} JS errors`).toEqual([]);
      expect(r.serverErrors, `${r.user} HTTP 5xx`).toEqual([]);
    }
  });
});
