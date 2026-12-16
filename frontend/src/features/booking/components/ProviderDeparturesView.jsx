"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Loader2,
  Lock,
  Search,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { formatLocalDate, formatVND } from "@/lib/money";
import {
  bulkUpdateDepartureAttendance,
  getProviderBookings,
  getProviderDepartures,
  updatePassengerAttendance,
} from "@/features/booking/services/passengerService";
import PaginationBar from "@/components/ui/PaginationBar";
import { PAGE_SIZE } from "@/lib/pagination";

const GUEST_LABELS = {
  ADULT: "Người lớn",
  CHILD: "Trẻ em",
  TODDLER: "Trẻ nhỏ",
  INFANT: "Em bé",
};

const GUEST_ORDER = ["ADULT", "CHILD", "TODDLER", "INFANT"];
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const SCOPE_OPTIONS = [
  { value: "ONGOING", label: "Đang tiến hành", dot: "bg-emerald-500" },
  { value: "UPCOMING", label: "Sắp tới", dot: "bg-blue-500" },
  { value: "ENDED", label: "Đã kết thúc", dot: "bg-slate-400" },
  { value: "ALL", label: "Tất cả", dot: null },
];

const PHASE_META = {
  ONGOING: {
    label: "Đang tiến hành",
    badgeCls: "bg-emerald-100 text-emerald-800 border-emerald-200",
    tileHeaderCls: "bg-emerald-600 text-white",
    cardBorderCls: "border-emerald-200/80 ring-1 ring-emerald-100/70",
  },
  UPCOMING: {
    label: "Sắp tới",
    badgeCls: "bg-blue-50 text-blue-700 border-blue-200",
    tileHeaderCls: "bg-slate-800 text-white",
    cardBorderCls: "border-slate-200",
  },
  ENDED: {
    label: "Đã kết thúc",
    badgeCls: "bg-slate-100 text-slate-600 border-slate-200",
    tileHeaderCls: "bg-slate-400 text-white",
    cardBorderCls: "border-slate-200",
  },
};

const ATTENDANCE_FILTERS = [
  { value: "ALL", label: "Tất cả" },
  { value: "UNMARKED", label: "Chưa điểm danh" },
  { value: "PRESENT", label: "Có mặt" },
  { value: "ABSENT", label: "Vắng mặt" },
];

const pageContent = (data) => (Array.isArray(data) ? data : (data?.content ?? []));

const toPage = (res) => {
  const items = pageContent(res);
  return {
    items,
    totalPages: res?.totalPages ?? 0,
    totalElements: res?.totalElements ?? items.length,
  };
};

function parseDateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  if (!match) return null;
  const [, y, m, d] = match;
  const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
  return {
    y,
    m,
    d,
    weekday: WEEKDAYS[dateObj.getDay()],
    short: `${d}/${m}`,
    full: `${d}/${m}/${y}`,
  };
}

function resolvePhase(d) {
  if (d.phase && PHASE_META[d.phase]) return d.phase;
  return d.past ? "ENDED" : "UPCOMING";
}

function slotAvailabilityBadge(d) {
  if (d.slotStatus === "CLOSED") return { label: "Đã đóng bán", cls: "bg-slate-200 text-slate-700" };
  if (!d.capacity) return { label: "Lịch linh hoạt", cls: "bg-slate-100 text-slate-600" };
  const used = d.reservedSeats ?? d.confirmedSeats + d.pendingSeats;
  if (used >= d.capacity) return { label: "Đã đầy", cls: "bg-red-100 text-red-700" };
  if (used / d.capacity >= 0.8) return { label: "Sắp đầy", cls: "bg-amber-100 text-amber-700" };
  return { label: "Còn chỗ", cls: "bg-emerald-100 text-emerald-700" };
}

function useRemote(key, load, errorText) {
  const [state, setState] = useState({ key: null, data: null, error: "" });
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((data) => {
        if (!cancelled) setState({ key, data, error: "" });
      })
      .catch((err) => {
        if (!cancelled) setState({ key, data: null, error: err?.message || errorText });
      });
    return () => {
      cancelled = true;
    };
  }, [key, errorText]);
  const fresh = state.key === key;
  return { loading: !fresh, data: fresh ? state.data : null, error: fresh ? state.error : "" };
}

/**
 * Tab "Theo lịch khởi hành" (đã thiết kế lại):
 *  • Chia 3 nhóm rõ ràng: Đang tiến hành (mặc định) | Sắp tới | Đã kết thúc | Tất cả.
 *  • Mỗi lịch khởi hành dạng thẻ vận hành trực quan với ô lịch ngày, sức chứa / tiến độ điểm danh.
 *  • Mở rộng xem danh sách hành khách dạng bảng điểm danh (Present / Absent) khi đang tiến hành.
 */
export default function ProviderDeparturesView({ tourId, reloadKey }) {
  const [scope, setScope] = useState("ONGOING");
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [page, setPage] = useState(0);
  const [expandedKey, setExpandedKey] = useState(null);
  // Đồng bộ bộ đếm điểm danh ngay lập tức trên card mà không cần tải lại cả trang.
  const [attendanceOverrides, setAttendanceOverrides] = useState({});

  const { loading, data: raw, error } = useRemote(
    JSON.stringify(["departures", tourId, scope, includeEmpty, page, reloadKey]),
    () => getProviderDepartures({ tourId, scope, includeEmpty, page, size: PAGE_SIZE }).then(toPage),
    "Không thể tải lịch khởi hành.",
  );
  const data = raw ?? { items: [], totalPages: 0, totalElements: 0 };

  const handleAttendanceStatsChange = (depKey, stats) => {
    setAttendanceOverrides((prev) => ({ ...prev, [depKey]: stats }));
  };

  const emptyMessage = {
    ONGOING: "Hôm nay không có chuyến đi nào đang tiến hành.",
    UPCOMING: "Chưa có lịch khởi hành sắp tới nào có khách đặt.",
    ENDED: "Chưa có lịch khởi hành nào đã kết thúc.",
    ALL: "Chưa có lịch khởi hành nào.",
  }[scope];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {SCOPE_OPTIONS.map((o) => {
            const active = scope === o.value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  setScope(o.value);
                  setPage(0);
                  setExpandedKey(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {o.dot && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? "bg-white" : o.dot
                    } ${o.value === "ONGOING" ? "animate-pulse" : ""}`}
                  />
                )}
                {o.label}
              </button>
            );
          })}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            className="h-4 w-4 accent-emerald-600"
            checked={includeEmpty}
            onChange={(e) => {
              setIncludeEmpty(e.target.checked);
              setPage(0);
            }}
          />
          Hiện cả ngày chưa có khách
        </label>

        <span className="ml-auto text-xs font-medium text-slate-500">
          {data.totalElements} lịch khởi hành
        </span>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5 [scrollbar-width:thin]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin" /> Đang tải lịch khởi hành...
          </div>
        ) : data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <CalendarDays size={28} className="mb-2 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">{emptyMessage}</p>
            {scope === "ONGOING" && (
              <button
                type="button"
                onClick={() => {
                  setScope("UPCOMING");
                  setPage(0);
                }}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:text-emerald-700"
              >
                Xem lịch sắp tới
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {data.items.map((d) => {
              const key = `${d.tourId}_${d.date}`;
              const open = expandedKey === key;
              const merged = attendanceOverrides[key]
                ? { ...d, ...attendanceOverrides[key] }
                : d;
              return (
                <DepartureCard
                  key={key}
                  departure={merged}
                  open={open}
                  onToggle={() => setExpandedKey(open ? null : key)}
                  reloadKey={reloadKey}
                  onAttendanceStatsChange={(stats) => handleAttendanceStatsChange(key, stats)}
                />
              );
            })}
          </div>
        )}
      </div>

      {data.totalElements > 0 && (
        <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <PaginationBar
            page={page}
            totalPages={data.totalPages}
            totalElements={data.totalElements}
            unit="lịch khởi hành"
            onChange={(nextPage) => {
              setPage(nextPage);
              setExpandedKey(null);
            }}
          />
        </div>
      )}
    </>
  );
}

function DepartureCard({ departure: d, open, onToggle, reloadKey, onAttendanceStatsChange }) {
  const phase = resolvePhase(d);
  const meta = PHASE_META[phase];
  const startParts = parseDateParts(d.date);
  const endParts = parseDateParts(d.endDate);
  const isMultiDay = (d.durationDays ?? 1) > 1 && endParts && d.endDate !== d.date;
  const isOngoing = phase === "ONGOING";
  const showAttendanceSummary = phase === "ONGOING" || phase === "ENDED";

  const breakdown = GUEST_ORDER.filter((g) => d.guestBreakdown?.[g] > 0)
    .map((g) => `${d.guestBreakdown[g]} ${(GUEST_LABELS[g] ?? g).toLowerCase()}`)
    .join(" · ");

  const capacity = d.capacity || 0;
  const confirmedPct = capacity ? Math.min(100, (d.confirmedSeats / capacity) * 100) : 0;
  const pendingPct = capacity ? Math.min(100 - confirmedPct, (d.pendingSeats / capacity) * 100) : 0;
  const slotBadge = slotAvailabilityBadge(d);

  const presentCount = d.presentCount ?? 0;
  const absentCount = d.absentCount ?? 0;
  const unmarkedCount = d.unmarkedCount ?? Math.max(0, (d.confirmedGuests ?? 0) - presentCount - absentCount);
  const totalTrackable = presentCount + absentCount + unmarkedCount;
  const markedCount = presentCount + absentCount;
  const presentPct = totalTrackable > 0 ? (presentCount / totalTrackable) * 100 : 0;
  const absentPct = totalTrackable > 0 ? (absentCount / totalTrackable) * 100 : 0;

  return (
    <div className={`overflow-hidden rounded-xl border bg-white transition-shadow ${meta.cardBorderCls} ${open ? "shadow-sm" : "hover:shadow-xs"}`}>
      <div className="grid grid-cols-1 items-center gap-4 p-4 lg:grid-cols-[76px_minmax(0,1fr)_240px_180px]">
        {/* Cột 1: Ô lịch ngày trực quan */}
        <div className="flex items-center gap-3 lg:block">
          <div className="w-[72px] shrink-0 overflow-hidden rounded-lg border border-slate-200 text-center">
            <div className={`py-0.5 text-[10px] font-bold uppercase tracking-wide ${meta.tileHeaderCls}`}>
              {startParts ? startParts.weekday : "—"}
            </div>
            <div className="bg-white py-1.5">
              <p className="text-lg font-extrabold leading-none text-slate-900">
                {startParts ? startParts.d : "—"}
              </p>
              <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                {startParts ? `Th${Number(startParts.m)}/${startParts.y}` : formatLocalDate(d.date)}
              </p>
            </div>
          </div>
          {isMultiDay && (
            <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 lg:mt-1 lg:w-[72px] lg:text-center">
              {d.durationDays} ngày
            </span>
          )}
        </div>

        {/* Cột 2: Thông tin tour & số lượng khách */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeCls}`}>
              {isOngoing && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />}
              {meta.label}
            </span>
            {isMultiDay && startParts && endParts && (
              <span className="text-[11px] font-medium text-slate-500">
                {startParts.short} → {endParts.short}
              </span>
            )}
            {phase === "UPCOMING" && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${slotBadge.cls}`}>
                {slotBadge.label}
              </span>
            )}
          </div>

          <h3 className="mt-1.5 truncate text-sm font-bold text-slate-900" title={d.tourTitle}>
            {d.tourTitle ?? `Tour #${d.tourId}`}
          </h3>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Users size={13} className="text-slate-400" />
              {d.confirmedGuests > 0
                ? `${d.confirmedGuests} khách`
                : d.confirmedBookings > 0
                  ? `${d.confirmedBookings} đơn`
                  : "0 khách"}
            </span>
            {d.confirmedBookings > 0 && <span>{d.confirmedBookings} đơn đã xác nhận</span>}
            {breakdown && <span className="text-slate-500">{breakdown}</span>}
          </div>

          {d.pendingBookings > 0 && (
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
              <Clock size={11} /> {d.pendingGuests} khách đang giữ chỗ ({d.pendingBookings} đơn chờ thanh toán)
            </p>
          )}
        </div>

        {/* Cột 3: Tiến độ điểm danh (Đang tiến hành / Đã kết thúc) HOẶC Sức chứa (Sắp tới) */}
        <div className="w-full">
          {showAttendanceSummary ? (
            <div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-semibold text-slate-700">Tiến độ điểm danh</span>
                <span className="font-mono text-xs font-bold text-slate-900">
                  {markedCount}/{totalTrackable}
                </span>
              </div>
              <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${presentPct}%` }} />
                <div className="h-full bg-rose-400 transition-all" style={{ width: `${absentPct}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                <span className="font-semibold text-emerald-700">Có mặt: {presentCount}</span>
                <span className="font-semibold text-rose-600">Vắng: {absentCount}</span>
                <span className="text-slate-500">Chưa: {unmarkedCount}</span>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-semibold text-slate-700">Sức chứa</span>
                <span className="text-slate-600">
                  {capacity ? (
                    <>
                      <b className="text-slate-900">{d.reservedSeats ?? d.confirmedSeats}</b>/{capacity} chỗ
                    </>
                  ) : (
                    <span className="text-slate-400">Không giới hạn suất</span>
                  )}
                </span>
              </div>
              {capacity > 0 && (
                <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-emerald-500" style={{ width: `${confirmedPct}%` }} />
                  <div className="h-full bg-amber-300" style={{ width: `${pendingPct}%` }} />
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-slate-500">
                {capacity > 0
                  ? `Còn trống ${Math.max(0, capacity - (d.reservedSeats ?? d.confirmedSeats))} chỗ`
                  : "Chuyến đi theo lịch đặt linh hoạt"}
              </p>
            </div>
          )}
        </div>

        {/* Cột 4: Doanh thu & Nút mở danh sách / điểm danh */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0">
          <div className="text-left lg:text-right">
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Doanh thu</p>
            <p className="font-mono text-sm font-bold text-slate-900">{formatVND(d.revenue)}</p>
          </div>
          <button
            type="button"
            onClick={onToggle}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              isOngoing
                ? open
                  ? "bg-emerald-700 text-white"
                  : "bg-emerald-600 text-white hover:bg-emerald-700"
                : open
                  ? "bg-slate-800 text-white"
                  : "border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
            }`}
          >
            {isOngoing ? <UserCheck size={13} /> : <Users size={13} />}
            {open ? "Thu gọn" : isOngoing ? "Điểm danh" : "Xem hành khách"}
            {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      {open && (
        <DeparturePassengersPanel
          departure={d}
          phase={phase}
          reloadKey={reloadKey}
          onAttendanceStatsChange={onAttendanceStatsChange}
        />
      )}
    </div>
  );
}

/**
 * Bảng hành khách & Điểm danh của một lịch khởi hành (gộp toàn bộ hành khách từ các đơn
 * thuộc tour × ngày thành 1 bảng vận hành rõ ràng).
 */
function DeparturePassengersPanel({ departure, phase, reloadKey, onAttendanceStatsChange }) {
  const isOngoing = phase === "ONGOING";
  const isEnded = phase === "ENDED";

  const { loading, data, error } = useRemote(
    JSON.stringify(["departure-bookings", departure.tourId, departure.date, reloadKey]),
    () =>
      getProviderBookings({ tourId: departure.tourId, date: departure.date, page: 0, size: 200 }).then(
        pageContent,
      ),
    "Không thể tải danh sách hành khách.",
  );

  // Map passengerId -> attendanceStatus để cập nhật lạc quan (optimistic UI).
  const [localStatus, setLocalStatus] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");

  const bookings = useMemo(() => data ?? [], [data]);

  const flatRows = useMemo(() => {
    const rows = [];
    for (const b of bookings) {
      const list = b.passengers ?? [];
      for (const p of list) {
        const attendance = localStatus[p.id] ?? p.attendanceStatus ?? "UNMARKED";
        rows.push({
          ...p,
          attendanceStatus: attendance,
          bookingId: b.id,
          bookingCode: b.bookingCode,
          touristName: b.touristName,
          bookingStatus: b.status,
        });
      }
    }
    return rows;
  }, [bookings, localStatus]);

  const activeRows = useMemo(() => flatRows.filter((r) => r.status === "ACTIVE"), [flatRows]);

  const stats = useMemo(() => {
    let presentCount = 0;
    let absentCount = 0;
    let unmarkedCount = 0;
    for (const r of activeRows) {
      if (r.attendanceStatus === "PRESENT") presentCount += 1;
      else if (r.attendanceStatus === "ABSENT") absentCount += 1;
      else unmarkedCount += 1;
    }
    return { presentCount, absentCount, unmarkedCount, total: activeRows.length };
  }, [activeRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flatRows.filter((r) => {
      if (filterStatus !== "ALL" && r.status === "ACTIVE" && r.attendanceStatus !== filterStatus) {
        return false;
      }
      if (filterStatus !== "ALL" && r.status !== "ACTIVE") {
        return false;
      }
      if (!q) return true;
      return (
        String(r.fullName || "").toLowerCase().includes(q) ||
        String(r.email || "").toLowerCase().includes(q) ||
        String(r.identityNumber || "").toLowerCase().includes(q) ||
        String(r.bookingCode || "").toLowerCase().includes(q) ||
        String(r.touristName || "").toLowerCase().includes(q)
      );
    });
  }, [flatRows, search, filterStatus]);

  const notifyStats = (nextLocalMap) => {
    let presentCount = 0;
    let absentCount = 0;
    let unmarkedCount = 0;
    for (const b of bookings) {
      for (const p of b.passengers ?? []) {
        if (p.status !== "ACTIVE") continue;
        const st = nextLocalMap[p.id] ?? p.attendanceStatus ?? "UNMARKED";
        if (st === "PRESENT") presentCount += 1;
        else if (st === "ABSENT") absentCount += 1;
        else unmarkedCount += 1;
      }
    }
    onAttendanceStatsChange?.({ presentCount, absentCount, unmarkedCount });
  };

  const handleMark = async (row, targetStatus) => {
    if (!isOngoing || busyId != null || bulkBusy) return;
    // Bấm lại trạng thái đang chọn ⇒ hoàn tác về UNMARKED.
    const nextStatus = row.attendanceStatus === targetStatus ? "UNMARKED" : targetStatus;
    setActionError("");
    setBusyId(row.id);
    const prevStatus = row.attendanceStatus;
    const optimistic = { ...localStatus, [row.id]: nextStatus };
    setLocalStatus(optimistic);
    notifyStats(optimistic);
    try {
      await updatePassengerAttendance(row.bookingId, row.id, nextStatus);
    } catch (err) {
      const reverted = { ...localStatus, [row.id]: prevStatus };
      setLocalStatus(reverted);
      notifyStats(reverted);
      setActionError(err?.message || "Không thể cập nhật điểm danh.");
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkMarkPresent = async () => {
    if (!isOngoing || bulkBusy || activeRows.length === 0) return;
    setActionError("");
    setBulkBusy(true);
    try {
      await bulkUpdateDepartureAttendance({
        tourId: departure.tourId,
        date: departure.date,
        attendanceStatus: "PRESENT",
      });
      const updated = { ...localStatus };
      for (const r of activeRows) {
        updated[r.id] = "PRESENT";
      }
      setLocalStatus(updated);
      notifyStats(updated);
    } catch (err) {
      setActionError(err?.message || "Không thể điểm danh hàng loạt.");
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-4">
      {(error || actionError) && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error || actionError}
        </div>
      )}

      {/* Banner hướng dẫn trạng thái điểm danh */}
      {phase === "UPCOMING" && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs text-blue-800">
          <Info size={14} className="shrink-0" />
          Chuyến đi chưa đến ngày khởi hành — tính năng điểm danh sẽ tự động mở vào ngày{" "}
          <b>{formatLocalDate(departure.date)}</b>.
        </div>
      )}
      {isEnded && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
          <Lock size={13} className="shrink-0 text-slate-400" />
          Chuyến đi đã kết thúc — kết quả điểm danh đã được khóa ở chế độ chỉ xem.
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
          <Loader2 size={14} className="animate-spin" /> Đang tải danh sách hành khách...
        </div>
      ) : flatRows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white py-8 text-center text-xs text-slate-500">
          {bookings.length > 0
            ? `Có ${bookings.length} đơn nhưng chưa có bản ghi hành khách chi tiết.`
            : "Ngày này chưa có hành khách nào đăng ký."}
        </div>
      ) : (
        <>
          {/* Thanh công cụ: Tìm kiếm + Lọc điểm danh + Điểm danh tất cả */}
          <div className="mb-3 flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên khách, CCCD/hộ chiếu, email, mã đơn..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-emerald-500"
              />
            </div>

            {(isOngoing || isEnded) && (
              <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
                {ATTENDANCE_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setFilterStatus(f.value)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      filterStatus === f.value
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {f.label}
                    {f.value === "ALL" && ` (${stats.total})`}
                    {f.value === "PRESENT" && ` (${stats.presentCount})`}
                    {f.value === "ABSENT" && ` (${stats.absentCount})`}
                    {f.value === "UNMARKED" && ` (${stats.unmarkedCount})`}
                  </button>
                ))}
              </div>
            )}

            {isOngoing && stats.unmarkedCount + stats.absentCount > 0 && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleBulkMarkPresent}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
              >
                {bulkBusy ? <Loader2 size={13} className="animate-spin" /> : <CheckCheck size={14} />}
                Đánh dấu tất cả có mặt
              </button>
            )}
          </div>

          {/* Bảng hành khách */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-3 py-2.5 text-center">#</th>
                  <th className="px-3 py-2.5">Hành khách</th>
                  <th className="px-3 py-2.5">Đơn đặt</th>
                  <th className="w-[210px] px-3 py-2.5 text-right">Điểm danh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((p, idx) => {
                  const active = p.status === "ACTIVE";
                  const isPresent = p.attendanceStatus === "PRESENT";
                  const isAbsent = p.attendanceStatus === "ABSENT";
                  const rowBusy = busyId === p.id || bulkBusy;

                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors ${
                        !active
                          ? "bg-slate-50/70 opacity-60"
                          : isPresent
                            ? "bg-emerald-50/30"
                            : isAbsent
                              ? "bg-rose-50/30"
                              : "hover:bg-slate-50/60"
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-[11px] text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{p.fullName}</span>
                          {p.bookingCustomer && (
                            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                              Người đặt
                            </span>
                          )}
                          {p.status === "REPLACED" && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Đã thay thế
                            </span>
                          )}
                          {p.status === "REVOKED" && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              Đã thu hồi
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {p.guestTypeLabel ?? GUEST_LABELS[p.guestType] ?? p.guestType}
                          {p.ageAtExperience != null ? ` · ${p.ageAtExperience} tuổi` : ""}
                          {p.identityNumber && (
                            <>
                              {" · "}
                              <span className="font-mono font-semibold text-slate-700">
                                CCCD/HC: {p.identityNumber}
                              </span>
                            </>
                          )}
                          {p.email ? ` · ${p.email}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[11px] font-semibold text-slate-700">
                          {p.bookingCode || `#${p.bookingId}`}
                        </p>
                        <p className="text-[11px] text-slate-500">{p.touristName}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {!active ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : isOngoing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleMark(p, "PRESENT")}
                              title={isPresent ? "Bấm để bỏ đánh dấu có mặt" : "Đánh dấu có mặt"}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                                isPresent
                                  ? "bg-emerald-600 text-white shadow-xs"
                                  : "border border-slate-200 bg-white text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
                              }`}
                            >
                              <Check size={12} /> Có mặt
                            </button>
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleMark(p, "ABSENT")}
                              title={isAbsent ? "Bấm để bỏ đánh dấu vắng mặt" : "Đánh dấu vắng mặt"}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                                isAbsent
                                  ? "bg-rose-600 text-white shadow-xs"
                                  : "border border-slate-200 bg-white text-slate-600 hover:border-rose-400 hover:text-rose-700"
                              }`}
                            >
                              <X size={12} /> Vắng mặt
                            </button>
                          </div>
                        ) : isEnded ? (
                          isPresent ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 size={12} /> Có mặt
                            </span>
                          ) : isAbsent ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700">
                              <X size={12} /> Vắng mặt
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                              Chưa điểm danh
                            </span>
                          )
                        ) : (
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                            Chưa tới ngày
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-500">
                      Không tìm thấy hành khách phù hợp với bộ lọc hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
