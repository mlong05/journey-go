"use client";

/**
 * ProviderPassengerChangeRequests — màn "Xét duyệt đổi hành khách" của ĐỐI TÁC.
 *
 * ⚠️ Vì sao cần màn riêng?
 * Trước đây yêu cầu đổi hành khách chỉ hiện trong chi tiết từng đơn ở tab
 * "Theo đơn" (/provider/bookings) ⇒ đối tác phải mở từng đơn mới thấy ⇒ dễ bỏ sót
 * yêu cầu đang chờ ⇒ khách chờ mãi không được xử lý.
 * Màn này gom TẤT CẢ yêu cầu của các tour đối tác tạo vào một danh sách, có bộ lọc
 * trạng thái + tour, kèm nút Duyệt / Từ chối (từ chối bắt buộc nhập lý do).
 *
 * ── PHONG CÁCH TRÌNH BÀY ──
 * Theo đúng kiểu "Yêu cầu hoàn tiền" của Admin (/admin/refunds):
 *   • Panel có tiêu đề + thanh bộ lọc/tìm kiếm ở góc phải,
 *   • bảng có tiêu đề cột DÍNH (sticky thead) khi cuộn,
 *   • cột "Thao tác" gồm các nút XẾP DỌC, mỗi nút một dòng, thẳng đứng,
 *   • chi tiết yêu cầu mở trong MODAL (ModalShell), không trải dài trong bảng.
 *
 * Luồng backend:
 *  - GET /provider/bookings/change-requests?status=&tourId=&page=&size=
 *      → danh sách yêu cầu (mỗi dòng kèm lô hành khách + chênh lệch giá).
 *  - POST /bookings/{bookingId}/change-requests/{changeId}/approve
 *  - POST /bookings/{bookingId}/change-requests/{changeId}/reject?reason=
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Eye,
  FileCheck,
  History,
  Loader2,
  RefreshCw,
  Search,
  UserCog,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  Empty,
  ErrorBox,
  Loading,
  ModalShell,
  Pagination,
  Panel,
  StatusPill,
} from "@/components/admin/AdminUI";
import { PAGE_SIZE } from "@/lib/pagination";
import { formatDateTimeVN, formatLocalDate, formatVND } from "@/lib/money";
import {
  approvePassengerChange,
  getProviderPassengerChanges,
  rejectPassengerChange,
} from "@/features/booking/services/passengerService";
import PassengerChangeRefundPolicy from "@/features/booking/components/PassengerChangeRefundPolicy";
import { providerTourService } from "@/features/tourwizard/services/providerTourService";

/**
 * Class DÙNG CHUNG cho mọi nút trong cột "Thao tác".
 *
 * ⚠️ Vì sao? Các nút ("Chi tiết", "Duyệt", "Từ chối") có độ dài chữ khác nhau ⇒ nếu
 * để `px` tự do thì nút to nút nhỏ lệch nhau, nhìn rất lộn xộn. Ép `w-full` (kế thừa
 * bề rộng cột) + `justify-center` ⇒ TẤT CẢ nút BẰNG NHAU, xếp THẲNG ĐỨNG.
 */
const ACTION_BTN_CLASS =
  "inline-flex h-7 w-full items-center justify-center gap-1 whitespace-nowrap rounded-md text-[11px] font-semibold transition-colors";

/**
 * Bảng màu của các nút trong cột "Thao tác".
 *
 * ── Nguyên tắc thiết kế ──
 * Tất cả nút dùng CHUNG một hệ nền trung tính (nền trắng / viền xám nhạt) và chỉ
 * khác nhau ở MÀU CHỮ (accent) ⇒ nhìn đồng bộ, không "chói".
 *   • "Chi tiết" — hành động xem (trung tính)   → xám đậm
 *   • "Duyệt"    — hành động chính (nhấn mạnh)  → xanh dương
 *   • "Từ chối"  — hành động cảnh báo            → hồ phách
 */
const ACTION_BTN_TONE = {
  neutral:
    "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800",
  primary:
    "border border-sky-600 bg-sky-50 text-sky-700 hover:border-sky-700 hover:bg-sky-100",
  warning:
    "border border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-300 hover:bg-amber-100",
};

/** Trạng thái yêu cầu đổi hành khách (enum `PassengerChangeStatus` ở backend). */
const STATUS_META = {
  PENDING: { label: "Chờ duyệt" },
  APPROVED: { label: "Đã duyệt" },
  REJECTED: { label: "Đã từ chối" },
  CANCELLED: { label: "Khách đã hủy" },
};

const STATUS_FILTERS = [
  { value: "PENDING", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "REJECTED", label: "Đã từ chối" },
  { value: "CANCELLED", label: "Khách đã hủy" },
  { value: "", label: "Tất cả trạng thái" },
];

/**
 * (SPAM-01) Ngưỡng cảnh báo khi khách gửi NHIỀU yêu cầu đổi hành khách cho cùng
 * một đơn. Từ ngưỡng này trở lên ⇒ nghi vấn spam / trục lợi (lặp lại yêu cầu để
 * ép giảm giá rồi hoàn tiền) ⇒ đối tác nên cân nhắc TỪ CHỐI.
 */
const SPAM_ALERT_THRESHOLD = 2;

/**
 * (SPAM-01) Badge hiển thị số lần khách đã gửi yêu cầu đổi hành khách cho đơn này.
 *
 * ⚠️ Vì sao cần?
 * Khách gửi hàng loạt yêu cầu đổi hành khách (lặp lại nhiều lần để ép giảm giá
 * rồi hoàn tiền) là dấu hiệu trục lợi ⇒ đối tác cần thấy ngay "đơn này khách đã
 * gửi N yêu cầu" để quyết định duyệt hay từ chối.
 *
 * @param {{ total: number, pending: number, rejected: number }} stats
 * @param {{ size?: "sm"|"md", showDetail?: boolean }} options
 */
function ChangeCountBadge({ total, pending, rejected, size = "sm", showDetail = false }) {
  const count = Number(total ?? 0);
  if (!count) return null;
  const isSpam = count >= SPAM_ALERT_THRESHOLD;
  const tone = isSpam
    ? "bg-rose-100 text-rose-700 border-rose-200"
    : "bg-slate-100 text-slate-600 border-slate-200";
  const pad = size === "md" ? "px-2.5 py-1 text-[11px]" : "px-2 py-0.5 text-[10px]";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-bold ${tone} ${pad}`}
      title={
        showDetail
          ? `Đơn này khách đã gửi ${count} yêu cầu đổi hành khách` +
            (pending ? ` (${pending} đang chờ xử lý)` : "") +
            (rejected ? ` (${rejected} đã bị từ chối)` : "")
          : `Yêu cầu lần thứ ${count} của đơn này`
      }
    >
      {isSpam && <AlertTriangle size={size === "md" ? 12 : 10} />}
      Lần {count}
      {showDetail && (
        <span className="font-medium opacity-80">
          ({pending ? `${pending} chờ` : "0 chờ"}
          {rejected ? ` · ${rejected} bị từ chối` : ""})
        </span>
      )}
    </span>
  );
}

const GUEST_LABELS = {
  ADULT: "Người lớn",
  CHILD: "Trẻ em",
  TODDLER: "Trẻ nhỏ",
  INFANT: "Em bé",
};

const pageContent = (data) => (Array.isArray(data) ? data : (data?.content ?? []));

/**
 * Đọc JSON snapshot hành khách (oldData / newData) — backend lưu chuỗi JSON.
 * Trả về object rỗng nếu dữ liệu lỗi ⇒ không làm hỏng cả danh sách.
 */
function parseSnapshot(json) {
  if (!json) return null;
  try {
    return typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    return null;
  }
}

export default function ProviderPassengerChangeRequests() {
  const [status, setStatus] = useState("PENDING");
  const [tourId, setTourId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  /** Từ khoá đã áp dụng (sau debounce) — lọc ở phía client. */
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [tours, setTours] = useState([]);
  const [notice, setNotice] = useState("");
  /** Lỗi phát sinh khi duyệt/từ chối (tách khỏi lỗi tải danh sách). */
  const [actionError, setActionError] = useState("");
  /** ID yêu cầu đang xử lý (disable nút trong lúc gọi API). */
  const [busyId, setBusyId] = useState(null);
  /** Yêu cầu đang xem chi tiết trong modal. */
  const [detailRow, setDetailRow] = useState(null);
  /** Yêu cầu đang chờ nhập lý do từ chối (modal từ chối). */
  const [rejectingRow, setRejectingRow] = useState(null);
  /** Lý do từ chối đang nhập. */
  const [rejectReason, setRejectReason] = useState("");
  const [pageData, setPageData] = useState({
    content: [],
    totalElements: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Danh sách tour của đối tác cho bộ lọc.
  useEffect(() => {
    let cancelled = false;
    const fetchAll = async () => {
      const collected = [];
      let p = 0;
      let total = 1;
      do {
        const data = await providerTourService.list({ page: p, size: 100 });
        if (cancelled) return;
        collected.push(...pageContent(data));
        total = data?.totalPages ?? 1;
        p += 1;
      } while (p < total && p < 20);
      if (!cancelled) setTours(collected);
    };
    fetchAll().catch(() => {
      if (!cancelled) setTours([]);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce 400ms + về trang đầu khi từ khoá đổi — tránh gõ mỗi ký tự.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async () => {
      setLoading(true);
      setError("");
      try {
        const data = await getProviderPassengerChanges({
          status: status || undefined,
          tourId: tourId || undefined,
          page,
          size: PAGE_SIZE,
        });
        setPageData({
          content: pageContent(data),
          totalElements: data?.totalElements ?? 0,
          totalPages: data?.totalPages ?? 0,
        });
      } catch (err) {
        setError(err?.message || "Không thể tải danh sách yêu cầu đổi hành khách.");
      } finally {
        setLoading(false);
      }
    },
    [status, tourId, page],
  );

  useEffect(() => {
    // `queueMicrotask` để không gọi setState đồng bộ trong thân effect
    // (tránh cascading render — xem convention của các trang admin khác).
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const refresh = () => {
    setNotice("");
    setActionError("");
    load();
  };

  /** Duyệt yêu cầu — áp dụng toàn bộ lô hành khách. */
  const handleApprove = async (row) => {
    setBusyId(row.id);
    setActionError("");
    setNotice("");
    try {
      await approvePassengerChange(row.bookingId, row.id);
      const delta = Number(row.priceDelta ?? 0);
      setNotice(
        delta < 0
          ? `Đã duyệt yêu cầu đổi hành khách của đơn ${row.bookingCode}. ` +
            `Yêu cầu hoàn tiền phần giảm giá đã được chuyển sang quản trị viên xét duyệt.`
          : `Đã duyệt yêu cầu đổi hành khách của đơn ${row.bookingCode}.`,
      );
      load();
    } catch (err) {
      setActionError(err?.message || "Không duyệt được yêu cầu.");
    } finally {
      setBusyId(null);
    }
  };

  /** Từ chối yêu cầu — bắt buộc có lý do (gửi kèm cho khách qua thông báo). */
  const handleReject = async (row) => {
    const reason = rejectReason.trim();
    if (!reason) return;
    setBusyId(row.id);
    setActionError("");
    setNotice("");
    try {
      await rejectPassengerChange(row.bookingId, row.id, reason);
      setNotice(`Đã từ chối yêu cầu đổi hành khách của đơn ${row.bookingCode}.`);
      setRejectingRow(null);
      setRejectReason("");
      load();
    } catch (err) {
      setActionError(err?.message || "Không từ chối được yêu cầu.");
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = useMemo(
    () => (status === "PENDING" ? pageData.totalElements : null),
    [status, pageData.totalElements],
  );

  /**
   * Tìm kiếm được thực hiện ở PHÍA CLIENT trên trang đang xem — backend chưa hỗ trợ
   * tham số `search` cho endpoint này.
   */
  const filtered = useMemo(() => {
    const rows = pageData.content ?? [];
    const q = search.toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r?.bookingCode, r?.tourTitle, r?.touristName, r?.passengerName, r?.tourId]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [pageData.content, search]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3">
      {/*
        ⚠️ Thông báo / lỗi đặt RIÊNG ngoài Panel (giống trang admin) — để khi có
        thông báo, bảng vẫn giữ nguyên chiều cao và không bị đẩy lệch.
      */}
      {actionError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {actionError}
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> {notice}
        </div>
      )}

      <Panel
        fill
        icon={UserCog}
        title="Xét duyệt đổi hành khách"
        footer={
          <Pagination
            page={page}
            totalPages={pageData.totalPages}
            totalElements={pageData.totalElements}
            unit="yêu cầu đổi hành khách"
            onChange={setPage}
          />
        }
        right={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 focus:bg-white focus:outline-none"
            >
              {STATUS_FILTERS.map((s) => (
                <option key={s.value || "ALL"} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={tourId}
              onChange={(e) => {
                setTourId(e.target.value);
                setPage(0);
              }}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 focus:bg-white focus:outline-none"
            >
              <option value="">Tất cả tour</option>
              {tours.map((t) => (
                <option key={String(t.tourId)} value={String(t.tourId)}>
                  {t.title || `Tour #${t.tourId}`}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm mã đơn / tên tour / khách..."
                className="h-8 pl-8 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label="Xoá từ khoá"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <XCircle size={13} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={refresh}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:bg-slate-50"
              title="Tải lại danh sách"
            >
              <RefreshCw size={13} /> Làm mới
            </button>

            {pendingCount != null && pendingCount > 0 && (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                {pendingCount} yêu cầu chờ duyệt
              </span>
            )}
          </div>
        }
      >
        {error && <ErrorBox text={error} />}
        {loading ? (
          <Loading />
        ) : filtered.length === 0 ? (
          search ? (
            <Empty
              icon={Search}
              text={`Không tìm thấy yêu cầu đổi hành khách nào khớp với "${search}"`}
            />
          ) : (
            <Empty
              icon={UserCog}
              text={
                status === "PENDING"
                  ? "Không có yêu cầu đổi hành khách nào đang chờ duyệt."
                  : "Không có yêu cầu đổi hành khách nào khớp bộ lọc."
              }
            />
          )
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[1130px] table-fixed">
              {/* Sticky header — tiêu đề cột luôn nhìn thấy khi cuộn danh sách */}
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-4 w-[150px]">Mã đơn</th>
                  <th className="py-2.5 px-3 w-[210px]">Tour / Ngày khởi hành</th>
                  <th className="py-2.5 px-3 w-[170px]">Khách / Hành khách</th>
                  <th className="py-2.5 px-3 w-[130px]">Số lần đã gửi</th>
                  <th className="py-2.5 px-3 w-[150px]">Chênh lệch giá</th>
                  <th className="py-2.5 px-3 w-[150px]">Số tiền hoàn</th>
                  <th className="py-2.5 px-3 w-[150px]">Thời điểm</th>
                  <th className="py-2.5 px-3 w-[150px]">Trạng thái</th>
                  <th className="py-2.5 px-4 text-center w-[120px]">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => {
                  const delta = Number(r?.priceDelta ?? 0);
                  const count = Number(r?.passengerCount ?? 1);
                  const isPending = r?.status === "PENDING";
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70 align-middle">
                      <td className="py-2.5 px-4 align-middle">
                        <span className="block font-mono text-xs font-semibold text-slate-900 break-all leading-tight">
                          {r?.bookingCode ?? `#${r?.id}`}
                        </span>
                        {r?.touristEmail && (
                          <span className="mt-0.5 block text-[10.5px] text-slate-400 break-all leading-tight">
                            {r.touristEmail}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <span className="block font-medium text-slate-700 leading-tight">
                          {r?.tourTitle || `Tour #${r?.tourId}`}
                        </span>
                        {r?.experienceDate && (
                          <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-slate-500 leading-tight">
                            <CalendarDays size={11} />
                            {formatLocalDate(r.experienceDate)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <span className="block font-medium text-slate-700 leading-tight">
                          {r?.touristName || "—"}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-slate-500 leading-tight">
                          {count > 1
                            ? `Đổi ${count} hành khách`
                            : r?.passengerName || "Đổi hành khách"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        {/*
                          ⚠️ (SPAM-01) Số lần khách đã gửi yêu cầu đổi hành khách cho
                          đơn này — căn cứ để đối tác đánh giá spam / trục lợi.
                        */}
                        <ChangeCountBadge
                          total={r?.totalChangeRequestCount}
                          pending={r?.pendingChangeRequestCount}
                          rejected={r?.rejectedChangeRequestCount}
                        />
                        {Number(r?.totalChangeRequestCount ?? 0) >= SPAM_ALERT_THRESHOLD && (
                          <span className="mt-1 block text-[10.5px] font-medium leading-tight text-rose-600">
                            Cảnh báo: khách gửi nhiều lần
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        {delta !== 0 ? (
                          <span
                            className={`block font-mono text-xs font-bold leading-tight ${
                              delta < 0 ? "text-emerald-600" : "text-amber-600"
                            }`}
                          >
                            {delta < 0 ? "-" : "+"}
                            {formatVND(Math.abs(delta))}
                          </span>
                        ) : (
                          <span className="block text-[11px] font-semibold text-slate-400 leading-tight">
                            Không đổi giá
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        {delta < 0 ? (
                          <>
                            <span className="block font-mono font-semibold text-slate-900 leading-tight">
                              {formatVND(Math.abs(delta))}
                            </span>
                            <span className="mt-0.5 block text-[10.5px] text-slate-500 leading-tight">
                              Hoàn 100% phần chênh lệch
                            </span>
                          </>
                        ) : (
                          <span className="block text-[11px] font-semibold text-slate-400 leading-tight">
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <span className="block text-[11px] text-slate-600 leading-tight">
                          {formatDateTimeVN(r?.createdAt)}
                        </span>
                        {r?.processedAt && (
                          <span className="mt-0.5 block text-[10.5px] text-slate-400 leading-tight">
                            Xử lý: {formatDateTimeVN(r.processedAt)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <StatusPill
                          status={r?.status}
                          label={STATUS_META[r?.status]?.label ?? r?.status}
                        />
                        {r?.reason && (
                          <span
                            className="mt-1 block max-w-[150px] truncate text-[10.5px] text-slate-500"
                            title={r.reason}
                          >
                            {r.reason}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 align-middle">
                        {/* Nút XẾP DỌC (mỗi nút một dòng) trong cột "Thao tác" */}
                        <div className="flex flex-col items-stretch gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailRow(r)}
                            className={`${ACTION_BTN_CLASS} ${ACTION_BTN_TONE.neutral}`}
                            title="Xem chi tiết yêu cầu"
                          >
                            <Eye size={11} />
                            Chi tiết
                          </button>
                          {isPending && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApprove(r)}
                                disabled={busyId === r.id}
                                className={`${ACTION_BTN_CLASS} ${ACTION_BTN_TONE.primary} disabled:opacity-50`}
                                title="Duyệt yêu cầu đổi hành khách"
                              >
                                {busyId === r.id ? (
                                  <Loader2 size={11} className="animate-spin" />
                                ) : (
                                  <FileCheck size={11} />
                                )}
                                Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingRow(r);
                                  setRejectReason("");
                                  setActionError("");
                                }}
                                disabled={busyId === r.id}
                                className={`${ACTION_BTN_CLASS} ${ACTION_BTN_TONE.warning} disabled:opacity-50`}
                                title="Từ chối yêu cầu (bắt buộc có lý do)"
                              >
                                <XCircle size={11} />
                                Từ chối
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* ── MODAL CHI TIẾT YÊU CẦU ── */}
      {detailRow && (
        <ChangeDetailModal row={detailRow} onClose={() => setDetailRow(null)} />
      )}

      {/* ── MODAL TỪ CHỐI ── */}
      {rejectingRow && (
        <RejectChangeModal
          row={rejectingRow}
          reason={rejectReason}
          busy={busyId === rejectingRow.id}
          onReasonChange={setRejectReason}
          onClose={() => {
            setRejectingRow(null);
            setRejectReason("");
          }}
          onSubmit={() => handleReject(rejectingRow)}
        />
      )}
    </div>
  );
}

/**
 * MODAL CHI TIẾT YÊU CẦU ĐỔI HÀNH KHÁCH.
 *
 * ⚠️ Cột "Trước khi đổi" / "Sau khi đổi" hiển thị snapshot hành khách theo đúng
 * thứ tự: Họ và tên → Loại khách → Ngày sinh → Email → Giá.
 */
function ChangeDetailModal({ row, onClose }) {
  const items = Array.isArray(row?.items) ? row.items : [];
  const delta = Number(row?.priceDelta ?? 0);

  return (
    <ModalShell
      title={`Yêu cầu đổi hành khách — đơn ${row?.bookingCode ?? `#${row?.id}`}`}
      subtitle="Khách vẫn tham gia tour, chỉ thay đổi danh sách hành khách. Phần chênh lệch giá được hoàn đúng 100% qua luồng hoàn tiền của quản trị viên."
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        {/* ── Tóm tắt yêu cầu ── */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-[10px] font-medium text-slate-500">Tour</p>
            <div className="mt-1 text-xs font-semibold text-slate-800">
              {row?.tourTitle || `Tour #${row?.tourId}`}
            </div>
            {row?.experienceDate && (
              <div className="mt-0.5 text-[11px] text-slate-500">
                Khởi hành {formatLocalDate(row.experienceDate)}
              </div>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-[10px] font-medium text-slate-500">Khách đặt tour</p>
            <div className="mt-1 text-xs font-semibold text-slate-800">
              {row?.touristName || "—"}
            </div>
            {row?.touristEmail && (
              <div className="mt-0.5 break-all text-[11px] text-slate-500">
                {row.touristEmail}
              </div>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-[10px] font-medium text-slate-500">Tổng tiền đơn</p>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-800">
              {row?.bookingTotalAmount != null
                ? formatVND(row.bookingTotalAmount)
                : "—"}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-[10px] font-medium text-slate-500">Trạng thái</p>
            <div className="mt-1">
              <StatusPill
                status={row?.status}
                label={STATUS_META[row?.status]?.label ?? row?.status}
              />
            </div>
          </div>
        </div>

        {/*
          ⚠️ (SPAM-01) Lịch sử yêu cầu đổi hành khách của đơn này — căn cứ để
          đối tác đánh giá yêu cầu là spam / trục lợi hay hợp lệ trước khi duyệt.
        */}
        {Number(row?.totalChangeRequestCount ?? 0) > 0 && (
          <div
            className={`rounded-xl border px-4 py-3 ${
              Number(row.totalChangeRequestCount) >= SPAM_ALERT_THRESHOLD
                ? "border-rose-200 bg-rose-50"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <History size={13} className="text-slate-400" /> Lịch sử yêu cầu đổi
                hành khách của đơn này
              </p>
              <ChangeCountBadge
                total={row?.totalChangeRequestCount}
                pending={row?.pendingChangeRequestCount}
                rejected={row?.rejectedChangeRequestCount}
                size="md"
              />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
              Khách đã gửi{" "}
              <b className="text-slate-900">{row.totalChangeRequestCount}</b> yêu cầu đổi
              hành khách cho đơn này
              {Number(row?.pendingChangeRequestCount ?? 0) > 0 && (
                <>
                  {" "}({row.pendingChangeRequestCount} đang chờ xử lý)
                </>
              )}
              {Number(row?.rejectedChangeRequestCount ?? 0) > 0 && (
                <>
                  {" "}({row.rejectedChangeRequestCount} đã bị từ chối)
                </>
              )}
              .{" "}
              {Number(row.totalChangeRequestCount) >= SPAM_ALERT_THRESHOLD ? (
                <span className="font-semibold text-rose-700">
                  Đây là dấu hiệu khách gửi lặp nhiều lần (spam / trục lợi) — bạn nên
                  cân nhắc TỪ CHỐI yêu cầu này.
                </span>
              ) : (
                "Đây là yêu cầu đầu tiên cho đơn này."
              )}
            </p>
          </div>
        )}

        {/* ── Chênh lệch giá + số tiền hoàn ── */}
        {delta !== 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <Wallet size={13} className="text-slate-400" /> Chênh lệch giá
              </p>
              <span
                className={`font-mono text-sm font-bold ${
                  delta < 0 ? "text-emerald-600" : "text-amber-600"
                }`}
              >
                {delta < 0 ? "-" : "+"}
                {formatVND(Math.abs(delta))}
              </span>
            </div>
            {delta < 0 && (
              <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] text-slate-700">
                <span className="font-bold">Số tiền hoàn dự kiến: </span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatVND(Math.abs(delta))}
                </span>
                <span className="text-slate-500">{" "}(100%)</span>
                <span className="block text-slate-500">
                  Khách vẫn đi tour, chỉ được giảm giá ⇒ hoàn đúng 100% phần chênh
                  lệch. Số tiền thực nhận do nhà tour duyệt trong luồng hoàn tiền.
                </span>
              </p>
            )}
            {delta < 0 && row?.bankAccountNumber && (
              <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-bold text-slate-700">Tài khoản nhận tiền hoàn: </span>
                <span className="font-mono">{row.bankAccountNumber}</span>
                {row.bankAccountName ? ` — ${row.bankAccountName}` : ""}
                {row.bankName ? ` (${row.bankName})` : ""}
              </p>
            )}
          </div>
        )}

        {/* ── Lý do khách ── */}
        {row?.reason && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-bold text-slate-700">Lý do khách</p>
            <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
              {row.reason}
            </p>
          </div>
        )}

        {/* ── Chính sách hoàn tiền ── */}
        {delta < 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <PassengerChangeRefundPolicy />
          </div>
        )}

        {/* ── Chi tiết từng hành khách ── */}
        <div>
          <p className="mb-2 text-[11px] font-semibold text-slate-500">
            Chi tiết {items.length} hành khách bị thay đổi
          </p>
          {items.length === 0 ? (
            <p className="rounded-xl border border-slate-100 bg-white px-4 py-3 text-[11px] text-slate-400">
              Không có dữ liệu chi tiết hành khách.
            </p>
          ) : (
            <ul className="space-y-2">
              {items.map((it) => {
                const before = parseSnapshot(it.oldData);
                const after = parseSnapshot(it.newData);
                const itemDelta = Number(it.priceDelta ?? 0);
                return (
                  <li
                    key={it.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900">
                        {it.passengerName || before?.fullName || "Hành khách"}
                      </p>
                      {itemDelta !== 0 && (
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            itemDelta < 0 ? "text-emerald-600" : "text-amber-600"
                          }`}
                        >
                          {itemDelta < 0 ? "-" : "+"}
                          {formatVND(Math.abs(itemDelta))}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <SnapshotCard title="Trước khi đổi" tone="before" snapshot={before} />
                      <SnapshotCard title="Sau khi đổi" tone="after" snapshot={after} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="text-[11px] text-slate-400">
          Gửi lúc {formatDateTimeVN(row?.createdAt)}
          {row?.processedAt ? ` · Xử lúc ${formatDateTimeVN(row.processedAt)}` : ""}
        </p>
      </div>
    </ModalShell>
  );
}

/**
 * MODAL TỪ CHỐI YÊU CẦU — bắt buộc nhập lý do (lý do gửi cho khách qua thông báo).
 */
function RejectChangeModal({ row, reason, busy, onReasonChange, onClose, onSubmit }) {
  const canSubmit = reason.trim().length > 0 && !busy;
  return (
    <ModalShell
      title={`Từ chối yêu cầu đổi hành khách — đơn ${row?.bookingCode ?? `#${row?.id}`}`}
      subtitle="Lý do từ chối sẽ được gửi cho khách qua thông báo ⇒ cần nhập rõ ràng."
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <XCircle size={13} />}
            Xác nhận từ chối
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-bold text-slate-700">Tóm tắt yêu cầu</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {row?.tourTitle || `Tour #${row?.tourId}`} ·{" "}
            {Number(row?.passengerCount ?? 1) > 1
              ? `Đổi ${row.passengerCount} hành khách`
              : row?.passengerName || "Đổi hành khách"}
          </p>
          {Number(row?.priceDelta ?? 0) !== 0 && (
            <p className="mt-1 text-xs text-slate-600">
              Chênh lệch giá:{" "}
              <span className="font-mono font-bold text-slate-800">
                {Number(row.priceDelta) < 0 ? "-" : "+"}
                {formatVND(Math.abs(Number(row.priceDelta)))}
              </span>
            </p>
          )}
          {/*
            ⚠️ (SPAM-01) Cảnh báo ngay trong modal từ chối — đây là nơi đối tác
            ra quyết định ⇒ phải thấy ngay số lần khách đã gửi yêu cầu.
          */}
          {Number(row?.totalChangeRequestCount ?? 0) >= SPAM_ALERT_THRESHOLD && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] leading-relaxed text-rose-700">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>
                Khách đã gửi{" "}
                <b>{row.totalChangeRequestCount}</b> yêu cầu đổi hành khách cho đơn
                này
                {Number(row?.rejectedChangeRequestCount ?? 0) > 0 && (
                  <> ({row.rejectedChangeRequestCount} đã bị từ chối)</>
                )}
                . Có thể là spam / trục lợi — cân nhắc từ chối.
              </span>
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`reject-reason-${row?.id}`}
            className="mb-1.5 block text-xs font-bold text-slate-700"
          >
            Lý do từ chối <span className="text-rose-500">*</span>
          </label>
          <textarea
            id={`reject-reason-${row?.id}`}
            rows={4}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="Ví dụ: Ngày khởi hành đã đủ số chỗ, không thể đổi thêm hành khách."
            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-slate-400"
          />
          <p className="mt-1.5 text-[11px] text-slate-500">
            Lý do này được gửi cho khách qua thông báo.
          </p>
        </div>
      </div>
    </ModalShell>
  );
}

/**
 * Một khối "Trước khi đổi" / "Sau khi đổi" — hiển thị snapshot hành khách theo
 * đúng thứ tự: Họ và tên → Loại khách → Ngày sinh → Email → Giá.
 *
 * @param {{ title: string, tone: "before"|"after", snapshot: object|null }} props
 */
function SnapshotCard({ title, tone, snapshot }) {
  const isAfter = tone === "after";
  return (
    <div className="rounded-md bg-white px-2.5 py-2">
      <p
        className={`text-[10px] font-bold uppercase tracking-wide ${
          isAfter ? "text-teal-600" : "text-slate-400"
        }`}
      >
        {title}
      </p>
      {snapshot ? (
        <dl className="mt-1 space-y-0.5 text-[11px]">
          <SnapshotRow label="Họ và tên" value={snapshot.fullName} highlight={isAfter} />
          <SnapshotRow
            label="Loại khách"
            value={GUEST_LABELS[snapshot.guestType] ?? snapshot.guestType ?? "—"}
          />
          <SnapshotRow label="Ngày sinh" value={snapshot.birthDate || "—"} />
          <SnapshotRow label="CCCD / Hộ chiếu" value={snapshot.identityNumber || "—"} tabular />
          <SnapshotRow label="Email" value={snapshot.email || "—"} />
          <SnapshotRow
            label="Giá"
            value={snapshot.price != null ? formatVND(snapshot.price) : "—"}
            tabular
          />
        </dl>
      ) : (
        <p className="mt-1 text-[11px] text-slate-400">Không có dữ liệu</p>
      )}
    </div>
  );
}

/** Một dòng "Nhãn: giá trị" trong khối snapshot. */
function SnapshotRow({ label, value, highlight = false, tabular = false }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="shrink-0 text-slate-500">{label}:</dt>
      <dd
        className={`min-w-0 break-words ${
          tabular ? "tabular-nums" : ""
        } ${highlight ? "font-bold text-slate-900" : "text-slate-700"}`}
      >
        {value || "—"}
      </dd>
    </div>
  );
}
