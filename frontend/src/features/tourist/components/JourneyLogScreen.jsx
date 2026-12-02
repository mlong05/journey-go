"use client";
/* eslint-disable @next/next/no-img-element -- ảnh bìa tour đến từ Cloudinary / nguồn ngoài */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Award,
  BookMarked,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Sparkles,
  Trophy,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import BronzeDrumMotif from "@/components/ui/BronzeDrumMotif";
import AccountLayout from "./AccountLayout";
import { touristService, getTourPreview } from "../services/touristService";
import { dateTime, shortDate } from "../utils";
import { useI18n, INTL_LOCALE } from "@/i18n";

const VIEW_TABS = [
  { key: "journeys", labelKey: "account.journeys.tabByTrip", Icon: Route },
  { key: "timeline", labelKey: "account.journeys.tabTimeline", Icon: Clock },
];

const STATUS_FILTERS = [
  { key: "all", labelKey: "account.journeys.filterAll" },
  { key: "COMPLETED", labelKey: "account.journeys.filterCompleted" },
  { key: "IN_PROGRESS", labelKey: "account.journeys.filterInProgress" },
];

/** Tính tổng điểm thưởng một điểm dừng (từ các nhiệm vụ đã làm). */
function stopPoints(dest) {
  return (dest?.tasks || []).reduce((sum, task) => sum + Number(task?.pointsEarned || 0), 0);
}

/** Tính tổng điểm thưởng của cả hành trình (nhiệm vụ + thưởng hoàn thành). */
function journeyPoints(journey) {
  const fromStops = (journey?.destinations || []).reduce((sum, d) => sum + stopPoints(d), 0);
  return fromStops + Number(journey?.completionBonusPoints || 0);
}

/** Số điểm dừng đã check-in trong hành trình. */
function checkedInCountOf(journey) {
  return (journey?.destinations || []).filter((d) => d.checkedIn).length;
}

/** Nhãn và màu sắc trạng thái / hạng hoàn thành hành trình. */
function statusMetaOf(journey, t) {
  if (journey?.status === "COMPLETED") {
    if (journey?.completionRank === "PERFECT") {
      return {
        label: t("account.journeys.rankPerfect"),
        cls: "border-amber-300 bg-amber-50 text-amber-800",
        Icon: Trophy,
      };
    }
    if (journey?.completionRank === "PARTIAL") {
      return {
        label: t("account.journeys.rankPartial"),
        cls: "border-teal-200 bg-teal-50 text-teal-800",
        Icon: CheckCircle2,
      };
    }
    return {
      label: t("account.journeys.statusCompleted"),
      cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
      Icon: CheckCircle2,
    };
  }
  return {
    label: t("account.journeys.statusInProgress"),
    cls: "border-sky-200 bg-sky-50 text-sky-800",
    Icon: Compass,
  };
}

/** Thẻ từng chuyến hành trình (có thể mở rộng để xem chi tiết từng điểm dừng đã check-in). */
function JourneyCard({ journey, defaultExpanded }) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const destinations = useMemo(
    () => [...(journey.destinations || [])].sort((a, b) => Number(a.orderIndex || 0) - Number(b.orderIndex || 0)),
    [journey.destinations],
  );
  const checkedIn = checkedInCountOf(journey);
  const totalStops = Number(journey.totalDestinations || destinations.length || 0);
  const pct = totalStops > 0 ? Math.min(100, Math.round((checkedIn / totalStops) * 100)) : 0;
  const points = journeyPoints(journey);
  const meta = statusMetaOf(journey, t);
  const StatusIcon = meta.Icon;
  const preview = getTourPreview(journey.tourId, locale);
  const cover = preview?.coverImageUrl;
  const title = preview?.title || journey.tourName || t("account.journeys.untitledTour");
  const primaryDate = journey.completedAt || journey.startedAt || journey.createdAt;
  const nf = useMemo(() => new Intl.NumberFormat(INTL_LOCALE[locale] || locale), [locale]);

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_6px_22px_-16px_rgba(15,23,42,0.2)] transition hover:border-teal-300/80">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
        {/* Ảnh bìa tour */}
        <div className="relative h-36 w-full shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-teal-50 to-emerald-100/70 sm:h-28 sm:w-36">
          {cover ? (
            <img src={cover} alt={title} className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center text-teal-700/70">
              <Compass size={28} />
            </div>
          )}
          <span
            className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold shadow-xs backdrop-blur-xs ${meta.cls}`}
          >
            <StatusIcon size={12} />
            {meta.label}
          </span>
        </div>

        {/* Nội dung tổng quan hành trình */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="text-base font-extrabold leading-snug text-slate-900 sm:text-lg">
              {journey.tourId ? (
                <Link href={ROUTES.TOUR_DETAIL(journey.tourId)} className="hover:text-teal-700">
                  {title}
                </Link>
              ) : (
                title
              )}
            </h3>
            {points > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-extrabold tabular-nums text-amber-800">
                <Sparkles size={12} />+{nf.format(points)} {t("account.journeys.pointsUnit")}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            {primaryDate && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={13} className="text-slate-400" />
                {journey.completedAt
                  ? t("account.journeys.completedOn", { date: shortDate(journey.completedAt, locale) })
                  : t("account.journeys.startedOn", { date: shortDate(primaryDate, locale) })}
              </span>
            )}
            <span className="inline-flex items-center gap-1 font-semibold text-teal-700">
              <MapPin size={13} />
              {t("account.journeys.stopsProgress", { done: checkedIn, total: totalStops })}
            </span>
          </div>

          {/* Thanh tiến độ điểm dừng */}
          <div className="mt-3">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  journey.status === "COMPLETED"
                    ? "bg-gradient-to-r from-teal-600 to-emerald-500"
                    : "bg-gradient-to-r from-sky-500 to-teal-500"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* Hành động nhanh */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {destinations.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-bold text-teal-800 transition hover:bg-teal-100/80"
              >
                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {expanded ? t("account.journeys.hideStops") : t("account.journeys.showStops", { count: destinations.length })}
              </button>
            )}
            {journey.bookingId && (
              <Link
                href={ROUTES.TRIP_DETAIL(journey.bookingId)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
              >
                {t("account.journeys.viewBooking")}
                <ExternalLink size={12} />
              </Link>
            )}
            {journey.tourId && (
              <Link
                href={ROUTES.TOUR_DETAIL(journey.tourId)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
              >
                {t("account.journeys.viewTour")}
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Chi tiết từng điểm dừng trong hành trình */}
      {expanded && destinations.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:px-6">
          <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
            {t("account.journeys.stopsTimelineTitle")}
          </p>
          <ol className="relative space-y-3 border-l-2 border-teal-200/80 pl-5">
            {destinations.map((dest, idx) => {
              const pts = stopPoints(dest);
              const doneTasks = Number(dest.tasksCompleted || 0);
              const totalTasks = Number(dest.totalTasks || (dest.tasks || []).length || 0);
              return (
                <li key={dest.id || `${journey.id}-${dest.destinationId}-${idx}`} className="relative">
                  <span
                    className={`absolute -left-[27px] top-1 grid h-4 w-4 place-items-center rounded-full border-2 border-white ${
                      dest.checkedIn ? "bg-teal-600 text-white" : "bg-slate-300 text-white"
                    }`}
                  >
                    {dest.checkedIn && <CheckCircle2 size={10} />}
                  </span>
                  <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900">
                        <span className="mr-1.5 text-xs font-extrabold text-teal-700">#{dest.orderIndex || idx + 1}</span>
                        {dest.destinationName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                        {dest.checkedInAt ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} className="text-slate-400" />
                            {dateTime(dest.checkedInAt)}
                          </span>
                        ) : (
                          <span>{t("account.journeys.notCheckedIn")}</span>
                        )}
                        {totalTasks > 0 && (
                          <span>
                            {t("account.journeys.tasksProgress", { done: doneTasks, total: totalTasks })}
                          </span>
                        )}
                      </div>
                    </div>
                    {dest.checkedIn && (
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                          pts > 0
                            ? "border border-amber-200 bg-amber-50 text-amber-800"
                            : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {pts > 0
                          ? `+${nf.format(pts)} ${t("account.journeys.pointsUnit")}`
                          : t("account.journeys.checkedInBadge")}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {Number(journey.completionBonusPoints || 0) > 0 && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3.5 py-2 text-xs font-bold text-amber-900">
              <Award size={15} className="shrink-0 text-amber-700" />
              <span>
                {t("account.journeys.completionBonus", {
                  points: nf.format(journey.completionBonusPoints),
                })}
              </span>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

/** Dòng thời gian check-in (mới nhất trước — đồng bộ Nhật ký hành trình trên Mobile). */
function CheckInTimeline({ entries }) {
  const { t, locale } = useI18n();
  const nf = useMemo(() => new Intl.NumberFormat(INTL_LOCALE[locale] || locale), [locale]);

  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
        <MapPin size={28} className="mx-auto text-slate-300" />
        <p className="mt-3 text-sm font-bold text-slate-700">{t("account.journeys.emptyTimelineTitle")}</p>
        <p className="mt-1 text-xs text-slate-500">{t("account.journeys.emptyTimelineDesc")}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_6px_20px_-16px_rgba(15,23,42,0.18)] sm:p-6">
      <ol className="relative space-y-4 border-l-2 border-teal-100 pl-6">
        {entries.map((item) => (
          <li key={item.id} className="relative">
            <span className="absolute -left-[31px] top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-teal-600 ring-4 ring-teal-50" />
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 transition hover:border-teal-200/80 hover:bg-white">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-slate-900">{item.siteName}</p>
                <p className="mt-0.5 text-xs font-medium text-teal-700">
                  {item.tourId ? (
                    <Link href={ROUTES.TOUR_DETAIL(item.tourId)} className="hover:underline">
                      {item.tourName}
                    </Link>
                  ) : (
                    item.tourName
                  )}
                </p>
                {item.checkedInAt && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Clock size={11} />
                    {dateTime(item.checkedInAt)}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                  item.points > 0
                    ? "border border-amber-200 bg-amber-50 text-amber-800"
                    : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {item.points > 0
                  ? `+${nf.format(item.points)} ${t("account.journeys.pointsUnit")}`
                  : t("account.journeys.checkedInBadge")}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Trang Nhật ký hành trình (/account/journeys):
 *  • Tổng quan: số hành trình đã đi, điểm đến đã check-in, tổng điểm thưởng hành trình.
 *  • Tab "Theo chuyến đi": thẻ từng chuyến kèm tiến độ, hạng hoàn thành và chi tiết từng trạm.
 *  • Tab "Dòng thời gian check-in": danh sách tất cả điểm đã check-in mới nhất trước (khớp Mobile).
 */
export default function JourneyLogScreen() {
  const { t, locale } = useI18n();
  const [journeys, setJourneys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewTab, setViewTab] = useState("journeys");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reloadTick, setReloadTick] = useState(0);

  const nf = useMemo(() => new Intl.NumberFormat(INTL_LOCALE[locale] || locale), [locale]);

  const refresh = () => {
    setLoading(true);
    setError("");
    setReloadTick((tick) => tick + 1);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [list] = await Promise.all([
          touristService.myJourneys(),
          touristService.tours({ size: 100 }).catch(() => null),
        ]);
        if (!active) return;
        const sorted = [...(list || [])].sort((a, b) => {
          const ta = new Date(a.completedAt || a.startedAt || a.createdAt || 0).getTime();
          const tb = new Date(b.completedAt || b.startedAt || b.createdAt || 0).getTime();
          return tb - ta;
        });
        setJourneys(sorted);
        setError("");
      } catch (err) {
        if (active) setError(err?.message || t("account.journeys.loadError"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadTick, t]);

  const stats = useMemo(() => {
    let completedCount = 0;
    let totalCheckIns = 0;
    let totalPoints = 0;
    for (const j of journeys) {
      if (j.status === "COMPLETED") completedCount += 1;
      totalCheckIns += checkedInCountOf(j);
      totalPoints += journeyPoints(j);
    }
    return { total: journeys.length, completedCount, totalCheckIns, totalPoints };
  }, [journeys]);

  const filteredJourneys = useMemo(() => {
    if (statusFilter === "all") return journeys;
    return journeys.filter((j) => j.status === statusFilter);
  }, [journeys, statusFilter]);

  const timelineEntries = useMemo(() => {
    const entries = [];
    for (const j of journeys) {
      for (const d of j.destinations || []) {
        if (!d.checkedIn) continue;
        entries.push({
          id: `${j.id}-${d.destinationId}-${d.id || d.orderIndex}`,
          siteName: d.destinationName,
          tourId: j.tourId,
          tourName: getTourPreview(j.tourId, locale)?.title || j.tourName,
          checkedInAt: d.checkedInAt || d.completedAt || j.completedAt || j.startedAt,
          points: stopPoints(d),
        });
      }
    }
    entries.sort((a, b) => new Date(b.checkedInAt || 0).getTime() - new Date(a.checkedInAt || 0).getTime());
    return entries;
  }, [journeys, locale]);

  return (
    <AccountLayout title={t("account.journeyLog")}>
      <div className="space-y-5">
        {/* Hero thống kê hành trình */}
        <section
          aria-label={t("account.journeys.statsAria")}
          className="relative overflow-hidden rounded-3xl border border-teal-200/80 bg-[linear-gradient(135deg,#0f766e_0%,#0d9488_55%,#115e59_100%)] p-5 text-white shadow-[0_14px_34px_-20px_rgba(15,118,110,0.65)] sm:p-6"
        >
          <div className="pointer-events-none absolute -right-12 -top-12 opacity-[0.12]">
            <BronzeDrumMotif size={220} />
          </div>
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-teal-50 backdrop-blur-xs">
                <BookMarked size={12} />
                {t("account.journeys.eyebrow")}
              </p>
              <h2 className="mt-2.5 text-xl font-extrabold tracking-tight sm:text-2xl">
                {t("account.journeys.heroTitle")}
              </h2>
              <p className="mt-1 max-w-xl text-sm text-teal-50/90">
                {t("account.journeys.heroDesc")}
              </p>
            </div>
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-bold text-white backdrop-blur-xs transition hover:bg-white/20 disabled:opacity-60"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
              {t("account.journeys.refresh")}
            </button>
          </div>

          <div className="relative mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-xs font-semibold text-teal-100">{t("account.journeys.statTrips")}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">
                {nf.format(stats.completedCount)}
                <span className="ml-1 text-sm font-semibold text-teal-100/80">
                  / {nf.format(stats.total)}
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-xs font-semibold text-teal-100">{t("account.journeys.statCheckIns")}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{nf.format(stats.totalCheckIns)}</p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-xs font-semibold text-teal-100">{t("account.journeys.statPoints")}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-amber-200">
                +{nf.format(stats.totalPoints)}
              </p>
            </div>
          </div>
        </section>

        {/* Thanh chuyển chế độ xem & bộ lọc */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1">
            {VIEW_TABS.map(({ key, labelKey, Icon }) => {
              const active = viewTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setViewTab(key)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
                    active
                      ? "bg-teal-700 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon size={15} />
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          {viewTab === "journeys" && journeys.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_FILTERS.map(({ key, labelKey }) => {
                const active = statusFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? "border-teal-600 bg-teal-50 text-teal-800"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Nội dung chính */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
            <Loader2 size={18} className="animate-spin text-teal-700" />
            {t("common.loading")}
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-10 text-center"
          >
            <AlertCircle size={26} className="text-rose-600" />
            <p className="text-sm font-bold text-rose-800">{error}</p>
            <button
              type="button"
              onClick={refresh}
              className="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              {t("account.ach.retry")}
            </button>
          </div>
        ) : journeys.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-teal-50 text-teal-700">
              <Compass size={28} />
            </span>
            <h3 className="mt-4 text-base font-extrabold text-slate-900">
              {t("account.journeys.emptyTitle")}
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
              {t("account.journeys.emptyDesc")}
            </p>
            <Link
              href={ROUTES.TOURS}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800"
            >
              <Compass size={16} />
              {t("account.journeys.exploreCta")}
            </Link>
          </div>
        ) : viewTab === "timeline" ? (
          <CheckInTimeline entries={timelineEntries} />
        ) : filteredJourneys.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
            {t("account.journeys.emptyFilter")}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredJourneys.map((journey, index) => (
              <JourneyCard key={journey.id} journey={journey} defaultExpanded={index === 0} />
            ))}
          </div>
        )}
      </div>
    </AccountLayout>
  );
}
