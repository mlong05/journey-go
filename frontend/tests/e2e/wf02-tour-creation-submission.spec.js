import { createWorkflowKit } from './framework/workflowTestKit.js';
import { createStatefulApiMock } from './framework/mockApiRouter.js';

/**
 * Playwright E2E quan sát luồng WF-02: Đối tác tạo tour qua Wizard 6 bước → Gửi kiểm duyệt.
 *
 * Gồm 3 kịch bản tách biệt (chạy tuần tự trên 1 cửa sổ Chrome toàn màn hình):
 *  • Kịch bản 1 (Happy Case)   — Tạo tour mới từ đầu qua đủ 6 bước (Thông tin cơ bản → Giá vé → Điểm đến + Quiz + Trải nghiệm → Lịch trình → Lịch khởi hành → Xem lại & Gửi duyệt)
 *  • Kịch bản 2 (Unhappy Case) — Validate tên tour (từ cấm / viết hoa toàn bộ / quá ngắn) & chặn chuyển bước khi thiếu trường bắt buộc
 *  • Kịch bản 3 (Unhappy Case) — Chặn sang bước cuối khi chưa có ngày khởi hành tương lai & khóa nút Gửi duyệt khi chưa tích cam kết bản quyền
 *
 * ── Cách chạy (từ thư mục frontend/) ──
 * 1. Chế độ quan sát chậm full màn hình (mặc định — Mock API, không cần Backend):
 *      npm run test:e2e:wf -- wf02
 *
 * 2. Chế độ chạy nhanh (headless, SLOW_MO=0):
 *      npm run test:e2e:wf:fast -- wf02
 *
 * 3. Chỉ chạy 1 kịch bản cụ thể + chỉnh tốc độ chậm (ms):
 *      npm run test:e2e:wf -- wf02 --grep "Kịch bản 1" --slow 1200
 *
 * 4. Chế độ kết nối Backend thật:
 *      npm run test:e2e:wf -- wf02 --live
 *    (Có thể truyền thêm: PROVIDER_EMAIL, PROVIDER_PASSWORD)
 */

const wf = createWorkflowKit({
  workflowCode: 'WF02',
  defaultBadge: 'WF-02 • ĐỐI TÁC TẠO TOUR & GỬI KIỂM DUYỆT',
});

const {
  test,
  expect,
  isLive,
  accounts,
  pause,
  showStepBanner,
  slowPageShowcase,
  smoothFill,
  smoothSelect,
  smoothClick,
  smoothCheck,
  loginAs,
  SAMPLE_PNG_BUFFER,
  makeMockSvgDataUrl,
} = wf;

const BANNED_TITLE_WORDS = ['rẻ nhất', 'độc quyền', 'tốt nhất', 'số 1', 'số một'];

const REGIONS = [
  { id: 1, name: 'Hà Nội' },
  { id: 2, name: 'Đà Nẵng' },
];

const THEMES = [
  { id: 1, name: 'Làng nghề truyền thống' },
  { id: 2, name: 'Di sản & Lịch sử' },
];

const GUEST_TYPES = [
  { guestType: 'ADULT', label: 'Người lớn', minAge: 12, maxAge: null, ageRange: '12 tuổi trở lên', sortOrder: 3 },
  { guestType: 'CHILD', label: 'Trẻ em', minAge: 5, maxAge: 11, ageRange: '5 – 11 tuổi', sortOrder: 2 },
  { guestType: 'TODDLER', label: 'Trẻ nhỏ', minAge: 2, maxAge: 4, ageRange: '2 – 4 tuổi', sortOrder: 1 },
  { guestType: 'INFANT', label: 'Em bé', minAge: 0, maxAge: 1, ageRange: 'Dưới 2 tuổi', sortOrder: 0 },
];

function createEmptyTour(id) {
  return {
    tourId: id,
    id,
    title: '',
    visibility: 'ALL',
    specificUserEmail: null,
    tourRequestId: null,
    tourFormat: 'DAY_TRIP',
    durationMinutes: 240,
    durationDays: null,
    durationNights: null,
    accommodationIncluded: null,
    accommodation: null,
    region: null,
    theme: null,
    description: '',
    highlights: [],
    coverImageUrl: null,
    images: [],
    prices: GUEST_TYPES.map((g) => ({ guestType: g.guestType, price: null, countsTowardSlot: false })),
    maxGuestsPerSlot: null,
    cancellationPolicy: '',
    stops: [],
    itinerary: [],
    departureDates: [],
    departureTime: '',
    meetingPoint: '',
    pickupInfo: '',
    transportation: '',
    slots: [],
    status: 'DRAFT',
    versionNumber: 1,
    stopCount: 0,
    contentRightsConfirmed: false,
    rewardPoints: { quizPerQuestion: 10, perExperience: 30 },
    updatedAt: new Date().toISOString(),
  };
}

/** Tạo một bản nháp đã hoàn thiện Bước 1–4, chỉ thiếu dữ liệu Bước 5 (Lịch khởi hành). */
function createAlmostReadyTour(id) {
  const img = (n) => `https://mock.journeygo.test/images/tour-${id}-${n}.png`;
  return {
    ...createEmptyTour(id),
    title: 'Trải nghiệm làm gốm Bát Tràng bên sông Hồng',
    region: REGIONS[0],
    theme: THEMES[0],
    description:
      'Cùng nghệ nhân làng gốm Bát Tràng tự tay chuốt gốm trên bàn xoay truyền thống, tìm hiểu lò bầu cổ và khám phá lịch sử hơn 500 năm của làng nghề ven sông Hồng.',
    highlights: [
      'Tự tay tạo hình và mang sản phẩm gốm về nhà',
      'Tham quan xưởng nung lò bầu truyền thống',
      'Nghe nghệ nhân kể chuyện làng nghề 500 năm',
    ],
    coverImageUrl: img('cover'),
    images: [img(1), img(2), img(3)],
    prices: [
      { guestType: 'ADULT', price: 750000, countsTowardSlot: true },
      { guestType: 'CHILD', price: 450000, countsTowardSlot: true },
      { guestType: 'TODDLER', price: 200000, countsTowardSlot: false },
      { guestType: 'INFANT', price: 0, countsTowardSlot: false },
    ],
    maxGuestsPerSlot: 20,
    cancellationPolicy: 'Hủy trước 24 giờ hoàn 100%. Hủy trong vòng 24 giờ hoàn 50%.',
    stops: [
      {
        id: 11,
        name: 'Xưởng gốm cổ Bát Tràng',
        latitude: 20.9781,
        longitude: 105.9122,
        checkInRadiusMeters: 300,
        qrToken: 'STOP-BATTRANG-11',
        shortDescription: 'Xưởng gốm gia truyền hơn 100 năm tuổi tại trung tâm làng cổ.',
        guestNote: 'Nên mặc trang phục thoải mái, dễ giặt.',
        culturalContent: 'Làng gốm Bát Tràng hình thành từ thời Lý, nổi tiếng với men rạn và men lam cổ.',
        culturalImages: [],
        funFact: 'Đất sét trắng ở đây từng được chở bằng thuyền dọc sông Hồng.',
        timeline: [],
        glossary: [],
        artifacts: [],
        thenNow: [],
        quiz: [
          {
            type: 'MULTIPLE_CHOICE',
            content: 'Làng gốm Bát Tràng nổi tiếng với loại men truyền thống nào?',
            answers: [
              { content: 'Men rạn và men lam', correct: true },
              { content: 'Men đá xanh', correct: false },
              { content: 'Men đồng đỏ', correct: false },
              { content: 'Men thủy tinh', correct: false },
            ],
            explanation: 'Men rạn và men lam là hai dòng men đặc trưng lâu đời của Bát Tràng.',
          },
        ],
        experiences: [
          {
            activityName: 'Chuốt gốm trên bàn xoay cùng nghệ nhân',
            checkpointLatitude: 20.9782,
            checkpointLongitude: 105.9123,
            radiusMeters: 50,
            durationSeconds: 600,
            qrToken: 'EXP-BATTRANG-1',
            question: {
              type: 'TEXT',
              content: 'Bát Tràng nằm ven con sông nào của miền Bắc?',
              referenceAnswer: 'Sông Hồng',
              answers: [],
            },
            questions: [
              {
                type: 'TEXT',
                content: 'Bát Tràng nằm ven con sông nào của miền Bắc?',
                referenceAnswer: 'Sông Hồng',
                answers: [],
              },
            ],
          },
        ],
      },
    ],
    stopCount: 1,
    itinerary: [
      {
        title: 'Làng cổ Bát Tràng – Xưởng gốm – Chợ gốm',
        mainActivity: 'Chuốt gốm và tìm hiểu kỹ thuật nung men cổ',
        content: '**08:00** Đón khách và di chuyển tới làng gốm Bát Tràng.',
      },
    ],
  };
}

/** Kiểm tra dữ liệu tour khớp TourSubmissionValidator ở Backend. */
function validateTour(tour) {
  const issues = [];
  const push = (step, field, message, stopIndex = null) =>
    issues.push({ step, stopIndex, field, message });

  // ── BASIC_INFO ──
  const title = String(tour.title || '').trim();
  if (!title) {
    push('BASIC_INFO', 'title', 'Tên tour không được để trống');
  } else if (title.length < 10) {
    push('BASIC_INFO', 'title', 'Tên tour cần ít nhất 10 ký tự');
  } else if (title.length > 80) {
    push('BASIC_INFO', 'title', 'Tên tour tối đa 80 ký tự');
  } else {
    const letters = (title.match(/\p{L}/gu) || []).length;
    if (letters >= 4 && title === title.toUpperCase() && title !== title.toLowerCase()) {
      push('BASIC_INFO', 'title', 'Tên tour không được viết hoa toàn bộ');
    }
    const lower = title.toLowerCase();
    const banned = BANNED_TITLE_WORDS.find((w) => lower.includes(w));
    if (banned) push('BASIC_INFO', 'title', `Tên tour không được dùng từ "${banned}"`);
  }
  if (!tour.region?.id) push('BASIC_INFO', 'regionId', 'Vui lòng chọn khu vực');
  if (!tour.theme?.id) push('BASIC_INFO', 'themeId', 'Vui lòng chọn chủ đề');
  const desc = String(tour.description || '').trim();
  if (!desc) push('BASIC_INFO', 'description', 'Vui lòng nhập mô tả tour');
  else if (desc.length < 30) push('BASIC_INFO', 'description', 'Mô tả tour cần ít nhất 30 ký tự');
  const highlights = (tour.highlights || []).filter((h) => String(h || '').trim());
  if (highlights.length < 3 || highlights.length > 5) {
    push('BASIC_INFO', 'highlights', 'Cần từ 3 đến 5 điểm nổi bật');
  }
  if (!tour.coverImageUrl) push('BASIC_INFO', 'coverImageUrl', 'Vui lòng tải lên 1 ảnh bìa');
  const images = (tour.images || []).filter(Boolean);
  if (images.length < 3 || images.length > 8) {
    push('BASIC_INFO', 'images', `Cần từ 3 đến 8 ảnh tour (hiện có ${images.length} ảnh)`);
  }

  // ── PRICING ──
  let anySlot = false;
  for (const gt of ['ADULT', 'CHILD', 'TODDLER', 'INFANT']) {
    const p = (tour.prices || []).find((x) => x.guestType === gt);
    if (!p || p.price == null) push('PRICING', `prices.${gt}`, `Vui lòng nhập giá cho ${gt}`);
    else if (p.price < 0) push('PRICING', `prices.${gt}`, `Giá ${gt} không được âm`);
    if (p?.countsTowardSlot) anySlot = true;
  }
  if (!anySlot) push('PRICING', 'prices.countsTowardSlot', 'Cần ít nhất 1 loại khách tính suất');
  if (!tour.maxGuestsPerSlot || tour.maxGuestsPerSlot < 1 || tour.maxGuestsPerSlot > 500) {
    push('PRICING', 'maxGuestsPerSlot', 'Số chỗ tối đa mỗi suất phải từ 1 đến 500');
  }
  if (!String(tour.cancellationPolicy || '').trim()) {
    push('PRICING', 'cancellationPolicy', 'Vui lòng nhập chính sách hủy');
  }

  // ── STOPS ──
  if (!tour.stops || tour.stops.length === 0) {
    push('STOPS', 'stops', 'Tour phải có ít nhất 1 điểm đến');
  } else {
    tour.stops.forEach((s, i) => {
      if (!String(s.name || '').trim()) push('STOPS', 'name', 'Vui lòng nhập tên điểm đến', i);
      if (s.latitude == null || s.longitude == null) {
        push('STOPS', 'location', 'Vui lòng chọn vị trí check-in trên bản đồ', i);
      }
      if (!s.checkInRadiusMeters || s.checkInRadiusMeters < 50 || s.checkInRadiusMeters > 500) {
        push('STOPS', 'checkInRadiusMeters', 'Bán kính check-in phải từ 50 đến 500 mét', i);
      }
      if (!String(s.shortDescription || '').trim()) {
        push('STOPS', 'shortDescription', 'Vui lòng nhập mô tả ngắn', i);
      }
      if (!String(s.culturalContent || '').trim()) {
        push('STOPS', 'culturalContent', 'Vui lòng nhập nội dung văn hóa (câu chuyện)', i);
      }
      if (!s.quiz || s.quiz.length < 1) {
        push('STOPS', 'quiz', 'Câu đố văn hóa cần từ 1 đến 10 câu', i);
      }
      if (!s.experiences || s.experiences.length < 1) {
        push('STOPS', 'experiences', 'Cần từ 1 đến 1 trải nghiệm thực tế', i);
      } else {
        s.experiences.forEach((e, eIdx) => {
          if (!String(e.activityName || '').trim()) {
            push('STOPS', `experiences[${eIdx}].activityName`, 'Vui lòng nhập tên hoạt động', i);
          }
          if (e.checkpointLatitude == null || e.checkpointLongitude == null) {
            push('STOPS', `experiences[${eIdx}].checkpoint`, 'Vui lòng chọn checkpoint trên bản đồ', i);
          }
          const q = e.questions?.[0] || e.question;
          if (!String(q?.content || '').trim() || !String(q?.referenceAnswer || '').trim()) {
            push('STOPS', `experiences[${eIdx}].question`, 'Vui lòng nhập câu hỏi và đáp án đúng', i);
          }
        });
      }
    });
  }

  // ── SCHEDULE ──
  const today = new Date().toISOString().slice(0, 10);
  const hasFuture = (tour.departureDates || []).some((d) => d > today);
  if (!hasFuture) push('SCHEDULE', 'departureDates', 'Cần ít nhất 1 ngày mở bán ở tương lai');
  if (!String(tour.departureTime || '').trim()) {
    push('SCHEDULE', 'departureTime', 'Vui lòng nhập giờ khởi hành');
  }
  if (!String(tour.meetingPoint || '').trim()) {
    push('SCHEDULE', 'meetingPoint', 'Vui lòng nhập địa điểm tập trung');
  }
  if (!String(tour.transportation || '').trim()) {
    push('SCHEDULE', 'transportation', 'Vui lòng nhập phương tiện di chuyển');
  }

  // ── REVIEW ──
  if (!tour.contentRightsConfirmed) {
    push('REVIEW', 'contentRightsConfirmed', 'Vui lòng tích ô cam kết quyền sử dụng hình ảnh, video và nội dung');
  }

  return issues;
}

function createWf02Mock({ initialTours = [] } = {}) {
  const palette = ['#0f766e', '#0369a1', '#b45309', '#4f46e5'];
  return createStatefulApiMock({
    // ProviderLayout yêu cầu đúng role CONTENT_PROVIDER (mockApiRouter mặc định là PROVIDER).
    users: {
      provider: {
        id: 20,
        providerProfileId: 20,
        fullName: 'Di sản Việt Travel',
        email: accounts.provider.email,
        phone: '0900000020',
        role: 'CONTENT_PROVIDER',
        active: true,
        preferredLanguage: 'vi',
      },
    },
    initialState: {
      tours: initialTours,
      nextTourId: 901,
      nextStopId: 100,
      uploadSeq: 0,
    },
    handlers: [
      // ── Upload ảnh trả URL duy nhất (tránh trùng key & lọc coverImageUrl) ──
      ({ path, method, state, ok }) => {
        if (path === '/upload/image' && method === 'POST') {
          state.uploadSeq += 1;
          const seq = state.uploadSeq;
          const url = makeMockSvgDataUrl('JOURNEYGO TOUR', `ANH-${seq}`, palette[seq % palette.length]);
          return ok({ url, secureUrl: url });
        }
        if (path === '/upload/video' && method === 'POST') {
          return ok({ url: 'https://mock.journeygo.test/videos/demo.mp4' });
        }
      },

      // ── Danh mục & hạ tầng layout ──
      ({ path, method, ok }) => {
        if (path === '/session/ping' && method === 'GET') return ok({ active: true });
        if (path === '/regions' && method === 'GET') return ok(REGIONS);
        if (path === '/themes' && method === 'GET') return ok(THEMES);
        if (path === '/guest-types' && method === 'GET') return ok(GUEST_TYPES);
        if (path === '/reward-settings' && method === 'GET') {
          return ok([
            { code: 'QUIZ_PER_QUESTION', points: 10 },
            { code: 'EXPERIENCE_COMPLETE', points: 30 },
          ]);
        }
        if (path.startsWith('/geo/') && method === 'GET') {
          return ok({ display: 'Quảng Phú Cầu, Ứng Hòa, Hà Nội', province: 'Hà Nội', ward: 'Quảng Phú Cầu' });
        }
        if (path.startsWith('/provider/chat') && method === 'GET') return ok([]);
      },

      // ── CRUD Tour Wizard ──
      ({ path, method, body, state, ok, err, paged }) => {
        const findTour = (id) => state.tours.find((t) => Number(t.tourId) === Number(id));

        if (path === '/provider/tours' && method === 'GET') {
          return paged(state.tours);
        }

        if (path === '/provider/tours' && method === 'POST') {
          const tour = createEmptyTour(state.nextTourId++);
          if (body?.title) tour.title = body.title;
          state.tours.unshift(tour);
          return ok(tour, 201);
        }

        const getMatch = path.match(/^\/provider\/tours\/(\d+)$/);
        if (getMatch && method === 'GET') {
          const tour = findTour(getMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          return ok(tour);
        }

        if (getMatch && method === 'DELETE') {
          state.tours = state.tours.filter((t) => Number(t.tourId) !== Number(getMatch[1]));
          return ok({ deleted: true });
        }

        const basicMatch = path.match(/^\/provider\/tours\/(\d+)\/basic-info$/);
        if (basicMatch && method === 'PUT') {
          const tour = findTour(basicMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          Object.assign(tour, {
            title: body.title ?? tour.title,
            visibility: body.visibility ?? tour.visibility,
            specificUserEmail: body.specificUserEmail ?? null,
            tourFormat: body.tourFormat ?? tour.tourFormat,
            durationMinutes: body.durationMinutes ?? null,
            durationDays: body.durationDays ?? null,
            durationNights: body.durationNights ?? null,
            accommodationIncluded: body.accommodationIncluded ?? null,
            accommodation: body.accommodation ?? null,
            region: body.regionId ? REGIONS.find((r) => r.id === Number(body.regionId)) || null : null,
            theme: body.themeId ? THEMES.find((t) => t.id === Number(body.themeId)) || null : null,
            description: body.description ?? '',
            highlights: body.highlights ?? [],
            images: body.images ?? [],
            coverImageUrl: body.coverImageUrl ?? null,
            updatedAt: new Date().toISOString(),
          });
          return ok(tour);
        }

        const pricingMatch = path.match(/^\/provider\/tours\/(\d+)\/pricing$/);
        if (pricingMatch && method === 'PUT') {
          const tour = findTour(pricingMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          Object.assign(tour, {
            prices: body.prices ?? tour.prices,
            maxGuestsPerSlot: body.maxGuestsPerSlot ?? null,
            cancellationPolicy: body.cancellationPolicy ?? '',
            updatedAt: new Date().toISOString(),
          });
          return ok(tour);
        }

        const stopsMatch = path.match(/^\/provider\/tours\/(\d+)\/stops$/);
        if (stopsMatch && method === 'PUT') {
          const tour = findTour(stopsMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          tour.stops = (body.stops || []).map((s) => ({
            ...s,
            id: s.id || state.nextStopId++,
          }));
          tour.stopCount = tour.stops.length;
          tour.updatedAt = new Date().toISOString();
          return ok(tour);
        }

        const itineraryMatch = path.match(/^\/provider\/tours\/(\d+)\/itinerary$/);
        if (itineraryMatch && method === 'PUT') {
          const tour = findTour(itineraryMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          tour.itinerary = body.itinerary || [];
          tour.updatedAt = new Date().toISOString();
          return ok(tour);
        }

        const scheduleMatch = path.match(/^\/provider\/tours\/(\d+)\/schedule$/);
        if (scheduleMatch && method === 'PUT') {
          const tour = findTour(scheduleMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          Object.assign(tour, {
            departureDates: body.departureDates ?? [],
            departureTime: body.departureTime ?? '',
            meetingPoint: body.meetingPoint ?? '',
            pickupInfo: body.pickupInfo ?? '',
            transportation: body.transportation ?? '',
            updatedAt: new Date().toISOString(),
          });
          return ok(tour);
        }

        const validateMatch = path.match(/^\/provider\/tours\/(\d+)\/validate$/);
        if (validateMatch && method === 'POST') {
          const tour = findTour(validateMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          return ok(validateTour(tour));
        }

        const submitMatch = path.match(/^\/provider\/tours\/(\d+)\/submit$/);
        if (submitMatch && method === 'POST') {
          const tour = findTour(submitMatch[1]);
          if (!tour) return err('Không tìm thấy tour.', 404, 'NOT_FOUND');
          tour.contentRightsConfirmed = Boolean(body?.contentRightsConfirmed);
          const issues = validateTour(tour);
          if (issues.length > 0) {
            return {
              status: 400,
              contentType: 'application/json',
              body: JSON.stringify({
                success: false,
                code: 'TOUR_VALIDATION_FAILED',
                message: 'Tour chưa đủ điều kiện gửi duyệt.',
                data: issues,
              }),
            };
          }
          tour.status = 'PENDING_REVIEW';
          tour.updatedAt = new Date().toISOString();
          return ok(tour);
        }
      },
    ],
  });
}

/** Điền tọa độ thủ công trong GoongMapPickerModal (hoạt động ổn định kể cả khi không có Goong key). */
async function pickManualCoordinates(page, lat, lng) {
  const latInput = page.locator('input[placeholder="21.0285110"]');
  const lngInput = page.locator('input[placeholder="105.8541670"]');
  await expect(latInput).toBeVisible({ timeout: 10000 });
  await smoothFill(page, latInput, lat);
  await smoothFill(page, lngInput, lng);
  await smoothClick(page, page.getByRole('button', { name: /Xác nhận vị trí này/i }));
  await expect(latInput).toBeHidden({ timeout: 10000 });
}

test.describe('WF-02 | Đối tác tạo tour 6 bước & gửi kiểm duyệt', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(5 * 60 * 1000);

  // ==========================================================================
  // KỊCH BẢN 1 — HAPPY CASE TRỌN LUỒNG
  // ==========================================================================
  test('Kịch bản 1 (Happy Case) — Tạo tour mới qua đủ 6 bước Wizard và gửi kiểm duyệt thành công', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 1 / 3 • HAPPY CASE';
    const TOUR_TITLE = 'Hành trình nghệ nhân làm hương Quảng Phú Cầu cùng người bản địa';

    const mock = isLive ? null : createWf02Mock();
    if (mock) await mock.install(page);

    await loginAs(page, { role: 'provider', badge: BADGE });
    await page.goto('/provider/tours');
    await slowPageShowcase(page, {
      title: 'Bước 1/7 — Danh sách tour của Đối tác',
      detail: 'Bấm "Tạo tour mới" để mở Wizard tạo tour 6 bước.',
      badge: BADGE,
    });

    await smoothClick(page, page.getByRole('button', { name: /Tạo tour mới/i }));
    await page.waitForURL(/\/provider\/tours\/\d+\/edit/, { timeout: 15000 });

    // ── BƯỚC 1: THÔNG TIN CƠ BẢN ──
    await showStepBanner(
      page,
      'Bước 2/7 — Thông tin cơ bản',
      'Nhập tên tour, khu vực, chủ đề, mô tả, 3 điểm nổi bật và tải ảnh bìa + 3 ảnh tour.',
      BADGE,
    );
    await smoothFill(
      page,
      page.locator('input[placeholder*="Theo chân thợ mộc"]'),
      TOUR_TITLE,
    );
    const selects = page.locator('select');
    await smoothSelect(page, selects.nth(0), '1'); // Khu vực: Hà Nội
    await smoothSelect(page, selects.nth(1), '1'); // Chủ đề: Làng nghề truyền thống

    await smoothFill(
      page,
      page.locator('textarea[placeholder*="làng mộc Kim Bồng"]'),
      'Cùng nghệ nhân làng hương Quảng Phú Cầu trải nghiệm các công đoạn chẻ tăm, nhuộm chân hương và phơi hương thành những bó hoa rực rỡ giữa sân đình cổ kính.',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder="Điểm nổi bật 1…"]'),
      'Tự tay chẻ tăm và bó chân hương cùng nghệ nhân',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder="Điểm nổi bật 2…"]'),
      'Chụp ảnh giữa sân phơi hương sắc đỏ vàng rực rỡ',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder="Điểm nổi bật 3…"]'),
      'Tìm hiểu lịch sử làng nghề hơn 100 năm tuổi',
    );

    // Tải 1 ảnh bìa (SingleImage — input không có multiple) và 3 ảnh tour (ImageGallery — input[multiple])
    const coverInput = page.locator('input[type="file"]:not([multiple])').first();
    await coverInput.setInputFiles({
      name: 'cover-quang-phu-cau.png',
      mimeType: 'image/png',
      buffer: SAMPLE_PNG_BUFFER,
    });
    await expect(page.getByRole('button', { name: /Đổi ảnh/i })).toBeVisible({ timeout: 10000 });

    const galleryInput = page.locator('input[type="file"][multiple]').first();
    await galleryInput.setInputFiles([
      { name: 'tour-1.png', mimeType: 'image/png', buffer: SAMPLE_PNG_BUFFER },
      { name: 'tour-2.png', mimeType: 'image/png', buffer: SAMPLE_PNG_BUFFER },
      { name: 'tour-3.png', mimeType: 'image/png', buffer: SAMPLE_PNG_BUFFER },
    ]);
    await expect(page.getByText('Ảnh 3')).toBeVisible({ timeout: 10000 });

    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByRole('heading', { name: /^Giá vé$/i })).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 2: GIÁ VÉ ──
    await showStepBanner(
      page,
      'Bước 3/7 — Bảng giá & chính sách hủy',
      'Cấu hình giá theo 4 loại khách, số chỗ tối đa và áp dụng mẫu chính sách hủy.',
      BADGE,
    );
    const moneyInputs = page.locator('input[placeholder="0"][inputmode="numeric"]');
    await smoothFill(page, moneyInputs.nth(0), '850000'); // Người lớn
    await smoothFill(page, moneyInputs.nth(1), '550000'); // Trẻ em
    await smoothFill(page, moneyInputs.nth(2), '250000'); // Trẻ nhỏ
    // Em bé mặc định 0đ

    const maxGuestsInput = page
      .locator('label', { hasText: /Số chỗ tối đa/i })
      .locator('..')
      .locator('..')
      .locator('input[inputmode="numeric"]')
      .first();
    await smoothFill(page, maxGuestsInput, '20');
    await smoothClick(page, page.getByRole('button', { name: /Dùng mẫu gợi ý/i }));

    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByRole('heading', { name: /^Điểm đến$/i })).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 3: ĐIỂM ĐẾN + NỘI DUNG VĂN HÓA + QUIZ + TRẢI NGHIỆM ──
    await showStepBanner(
      page,
      'Bước 4/7 — Thiết lập điểm đến, câu đố & trải nghiệm thực tế',
      'Mở khung điểm đến, nhập tọa độ check-in, câu chuyện văn hóa, 1 câu đố và 1 trải nghiệm.',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: /Thêm điểm đến/i }));

    const drawer = page.locator('aside').last();
    await expect(drawer.getByText('Điểm đến 1')).toBeVisible({ timeout: 10000 });

    // Tab 1: Thông tin
    await smoothFill(
      page,
      drawer.locator('input[placeholder*="Xưởng mộc làng Kim Bồng"]'),
      'Xưởng phơi hương làng Quảng Phú Cầu',
    );
    await smoothClick(page, drawer.getByRole('button', { name: /Chọn vị trí trên bản đồ/i }));
    await pickManualCoordinates(page, '20.8312000', '105.7524000');

    await smoothFill(
      page,
      drawer.locator('label', { hasText: /Mô tả ngắn/i }).locator('..').locator('..').locator('textarea'),
      'Sân phơi hương truyền thống rộng lớn với hàng nghìn bó hương được xếp hình hoa sen.',
    );
    await smoothClick(page, drawer.getByRole('button', { name: /Lưu & tiếp tục/i }));

    // Tab 2: Nội dung văn hóa
    await expect(drawer.locator('textarea[placeholder*="Câu chuyện lịch sử"]')).toBeVisible({ timeout: 10000 });
    await smoothFill(
      page,
      drawer.locator('textarea[placeholder*="Câu chuyện lịch sử"]'),
      'Nghề làm hương ở Quảng Phú Cầu đã gắn bó hơn một thế kỷ với đời sống tâm linh vùng châu thổ sông Hồng.',
    );
    await smoothFill(
      page,
      drawer.locator('textarea[placeholder*="Đại hồng chung"]'),
      'Màu đỏ cánh sen của chân hương tượng trưng cho may mắn và sự sung túc.',
    );
    await smoothClick(page, drawer.getByRole('button', { name: /Lưu & tiếp tục/i }));

    // Tab 3: Trải nghiệm (1 câu đố + 1 trải nghiệm thực tế)
    await expect(drawer.getByRole('button', { name: /Thêm câu đố/i })).toBeVisible({ timeout: 10000 });
    await smoothClick(page, drawer.getByRole('button', { name: /Thêm câu đố/i }));
    await smoothFill(
      page,
      drawer.locator('input[placeholder="Nội dung câu hỏi"]'),
      'Màu sắc phổ biến nhất của chân hương Quảng Phú Cầu là màu gì?',
    );
    await smoothFill(page, drawer.locator('input[placeholder="Đáp án A"]'), 'Màu đỏ');
    await smoothFill(page, drawer.locator('input[placeholder="Đáp án B"]'), 'Màu xanh lam');
    await smoothFill(page, drawer.locator('input[placeholder="Đáp án C"]'), 'Màu tím than');
    await smoothFill(page, drawer.locator('input[placeholder="Đáp án D"]'), 'Màu trắng bạc');
    await smoothClick(page, drawer.getByRole('button', { name: /Lưu câu đố/i }));

    await smoothClick(page, drawer.getByRole('button', { name: /Thêm trải nghiệm/i }));
    await smoothFill(
      page,
      drawer.locator('input[placeholder*="Đục hoa văn sen"]'),
      'Tự tay bó chân hương cùng nghệ nhân',
    );
    await smoothClick(page, drawer.getByRole('button', { name: /Chọn vị trí trên bản đồ/i }));
    await pickManualCoordinates(page, '20.8313000', '105.7525000');
    await smoothFill(
      page,
      drawer.locator('input[placeholder="Nội dung câu hỏi tự luận"]'),
      'Làng hương nổi tiếng này thuộc xã nào của huyện Ứng Hòa?',
    );
    await smoothFill(
      page,
      drawer.locator('input[placeholder*="Lý Thái Tổ"]'),
      'Quảng Phú Cầu; Ứng Hòa',
    );
    await smoothClick(page, drawer.getByRole('button', { name: /Lưu trải nghiệm/i }));

    await smoothClick(page, drawer.getByRole('button', { name: /Lưu điểm đến/i }));
    await expect(drawer.getByText('Đã lưu thông tin điểm đến')).toBeVisible({ timeout: 10000 });
    await smoothClick(page, drawer.locator('button[aria-label="Đóng"]').first());

    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByRole('heading', { name: /^Lịch trình$/i })).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 4: LỊCH TRÌNH ──
    await showStepBanner(
      page,
      'Bước 5/7 — Soạn lịch trình chi tiết',
      'Thêm chặng, hoạt động chính và mốc giờ khởi hành ngày 1.',
      BADGE,
    );
    await smoothFill(
      page,
      page.locator('input[placeholder*="Dinh Độc Lập"]'),
      'Trung tâm Hà Nội – Làng hương Quảng Phú Cầu',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder*="Khám phá dấu ấn lịch sử"]'),
      'Trải nghiệm làm hương truyền thống và chụp ảnh nghệ thuật',
    );
    await smoothFill(page, page.locator('input[aria-label="Mốc giờ 1"]'), '08:00');
    await smoothFill(
      page,
      page.locator('textarea[placeholder*="Mô tả hoạt động tại mốc này"]'),
      'Đón khách tại điểm tập trung và khởi hành về Quảng Phú Cầu.',
    );
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByRole('heading', { name: /^Lịch khởi hành$/i })).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 5: LỊCH KHỞI HÀNH ──
    await showStepBanner(
      page,
      'Bước 6/7 — Thiết lập thông tin & ngày khởi hành',
      'Chọn giờ 08:00, địa điểm tập trung, phương tiện và mở lịch cuối tuần tháng sau.',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: '08:00', exact: true }));
    await smoothFill(
      page,
      page.locator('textarea[placeholder*="Hội quán Phúc Kiến"]'),
      'Nhà hát Lớn Hà Nội, số 1 Tràng Tiền, Hoàn Kiếm. Có mặt trước 15 phút.',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder*="Xe du lịch 29 chỗ"]'),
      'Xe du lịch 16 chỗ máy lạnh',
    );
    await smoothClick(page, page.locator('button[aria-label="Tháng sau"]'));
    await smoothClick(page, page.getByRole('button', { name: /Chỉ cuối tuần/i }));
    await expect(page.getByText(/Tổng số ngày khởi hành sẽ tạo/i)).toBeVisible();

    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByRole('heading', { name: /Xem lại và gửi duyệt/i })).toBeVisible({ timeout: 10000 });

    // ── BƯỚC 6: XEM LẠI & GỬI KIỂM DUYỆT ──
    await showStepBanner(
      page,
      'Bước 7/7 — Xem lại & gửi tour kiểm duyệt',
      'Tích cam kết bản quyền nội dung và xác nhận gửi duyệt để chuyển sang trạng thái Chờ duyệt.',
      BADGE,
    );
    await expect(page.getByText(TOUR_TITLE).first()).toBeVisible();

    const rightsCheckbox = page.locator('input[type="checkbox"]').last();
    await smoothCheck(page, rightsCheckbox);
    await smoothClick(page, page.getByRole('button', { name: /^Gửi duyệt$/i }));

    const submitConfirm = page.getByRole('alertdialog', { name: /Xác nhận gửi duyệt tour/i });
    await smoothClick(page, submitConfirm.getByRole('button', { name: /Xác nhận gửi duyệt/i }));

    const submittedDialog = page.getByRole('dialog', { name: /Gửi duyệt tour thành công!/i });
    await expect(submittedDialog).toBeVisible({ timeout: 15000 });
    await smoothClick(page, submittedDialog.getByRole('button', { name: /Về danh sách tour/i }));

    await page.waitForURL(/\/provider\/tours$/, { timeout: 15000 });
    const tourRow = page.locator('li', { hasText: TOUR_TITLE }).first();
    await expect(tourRow).toBeVisible({ timeout: 15000 });
    await expect(tourRow.locator('span:visible', { hasText: 'Chờ duyệt' }).first()).toBeVisible();
    await pause(page, 1000);
  });

  // ==========================================================================
  // KỊCH BẢN 2 — UNHAPPY CASE 1 (VALIDATE TÊN TOUR & CHẶN BƯỚC 1)
  // ==========================================================================
  test('Kịch bản 2 (Unhappy Case 1) — Validate tên tour (từ cấm, viết hoa toàn bộ, quá ngắn) & chặn chuyển bước', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 2 / 3 • UNHAPPY CASE (VALIDATE BƯỚC 1)';
    const mock = isLive ? null : createWf02Mock();
    if (mock) await mock.install(page);

    await loginAs(page, { role: 'provider', badge: BADGE });
    await page.goto('/provider/tours');
    await smoothClick(page, page.getByRole('button', { name: /Tạo tour mới/i }));
    await page.waitForURL(/\/provider\/tours\/\d+\/edit/, { timeout: 15000 });

    const titleInput = page.locator('input[placeholder*="Theo chân thợ mộc"]');

    await showStepBanner(
      page,
      'Kiểm tra từ cấm trong tên tour',
      'Nhập từ quảng cáo "rẻ nhất" và xác nhận thông báo lỗi hiển thị ngay khi rời ô.',
      BADGE,
    );
    await smoothFill(page, titleInput, 'Khám phá phố cổ Hà Nội rẻ nhất năm nay');
    await titleInput.blur();
    await expect(page.getByText('Tên tour không được dùng từ "rẻ nhất"')).toBeVisible();

    await showStepBanner(
      page,
      'Kiểm tra tên tour viết hoa toàn bộ',
      'Hệ thống không cho phép đặt tiêu đề viết hoa tất cả các chữ cái.',
      BADGE,
    );
    await smoothFill(page, titleInput, 'KHÁM PHÁ LÀNG GỐM BÁT TRÀNG HÀ NỘI');
    await titleInput.blur();
    await expect(page.getByText('Tên tour không được viết hoa toàn bộ')).toBeVisible();

    await showStepBanner(
      page,
      'Kiểm tra chặn chuyển bước khi thiếu thông tin bắt buộc',
      'Nhập tên ngắn dưới 10 ký tự và bấm Tiếp tục — hệ thống giữ nguyên ở Bước 1.',
      BADGE,
    );
    await smoothFill(page, titleInput, 'Tour ngắn');
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));

    await expect(
      page.getByText(/Vui lòng điền đầy đủ các trường còn thiếu ở bước "Thông tin cơ bản"/i),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: /^Thông tin cơ bản$/i })).toBeVisible();
    await pause(page, 900);
  });

  // ==========================================================================
  // KỊCH BẢN 3 — UNHAPPY CASE 2 (THIẾU NGÀY KHỞI HÀNH & CHƯA TÍCH BẢN QUYỀN)
  // ==========================================================================
  test('Kịch bản 3 (Unhappy Case 2) — Chặn sang bước cuối khi thiếu ngày khởi hành & khóa nút Gửi duyệt khi chưa tích cam kết', async ({
    page,
  }) => {
    const BADGE = 'KỊCH BẢN 3 / 3 • UNHAPPY CASE (LỊCH & CAM KẾT)';
    const seededTour = createAlmostReadyTour(950);
    const mock = isLive ? null : createWf02Mock({ initialTours: [seededTour] });
    if (mock) await mock.install(page);

    await loginAs(page, { role: 'provider', badge: BADGE });
    await page.goto(`/provider/tours/${seededTour.tourId}/edit?step=SCHEDULE`);
    await expect(page.getByRole('heading', { name: /^Lịch khởi hành$/i })).toBeVisible({ timeout: 15000 });

    await showStepBanner(
      page,
      'Bước 1/2 — Chặn sang bước Gửi duyệt khi chưa có ngày khởi hành',
      'Bấm Tiếp tục khi trống thông tin khởi hành → phải hiển thị lỗi và ở lại Bước 5.',
      BADGE,
    );
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));
    await expect(page.getByText(/Cần ít nhất 1 ngày mở bán ở tương lai/i).first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByRole('heading', { name: /^Lịch khởi hành$/i })).toBeVisible();

    // Điền đủ Bước 5 để sang Bước 6
    await smoothClick(page, page.getByRole('button', { name: '08:00', exact: true }));
    await smoothFill(
      page,
      page.locator('textarea[placeholder*="Hội quán Phúc Kiến"]'),
      'Cổng làng gốm Bát Tràng, Gia Lâm, Hà Nội.',
    );
    await smoothFill(
      page,
      page.locator('input[placeholder*="Xe du lịch 29 chỗ"]'),
      'Xe điện tham quan nội khu',
    );
    await smoothClick(page, page.locator('button[aria-label="Tháng sau"]'));
    await smoothClick(page, page.getByRole('button', { name: /Chỉ cuối tuần/i }));
    await smoothClick(page, page.getByRole('button', { name: /Tiếp tục/i }));

    await expect(page.getByRole('heading', { name: /Xem lại và gửi duyệt/i })).toBeVisible({ timeout: 10000 });

    await showStepBanner(
      page,
      'Bước 2/2 — Khóa nút Gửi duyệt khi chưa tích cam kết bản quyền',
      'Xác nhận nút Gửi duyệt chỉ mở khóa sau khi Đối tác tích ô cam kết.',
      BADGE,
    );
    const submitBtn = page.getByRole('button', { name: /^Gửi duyệt$/i });
    const rightsCheckbox = page.locator('input[type="checkbox"]').last();

    await expect(submitBtn).toBeDisabled();
    await smoothCheck(page, rightsCheckbox);
    await expect(submitBtn).toBeEnabled();
    await pause(page, 900);
  });
});
