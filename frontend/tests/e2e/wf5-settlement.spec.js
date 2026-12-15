import { test, expect } from '@playwright/test';

async function mockAdminApis(page) {
  const state = {
    settlement: null,
    settlementCreated: false,
    settlementRequest: null,
    approvalCalled: false,
    rejectionBody: null,
    policyPayload: null,
    voucherPayload: null,
    voucherPostCount: 0,
    dashboardRanges: [],
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/api\/v\d+/, '');
    const method = request.method();
    const json = (data, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data }),
    });

    if (path === '/settlements/overview') {
      return json({ netPlatformRevenue: 1500000, totalGrossAmount: 10000000,
        totalRefundAmount: 500000, totalProviderNetAmount: 8000000,
        approvedSettlementCount: 4, pendingSettlementCount: state.settlement ? 1 : 0,
        pendingSettlementAmount: state.settlement?.settlementAmount ?? 0 });
    }
    if (path === '/settlements/platform-revenue') return json({ periods: [] });
    if (path === '/settlements/batch/candidates' && method === 'GET') {
      const revenuePeriod = url.searchParams.get('revenuePeriod');
      return json({
        revenuePeriod,
        periodLabel: 'Kỳ demo đã kết thúc',
        eligible: state.settlementCreated ? [] : [{
          id: 51, providerProfileId: 7, providerName: 'Đối tác Demo',
          bookingId: 9001, bookingCode: 'JG-DEMO-9001', providerNetAmount: 800000,
          grossAmount: 1000000, commissionAmount: 200000,
        }],
        held: [{ revenueId: 52, providerProfileId: 8, providerName: 'Đối tác Bị giữ',
          bookingId: 9002, bookingCode: 'JG-DEMO-9002', providerNetAmount: 400000,
          deferredReason: 'BOOKING_NOT_COMPLETED' }],
        totals: { grossAmount: 1000000, refundAmount: 0, commissionAmount: 200000,
          adjustmentAmount: 0, settlementAmount: 800000 },
        partnerCount: 1,
        openSettlement: state.settlementCreated && state.settlement?.status === 'DRAFT'
          ? { id: 71, settlementCode: 'ST-DEMO-71', status: 'DRAFT',
            settlementAmount: 800000, grossAmount: 1000000, detailCount: 1 }
          : null,
      });
    }
    if (path === '/settlements/batch' && method === 'POST') {
      state.settlementRequest = request.postDataJSON();
      state.settlementCreated = true;
      state.settlement = {
        id: 71, settlementCode: 'ST-DEMO-71', scope: 'BATCH', partnerCount: 1,
        revenuePeriod: state.settlementRequest.revenuePeriod, grossAmount: 1000000,
        refundAmount: 0, commissionAmount: 200000, adjustmentAmount: 0,
        settlementAmount: 800000, status: 'DRAFT', detailCount: 1,
      };
      return json(state.settlement, 201);
    }
    if (path === '/settlements' && method === 'GET') {
      return json({ content: state.settlement ? [state.settlement] : [], number: 0,
        size: 20, totalElements: state.settlement ? 1 : 0, totalPages: state.settlement ? 1 : 0 });
    }
    if (path === '/settlements/batch/71/approve' && method === 'POST') {
      state.approvalCalled = true;
      if (state.settlement) state.settlement.status = 'APPROVED';
      return json(state.settlement);
    }
    if (path === '/settlements/71/reject' && method === 'POST') {
      state.rejectionBody = request.postDataJSON();
      if (state.settlement) state.settlement.status = 'REJECTED';
      return json(state.settlement);
    }
    if (path === '/settlements/71/details') return json([]);

    if (path === '/commission-policies/current') {
      return json({ id: 3, name: 'Chính sách hiện hành', commissionRate: 0.2,
        currentlyEffective: true, effectiveFrom: '2026-01-01T00:00:00Z' });
    }
    if (path === '/commission-policies' && method === 'GET') return json([]);
    if (path === '/commission-policies' && method === 'POST') {
      state.policyPayload = request.postDataJSON();
      return json({ id: 4, ...state.policyPayload }, 201);
    }

    if (path === '/vouchers/admin' && method === 'GET') {
      return json({ content: [], number: 0, size: 20, totalElements: 0, totalPages: 0 });
    }
    if (path === '/vouchers/admin' && method === 'POST') {
      state.voucherPostCount += 1;
      state.voucherPayload = request.postDataJSON();
      return json({ id: 10, ...state.voucherPayload }, 201);
    }
    if (path === '/provider-profiles/active') return json([]);

    if (path === '/dashboard/admin/operations') {
      state.dashboardRanges.push(url.searchParams.get('range'));
      return json({
        kpis: { platformRevenue: 1500000, gmv: 10000000, refundAmount: 500000,
          refundRate: 5, successfulBookings: 8, activeProviders: 2 },
        previousKpis: {}, bookingBreakdown: { total: 10, successRatio: 80 },
        period: { label: 'Tháng này', currentLabel: '01/12 – 15/12', baselineLabel: '01/11 – 15/11' },
        revenueTrend: [], previousRevenueTrend: [], gmvTrend: [], previousGmvTrend: [],
        bookingTrend: [], funnel: {}, pendingActions: [], regions: [], topTours: [],
        experience: {}, topDestinations: [], systemHealth: { degraded: false },
      });
    }
    if (path === '/dashboard/admin/revenue') return json({ months: [], monthly: [], periods: [] });
    if (path === '/dashboard/admin/operations/badges') return json({});
    if (path === '/regions') return json([]);

    return json([]);
  });

  await page.addInitScript(() => {
    localStorage.setItem('journey_go_auth', JSON.stringify({
      token: 'wf5-playwright-token', accessToken: 'wf5-playwright-token', role: 'ADMIN',
      user: { id: 1, fullName: 'WF5 Admin', email: 'admin@journeygo.local', role: 'ADMIN' },
    }));
  });

  return state;
}

test.describe('WF5 — Tất toán, hoa hồng, voucher và Dashboard', () => {
  test('đánh giá ứng viên, tạo đợt tổng và duyệt sau khi đối soát', async ({ page }) => {
    const state = await mockAdminApis(page);
    await page.goto('/admin/settlements');

    await page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).first().click();
    await expect(page.getByText('Đủ điều kiện (1)')).toBeVisible();
    await expect(page.getByText('Bị giữ lại (1)')).toBeVisible();
    await expect(page.getByText('Đối tác Bị giữ')).toBeVisible();
    await page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).last().click();
    await expect.poll(() => state.settlementRequest).not.toBeNull();
    expect(state.settlementRequest.revenuePeriod).toMatch(/^\d{4}-\d{2}-[123]$/);
    await expect(page.getByText(/đang chờ duyệt/)).toBeVisible();

    await page.getByRole('button', { name: 'Tổng quan & Duyệt đợt' }).click();
    await expect(page.getByText('ST-DEMO-71')).toBeVisible();
    await page.getByRole('button', { name: 'Duyệt', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Xác nhận duyệt đợt tất toán' })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận duyệt' }).click();
    await expect.poll(() => state.approvalCalled).toBe(true);
    await expect(page.getByText('Đã duyệt')).toBeVisible();
  });

  test('từ chối đợt tất toán bắt buộc có lý do', async ({ page }) => {
    const state = await mockAdminApis(page);
    await page.goto('/admin/settlements');
    await page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).first().click();
    await expect(page.getByText('Đủ điều kiện (1)')).toBeVisible();
    await page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).last().click();
    await expect.poll(() => state.settlementRequest).not.toBeNull();

    await page.getByRole('button', { name: 'Tổng quan & Duyệt đợt' }).click();
    await expect(page.getByText('ST-DEMO-71')).toBeVisible();
    await page.getByRole('button', { name: 'Từ chối', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Từ chối đợt tất toán' })).toBeVisible();
    const confirmReject = page.getByRole('button', { name: 'Xác nhận từ chối' });
    await expect(confirmReject).toBeDisabled();
    await page.locator('#reject-reason').fill('Cần đối soát lại khoản hoàn tiền.');
    await expect(confirmReject).toBeEnabled();
    await confirmReject.click();
    await expect.poll(() => state.rejectionBody).not.toBeNull();
    expect(state.rejectionBody).toEqual({ reason: 'Cần đối soát lại khoản hoàn tiền.' });
  });

  test('chặn chính sách hoa hồng ngoài biên, rồi tạo chính sách tương lai hợp lệ', async ({ page }) => {
    const state = await mockAdminApis(page);
    await page.goto('/admin/commission-policies');
    await page.getByRole('button', { name: 'Tạo chính sách' }).click();

    await page.locator('#policy-name').fill('WF5 chính sách demo');
    await page.locator('#policy-rate').fill('100');
    await page.locator('#policy-from').fill('2099-01-01');
    await page.locator('#policy-reason').fill('Kiểm tra luồng WF5');
    await page.getByRole('button', { name: 'Tạo chính sách' }).last().click();
    await expect(page.getByText('Tỷ lệ hoa hồng phải lớn hơn 0% và nhỏ hơn 100%.')).toBeVisible();
    expect(state.policyPayload).toBeNull();

    await page.locator('#policy-rate').fill('35.5');
    await page.locator('#policy-to').fill('2099-12-31');
    await page.getByRole('button', { name: 'Tạo chính sách' }).last().click();
    await expect.poll(() => state.policyPayload).not.toBeNull();
    expect(state.policyPayload).toMatchObject({ name: 'WF5 chính sách demo', commissionRate: 0.355 });
    expect(state.policyPayload.effectiveTo).toContain('2099-12-31');
  });

  test('voucher phần trăm bắt buộc có mức giảm tối đa trước khi tạo', async ({ page }) => {
    const state = await mockAdminApis(page);
    await page.goto('/admin/vouchers');
    await page.getByRole('button', { name: 'Tạo voucher' }).click();

    await page.getByPlaceholder('SUMMER2026').fill('WF5DEMO');
    await page.getByLabel(/Tiêu đề/).fill('Voucher demo WF5');
    await page.getByLabel(/Hình thức giảm/).selectOption('PERCENTAGE');
    await page.getByLabel(/Giá trị giảm/).fill('15');
    await page.getByLabel(/Tổng số lượng/).fill('20');
    await page.getByRole('button', { name: 'Tạo voucher', exact: true }).last().click();
    await expect(page.getByText('Voucher giảm theo % bắt buộc phải nhập mức giảm tối đa.')).toBeVisible();
    expect(state.voucherPostCount).toBe(0);

    await page.getByLabel(/Mức giảm tối đa/).fill('100000');
    await page.getByRole('button', { name: 'Tạo voucher', exact: true }).last().click();
    await expect.poll(() => state.voucherPayload).not.toBeNull();
    expect(state.voucherPayload).toMatchObject({ code: 'WF5DEMO', voucherScope: 'PLATFORM',
      discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: 100000,
      totalQuantity: 20 });
  });

  test('Dashboard đổi khung thời gian và nạp biểu đồ vận hành', async ({ page }) => {
    const state = await mockAdminApis(page);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Tổng quan vận hành' })).toBeVisible();
    await page.getByRole('tab', { name: 'Tháng' }).click();
    await expect.poll(() => state.dashboardRanges).toContain('monthly');
    await expect(page.getByText(/Diễn biến/)).toBeVisible();
    await expect(page.getByText('Phân rã trong kỳ')).toBeVisible();
  });
});
