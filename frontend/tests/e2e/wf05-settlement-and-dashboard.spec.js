/**
 * WF-05 — Thực hiện tất toán, chính sách hoa hồng, voucher và Admin Dashboard thống kê.
 *
 * Cách chạy:
 *   npm run test:e2e:wf -- wf05
 *   npm run test:e2e:wf:fast -- wf05
 *   npm run test:e2e:wf -- wf05 --grep "Kịch bản 1"
 *   npm run test:e2e:wf -- wf05 --live
 */
import { createWorkflowKit } from './framework/workflowTestKit.js';
import { createStatefulApiMock } from './framework/mockApiRouter.js';

const wf = createWorkflowKit({
  workflowCode: 'WF05',
  defaultBadge: 'WF-05 • TẤT TOÁN & ADMIN DASHBOARD THỐNG KÊ',
});

const {
  test,
  expect,
  isLive,
  pause,
  showStepBanner,
  slowPageShowcase,
  loginAs,
  smoothFill,
  smoothClick,
  smoothSelect,
} = wf;

function createWf05Mock() {
  return createStatefulApiMock({
    initialState: {
      settlement: null,
      settlementCreated: false,
      settlementRequest: null,
      approvalCalled: false,
      rejectionBody: null,
      policyPayload: null,
      voucherPayload: null,
      voucherPostCount: 0,
      dashboardRanges: [],
    },
    handlers: [
      ({ path, state, ok }) => {
        if (path === '/settlements/overview') {
          return ok({
            netPlatformRevenue: 1500000,
            totalGrossAmount: 10000000,
            totalRefundAmount: 500000,
            totalProviderNetAmount: 8000000,
            approvedSettlementCount: 4,
            pendingSettlementCount: state.settlement ? 1 : 0,
            pendingSettlementAmount: state.settlement?.settlementAmount ?? 0,
          });
        }
        if (path === '/settlements/platform-revenue') {
          return ok({ periods: [] });
        }
      },
      ({ path, method, searchParams, state, ok }) => {
        if (path === '/settlements/batch/candidates' && method === 'GET') {
          const revenuePeriod = searchParams?.get('revenuePeriod');
          return ok({
            revenuePeriod,
            periodLabel: 'Kỳ demo đã kết thúc',
            eligible: state.settlementCreated
              ? []
              : [
                  {
                    id: 51,
                    providerProfileId: 7,
                    providerName: 'Đối tác Demo',
                    bookingId: 9001,
                    bookingCode: 'JG-DEMO-9001',
                    providerNetAmount: 800000,
                    grossAmount: 1000000,
                    commissionAmount: 200000,
                  },
                ],
            held: [
              {
                revenueId: 52,
                providerProfileId: 8,
                providerName: 'Đối tác Bị giữ',
                bookingId: 9002,
                bookingCode: 'JG-DEMO-9002',
                providerNetAmount: 400000,
                deferredReason: 'BOOKING_NOT_COMPLETED',
              },
            ],
            totals: {
              grossAmount: 1000000,
              refundAmount: 0,
              commissionAmount: 200000,
              adjustmentAmount: 0,
              settlementAmount: 800000,
            },
            partnerCount: 1,
            openSettlement:
              state.settlementCreated && state.settlement?.status === 'DRAFT'
                ? {
                    id: 71,
                    settlementCode: 'ST-DEMO-71',
                    status: 'DRAFT',
                    settlementAmount: 800000,
                    grossAmount: 1000000,
                    detailCount: 1,
                  }
                : null,
          });
        }
      },
      ({ path, method, body, state, ok }) => {
        if (path === '/settlements/batch' && method === 'POST') {
          state.settlementRequest = body;
          state.settlementCreated = true;
          state.settlement = {
            id: 71,
            settlementCode: 'ST-DEMO-71',
            scope: 'BATCH',
            partnerCount: 1,
            revenuePeriod: body.revenuePeriod,
            grossAmount: 1000000,
            refundAmount: 0,
            commissionAmount: 200000,
            adjustmentAmount: 0,
            settlementAmount: 800000,
            status: 'DRAFT',
            detailCount: 1,
          };
          return ok(state.settlement, 201);
        }
        if (path === '/settlements' && method === 'GET') {
          return ok({
            content: state.settlement ? [state.settlement] : [],
            number: 0,
            size: 20,
            totalElements: state.settlement ? 1 : 0,
            totalPages: state.settlement ? 1 : 0,
          });
        }
        if (path === '/settlements/batch/71/approve' && method === 'POST') {
          state.approvalCalled = true;
          if (state.settlement) state.settlement.status = 'APPROVED';
          return ok(state.settlement);
        }
        if (path === '/settlements/71/reject' && method === 'POST') {
          state.rejectionBody = body;
          if (state.settlement) state.settlement.status = 'REJECTED';
          return ok(state.settlement);
        }
        if (path === '/settlements/71/details') {
          return ok([]);
        }
      },
      ({ path, method, body, state, ok }) => {
        if (path === '/commission-policies/current') {
          return ok({
            id: 3,
            name: 'Chính sách hiện hành',
            commissionRate: 0.2,
            currentlyEffective: true,
            effectiveFrom: '2026-01-01T00:00:00Z',
          });
        }
        if (path === '/commission-policies' && method === 'GET') {
          return ok([]);
        }
        if (path === '/commission-policies' && method === 'POST') {
          state.policyPayload = body;
          return ok({ id: 4, ...body }, 201);
        }
      },
      ({ path, method, body, state, ok }) => {
        if (path === '/vouchers/admin' && method === 'GET') {
          return ok({ content: [], number: 0, size: 20, totalElements: 0, totalPages: 0 });
        }
        if (path === '/vouchers/admin' && method === 'POST') {
          state.voucherPostCount += 1;
          state.voucherPayload = body;
          return ok({ id: 10, ...body }, 201);
        }
        if (path === '/provider-profiles/active') {
          return ok([]);
        }
      },
      ({ path, searchParams, state, ok }) => {
        if (path === '/dashboard/admin/operations') {
          state.dashboardRanges.push(searchParams?.get('range'));
          return ok({
            kpis: {
              platformRevenue: 1500000,
              gmv: 10000000,
              refundAmount: 500000,
              refundRate: 5,
              successfulBookings: 8,
              activeProviders: 2,
            },
            previousKpis: {},
            bookingBreakdown: { total: 10, successRatio: 80 },
            period: {
              label: 'Tháng này',
              currentLabel: '01/12 – 15/12',
              baselineLabel: '01/11 – 15/11',
            },
            revenueTrend: [],
            previousRevenueTrend: [],
            gmvTrend: [],
            previousGmvTrend: [],
            bookingTrend: [],
            funnel: {},
            pendingActions: [],
            regions: [],
            topTours: [],
            experience: {},
            topDestinations: [],
            systemHealth: { degraded: false },
          });
        }
        if (path === '/dashboard/admin/revenue') {
          return ok({ months: [], monthly: [], periods: [] });
        }
        if (path === '/dashboard/admin/operations/badges') {
          return ok({});
        }
        if (path === '/regions') {
          return ok([]);
        }
      },
    ],
  });
}

test.describe('WF-05 | Thực hiện tất toán và Admin Dashboard thống kê', () => {
  test.setTimeout(10 * 60 * 1000);

  test('Chạy trọn luồng 5 kịch bản trên 1 cửa sổ duy nhất', async ({ page }) => {
    const mock = isLive ? null : createWf05Mock();
    if (mock) await mock.install(page);

    await loginAs(page, { role: 'admin', badge: 'WF-05 • ĐĂNG NHẬP ADMIN' });

    await test.step('Kịch bản 1 (Happy Case) — Đánh giá ứng viên, tạo đợt tất toán và duyệt sau đối soát', async () => {
      const BADGE = 'KỊCH BẢN 1 / 5 • TẠO & DUYỆT ĐỢT TẤT TOÁN';

      await page.goto('/admin/settlements');
      await slowPageShowcase(page, {
        title: 'Bước 1/3 — Mở trang Quản lý tất toán',
        detail: 'Quan sát tổng quan doanh thu sàn và các đợt tất toán hiện có.',
        badge: BADGE,
      });

      await showStepBanner(
        page,
        'Bước 2/3 — Kiểm tra ứng viên & tạo đợt tất toán',
        'Mở form tạo đợt tất toán, kiểm tra đối tác đủ điều kiện và bị giữ lại.',
        BADGE,
      );
      await smoothClick(page, page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).first());
      await expect(page.getByText('Đủ điều kiện (1)')).toBeVisible();
      await expect(page.getByText('Bị giữ lại (1)')).toBeVisible();
      await expect(page.getByText('Đối tác Bị giữ')).toBeVisible();

      await smoothClick(page, page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).last());
      if (mock) {
        await expect.poll(() => mock.state.settlementRequest).not.toBeNull();
        expect(mock.state.settlementRequest.revenuePeriod).toMatch(/^\d{4}-\d{2}-[123]$/);
      }
      await expect(page.getByText(/đang chờ duyệt/).first()).toBeVisible();

      await showStepBanner(
        page,
        'Bước 3/3 — Duyệt đợt tất toán sau khi đối soát',
        'Chuyển sang tab Tổng quan & Duyệt đợt, chọn Duyệt và xác nhận.',
        BADGE,
      );
      await smoothClick(page, page.getByRole('button', { name: 'Tổng quan & Duyệt đợt' }));
      await expect(page.getByText('ST-DEMO-71')).toBeVisible();
      await smoothClick(page, page.getByRole('button', { name: 'Duyệt', exact: true }));
      await expect(page.getByRole('heading', { name: 'Xác nhận duyệt đợt tất toán' })).toBeVisible();
      await smoothClick(page, page.getByRole('button', { name: 'Xác nhận duyệt' }));
      if (mock) {
        await expect.poll(() => mock.state.approvalCalled).toBe(true);
      }
      await expect(page.getByText('Đã duyệt').first()).toBeVisible();
      await pause(page, 600);
    });

    await test.step('Kịch bản 2 (Unhappy Case) — Từ chối đợt tất toán bắt buộc phải có lý do', async () => {
      const BADGE = 'KỊCH BẢN 2 / 5 • TỪ CHỐI ĐỢT TẤT TOÁN';
      if (mock) {
        mock.state.settlement = null;
        mock.state.settlementCreated = false;
        mock.state.settlementRequest = null;
      }

      await page.goto('/admin/settlements');
      await slowPageShowcase(page, {
        title: 'Bước 1/3 — Tạo đợt tất toán nháp',
        detail: 'Tạo nhanh đợt tất toán để kiểm tra luồng từ chối.',
        badge: BADGE,
      });

      await smoothClick(page, page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).first());
      await expect(page.getByText('Đủ điều kiện (1)')).toBeVisible();
      await smoothClick(page, page.getByRole('button', { name: 'Tạo đợt tất toán', exact: true }).last());
      if (mock) {
        await expect.poll(() => mock.state.settlementRequest).not.toBeNull();
      }

      await showStepBanner(
        page,
        'Bước 2/3 — Mở hộp thoại Từ chối đợt tất toán',
        'Kiểm tra nút Xác nhận từ chối bị vô hiệu hóa khi chưa nhập lý do.',
        BADGE,
      );
      await smoothClick(page, page.getByRole('button', { name: 'Tổng quan & Duyệt đợt' }));
      await expect(page.getByText('ST-DEMO-71')).toBeVisible();
      await smoothClick(page, page.getByRole('button', { name: 'Từ chối', exact: true }));
      await expect(page.getByRole('heading', { name: 'Từ chối đợt tất toán' })).toBeVisible();

      const confirmReject = page.getByRole('button', { name: 'Xác nhận từ chối' });
      await expect(confirmReject).toBeDisabled();

      await showStepBanner(
        page,
        'Bước 3/3 — Nhập lý do & xác nhận từ chối',
        'Điền lý do đối soát để kích hoạt nút Xác nhận từ chối.',
        BADGE,
      );
      await smoothFill(page, page.locator('#reject-reason'), 'Cần đối soát lại khoản hoàn tiền.');
      await expect(confirmReject).toBeEnabled();
      await smoothClick(page, confirmReject);
      if (mock) {
        await expect.poll(() => mock.state.rejectionBody).not.toBeNull();
        expect(mock.state.rejectionBody).toEqual({ reason: 'Cần đối soát lại khoản hoàn tiền.' });
      }
      await pause(page, 600);
    });

    await test.step('Kịch bản 3 (Validation) — Chặn chính sách hoa hồng ngoài biên, rồi tạo chính sách hợp lệ', async () => {
      const BADGE = 'KỊCH BẢN 3 / 5 • CHÍNH SÁCH HOA HỒNG';

      await page.goto('/admin/commission-policies');
      await slowPageShowcase(page, {
        title: 'Bước 1/3 — Mở trang Chính sách hoa hồng',
        detail: 'Kiểm tra chính sách hiện hành và mở form tạo mới.',
        badge: BADGE,
      });

      await smoothClick(page, page.getByRole('button', { name: 'Tạo chính sách' }));

      await showStepBanner(
        page,
        'Bước 2/3 — Nhập tỷ lệ 100% để kiểm tra chặn ngoài biên',
        'Hệ thống phải báo lỗi khi tỷ lệ hoa hồng không nằm trong khoảng (0%, 100%).',
        BADGE,
      );
      await smoothFill(page, page.locator('#policy-name'), 'WF5 chính sách demo');
      await smoothFill(page, page.locator('#policy-rate'), '100');
      await smoothFill(page, page.locator('#policy-from'), '2099-01-01');
      await smoothFill(page, page.locator('#policy-reason'), 'Kiểm tra luồng WF5');
      await smoothClick(page, page.getByRole('button', { name: 'Tạo chính sách' }).last());
      if (mock) expect(mock.state.policyPayload).toBeNull();

      await showStepBanner(
        page,
        'Bước 3/3 — Sửa tỷ lệ hợp lệ (35.5%) & tạo chính sách',
        'Cập nhật tỷ lệ hợp lệ và ngày kết thúc tương lai rồi lưu.',
        BADGE,
      );
      await smoothFill(page, page.locator('#policy-rate'), '35.5');
      await smoothFill(page, page.locator('#policy-to'), '2099-12-31');
      await smoothClick(page, page.getByRole('button', { name: 'Tạo chính sách' }).last());
      if (mock) {
        await expect.poll(() => mock.state.policyPayload).not.toBeNull();
        expect(mock.state.policyPayload).toMatchObject({ name: 'WF5 chính sách demo', commissionRate: 0.355 });
        expect(mock.state.policyPayload.effectiveTo).toContain('2099-12-31');
      }
      await pause(page, 600);
    });

    await test.step('Kịch bản 4 (Validation) — Voucher phần trăm bắt buộc có mức giảm tối đa', async () => {
      const BADGE = 'KỊCH BẢN 4 / 5 • QUẢN LÝ VOUCHER';

      await page.goto('/admin/vouchers');
      await slowPageShowcase(page, {
        title: 'Bước 1/3 — Mở trang Quản lý Voucher',
        detail: 'Mở form tạo voucher mới cho sàn.',
        badge: BADGE,
      });

      await smoothClick(page, page.getByRole('button', { name: 'Tạo voucher' }));

      await showStepBanner(
        page,
        'Bước 2/3 — Tạo voucher % thiếu mức giảm tối đa',
        'Kiểm tra hệ thống chặn và hiển thị thông báo bắt buộc nhập mức giảm tối đa.',
        BADGE,
      );
      await smoothFill(page, page.getByPlaceholder('SUMMER2026'), 'WF5DEMO');
      await smoothFill(page, page.getByLabel(/Tiêu đề/), 'Voucher demo WF5');
      await smoothSelect(page, page.getByLabel(/Hình thức giảm/), 'PERCENTAGE');
      await smoothFill(page, page.getByLabel(/Giá trị giảm/), '15');
      await smoothFill(page, page.getByLabel(/Tổng số lượng/), '20');
      await smoothClick(page, page.getByRole('button', { name: 'Tạo voucher', exact: true }).last());
      await expect(page.getByText('Voucher giảm theo % bắt buộc phải nhập mức giảm tối đa.')).toBeVisible();
      if (mock) expect(mock.state.voucherPostCount).toBe(0);

      await showStepBanner(
        page,
        'Bước 3/3 — Bổ sung mức giảm tối đa & tạo thành công',
        'Nhập mức giảm tối đa 100.000đ và gửi lại.',
        BADGE,
      );
      await smoothFill(page, page.getByLabel(/Mức giảm tối đa/), '100000');
      await smoothClick(page, page.getByRole('button', { name: 'Tạo voucher', exact: true }).last());
      if (mock) {
        await expect.poll(() => mock.state.voucherPayload).not.toBeNull();
        expect(mock.state.voucherPayload).toMatchObject({
          code: 'WF5DEMO',
          voucherScope: 'PLATFORM',
          discountType: 'PERCENTAGE',
          discountValue: 15,
          maxDiscountAmount: 100000,
          totalQuantity: 20,
        });
      }
      await pause(page, 600);
    });

    await test.step('Kịch bản 5 (Dashboard) — Admin Dashboard thống kê đổi khung thời gian & nạp biểu đồ', async () => {
      const BADGE = 'KỊCH BẢN 5 / 5 • ADMIN DASHBOARD THỐNG KÊ';

      await page.goto('/admin');
      await slowPageShowcase(page, {
        title: 'Bước 1/3 — Mở Admin Dashboard thống kê vận hành',
        detail: 'Quan sát các KPI tổng quan và biểu đồ mặc định.',
        badge: BADGE,
      });
      await expect(page.getByRole('heading', { name: 'Tổng quan vận hành' })).toBeVisible();

      await showStepBanner(
        page,
        'Bước 2/3 — Đổi khung thời gian sang Tháng',
        'Chọn tab Tháng để nạp lại dữ liệu biểu đồ diễn biến và phân rã trong kỳ.',
        BADGE,
      );
      await smoothClick(page, page.getByRole('tab', { name: 'Tháng' }));
      if (mock) {
        await expect.poll(() => mock.state.dashboardRanges).toContain('monthly');
      }
      await expect(page.getByText(/Diễn biến/).first()).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Phân rã trong kỳ' })).toBeVisible();

      await showStepBanner(
        page,
        'Bước 3/3 — Kéo xuống từ từ để xem các biểu đồ & thống kê khu vực',
        'Cuộn mượt qua từng phần biểu đồ doanh thu, phân rã và khu vực.',
        BADGE,
      );
      const regionFilter = page.getByRole('combobox').first();
      if (await regionFilter.isVisible().catch(() => false)) {
        await smoothClick(page, regionFilter);
        await pause(page, 600);
      }
      for (let i = 0; i < 4; i += 1) {
        await page.evaluate(() => window.scrollBy({ top: 450, behavior: 'smooth' }));
        await pause(page, 900);
      }
      await pause(page, 800);
    });
  });
});
