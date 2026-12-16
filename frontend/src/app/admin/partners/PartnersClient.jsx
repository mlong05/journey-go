"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  Eye,
  FileText,
  Landmark,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  History,
  Inbox,
  X,
  XCircle,
  BadgeCheck,
  AlertTriangle,
  Users,
  Wallet,
  Scale,
} from "lucide-react";
import PaginationBar from "@/components/ui/PaginationBar";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Tooltip } from "@/components/ui";
import DocumentPreviewModal from "@/features/partnerapplication/components/DocumentPreviewModal";
import {
  approveApplication,
  getById,
  getQueue,
  getStats,
  rejectApplication,
} from "@/features/partnerapplication/services/partnerApplicationService";
import { getProviderProfiles } from "@/features/providerprofile/services/providerProfileService";
import { formatDateTimeVN } from "@/lib/money";
import { PAGE_SIZE } from "@/lib/pagination";

/* =========================================================================
   HẰNG SỐ & HÀM TRỢ GIÚP
   ========================================================================= */

/**
 * Tab trạng thái trên màn hình làm việc.
 *
 * <p>Không có tab "Nháp": đơn nháp là trạng thái nội bộ khi người đăng ký đang điền, không
 * có ý nghĩa với Admin nên không tách thành tab. Mốc chuyển trạng thái "Nháp → Chờ duyệt"
 * vẫn được giữ nguyên trong Lịch sử kiểm duyệt.
 */
const STATUS_TABS = [
  { id: "ALL", label: "Tất cả" },
  { id: "PENDING", label: "Chờ duyệt" },
  { id: "APPROVED", label: "Đã duyệt" },
  { id: "REJECTED", label: "Bị từ chối" },
];

const STATUS_BADGE = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  DRAFT: "bg-slate-100 text-slate-600 border-slate-200",
};

const STATUS_LABEL = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Bị từ chối",
  DRAFT: "Nháp",
};

const PARTNER_TYPE_LABEL = {
  TRAVEL_AGENCY: "Công ty Lữ hành",
  EXPERIENCE_PROVIDER: "Cơ sở trải nghiệm / Điểm đến",
};

const TRAVEL_SCOPE_LABEL = {
  INTERNATIONAL: "Quốc tế",
  DOMESTIC: "Nội địa",
};

const POSITION_LABEL = {
  OWNER: "Chủ sở hữu",
  DIRECTOR: "Giám đốc",
  MANAGER: "Quản lý",
  LEGAL_REPRESENTATIVE: "Đại diện theo pháp luật",
  AUTHORIZED_EMPLOYEE: "Nhân viên được uỷ quyền",
  OTHER: "Khác",
};

const ACTION_LABEL = {
  SUBMITTED: "Người đăng ký gửi đơn",
  LEGAL_VERIFIED: "Luật sư xác nhận giấy tờ hợp lệ",
  LEGAL_FLAGGED_INVALID: "Luật sư báo giấy tờ không hợp lệ",
  APPROVED: "Quản trị viên phê duyệt",
  REJECTED: "Quản trị viên từ chối",
  RESUBMITTED: "Người đăng ký sửa & gửi lại",
};

const LEGAL_STATUS_BADGE = {
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  VALID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  INVALID: "bg-rose-50 text-rose-700 border-rose-200",
};

const LEGAL_STATUS_LABEL = {
  PENDING: "Chờ luật sư",
  VALID: "Luật sư: Hợp lệ",
  INVALID: "Luật sư: Không hợp lệ",
};

function approveBlockedReason(app) {
  if (!app || app.status !== "PENDING") return "";
  if (app.legalReviewStatus === "INVALID") {
    return "Luật sư báo giấy tờ không hợp lệ — vui lòng gửi thông báo yêu cầu đối tác sửa lại";
  }
  if (app.legalReviewStatus !== "VALID") {
    return "Chờ luật sư xác minh giấy tờ hợp lệ";
  }
  return "";
}

function formatDateTime(value) {
  if (!value) return "—";
  return formatDateTimeVN(value) || "—";
}

function getErrorMessage(err, fallback) {
  return (
    err?.message ||
    err?.data?.message ||
    err?.response?.data?.message ||
    fallback
  );
}

/* =========================================================================
   TRANG QUẢN LÝ ĐỐI TÁC (ADMIN)
   ========================================================================= */

/**
 * Hai LƯỚI XEM của trang "Quản lý đối tác".
 *
 * <p>⚠️ Vì sao phải tách 2 lưới xem? Trước đây trang này CHỈ hiển thị hàng đợi đơn
 * đăng ký (PartnerApplication), trong khi thẻ KPI "Đối tác đang hoạt động" ở trang
 * `/admin` lại đếm hồ sơ đối tác đang bật (ProviderProfile) ⇒ Admin bấm "Xem đối tác"
 * thấy 2 dòng trong khi thẻ KPI ghi 9 ⇒ hai nơi cho hai con số khác nhau ⇒ không ai
 * tin được số liệu nào.
 *
 * <p>⇒ Nay:
 * <ul>
 *   <li>{@code active} — danh sách đối tác đang hoạt động (ProviderProfile, active=true)
 *       ⇒ KHỚP CHÍNH XÁC với con số trên thẻ KPI. ĐÂY LÀ LƯỚI XEM MẶC ĐỊNH.</li>
 *   <li>{@code applications} — hàng đợi duyệt đơn đăng ký (PartnerApplication).</li>
 * </ul>
 */
const VIEW_TABS = [
  { id: "applications", label: "Đơn đăng ký" },
  { id: "active", label: "Đối tác đang hoạt động" },
];

/**
 * LƯỚI XEM MẶC ĐỊNH khi mở trang `/admin/partners` (không có `?tab=`).
 *
 * <p>⚠️ Vì sao mặc định là "active" chứ không phải "applications"?
 * <ul>
 *   <li>Thẻ KPI "Đối tác đang hoạt động" ở trang `/admin` trỏ tới
 *       `/admin/partners?tab=active` và ghi con số đếm {@code ProviderProfile.active}.
 *       Nếu trang mở mặc định ở "applications" thì bấm "Quản lý đối tác" ở sidebar
 *       sẽ ra hàng đợi đơn đăng ký (3 dòng) trong khi KPI ghi 11 ⇒ Admin tưởng
 *       mình mất dữ liệu. ⇒ Mặc định phải là "active" cho hai đường vào khớp nhau.</li>
 *   <li>Hàng đợi đơn đăng ký vẫn truy cập được (qua tab, và qua mục riêng trên
 *       sidebar "Đơn đăng ký đối tác" có badge số việc đang chờ).</li>
 * </ul>
 */
const DEFAULT_VIEW = "active";

/**
 * Chuẩn hoá giá trị `?tab=` thành lưới xem hợp lệ.
 * @param {string|null} tabParam
 * @returns {"active"|"applications"}
 */
function resolveView(tabParam) {
  return tabParam === "applications" ? "applications" : DEFAULT_VIEW;
}

/** Định dạng tỷ lệ hoa hồng (0.2 ⇒ "20%"). */
function formatCommissionRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return `${(n * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

/** Định dạng ngày (không giờ). */
function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN");
}

export default function AdminPartnersPage() {
  // ⚠️ Lưới xem hiện tại đọc từ ?tab=; MẶC ĐỊNH là "active" (đối tác đang hoạt
  // động) — xem `DEFAULT_VIEW` để hiểu vì sao.
  //
  // Thẻ KPI "Đối tác đang hoạt động" ở trang `/admin` trỏ tới
  // `/admin/partners?tab=active` ⇒ cả hai đường vào (KPI + sidebar) đều mở
  // cùng một danh sách ⇒ con số 11 ở KPI khớp đúng với số dòng hiển thị.
  //
  // ⚠️ Dùng mẫu "derive state during render" (như UsersClient.jsx) thay vì
  // setState trong effect ⇒ không bị lint chặn và không render dây chuyền.
  const tabParam = useSearchParams().get("tab");
  const initialView = resolveView(tabParam);
  const [view, setView] = useState(initialView);
  const [appliedTab, setAppliedTab] = useState(initialView);
  if (tabParam !== appliedTab) {
    setAppliedTab(tabParam);
    setView(resolveView(tabParam));
  }

  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(0);
  const [pageData, setPageData] = useState({
    content: [],
    totalElements: 0,
    totalPages: 0,
  });
  // Danh sách đối tác đang hoạt động (ProviderProfile) — tách riêng vì nó là nguồn
  // dữ liệu KHÁC hẳn hàng đợi đơn đăng ký (PartnerApplication).
  const [activeData, setActiveData] = useState({
    content: [],
    totalElements: 0,
    totalPages: 0,
  });
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [search, setSearch] = useState("");

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  // Hộp thông báo giữa màn hình: { tone: "success" | "danger" | "error", title, subject?, message? }.
  const [notice, setNotice] = useState(null);

  const { confirm, confirmDialog } = useConfirm();

  // Debounce từ khoá 400ms → truyền xuống backend (tìm toàn hệ thống)
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(keyword.trim());
      setPage(0);
    }, 400);
    return () => clearTimeout(t);
  }, [keyword]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (view === "active") {
        const res = await getProviderProfiles({ active: true, page, size: PAGE_SIZE });
        setActiveData({
          content: res?.content ?? [],
          totalElements: res?.totalElements ?? 0,
          totalPages: res?.totalPages ?? 0,
        });
        return;
      }
      const res = await getQueue({
        status: status && status !== "ALL" ? status : undefined,
        page,
        size: PAGE_SIZE,
      });
      setPageData({
        content: res?.content ?? [],
        totalElements: res?.totalElements ?? 0,
        totalPages: res?.totalPages ?? 0,
      });
    } catch (e) {
      setError(
        getErrorMessage(
          e,
          view === "active"
            ? "Không thể tải danh sách đối tác đang hoạt động."
            : "Không thể tải danh sách đơn đăng ký.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [view, status, page]);

  const loadStats = useCallback(async () => {
    try {
      setStats((await getStats()) ?? {});
    } catch {
      /* thống kê là thông tin phụ — bỏ qua lỗi */
    }
  }, []);

  useEffect(() => {
    // Gọi trong IIFE bất đồng bộ ⇒ không `setState` đồng bộ trong effect.
    (async () => {
      await load();
    })();
  }, [load]);

  useEffect(() => {
    (async () => {
      await loadStats();
    })();
  }, [loadStats]);

  // Thông báo lỗi — cũng hiện giữa màn hình thay cho toast ở góc.
  const showToast = useCallback((msg) => {
    setNotice({ tone: "error", title: "Có lỗi xảy ra", message: msg });
  }, []);

  const rows = useMemo(() => {
    if (view === "active") {
      const list = activeData.content ?? [];
      if (!search) return list;
      const kw = search.toLowerCase();
      return list.filter(
        (p) =>
          (p?.providerName ?? "").toLowerCase().includes(kw) ||
          (p?.email ?? "").toLowerCase().includes(kw) ||
          (p?.fullName ?? "").toLowerCase().includes(kw),
      );
    }
    const list = pageData.content ?? [];
    if (!search) return list;
    const kw = search.toLowerCase();
    return list.filter(
      (a) =>
        (a.email ?? "").toLowerCase().includes(kw) ||
        (a.businessName ?? "").toLowerCase().includes(kw) ||
        (a.representativeName ?? "").toLowerCase().includes(kw) ||
        (a.phone ?? "").includes(kw),
    );
  }, [view, activeData.content, pageData.content, search]);

  const openDetail = async (id) => {
    setDetailLoading(true);
    setDetail({ id, loading: true });
    try {
      const res = await getById(id);
      setDetail(res);
    } catch (e) {
      showToast(getErrorMessage(e, "Không thể tải chi tiết đơn đăng ký."));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleApprove = async (app) => {
    const ok = await confirm({
      tone: "success",
      icon: "check",
      title: "Phê duyệt hồ sơ đối tác?",
      subject: app.businessName || app.email,
      description:
        "Hệ thống sẽ kiểm tra hồ sơ, tạo hoặc nâng cấp tài khoản thành " +
        "Đối tác cung cấp nội dung, cấp hồ sơ đối tác cùng ví và gửi email thiết lập mật khẩu cho người đại diện.",
      confirmLabel: "Phê duyệt",
      cancelLabel: "Hủy bỏ",
    });
    if (!ok) return;

    setActionBusy(true);
    try {
      const res = await approveApplication(app.id, null);
      setNotice({
        tone: "success",
        title: "Phê duyệt thành công",
        subject: app.businessName || app.email,
        message: res?.message || "Đã phê duyệt hồ sơ đối tác.",
      });
      await Promise.all([load(), loadStats()]);
      if (detail?.id === app.id) openDetail(app.id);
    } catch (e) {
      showToast(getErrorMessage(e, "Không thể phê duyệt hồ sơ."));
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (app) => {
    const isFlaggedInvalid = app?.legalReviewStatus === "INVALID";
    const reason = await confirm({
      tone: "danger",
      icon: "reject",
      title: isFlaggedInvalid
        ? "Gửi thông báo yêu cầu sửa giấy tờ"
        : "Từ chối hồ sơ đối tác",
      subject: app.businessName || app.email,
      description: isFlaggedInvalid
        ? "Luật sư đã báo giấy tờ không hợp lệ. Lý do bên dưới sẽ được gửi về email để đối tác sửa lại và nộp lại hồ sơ."
        : "Lý do từ chối là bắt buộc và sẽ được gửi kèm email thông báo cho người đại diện. Người đăng ký có thể sửa và gửi lại hồ sơ.",
      confirmLabel: isFlaggedInvalid ? "Gửi thông báo từ chối" : "Từ chối",
      cancelLabel: "Hủy bỏ",
      input: {
        label: isFlaggedInvalid ? "Nội dung thông báo gửi đối tác" : "Lý do từ chối",
        placeholder: "Ví dụ: Giấy phép lữ hành chưa hợp lệ, thiếu chữ ký quỹ...",
        required: true,
        defaultValue: isFlaggedInvalid ? app.legalReviewNote || "" : "",
      },
    });
    if (!reason) return;

    setActionBusy(true);
    try {
      await rejectApplication(app.id, reason);
      setNotice({
        tone: "danger",
        title: "Đã từ chối",
        subject: app.businessName || app.email,
      });
      await Promise.all([load(), loadStats()]);
      if (detail?.id === app.id) openDetail(app.id);
    } catch (e) {
      showToast(getErrorMessage(e, "Không thể từ chối hồ sơ."));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    // ⚠️ LAYOUT KHÔNG CUỘN NGOÀI CÙNG (giống /admin/finance):
    //   `flex-1 min-h-0` ⇒ trang chiếm đúng phần chiều cao còn lại của khung chứa;
    //   `overflow-hidden` ⇒ không có thanh cuộn window trên màn lớn;
    //   chỉ vùng BẢNG bên trong (`overflow-auto`) mới cuộn.
    // ⇒ Admin không phải cuộn cả trang để tìm bảng — tiêu đề cột luôn nhìn thấy.
    <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-white rounded-2xl px-5 py-4 border border-slate-200/90 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Quản lý đối tác
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {view === "active"
                ? "Danh sách hồ sơ đối tác đang hoạt động — cùng nguồn số liệu với thẻ KPI " +
                  "“Đối tác đang hoạt động” ở trang Tổng quan."
                : "Xem hồ sơ đăng ký, phê duyệt hoặc từ chối kèm lý do — mọi thao tác đều được " +
                  "ghi nhận vào lịch sử kiểm duyệt."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Chuyển lưới xem — nằm trong header để luôn thấy, kể cả khi bảng rỗng.
                ⚠️ Tab "Đơn đăng ký" mang BADGE số đơn đang chờ duyệt ⇒ vì lưới xem
                mặc định là "Đối tác đang hoạt động", badge là đường duy nhất để
                Admin biết còn bao nhiêu hồ sơ đang chờ xét duyệt. */}
            <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
              {VIEW_TABS.map((t) => {
                const pendingApps = Number(stats?.PENDING ?? 0);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setView(t.id);
                      setPage(0);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      view === t.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    {t.id === "active" ? (
                      <Users size={13} className="shrink-0" />
                    ) : (
                      <FileText size={13} className="shrink-0" />
                    )}
                    {t.label}
                    {t.id === "applications" && pendingApps > 0 && (
                      <span
                        className={`ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${
                          view === t.id
                            ? "bg-white/20 text-white"
                            : "bg-amber-100 text-amber-700"
                        }`}
                        title={`${pendingApps} hồ sơ đang chờ duyệt`}
                      >
                        {pendingApps}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                load();
                loadStats();
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              Làm mới
            </button>
          </div>
        </div>

        {/* Thẻ thống kê — CHỈ hiện ở lưới xem "Đơn đăng ký" (theo trạng thái đơn).
            Lưới xem "Đối tác đang hoạt động" dùng bảng + phân trang nên không có
            thẻ trạng thái ở đây. */}
        {view === "applications" && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setStatus(t.id);
                  setPage(0);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  status === t.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <span
                  className={`block text-[11px] font-medium ${
                    status === t.id ? "text-white/70" : "text-slate-500"
                  }`}
                >
                  {t.label}
                </span>
                <span className="block text-lg font-bold">
                  {t.id === "ALL"
                    ? STATUS_TABS.filter((x) => x.id !== "ALL").reduce(
                        (sum, x) => sum + Number(stats?.[x.id] ?? 0),
                        0,
                      )
                    : stats?.[t.id] ?? 0}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bộ lọc */}
      <div className="shrink-0 flex flex-wrap items-center gap-3 bg-white rounded-2xl px-5 py-3 border border-slate-200/90 shadow-2xs">
        {view === "applications" && (
          <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setStatus(t.id);
                  setPage(0);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  status === t.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={
              view === "active"
                ? "Tìm theo tên đối tác, email, người đại diện..."
                : "Tìm theo tên doanh nghiệp, email, người đại diện..."
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white focus:ring-4 focus:ring-slate-200/60"
          />
        </div>
      </div>

      {/* Bảng */}
      <div className="flex-1 min-h-0 overflow-hidden bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col">
        <div className="flex-1 min-h-0 overflow-auto">
          {loading ? (
            <div className="flex h-full min-h-[240px] items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin" />
              {view === "active"
                ? "Đang tải danh sách đối tác đang hoạt động..."
                : "Đang tải danh sách đơn đăng ký..."}
            </div>
          ) : error ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-sm text-rose-600">
              <AlertTriangle size={20} />
              {error}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-sm text-slate-500">
              <Inbox size={22} className="text-slate-300" />
              {view === "active"
                ? "Không có đối tác đang hoạt động nào."
                : "Không có đơn đăng ký nào ở trạng thái này."}
            </div>
          ) : view === "active" ? (
            /* ══ Bảng ĐỐI TÁC ĐANG HOẠT ĐỘNG (ProviderProfile) ══
               ⚠️ Cùng nguồn với KPI "Đối tác đang hoạt động" ở trang /admin
               ⇒ số trên thẻ KPI = số dòng trong bảng này. */
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Tên đối tác</th>
                  <th className="px-4 py-3 text-left font-semibold">Người đại diện</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                    Hoa hồng
                  </th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Ngày tạo</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3">
                      <Tooltip content={p.providerName || "—"}>
                        <span className="block max-w-[280px] truncate font-semibold text-slate-900">
                          {p.providerName || "—"}
                        </span>
                      </Tooltip>
                      <div className="mt-0.5 flex max-w-[280px] items-center gap-1 text-xs text-slate-500">
                        <Mail size={12} className="shrink-0" />
                        <span className="truncate">{p.email || "—"}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="whitespace-nowrap text-slate-800">
                        {p.fullName || "—"}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-xs text-slate-500">
                        <Wallet size={12} className="shrink-0" />
                        {p.hasWallet ? "Đã có ví" : "Chưa có ví"}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {formatCommissionRate(p.commissionRate)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                      {formatDate(p.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.active
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-600 border-slate-200"
                        }`}
                      >
                        {p.active ? "Đang hoạt động" : "Tạm ngưng"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Doanh nghiệp / Cơ sở</th>
                  <th className="px-4 py-3 text-left font-semibold">Người đại diện</th>
                  <th className="px-4 py-3 text-left font-semibold">Loại hình</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Ngày gửi</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Thẩm định pháp lý</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Trạng thái</th>
                  <th className="w-[290px] px-4 py-3 text-right font-semibold">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3">
                      <Tooltip content={a.businessName || "—"}>
                        <span className="block max-w-[260px] truncate font-semibold text-slate-900">
                          {a.businessName || "—"}
                        </span>
                      </Tooltip>
                      <div className="mt-0.5 flex max-w-[260px] items-center gap-1 text-xs text-slate-500">
                        <Mail size={12} className="shrink-0" />
                        <span className="truncate">{a.email}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="whitespace-nowrap text-slate-800">{a.representativeName || "—"}</div>
                      <div className="mt-0.5 whitespace-nowrap text-xs text-slate-500">
                        {POSITION_LABEL[a.representativePosition] || a.representativePosition || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div className="whitespace-nowrap">
                        {PARTNER_TYPE_LABEL[a.partnerType] || a.partnerType || "—"}
                      </div>
                      {a.travelScope && (
                        <div className="mt-0.5 whitespace-nowrap text-xs text-slate-500">
                          {TRAVEL_SCOPE_LABEL[a.travelScope] || a.travelScope}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                      {formatDateTime(a.submittedAt)}
                    </td>
                    <td className="px-4 py-3">
                      {a.status === "DRAFT" ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        <Tooltip content={a.legalReviewNote || approveBlockedReason(a)}>
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              LEGAL_STATUS_BADGE[a.legalReviewStatus] || LEGAL_STATUS_BADGE.PENDING
                            }`}
                          >
                            {LEGAL_STATUS_LABEL[a.legalReviewStatus] || "Chờ luật sư"}
                          </span>
                        </Tooltip>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE[a.status] || STATUS_BADGE.DRAFT
                        }`}
                      >
                        {STATUS_LABEL[a.status] || a.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openDetail(a.id)}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <FileText size={14} />
                          Chi tiết
                        </button>
                        {a.status === "PENDING" && (
                          <>
                            <Tooltip content={approveBlockedReason(a)}>
                              <button
                                type="button"
                                onClick={() => handleApprove(a)}
                                disabled={actionBusy || a.legalReviewStatus !== "VALID"}
                                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <CheckCircle2 size={14} />
                                Duyệt
                              </button>
                            </Tooltip>
                            <button
                              type="button"
                              onClick={() => handleReject(a)}
                              disabled={actionBusy}
                              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <XCircle size={14} />
                              {a.legalReviewStatus === "INVALID" ? "Gửi sửa" : "Từ chối"}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {!loading && !error && rows.length > 0 && (
          <PaginationBar
            page={page}
            totalPages={
              view === "active" ? activeData.totalPages : pageData.totalPages
            }
            totalElements={
              view === "active" ? activeData.totalElements : pageData.totalElements
            }
            unit={view === "active" ? "đối tác" : "đơn đăng ký"}
            onChange={setPage}
          />
        )}
      </div>

      {notice && (
        <div
          className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setNotice(null)}
          role="alertdialog"
          aria-modal="true"
          aria-label={notice.title}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ring-8 ${
                notice.tone === "success"
                  ? "bg-emerald-50 text-emerald-600 ring-emerald-100"
                  : notice.tone === "danger"
                    ? "bg-rose-50 text-rose-600 ring-rose-100"
                    : "bg-amber-50 text-amber-600 ring-amber-100"
              }`}
            >
              {notice.tone === "success" ? (
                <CheckCircle2 size={30} />
              ) : notice.tone === "danger" ? (
                <XCircle size={30} />
              ) : (
                <AlertTriangle size={30} />
              )}
            </div>
            <h3 className="mt-5 text-lg font-bold text-slate-900">{notice.title}</h3>
            {notice.subject && (
              <p className="mt-1 text-sm font-semibold text-slate-700">{notice.subject}</p>
            )}
            {notice.message && (
              <p className="mt-2 text-xs leading-relaxed text-slate-500">{notice.message}</p>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => setNotice(null)}
              className="mt-6 inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-6 text-xs font-bold text-white hover:bg-slate-800"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {detail && (
        <PartnerApplicationDetailModal
          application={detail}
          loading={detailLoading}
          busy={actionBusy}
          onClose={() => setDetail(null)}
          onApprove={handleApprove}
          onReject={handleReject}
        />
      )}

      {confirmDialog}
    </div>
  );
}

/* =========================================================================
   MODAL CHI TIẾT HỒ SƠ — 4 GIAI ĐOẠN
   ========================================================================= */

function SectionCard({ icon: Icon, title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
          <Icon size={14} />
        </span>
        {title}
      </h4>
      {children}
    </section>
  );
}

function Field({ label, value, icon: Icon }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </dt>
      <dd className="mt-0.5 flex items-start gap-1.5 text-sm text-slate-800 break-words">
        {Icon && <Icon size={14} className="mt-0.5 shrink-0 text-slate-400" />}
        <span>{value || "—"}</span>
      </dd>
    </div>
  );
}

function DocLink({ label, url }) {
  if (!url) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700">
        <AlertTriangle size={11} /> Thiếu: {label}
      </span>
    );
  }
  return <DocPreview label={label} url={url} />;
}

/** Chip giấy tờ: bấm vào để xem ngay trong trang (ảnh hoặc PDF). */
function DocPreview({ label, url }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Xem ${label}`}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <FileText size={14} className="text-slate-500" />
        {label}
        <span className="ml-1 inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
          <Eye size={11} /> Xem
        </span>
      </button>

      <DocumentPreviewModal
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        url={url}
      />
    </>
  );
}

function PartnerApplicationDetailModal({
  application,
  loading,
  busy,
  onClose,
  onApprove,
  onReject,
}) {
  const a = application;
  const isPending = a?.status === "PENDING";

  return (
    <div className="fixed inset-0 z-[350] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-slate-50 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <Tooltip content={a?.businessName || a?.email || "Chi tiết đơn đăng ký"}>
              <h3 className="truncate text-lg font-bold text-slate-900">
                {a?.businessName || a?.email || "Chi tiết đơn đăng ký"}
              </h3>
            </Tooltip>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>#{a?.id}</span>
              {a?.status && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    STATUS_BADGE[a.status] || STATUS_BADGE.DRAFT
                  }`}
                >
                  {STATUS_LABEL[a.status] || a.status}
                </span>
              )}
              <span>Gửi lúc {formatDateTime(a?.submittedAt)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          {loading || !a || a.loading ? (
            <div className="flex h-[240px] items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin" />
              Đang tải hồ sơ...
            </div>
          ) : (
            <div className="space-y-4">
              {/* Giai đoạn 1 */}
              <SectionCard icon={User} title="Thông tin người đại diện">
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Field label="Email" value={a.email} icon={Mail} />
                  <Field label="Số điện thoại" value={a.phone} icon={Phone} />
                  <Field label="Họ tên" value={a.representativeName} />
                  <Field
                    label="Chức vụ"
                    value={
                      POSITION_LABEL[a.representativePosition] ||
                      a.representativePosition
                    }
                  />
                  <Field
                    label="Email đã xác minh"
                    value={a.emailVerified ? "Có" : "Chưa"}
                    icon={ShieldCheck}
                  />
                </dl>
              </SectionCard>

              {/* Giai đoạn 2 */}
              <SectionCard icon={Building2} title="Thông tin doanh nghiệp">
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Field label="Tên doanh nghiệp / Cơ sở" value={a.businessName} />
                  <Field
                    label="Loại hình đối tác"
                    value={PARTNER_TYPE_LABEL[a.partnerType] || a.partnerType}
                  />
                  <Field
                    label="Phạm vi lữ hành"
                    value={
                      a.travelScope
                        ? TRAVEL_SCOPE_LABEL[a.travelScope] || a.travelScope
                        : "Không áp dụng"
                    }
                  />
                  <Field label="Mã số thuế" value={a.taxCode} />
                  <Field
                    label="Thông tin đăng ký kinh doanh"
                    value={a.businessRegistrationInfo}
                  />
                  <Field label="Phạm vi hoạt động" value={a.businessScope} />
                  <Field
                    label="Địa chỉ trụ sở"
                    value={[a.addressDetail, a.ward, a.province]
                      .filter(Boolean)
                      .join(", ")}
                    icon={MapPin}
                  />
                </dl>

                <p className="mt-5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  Giấy tờ đính kèm
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <DocLink label="Giấy phép hoạt động" url={a.operationLicenseUrl} />
                  <DocLink
                    label="Giấy đăng ký kinh doanh"
                    url={a.businessRegistrationUrl}
                  />
                  {a.partnerType === "TRAVEL_AGENCY" && (
                    <>
                      <DocLink
                        label="Giấy phép lữ hành"
                        url={a.travelLicenseUrl}
                      />
                      <DocLink label="Giấy ký quỹ" url={a.signatureDocumentUrl} />
                    </>
                  )}
                </div>
              </SectionCard>

              {/* Giai đoạn 3 */}
              <SectionCard icon={Landmark} title="Thông tin thanh toán">
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Field label="Ngân hàng thụ hưởng" value={a.bankName} />
                  <Field label="Số tài khoản" value={a.bankAccountNumber} />
                  <Field label="Tên chủ tài khoản" value={a.bankAccountHolder} />
                </dl>
              </SectionCard>

              {/* Giai đoạn 4 */}
              <SectionCard icon={ShieldCheck} title="Xác nhận & Điều khoản">
                <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { ok: a.confirmedAuthority, label: "Thẩm quyền đại diện" },
                    { ok: a.agreedPartnerTerms, label: "Điều khoản hợp tác" },
                    {
                      ok: a.agreedPrivacyPolicy,
                      label: "Chính sách dữ liệu cá nhân",
                    },
                  ].map((c) => (
                    <li
                      key={c.label}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        c.ok
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-rose-200 bg-rose-50 text-rose-700"
                      }`}
                    >
                      {c.ok ? (
                        <CheckCircle2 size={14} />
                      ) : (
                        <XCircle size={14} />
                      )}
                      {c.label}
                    </li>
                  ))}
                </ul>
              </SectionCard>

              {/* Kết quả thẩm định pháp lý (Luật sư) */}
              <SectionCard icon={Scale} title="Kết quả thẩm định pháp lý (Luật sư)">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      LEGAL_STATUS_BADGE[a.legalReviewStatus] || LEGAL_STATUS_BADGE.PENDING
                    }`}
                  >
                    {LEGAL_STATUS_LABEL[a.legalReviewStatus] || "Chờ luật sư"}
                  </span>
                  {a.legalReviewerName && (
                    <span>
                      Luật sư: <strong>{a.legalReviewerName}</strong>
                    </span>
                  )}
                  {a.legalReviewedAt && (
                    <span>· Lúc {formatDateTime(a.legalReviewedAt)}</span>
                  )}
                </div>
                {a.legalReviewNote ? (
                  <p
                    className={`mt-2.5 rounded-xl border px-3 py-2 text-sm ${
                      a.legalReviewStatus === "INVALID"
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    <strong>
                      {a.legalReviewStatus === "INVALID"
                        ? "Lý do không hợp lệ:"
                        : "Ghi chú từ luật sư:"}
                    </strong>{" "}
                    {a.legalReviewNote}
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    {a.legalReviewStatus === "VALID"
                      ? "Luật sư đã xác nhận giấy tờ hợp lệ. Bạn có thể phê duyệt hồ sơ."
                      : "Đang chờ luật sư kiểm tra Thông tin người đại diện & Thông tin doanh nghiệp."}
                  </p>
                )}
              </SectionCard>

              {/* Kết quả xử lý */}
              {(a.rejectionReason || a.reviewNote) && (
                <SectionCard icon={AlertTriangle} title="Kết quả xử lý">
                  {a.rejectionReason && (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                      <strong>Lý do từ chối:</strong> {a.rejectionReason}
                    </p>
                  )}
                  {a.reviewNote && (
                    <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      <strong>Ghi chú:</strong> {a.reviewNote}
                    </p>
                  )}
                </SectionCard>
              )}

              {/* Lịch sử kiểm duyệt */}
              <SectionCard icon={History} title="Lịch sử kiểm duyệt">
                {(!a.history || a.history.length === 0) ? (
                  <p className="text-sm text-slate-500">Chưa có thao tác nào được ghi nhận.</p>
                ) : (
                  <ol className="space-y-2">
                    {a.history.map((h) => (
                      <li
                        key={h.id}
                        className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                          <ChevronRight size={13} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-slate-800">
                            {ACTION_LABEL[h.action] || h.action}
                          </p>
                          <p className="text-xs text-slate-500">
                            {h.actorName || "Hệ thống"} · {formatDateTime(h.createdAt)}
                            {h.statusBefore && h.statusAfter
                              ? ` · ${STATUS_LABEL[h.statusBefore] || h.statusBefore} → ${
                                  STATUS_LABEL[h.statusAfter] || h.statusAfter
                                }`
                              : ""}
                          </p>
                          {h.reason && (
                            <p className="mt-1 text-xs text-slate-600 italic">“{h.reason}”</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </SectionCard>
            </div>
          )}
        </div>

        {/* Footer */}
        {a && !a.loading && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3">
            <span className="text-xs text-slate-500">
              {isPending
                ? "Hồ sơ đang chờ duyệt — hãy kiểm tra kỹ trước khi quyết định."
                : `Đã xử lý lúc ${formatDateTime(a.reviewedAt)}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Đóng
              </button>
              {isPending && (
                <>
                  <button
                    type="button"
                    onClick={() => onReject(a)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <XCircle size={14} />
                    {a.legalReviewStatus === "INVALID"
                      ? "Gửi note yêu cầu sửa"
                      : "Từ chối"}
                  </button>
                  <Tooltip content={approveBlockedReason(a)}>
                    <button
                      type="button"
                      onClick={() => onApprove(a)}
                      disabled={busy || a.legalReviewStatus !== "VALID"}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                      Phê duyệt
                    </button>
                  </Tooltip>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}