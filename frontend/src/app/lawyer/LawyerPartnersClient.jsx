"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  FileText,
  Inbox,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  User,
  X,
  XCircle,
} from "lucide-react";
import PaginationBar from "@/components/ui/PaginationBar";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Tooltip } from "@/components/ui";
import DocumentPreviewModal from "@/features/partnerapplication/components/DocumentPreviewModal";
import {
  getLawyerById,
  getLawyerQueue,
  getLawyerStats,
  submitLegalReview,
} from "@/features/partnerapplication/services/partnerApplicationService";
import { formatDateTimeVN } from "@/lib/money";
import { PAGE_SIZE } from "@/lib/pagination";

const LEGAL_TABS = [
  { id: "ALL", label: "Tất cả" },
  { id: "PENDING", label: "Chờ thẩm định" },
  { id: "VALID", label: "Hợp lệ" },
  { id: "INVALID", label: "Không hợp lệ" },
];

const LEGAL_BADGE = {
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  VALID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  INVALID: "bg-rose-50 text-rose-700 border-rose-200",
};

const LEGAL_LABEL = {
  PENDING: "Chờ thẩm định",
  VALID: "Hợp lệ",
  INVALID: "Không hợp lệ",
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

export default function LawyerPartnersClient() {
  const [legalStatus, setLegalStatus] = useState("ALL");
  const [page, setPage] = useState(0);
  const [pageData, setPageData] = useState({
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
  const [notice, setNotice] = useState(null);

  const { confirm, confirmDialog } = useConfirm();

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
      const res = await getLawyerQueue({
        legalStatus: legalStatus && legalStatus !== "ALL" ? legalStatus : undefined,
        page,
        size: PAGE_SIZE,
      });
      setPageData({
        content: res?.content ?? [],
        totalElements: res?.totalElements ?? 0,
        totalPages: res?.totalPages ?? 0,
      });
    } catch (e) {
      setError(getErrorMessage(e, "Không thể tải danh sách hồ sơ cần thẩm định."));
    } finally {
      setLoading(false);
    }
  }, [legalStatus, page]);

  const loadStats = useCallback(async () => {
    try {
      setStats((await getLawyerStats()) ?? {});
    } catch {
      /* thống kê phụ */
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  useEffect(() => {
    (async () => {
      await loadStats();
    })();
  }, [loadStats]);

  const showError = useCallback((msg) => {
    setNotice({ tone: "error", title: "Có lỗi xảy ra", message: msg });
  }, []);

  const rows = useMemo(() => {
    const list = pageData.content ?? [];
    if (!search) return list;
    const kw = search.toLowerCase();
    return list.filter(
      (a) =>
        (a.email ?? "").toLowerCase().includes(kw) ||
        (a.businessName ?? "").toLowerCase().includes(kw) ||
        (a.representativeName ?? "").toLowerCase().includes(kw) ||
        (a.taxCode ?? "").includes(kw) ||
        (a.phone ?? "").includes(kw),
    );
  }, [pageData.content, search]);

  const openDetail = async (id) => {
    setDetailLoading(true);
    setDetail({ id, loading: true });
    try {
      const res = await getLawyerById(id);
      setDetail(res);
    } catch (e) {
      showError(getErrorMessage(e, "Không thể tải hồ sơ thẩm định."));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleVerifyValid = async (app) => {
    const note = await confirm({
      tone: "success",
      icon: "check",
      title: "Xác nhận giấy tờ hợp lệ?",
      subject: app.businessName || app.email,
      description:
        "Kết quả sẽ được gửi thông báo tới Quản trị viên để tiếp tục phê duyệt hồ sơ đối tác. Luật sư không trực tiếp phê duyệt tài khoản.",
      confirmLabel: "Gửi xác nhận hợp lệ",
      cancelLabel: "Hủy bỏ",
      input: {
        label: "Ghi chú cho Quản trị viên (không bắt buộc)",
        placeholder: "Ví dụ: Đã kiểm tra GPKD, giấy phép lữ hành và ký quỹ hợp lệ...",
        required: false,
      },
    });
    if (note === null || note === false) return;

    setActionBusy(true);
    try {
      await submitLegalReview(app.id, {
        valid: true,
        note: typeof note === "string" ? note : "",
      });
      setNotice({
        tone: "success",
        title: "Đã gửi kết quả hợp lệ tới Admin",
        subject: app.businessName || app.email,
        message: "Quản trị viên đã nhận thông báo và có thể tiếp tục phê duyệt hồ sơ này.",
      });
      await Promise.all([load(), loadStats()]);
      if (detail?.id === app.id) openDetail(app.id);
    } catch (e) {
      showError(getErrorMessage(e, "Không thể gửi kết quả thẩm định."));
    } finally {
      setActionBusy(false);
    }
  };

  const handleFlagInvalid = async (app) => {
    const reason = await confirm({
      tone: "danger",
      icon: "reject",
      title: "Báo giấy tờ không hợp lệ",
      subject: app.businessName || app.email,
      description:
        "Lý do không hợp lệ sẽ được gửi tới Quản trị viên để Admin xem và thông báo về cho đối tác sửa lại giấy tờ.",
      confirmLabel: "Gửi báo không hợp lệ",
      cancelLabel: "Hủy bỏ",
      input: {
        label: "Lý do giấy tờ không hợp lệ",
        placeholder: "Ví dụ: Ảnh giấy phép lữ hành bị mờ, mã số thuế không khớp tên doanh nghiệp...",
        required: true,
        defaultValue: "",
      },
    });
    if (!reason) return;

    setActionBusy(true);
    try {
      await submitLegalReview(app.id, { valid: false, note: reason });
      setNotice({
        tone: "danger",
        title: "Đã gửi báo cáo không hợp lệ tới Admin",
        subject: app.businessName || app.email,
        message: "Quản trị viên sẽ xem lý do và gửi thông báo yêu cầu đối tác sửa lại giấy tờ.",
      });
      await Promise.all([load(), loadStats()]);
      if (detail?.id === app.id) openDetail(app.id);
    } catch (e) {
      showError(getErrorMessage(e, "Không thể gửi báo cáo không hợp lệ."));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-white rounded-2xl px-5 py-4 border border-amber-200/80 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg sm:text-xl font-bold text-slate-900">
              <Scale size={20} className="text-amber-700" />
              Quản lý đối tác — Thẩm định pháp lý
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Luật sư chỉ xem Thông tin người đại diện và Thông tin doanh nghiệp để xác minh giấy tờ hợp lệ hay chưa rồi gửi thông báo cho Quản trị viên quyết định duyệt.
            </p>
          </div>
        </div>

        {/* Bộ lọc & Tìm kiếm */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {LEGAL_TABS.map((t) => {
              const count = stats?.[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setLegalStatus(t.id);
                    setPage(0);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    legalStatus === t.id
                      ? "bg-amber-700 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {t.label}
                  {count !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        legalStatus === t.id
                          ? "bg-white/20 text-white"
                          : "bg-white text-slate-600"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Tìm doanh nghiệp, người đại diện, MST..."
                className="h-9 w-64 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-amber-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                load();
                loadStats();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} />
              Làm mới
            </button>
          </div>
        </div>
      </div>

      {/* Bảng danh sách */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex-1 min-h-0 overflow-auto">
          {loading ? (
            <div className="flex h-full min-h-[240px] items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin text-amber-700" />
              Đang tải danh sách hồ sơ...
            </div>
          ) : error ? (
            <div className="flex h-full min-h-[240px] items-center justify-center p-6 text-sm text-rose-600">
              {error}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-sm text-slate-500">
              <Inbox size={22} className="text-slate-300" />
              Không có hồ sơ đối tác nào cần thẩm định ở mục này.
            </div>
          ) : (
            <table className="w-full min-w-[920px] text-sm">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Doanh nghiệp / Cơ sở</th>
                  <th className="px-4 py-3 text-left font-semibold">Người đại diện</th>
                  <th className="px-4 py-3 text-left font-semibold">Loại hình &amp; MST</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Ngày gửi</th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Thẩm định pháp lý</th>
                  <th className="w-[310px] px-4 py-3 text-right font-semibold">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3">
                      <Tooltip content={a.businessName || "—"}>
                        <span className="block max-w-[250px] truncate font-semibold text-slate-900">
                          {a.businessName || "—"}
                        </span>
                      </Tooltip>
                      <div className="mt-0.5 flex max-w-[250px] items-center gap-1 text-xs text-slate-500">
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
                      <div className="mt-0.5 whitespace-nowrap text-xs text-slate-500">
                        MST: {a.taxCode || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                      {formatDateTime(a.submittedAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Tooltip content={a.legalReviewNote || ""}>
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            LEGAL_BADGE[a.legalReviewStatus] || LEGAL_BADGE.PENDING
                          }`}
                        >
                          {LEGAL_LABEL[a.legalReviewStatus] || a.legalReviewStatus}
                        </span>
                      </Tooltip>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openDetail(a.id)}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <FileText size={14} />
                          Xem hồ sơ
                        </button>
                        {a.legalReviewStatus === "PENDING" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleVerifyValid(a)}
                              disabled={actionBusy}
                              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 size={14} />
                              Hợp lệ
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFlagInvalid(a)}
                              disabled={actionBusy}
                              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <XCircle size={14} />
                              Không hợp lệ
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
            totalPages={pageData.totalPages}
            totalElements={pageData.totalElements}
            unit="hồ sơ"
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
        <LawyerApplicationDetailModal
          application={detail}
          loading={detailLoading}
          busy={actionBusy}
          onClose={() => setDetail(null)}
          onVerifyValid={handleVerifyValid}
          onFlagInvalid={handleFlagInvalid}
        />
      )}

      {confirmDialog}
    </div>
  );
}

/* =========================================================================
   MODAL CHI TIẾT CHO LUẬT SƯ — CHỈ 2 NHÓM THÔNG TIN ĐẠI DIỆN & DOANH NGHIỆP
   ========================================================================= */

function SectionCard({ icon: Icon, title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-700 text-white">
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

function DocPreview({ label, url }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Xem ${label}`}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-rose-400 hover:bg-rose-50/70 hover:text-rose-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
      >
        <FileText size={14} className="text-slate-500" />
        {label}
        <span className="ml-1 inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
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

function LawyerApplicationDetailModal({
  application,
  loading,
  busy,
  onClose,
  onVerifyValid,
  onFlagInvalid,
}) {
  const a = application;
  const canReview = a?.status === "PENDING" && a?.legalReviewStatus === "PENDING";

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
            <Tooltip content={a?.businessName || a?.email || "Thẩm định hồ sơ đối tác"}>
              <h3 className="truncate text-lg font-bold text-slate-900">
                {a?.businessName || a?.email || "Thẩm định hồ sơ đối tác"}
              </h3>
            </Tooltip>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>#{a?.id}</span>
              {a?.legalReviewStatus && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    LEGAL_BADGE[a.legalReviewStatus] || LEGAL_BADGE.PENDING
                  }`}
                >
                  {LEGAL_LABEL[a.legalReviewStatus] || a.legalReviewStatus}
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

        {/* Body — CHỈ hiển thị 2 nhóm: Thông tin người đại diện & Thông tin doanh nghiệp */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          {loading || !a || a.loading ? (
            <div className="flex h-[240px] items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 size={18} className="animate-spin text-amber-700" />
              Đang tải hồ sơ...
            </div>
          ) : (
            <div className="space-y-4">
              {a.legalReviewNote && (
                <div
                  className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
                    a.legalReviewStatus === "INVALID"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  <strong>Ghi chú thẩm định gần nhất:</strong> {a.legalReviewNote}
                </div>
              )}

              {/* 1. Thông tin người đại diện */}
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

              {/* 2. Thông tin doanh nghiệp */}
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
            </div>
          )}
        </div>

        {/* Footer */}
        {a && !a.loading && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3">
            <span className="text-xs text-slate-500">
              {canReview
                ? "Luật sư chỉ gửi thông báo tính hợp lệ của giấy tờ cho Admin; chỉ Admin có quyền phê duyệt hồ sơ."
                : "Hồ sơ này đã được thẩm định pháp lý và không thể chỉnh sửa kết quả."}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Đóng
              </button>
              {canReview && (
                <>
                  <button
                    type="button"
                    onClick={() => onFlagInvalid(a)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <XCircle size={14} />
                    Báo không hợp lệ
                  </button>
                  <button
                    type="button"
                    onClick={() => onVerifyValid(a)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={14} />
                    )}
                    Xác nhận hợp lệ
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
