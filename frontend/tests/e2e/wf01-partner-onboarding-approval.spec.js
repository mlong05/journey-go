import { createWorkflowKit } from './framework/workflowTestKit.js';
import { createStatefulApiMock } from './framework/mockApiRouter.js';

/**
 * Playwright E2E quan sát luồng WF-01: Đối tác gửi kiểm duyệt → Luật sư thẩm định → Admin phê duyệt / từ chối.
 *
 * Gồm 3 kịch bản tách biệt (chạy tuần tự trên 1 cửa sổ Chrome toàn màn hình):
 *  • Kịch bản 1 (Happy Case)   — Đối tác đăng ký 4 bước (OTP + giấy tờ + ngân hàng) & gửi đơn → Luật sư xác nhận hợp lệ → Admin phê duyệt & kiểm tra tab Đối tác đang hoạt động
 *  • Kịch bản 2 (Unhappy Case) — Validate biểu mẫu đăng ký (OTP sai, SĐT/MST sai định dạng & thiếu giấy tờ bắt buộc)
 *  • Kịch bản 3 (Unhappy Case) — Cổng chặn Admin duyệt trước khi Luật sư xác minh & Admin từ chối hồ sơ sau khi Luật sư báo không hợp lệ
 *
 * ── Cách chạy (từ thư mục frontend/) ──
 * 1. Chế độ quan sát chậm full màn hình (mặc định — Mock API, không cần Backend):
 *      npm run test:e2e:wf -- wf01
 *
 * 2. Chế độ chạy nhanh (headless, SLOW_MO=0):
 *      npm run test:e2e:wf:fast -- wf01
 *
 * 3. Chỉ chạy 1 kịch bản cụ thể + chỉnh tốc độ chậm (ms):
 *      npm run test:e2e:wf -- wf01 --grep "Kịch bản 1" --slow 1200
 *
 * 4. Chế độ kết nối Backend thật:
 *      npm run test:e2e:wf -- wf01 --live
 *    (Có thể truyền thêm: ADMIN_EMAIL, ADMIN_PASSWORD, LAWYER_EMAIL, LAWYER_PASSWORD, PARTNER_EMAIL)
 */

const wf = createWorkflowKit({
  workflowCode: 'WF01',
  defaultBadge: 'WF-01 • ĐỐI TÁC ĐĂNG KÝ & ADMIN DUYỆT',
});

const {
  test,
  expect,
  isLive,
  pause,
  showStepBanner,
  slowPageShowcase,
  smoothFill,
  smoothSelect,
  smoothClick,
  smoothCheck,
  clearSession,
  loginAs,
  SAMPLE_PNG_BUFFER,
  makeMockSvgDataUrl,
} = wf;

const LAWYER_EMAIL = process.env.LAWYER_EMAIL || 'lawyer@journeygo.com';
const LAWYER_PASSWORD = process.env.LAWYER_PASSWORD || 'Lawyer@123';
const OTP_CODE = process.env.WF01_OTP || '123456';

const LAWYER_USER = {
  id: 30,
  fullName: 'Luật sư Pháp chế JourneyGo',
  email: LAWYER_EMAIL,
  phone: '0900000030',
  role: 'LAWYER',
  active: true,
  preferredLanguage: 'vi',
};

const PROVINCES = [
  { code: '01', name: 'Hà Nội', type: 'Thành phố' },
  { code: '79', name: 'Hồ Chí Minh', type: 'Thành phố' },
];

const WARDS_BY_PROVINCE = {
  '01': [
    { code: '00001', name: 'Ba Đình', type: 'Phường' },
    { code: '00002', name: 'Hoàn Kiếm', type: 'Phường' },
  ],
  '79': [
    { code: '26734', name: 'Bến Nghé', type: 'Phường' },
  ],
};

function makePendingApplication(overrides = {}) {
  const now = new Date().toISOString();
  const docUrl = (title) => makeMockSvgDataUrl(title, 'HỒ SƠ ĐỐI TÁC', '#0f766e');
  return {
    id: 501,
    email: 'bosung.wf01@example.com',
    emailVerified: true,
    phone: '0987654321',
    representativeName: 'Trần Hoàng Nam',
    representativePosition: 'DIRECTOR',
    representativePositionOther: null,
    businessName: 'Công ty Du lịch Bổ Sung Hồ Sơ',
    partnerType: 'TRAVEL_AGENCY',
    travelScope: 'DOMESTIC',
    taxCode: '0309988776',
    businessRegistrationInfo: 'GPKD số 0309988776 cấp ngày 10/02/2025 bởi Sở KH&ĐT TP.HCM',
    operationLicenseUrl: docUrl('GIẤY PHÉP HOẠT ĐỘNG'),
    businessRegistrationUrl: docUrl('GIẤY ĐĂNG KÝ KD'),
    travelLicenseUrl: docUrl('GIẤY PHÉP LỮ HÀNH'),
    signatureDocumentUrl: docUrl('GIẤY KÝ QUỸ'),
    province: 'Thành phố Hồ Chí Minh',
    ward: 'Phường Bến Nghé',
    addressDetail: 'Số 12 Nguyễn Huệ',
    businessScope: 'Tour văn hóa ẩm thực và di sản miền Nam',
    bankName: 'Ngân hàng TMCP Kỹ thương Việt Nam (Techcombank)',
    bankAccountNumber: '19031234567890',
    bankAccountHolder: 'CONG TY DU LICH BO SUNG HO SO',
    confirmedAuthority: true,
    agreedPartnerTerms: true,
    agreedPrivacyPolicy: true,
    status: 'PENDING',
    legalReviewStatus: 'PENDING',
    legalReviewNote: null,
    legalReviewerName: null,
    legalReviewedAt: null,
    rejectionReason: null,
    reviewNote: null,
    submittedAt: now,
    reviewedAt: null,
    history: [
      {
        id: 1,
        action: 'SUBMITTED',
        actorName: 'Trần Hoàng Nam',
        statusBefore: 'DRAFT',
        statusAfter: 'PENDING',
        reason: null,
        createdAt: now,
      },
    ],
    ...overrides,
  };
}

/**
 * Stateful Mock API cho WF-01:
 * - Bổ sung xác thực vai trò `LAWYER` (mockApiRouter mặc định chỉ có 4 vai trò).
 * - Mock toàn bộ API đăng ký đối tác (OTP, draft, upload giấy tờ, submit), Luật sư thẩm định, Admin duyệt/từ chối.
 * - Mock thêm API địa chỉ hành chính `tinhthanhpho.com` để test chạy ổn định offline.
 */
function createWf01Mock({ applications = [], activeProviders = [] } = {}) {
  const mock = createStatefulApiMock({
    initialState: {
      applications,
      activeProviders,
      draft: null,
      nextAppId: 600,
      nextHistoryId: 100,
      nextProviderId: 200,
      docSeq: 0,
    },
    handlers: [
      // ── Auth bổ sung cho LAWYER ──
      ({ path, method, body, req, ok }) => {
        if (path === '/auth/login' && method === 'POST') {
          const email = String(body?.email || '').trim().toLowerCase();
          if (email === LAWYER_EMAIL.toLowerCase() || email.includes('lawyer')) {
            const token = 'lawyer-jwt-token-e2e';
            return ok({
              token,
              accessToken: token,
              refreshToken: `${token}-refresh`,
              user: LAWYER_USER,
            });
          }
        }
        if (path === '/auth/me' && method === 'GET') {
          const auth = String(req.headers().authorization || req.headers().Authorization || '');
          if (auth.includes('lawyer-jwt-token')) {
            return ok(LAWYER_USER);
          }
        }
      },

      // ── Session & Admin badges / Active providers ──
      ({ path, method, state, ok, paged }) => {
        if (path === '/session/ping' && method === 'GET') {
          return ok({ active: true });
        }
        if (path === '/dashboard/admin/operations/badges' && method === 'GET') {
          const pending = state.applications.filter((a) => a.status === 'PENDING').length;
          return ok({ partners: pending });
        }
        if (path === '/provider-profiles' && method === 'GET') {
          return paged(state.activeProviders);
        }
      },

      // ── Public Partner Registration ──
      ({ path, method, body, state, ok, err }) => {
        if (path === '/partner-applications/otp/send' && method === 'POST') {
          const email = String(body?.email || '').trim();
          if (!email) return err('Email không được để trống', 400, 'VALIDATION_ERROR');
          return ok({ sent: true, email });
        }

        if (path === '/partner-applications/otp/verify' && method === 'POST') {
          if (String(body?.otp || '').trim() !== OTP_CODE) {
            return err('Mã xác thực không đúng hoặc đã hết hạn.', 400, 'OTP_INVALID');
          }
          return ok({
            email: body.email,
            accountExists: false,
            verificationToken: 'wf01-verified-token',
          });
        }

        if (path === '/partner-applications/draft' && method === 'POST') {
          state.draft = { ...(state.draft || {}), ...(body || {}) };
          return ok(state.draft);
        }

        if (path === '/partner-applications/draft' && method === 'GET') {
          return ok(state.draft);
        }

        if (path === '/partner-applications/documents' && method === 'POST') {
          state.docSeq += 1;
          const url = makeMockSvgDataUrl('GIẤY TỜ PHÁP LÝ', `DOC-${state.docSeq}`, '#0f766e');
          return ok({ url, fileUrl: url });
        }

        if (path === '/partner-applications/submit' && method === 'POST') {
          const now = new Date().toISOString();
          const id = state.nextAppId++;
          const app = {
            ...body,
            id,
            status: 'PENDING',
            legalReviewStatus: 'PENDING',
            legalReviewNote: null,
            legalReviewerName: null,
            legalReviewedAt: null,
            rejectionReason: null,
            reviewNote: null,
            submittedAt: now,
            reviewedAt: null,
            history: [
              {
                id: state.nextHistoryId++,
                action: 'SUBMITTED',
                actorName: body?.representativeName || body?.email,
                statusBefore: 'DRAFT',
                statusAfter: 'PENDING',
                reason: null,
                createdAt: now,
              },
            ],
          };
          state.applications.unshift(app);
          state.draft = null;
          return ok(app, 201);
        }
      },

      // ── Lawyer Queue & Legal Review ──
      ({ path, method, searchParams, body, state, ok, err, paged }) => {
        if (path === '/partner-applications/lawyer/stats' && method === 'GET') {
          const apps = state.applications.filter((a) => a.status !== 'DRAFT');
          return ok({
            ALL: apps.length,
            PENDING: apps.filter((a) => a.legalReviewStatus === 'PENDING').length,
            VALID: apps.filter((a) => a.legalReviewStatus === 'VALID').length,
            INVALID: apps.filter((a) => a.legalReviewStatus === 'INVALID').length,
          });
        }

        if (path === '/partner-applications/lawyer/queue' && method === 'GET') {
          const legalStatus = searchParams.get('legalStatus');
          let list = state.applications.filter((a) => a.status !== 'DRAFT');
          if (legalStatus && legalStatus !== 'ALL') {
            list = list.filter((a) => a.legalReviewStatus === legalStatus);
          }
          return paged(list);
        }

        const lawyerDetailMatch = path.match(/^\/partner-applications\/lawyer\/(\d+)$/);
        if (lawyerDetailMatch && method === 'GET') {
          const id = Number(lawyerDetailMatch[1]);
          const app = state.applications.find((a) => a.id === id);
          if (!app) return err('Không tìm thấy hồ sơ.', 404, 'NOT_FOUND');
          return ok(app);
        }

        const legalReviewMatch = path.match(/^\/partner-applications\/lawyer\/(\d+)\/legal-review$/);
        if (legalReviewMatch && method === 'PATCH') {
          const id = Number(legalReviewMatch[1]);
          const app = state.applications.find((a) => a.id === id);
          if (!app) return err('Không tìm thấy hồ sơ.', 404, 'NOT_FOUND');
          const now = new Date().toISOString();
          const valid = Boolean(body?.valid);
          app.legalReviewStatus = valid ? 'VALID' : 'INVALID';
          app.legalReviewNote = body?.note || null;
          app.legalReviewerName = LAWYER_USER.fullName;
          app.legalReviewedAt = now;
          app.history.push({
            id: state.nextHistoryId++,
            action: valid ? 'LEGAL_VERIFIED' : 'LEGAL_FLAGGED_INVALID',
            actorName: LAWYER_USER.fullName,
            statusBefore: app.status,
            statusAfter: app.status,
            reason: app.legalReviewNote,
            createdAt: now,
          });
          return ok(app);
        }
      },

      // ── Admin Queue & Approval / Rejection ──
      ({ path, method, searchParams, body, state, users, ok, err, paged }) => {
        if (path === '/partner-applications/stats' && method === 'GET') {
          return ok({
            PENDING: state.applications.filter((a) => a.status === 'PENDING').length,
            APPROVED: state.applications.filter((a) => a.status === 'APPROVED').length,
            REJECTED: state.applications.filter((a) => a.status === 'REJECTED').length,
          });
        }

        if (path === '/partner-applications/queue' && method === 'GET') {
          const status = searchParams.get('status');
          let list = state.applications.filter((a) => a.status !== 'DRAFT');
          if (status && status !== 'ALL') {
            list = list.filter((a) => a.status === status);
          }
          return paged(list);
        }

        const detailMatch = path.match(/^\/partner-applications\/(\d+)$/);
        if (detailMatch && method === 'GET') {
          const id = Number(detailMatch[1]);
          const app = state.applications.find((a) => a.id === id);
          if (!app) return err('Không tìm thấy đơn đăng ký.', 404, 'NOT_FOUND');
          return ok(app);
        }

        const approveMatch = path.match(/^\/partner-applications\/(\d+)\/approve$/);
        if (approveMatch && method === 'PATCH') {
          const id = Number(approveMatch[1]);
          const app = state.applications.find((a) => a.id === id);
          if (!app) return err('Không tìm thấy đơn đăng ký.', 404, 'NOT_FOUND');
          if (app.legalReviewStatus !== 'VALID') {
            return err('Chờ luật sư xác minh giấy tờ hợp lệ', 400, 'LEGAL_REVIEW_REQUIRED');
          }
          const now = new Date().toISOString();
          app.status = 'APPROVED';
          app.reviewedAt = now;
          app.reviewNote = body?.note || null;
          app.history.push({
            id: state.nextHistoryId++,
            action: 'APPROVED',
            actorName: users.admin.fullName,
            statusBefore: 'PENDING',
            statusAfter: 'APPROVED',
            reason: body?.note || null,
            createdAt: now,
          });
          state.activeProviders.unshift({
            id: state.nextProviderId++,
            providerName: app.businessName,
            email: app.email,
            fullName: app.representativeName,
            hasWallet: true,
            commissionRate: 0.2,
            createdAt: now,
            active: true,
          });
          return ok({
            ...app,
            message: 'Đã phê duyệt hồ sơ đối tác và gửi email thiết lập mật khẩu.',
          });
        }

        const rejectMatch = path.match(/^\/partner-applications\/(\d+)\/reject$/);
        if (rejectMatch && method === 'PATCH') {
          const id = Number(rejectMatch[1]);
          const app = state.applications.find((a) => a.id === id);
          if (!app) return err('Không tìm thấy đơn đăng ký.', 404, 'NOT_FOUND');
          if (!String(body?.reason || '').trim()) {
            return err('Lý do từ chối không được để trống', 400, 'VALIDATION_ERROR');
          }
          const now = new Date().toISOString();
          app.status = 'REJECTED';
          app.rejectionReason = String(body.reason).trim();
          app.reviewedAt = now;
          app.history.push({
            id: state.nextHistoryId++,
            action: 'REJECTED',
            actorName: users.admin.fullName,
            statusBefore: 'PENDING',
            statusAfter: 'REJECTED',
            reason: app.rejectionReason,
            createdAt: now,
          });
          return ok(app);
        }
      },
    ],
  });

  return {
    ...mock,
    async install(page) {
      await mock.install(page);
      await page.route('https://tinhthanhpho.com/api/v1/**', async (route) => {
        const url = new URL(route.request().url());
        const wardMatch = url.pathname.match(/\/new-provinces\/([^/]+)\/wards/);
        if (wardMatch) {
          const code = decodeURIComponent(wardMatch[1]);
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: WARDS_BY_PROVINCE[code] || [] }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: PROVINCES }),
        });
      });
    },
  };
}

/** Upload một file PNG mẫu vào ô FileField có label[for="<fieldId>"]. */
async function uploadPartnerDoc(page, fieldId, fileName) {
  const input = page.locator(`label[for="${fieldId}"]`).locator('..').locator('input[type="file"]');
  await input.setInputFiles({
    name: fileName,
    mimeType: 'image/png',
    buffer: SAMPLE_PNG_BUFFER,
  });
  await expect(page.getByText(fileName)).toBeVisible({ timeout: 10000 });
}

test.describe('WF-01 | Đối tác đăng ký gửi kiểm duyệt & Admin duyệt hồ sơ', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(5 * 60 * 1000);

  // ==========================================================================
  // KỊCH BẢN 1 — HAPPY CASE TRỌN LUỒNG
  // ==========================================================================
  test('Kịch bản 1 (Happy Case) — Đối tác đăng ký 4 bước & gửi đơn → Luật sư xác nhận hợp lệ → Admin phê duyệt', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 1 / 3 • HAPPY CASE';
    const PARTNER_EMAIL = process.env.PARTNER_EMAIL || 'partner.wf01@disanviet.vn';
    const BUSINESS_NAME = 'Công ty TNHH Lữ hành Di Sản Việt';

    const mock = isLive ? null : createWf01Mock();
    if (mock) await mock.install(page);

    await clearSession(page);
    await page.goto('/partner-register');
    await slowPageShowcase(page, {
      title: 'Bước 1/7 — Mở biểu mẫu đăng ký đối tác',
      detail: 'Quan sát tiến trình 4 bước và xác minh email công việc bằng mã OTP.',
      badge: BADGE,
    });

    // ── BƯỚC 1: Xác minh email & nhập thông tin người đại diện ──
    await showStepBanner(
      page,
      'Bước 2/7 — Xác minh Email & OTP',
      `Gửi mã xác thực tới ${PARTNER_EMAIL} và mở khóa biểu mẫu.`,
      BADGE,
    );
    await smoothFill(page, page.locator('#email'), PARTNER_EMAIL);
    await smoothClick(page, page.getByRole('button', { name: /Gửi mã OTP/i }));
    await smoothFill(page, page.locator('#otp'), OTP_CODE);
    await smoothClick(page, page.getByRole('button', { name: /^Xác minh$/i }));
    await expect(page.getByText('Đã xác minh', { exact: true })).toBeVisible({ timeout: 10000 });

    await smoothFill(page, page.locator('#representativeName'), 'Nguyễn Minh Khôi');
    await smoothFill(page, page.locator('#phone'), '0912345678');
    await smoothSelect(page, page.locator('#representativePosition'), 'DIRECTOR');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.locator('#businessName')).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 2: Hồ sơ doanh nghiệp & tải lên 4 giấy tờ ──
    await showStepBanner(
      page,
      'Bước 3/7 — Điền hồ sơ doanh nghiệp & giấy tờ pháp lý',
      'Chọn Công ty Lữ hành, điền MST, tải đủ 4 tài liệu và chọn địa chỉ trụ sở 2 cấp.',
      BADGE,
    );
    await smoothFill(page, page.locator('#businessName'), BUSINESS_NAME);
    await smoothClick(page, page.getByRole('button', { name: /Công ty Lữ hành/i }));
    await smoothClick(page, page.getByRole('radio', { name: /Giấy phép lữ hành Nội địa/i }));
    await smoothFill(page, page.locator('#taxCode'), '0108765432');
    await smoothFill(
      page,
      page.locator('#businessRegistrationInfo'),
      'GPKD số 0108765432 cấp ngày 15/03/2024 bởi Sở KH&ĐT Hà Nội',
    );

    await uploadPartnerDoc(page, 'operationLicenseUrl', 'giay-phep-hoat-dong.png');
    await uploadPartnerDoc(page, 'businessRegistrationUrl', 'giay-dang-ky-kd.png');
    await uploadPartnerDoc(page, 'travelLicenseUrl', 'giay-phep-lu-hanh.png');
    await uploadPartnerDoc(page, 'signatureDocumentUrl', 'giay-ky-quy.png');

    const provinceInput = page.getByPlaceholder('Gõ để tìm Tỉnh/Thành phố');
    await smoothClick(page, provinceInput);
    await smoothFill(page, provinceInput, 'Hà Nội');
    await smoothClick(page, page.getByRole('option', { name: 'Thành phố Hà Nội' }));

    const wardInput = page.getByPlaceholder('Gõ để tìm Phường/Xã');
    await expect(wardInput).toBeEnabled({ timeout: 10000 });
    await smoothClick(page, wardInput);
    await smoothFill(page, wardInput, 'Ba Đình');
    await smoothClick(page, page.getByRole('option', { name: 'Phường Ba Đình' }));

    await smoothFill(page, page.locator('#addressDetail'), 'Số 28 Điện Biên Phủ');
    await smoothFill(
      page,
      page.locator('#businessScope'),
      'Tổ chức tour trải nghiệm văn hóa, di sản và làng nghề khu vực miền Bắc',
    );
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.locator('#bankName')).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 3: Thiết lập thanh toán ──
    await showStepBanner(
      page,
      'Bước 4/7 — Thiết lập tài khoản ngân hàng nhận doanh thu',
      'Chọn Vietcombank từ danh sách tìm kiếm và nhập thông tin thụ hưởng.',
      BADGE,
    );
    await smoothClick(page, page.locator('#bankName'));
    await smoothFill(page, page.locator('#bankName'), 'Vietcombank');
    await smoothClick(page, page.getByRole('option', { name: /Vietcombank/i }).first());
    await smoothFill(page, page.locator('#bankAccountNumber'), '0011009988776');
    await smoothFill(page, page.locator('#bankAccountHolder'), 'CONG TY TNHH LU HANH DI SAN VIET');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));

    // ── BƯỚC 4: Xác nhận & gửi đăng ký ──
    await showStepBanner(
      page,
      'Bước 5/7 — Kiểm tra tóm tắt & gửi hồ sơ kiểm duyệt',
      'Tích đủ 3 cam kết pháp lý rồi xác nhận nộp đơn đăng ký đối tác.',
      BADGE,
    );
    await expect(page.getByText(BUSINESS_NAME)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('0108765432')).toBeVisible();

    const consents = page.locator('input[type="checkbox"]');
    const consentCount = await consents.count();
    expect(consentCount).toBe(3);
    for (let i = 0; i < consentCount; i += 1) {
      await smoothCheck(page, consents.nth(i));
    }

    await smoothClick(page, page.getByRole('button', { name: /Gửi đơn đăng ký/i }));
    await smoothClick(page, page.getByRole('alertdialog').getByRole('button', { name: /Xác nhận gửi đơn/i }));

    await page.waitForURL(/\/partner-register\/success/, { timeout: 15000 });
    await expect(page.getByRole('heading', { name: /Đăng ký đối tác thành công/i })).toBeVisible();
    await pause(page, 900);

    // ── LUẬT SƯ THẨM ĐỊNH PHÁP LÝ ──
    await loginAs(page, {
      email: LAWYER_EMAIL,
      password: LAWYER_PASSWORD,
      roleLabel: 'Luật sư Pháp chế',
      badge: BADGE,
      resetSession: true,
    });
    await page.goto('/lawyer');
    await showStepBanner(
      page,
      'Bước 6/7 — Luật sư xác minh giấy tờ pháp lý',
      'Kiểm tra thông tin người đại diện & doanh nghiệp, gửi xác nhận hợp lệ cho Admin.',
      BADGE,
    );

    const lawyerRow = page.locator('tbody tr', { hasText: BUSINESS_NAME }).first();
    await expect(lawyerRow).toBeVisible({ timeout: 15000 });
    await smoothClick(page, lawyerRow.getByRole('button', { name: /Đang xử lý/i }));

    await expect(page.getByRole('button', { name: /Xác nhận hợp lệ/i })).toBeVisible({ timeout: 10000 });
    await smoothClick(page, page.getByRole('button', { name: /Xác nhận hợp lệ/i }));
    const lawyerConfirm = page.getByRole('alertdialog', { name: /Xác nhận giấy tờ hợp lệ/i });
    await smoothFill(
      page,
      lawyerConfirm.locator('textarea'),
      'Đã đối chiếu GPKD, giấy phép lữ hành nội địa và chứng nhận ký quỹ hợp lệ.',
    );
    await smoothClick(page, lawyerConfirm.getByRole('button', { name: /Gửi xác nhận hợp lệ/i }));

    const lawyerNotice = page.getByRole('alertdialog', { name: /Đã gửi kết quả hợp lệ tới Admin/i });
    await expect(lawyerNotice).toBeVisible({ timeout: 10000 });
    await smoothClick(page, lawyerNotice.getByRole('button', { name: /^Đóng$/i }));
    await pause(page, 700);

    // ── ADMIN PHÊ DUYỆT ──
    await loginAs(page, { role: 'admin', badge: BADGE, resetSession: true });
    await page.goto('/admin/partners?tab=applications');
    await showStepBanner(
      page,
      'Bước 7/7 — Admin phê duyệt hồ sơ đối tác',
      'Xác nhận badge "Luật sư: Hợp lệ", phê duyệt và kiểm tra đối tác trong danh sách đang hoạt động.',
      BADGE,
    );

    const adminRow = page.locator('tbody tr', { hasText: BUSINESS_NAME }).first();
    await expect(adminRow).toBeVisible({ timeout: 15000 });
    await expect(adminRow.getByText('Chờ duyệt')).toBeVisible();
    await expect(adminRow.getByText('Luật sư: Hợp lệ')).toBeVisible();
    await smoothClick(page, adminRow.getByRole('button', { name: /Đang xử lý/i }));

    const approveBtn = page.getByRole('button', { name: /^Phê duyệt$/i });
    await expect(approveBtn).toBeEnabled({ timeout: 10000 });
    await smoothClick(page, approveBtn);
    const adminConfirm = page.getByRole('alertdialog', { name: /Phê duyệt hồ sơ đối tác/i });
    await smoothClick(page, adminConfirm.getByRole('button', { name: /^Phê duyệt$/i }));

    const successNotice = page.getByRole('alertdialog', { name: /Phê duyệt thành công/i });
    await expect(successNotice).toBeVisible({ timeout: 10000 });
    await smoothClick(page, successNotice.getByRole('button', { name: /^Đóng$/i }));

    // Đóng modal chi tiết và kiểm tra tab Đối tác đang hoạt động
    await smoothClick(page, page.getByRole('button', { name: /^Đóng$/i }).last());
    await smoothClick(page, page.getByRole('button', { name: /Đối tác đang hoạt động/i }));

    const activeRow = page.locator('tbody tr', { hasText: BUSINESS_NAME }).first();
    await expect(activeRow).toBeVisible({ timeout: 10000 });
    await expect(activeRow.getByText('Đang hoạt động')).toBeVisible();
    await pause(page, 1000);
  });

  // ==========================================================================
  // KỊCH BẢN 2 — UNHAPPY CASE 1 (VALIDATE BIỂU MẪU ĐĂNG KÝ)
  // ==========================================================================
  test('Kịch bản 2 (Unhappy Case 1) — Validate OTP sai, SĐT/MST sai định dạng và thiếu giấy tờ bắt buộc', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 2 / 3 • UNHAPPY CASE (VALIDATE)';
    const mock = isLive ? null : createWf01Mock();
    if (mock) await mock.install(page);

    await clearSession(page);
    await page.goto('/partner-register');

    await showStepBanner(
      page,
      'Kiểm tra lỗi nhập OTP sai',
      'Xác nhận hệ thống từ chối OTP không hợp lệ và khóa nút Tiếp tục.',
      BADGE,
    );
    await smoothFill(page, page.locator('#email'), 'validate.wf01@example.com');
    await smoothClick(page, page.getByRole('button', { name: /Gửi mã OTP/i }));
    await smoothFill(page, page.locator('#otp'), '999999');
    await smoothClick(page, page.getByRole('button', { name: /^Xác minh$/i }));

    await expect(page.getByText('Mã xác thực không đúng hoặc đã hết hạn.')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Tiếp tục/i })).toBeDisabled();

    // Nhập đúng OTP rồi test validation SĐT + Họ tên
    await showStepBanner(
      page,
      'Kiểm tra lỗi Bước 1 — SĐT & Họ tên',
      'Nhập SĐT sai định dạng và bỏ trống họ tên người đại diện.',
      BADGE,
    );
    await smoothFill(page, page.locator('#otp'), OTP_CODE);
    await smoothClick(page, page.getByRole('button', { name: /^Xác minh$/i }));
    await expect(page.getByText('Đã xác minh', { exact: true })).toBeVisible({ timeout: 10000 });

    await smoothFill(page, page.locator('#phone'), '12345');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByText(/Số điện thoại không hợp lệ/i)).toBeVisible();
    await expect(page.getByText(/Họ tên người đại diện không được để trống/i)).toBeVisible();
    await expect(page.getByText('01 / 04', { exact: true })).toBeVisible();

    // Hoàn thiện Bước 1 → sang Bước 2 kiểm tra MST & giấy tờ
    await smoothFill(page, page.locator('#representativeName'), 'Lê Thị Minh');
    await smoothFill(page, page.locator('#phone'), '0909123456');
    await smoothSelect(page, page.locator('#representativePosition'), 'MANAGER');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.locator('#businessName')).toBeVisible({ timeout: 10000 });

    await showStepBanner(
      page,
      'Kiểm tra lỗi Bước 2 — MST & giấy tờ bắt buộc',
      'Nhập MST chỉ 5 số và bỏ trống giấy phép hoạt động.',
      BADGE,
    );
    await smoothFill(page, page.locator('#taxCode'), '01012');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByText(/Mã số thuế phải gồm đúng 10 chữ số/i)).toBeVisible();
    await expect(page.getByText(/Giấy phép hoạt động là bắt buộc/i)).toBeVisible();
    await expect(page.getByText('02 / 04', { exact: true })).toBeVisible();
    await pause(page, 900);
  });

  // ==========================================================================
  // KỊCH BẢN 3 — UNHAPPY CASE 2 (CHẶN DUYỆT SỚM & TỪ CHỐI HỒ SƠ)
  // ==========================================================================
  test('Kịch bản 3 (Unhappy Case 2) — Chặn Admin duyệt khi Luật sư chưa xác minh & từ chối hồ sơ kèm lý do', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 3 / 3 • UNHAPPY CASE (TỪ CHỐI)';
    const REJECT_REASON = 'Ảnh giấy phép lữ hành bị mờ, thiếu dấu đỏ giáp lai';
    const seededApp = makePendingApplication();

    const mock = isLive ? null : createWf01Mock({ applications: [seededApp] });
    if (mock) await mock.install(page);

    // 1. Admin kiểm tra nút Phê duyệt bị khóa khi Luật sư chưa xác minh
    await loginAs(page, { role: 'admin', badge: BADGE });
    await page.goto('/admin/partners?tab=applications');
    await showStepBanner(
      page,
      'Bước 1/3 — Kiểm tra cổng chặn duyệt của Admin',
      'Hồ sơ chưa được Luật sư xác minh → nút Phê duyệt bắt buộc bị vô hiệu hóa.',
      BADGE,
    );

    const adminRowInitial = page.locator('tbody tr', { hasText: seededApp.businessName }).first();
    await expect(adminRowInitial).toBeVisible({ timeout: 15000 });
    await expect(adminRowInitial.getByText('Chờ luật sư')).toBeVisible();
    await smoothClick(page, adminRowInitial.getByRole('button', { name: /Đang xử lý/i }));
    await expect(page.getByRole('button', { name: /^Phê duyệt$/i })).toBeDisabled();
    await pause(page, 700);

    // 2. Luật sư báo giấy tờ không hợp lệ
    await loginAs(page, {
      email: LAWYER_EMAIL,
      password: LAWYER_PASSWORD,
      roleLabel: 'Luật sư Pháp chế',
      badge: BADGE,
      resetSession: true,
    });
    await page.goto('/lawyer');
    await showStepBanner(
      page,
      'Bước 2/3 — Luật sư báo giấy tờ không hợp lệ',
      'Ghi rõ lý do để Admin xem và gửi yêu cầu đối tác bổ sung.',
      BADGE,
    );

    const lawyerRow = page.locator('tbody tr', { hasText: seededApp.businessName }).first();
    await expect(lawyerRow).toBeVisible({ timeout: 15000 });
    await smoothClick(page, lawyerRow.getByRole('button', { name: /Đang xử lý/i }));
    await smoothClick(page, page.getByRole('button', { name: /Báo không hợp lệ/i }));

    const invalidConfirm = page.getByRole('alertdialog', { name: /Báo giấy tờ không hợp lệ/i });
    await smoothFill(page, invalidConfirm.locator('textarea'), REJECT_REASON);
    await smoothClick(page, invalidConfirm.getByRole('button', { name: /Gửi báo không hợp lệ/i }));

    const invalidNotice = page.getByRole('alertdialog', { name: /Đã gửi báo cáo không hợp lệ tới Admin/i });
    await expect(invalidNotice).toBeVisible({ timeout: 10000 });
    await smoothClick(page, invalidNotice.getByRole('button', { name: /^Đóng$/i }));

    // 3. Admin từ chối hồ sơ kèm lý do đã điền sẵn
    await loginAs(page, { role: 'admin', badge: BADGE, resetSession: true });
    await page.goto('/admin/partners?tab=applications');
    await showStepBanner(
      page,
      'Bước 3/3 — Admin gửi thông báo từ chối yêu cầu sửa giấy tờ',
      'Xác nhận nút Phê duyệt vẫn bị khóa, lý do từ luật sư được điền sẵn và lưu vào lịch sử.',
      BADGE,
    );

    const adminRowFlagged = page.locator('tbody tr', { hasText: seededApp.businessName }).first();
    await expect(adminRowFlagged).toBeVisible({ timeout: 15000 });
    await expect(adminRowFlagged.getByText('Luật sư: Không hợp lệ')).toBeVisible();
    await smoothClick(page, adminRowFlagged.getByRole('button', { name: /Đang xử lý/i }));

    await expect(page.getByRole('button', { name: /^Phê duyệt$/i })).toBeDisabled();
    await smoothClick(page, page.getByRole('button', { name: /Gửi note yêu cầu sửa/i }));

    const rejectConfirm = page.getByRole('alertdialog', { name: /Gửi thông báo yêu cầu sửa giấy tờ/i });
    await expect(rejectConfirm.locator('textarea')).toHaveValue(REJECT_REASON);
    await smoothClick(page, rejectConfirm.getByRole('button', { name: /Gửi thông báo từ chối/i }));

    const rejectNotice = page.getByRole('alertdialog', { name: /Đã từ chối/i });
    await expect(rejectNotice).toBeVisible({ timeout: 10000 });
    await smoothClick(page, rejectNotice.getByRole('button', { name: /^Đóng$/i }));

    // Xác nhận trạng thái "Bị từ chối" và lịch sử kiểm duyệt trong modal chi tiết
    await expect(page.getByText('Bị từ chối').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Quản trị viên từ chối')).toBeVisible();
    await pause(page, 900);
  });
});
