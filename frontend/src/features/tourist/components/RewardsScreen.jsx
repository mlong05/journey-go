"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Loader2, Coins, Ticket, TrendingUp, TrendingDown, Copy, Check,
  CheckCircle2, AlertTriangle, History, ChevronLeft, ChevronRight, Tag,
} from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import AccountLayout, { refreshAccountSummary } from "./AccountLayout";
import { touristService } from "../services/touristService";
import { dateTime, longDate, todayIso, vnd } from "../utils";
import { useI18n, translate, getLocale, INTL_LOCALE } from "@/i18n";

const VOUCHER_STATUS = {
  AVAILABLE: { labelKey: "account.rewards.voucherStatus.AVAILABLE", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  USED: { labelKey: "account.rewards.voucherStatus.USED", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  EXPIRED: { labelKey: "account.rewards.voucherStatus.EXPIRED", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const VOUCHER_PAGE_SIZE = 6;
const HISTORY_PAGE_SIZE = 10;

const discountLabel = (v, t) => (v.discountType === "PERCENTAGE"
  ? t("account.rewards.discountPercent", { value: Number(v.discountValue) })
  : t("account.rewards.discountAmount", { amount: vnd(v.discountValue) }));

function Pager({ page, totalPages, onChange, t }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        <ChevronLeft size={14} />{t("account.rewards.prevPage")}
      </button>
      <span className="text-xs font-semibold tabular-nums text-slate-500">
        {t("account.rewards.pageInfo", { page, total: totalPages })}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        {t("account.rewards.nextPage")}<ChevronRight size={14} />
      </button>
    </div>
  );
}

/**
 * Trang /account/rewards — tập trung quản lý điểm thưởng, đổi voucher & lịch sử giao dịch điểm.
 * (Bộ sưu tập huy hiệu đã được gom về đúng trang /account/achievements — Thành tựu & Huy hiệu.)
 */
export default function RewardsScreen() {
  const { t, locale } = useI18n();
  const numLocale = INTL_LOCALE[locale];
  const [data, setData] = useState({
    loading: true, points: null, history: [], mine: [], shop: [],
  });
  const [redeeming, setRedeeming] = useState(null);
  const [copiedCode, setCopiedCode] = useState("");
  const [notice, setNotice] = useState({ ok: "", err: "" });

  const [tab, setTab] = useState("vouchers"); // "vouchers" | "history"
  const [voucherFilter, setVoucherFilter] = useState("ALL"); // ALL | AVAILABLE | USED | EXPIRED
  const [shopScope, setShopScope] = useState("PLATFORM"); // "PLATFORM" | "PARTNER"
  const [minePage, setMinePage] = useState(1);
  const [shopPage, setShopPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);

  const load = useCallback(() => {
    Promise.all([
      touristService.myPoints().catch(() => null),
      touristService.pointHistory().catch(() => []),
      touristService.myVouchers().catch(() => []),
      touristService.vouchers().catch(() => []),
    ]).then(([points, history, mine, shop]) => {
      setData({ loading: false, points, history, mine, shop });
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  const { loading, points, history, mine, shop } = data;
  const balance = Number(points?.currentBalance ?? 0);

  const effectiveVoucherStatus = (v) => {
    if (v.status === "AVAILABLE" && v.expiryDate && String(v.expiryDate).slice(0, 10) < todayIso()) {
      return "EXPIRED";
    }
    return v.status;
  };

  const filteredMine = useMemo(
    () => (voucherFilter === "ALL" ? mine : mine.filter((v) => effectiveVoucherStatus(v) === voucherFilter)),
    [mine, voucherFilter],
  );
  const mineTotalPages = Math.max(1, Math.ceil(filteredMine.length / VOUCHER_PAGE_SIZE));
  const safeMinePage = Math.min(minePage, mineTotalPages);
  const visibleMine = filteredMine.slice((safeMinePage - 1) * VOUCHER_PAGE_SIZE, safeMinePage * VOUCHER_PAGE_SIZE);

  const platformShop = useMemo(
    () => shop.filter((v) => v.voucherScope !== "PARTNER" && v.partnerId == null),
    [shop],
  );
  const partnerShop = useMemo(
    () => shop.filter((v) => v.voucherScope === "PARTNER" || v.partnerId != null),
    [shop],
  );
  const activeShop = shopScope === "PARTNER" ? partnerShop : platformShop;
  const shopTotalPages = Math.max(1, Math.ceil(activeShop.length / VOUCHER_PAGE_SIZE));
  const safeShopPage = Math.min(shopPage, shopTotalPages);
  const visibleShop = activeShop.slice((safeShopPage - 1) * VOUCHER_PAGE_SIZE, safeShopPage * VOUCHER_PAGE_SIZE);

  const historyTotalPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);
  const visibleHistory = history.slice((safeHistoryPage - 1) * HISTORY_PAGE_SIZE, safeHistoryPage * HISTORY_PAGE_SIZE);

  const { confirm, confirmDialog } = useConfirm();

  const copyCode = async (code) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? "" : prev)), 2000);
    } catch {
      // Trình duyệt chặn clipboard
    }
  };

  const redeem = async (voucher) => {
    if (redeeming) return;
    const need = Number(voucher.pointsRequired || 0);
    const ok = await confirm({
      title: t("account.rewards.redeemBtn"),
      subject: voucher.title,
      description: `${need.toLocaleString(numLocale)} ${t("account.points")} · ${discountLabel(voucher, t)}`,
      confirmLabel: t("account.rewards.redeemBtn"),
      cancelLabel: t("common.cancel"),
    });
    if (!ok) return;
    setRedeeming(voucher.id);
    setNotice({ ok: "", err: "" });
    try {
      const res = await touristService.redeemVoucher(voucher.id);
      const loc = getLocale();
      setNotice({
        ok: translate(loc, "account.rewards.redeemSuccess", {
          title: voucher.title,
          code: res?.userVoucherCode || translate(loc, "account.rewards.viewInWallet"),
        }),
        err: "",
      });
      refreshAccountSummary();
      load();
    } catch (err) {
      setNotice({ ok: "", err: err?.message || translate(getLocale(), "account.rewards.redeemError") });
    } finally {
      setRedeeming(null);
    }
  };

  const TABS = [
    { key: "vouchers", label: t("account.rewards.tabVouchers"), count: mine.length + shop.length, Icon: Ticket },
    { key: "history", label: t("account.rewards.tabHistory"), count: history.length, Icon: History },
  ];

  return (
    <AccountLayout title={t("nav.rewards")}>
      {confirmDialog}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-busy="true">
          <div className="jg-shimmer h-28 rounded-3xl" />
          <div className="jg-shimmer h-28 rounded-3xl" />
          <div className="jg-shimmer h-28 rounded-3xl" />
        </div>
      ) : (
        <div className="space-y-4">
          {/* ── 3 thẻ số dư điểm thưởng ── */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-3xl bg-[linear-gradient(150deg,#0b5d56,#0f766e)] p-5 text-white">
              <p className="flex items-center gap-1.5 text-sm font-medium text-teal-50/85">
                <Coins size={15} />
                {t("account.rewards.availablePoints")}
              </p>
              <p className="mt-1.5 text-3xl font-extrabold tabular-nums">
                {balance.toLocaleString(numLocale)}
              </p>
            </div>
            <div className="rounded-3xl border border-slate-200 bg-white p-5">
              <p className="flex items-center gap-1.5 text-sm font-medium text-slate-500">
                <TrendingUp size={15} className="text-emerald-600" />
                {t("account.rewards.lifetimeEarned")}
              </p>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                {(points?.lifetimeEarned ?? 0).toLocaleString(numLocale)}
              </p>
            </div>
            <div className="rounded-3xl border border-slate-200 bg-white p-5">
              <p className="flex items-center gap-1.5 text-sm font-medium text-slate-500">
                <Tag size={15} className="text-teal-700" />
                {t("account.rewards.lifetimeSpent")}
              </p>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                {(points?.lifetimeSpent ?? 0).toLocaleString(numLocale)}
              </p>
            </div>
          </div>

          {notice.ok && (
            <p role="status" className="flex items-start gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />{notice.ok}
            </p>
          )}
          {notice.err && (
            <p role="alert" className="flex items-start gap-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />{notice.err}
            </p>
          )}

          {/* ── Thanh 2 tab trọng tâm: Voucher · Lịch sử điểm ── */}
          <div role="tablist" className="flex gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1.5">
            {TABS.map(({ key, label, count, Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(key)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                    active ? "bg-white text-teal-800 shadow-xs ring-1 ring-slate-200/80" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    active ? "bg-teal-50 text-teal-700" : "bg-slate-200/70 text-slate-600"
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ── Tab 1: Voucher của tôi & Đổi voucher ── */}
          {tab === "vouchers" && (
            <div className="space-y-4">
              <section className="rounded-3xl border border-slate-200 bg-white p-5" aria-labelledby="my-vouchers">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id="my-vouchers" className="flex items-center gap-2 font-extrabold text-slate-900">
                    <Ticket size={17} className="text-teal-700" />
                    {t("account.rewards.myVouchersHeading", { count: mine.length })}
                  </h2>
                  {mine.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {["ALL", "AVAILABLE", "USED", "EXPIRED"].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => { setVoucherFilter(st); setMinePage(1); }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                            voucherFilter === st ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {st === "ALL" ? t("common.all") : t(VOUCHER_STATUS[st].labelKey)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {visibleMine.length ? (
                  <>
                    <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {visibleMine.map((v) => {
                        const effStatus = effectiveVoucherStatus(v);
                        const st = VOUCHER_STATUS[effStatus] || VOUCHER_STATUS.EXPIRED;
                        const available = effStatus === "AVAILABLE";
                        const copied = copiedCode === v.userVoucherCode;
                        const isPartner = v.voucherScope === "PARTNER" || v.partnerId != null;
                        return (
                          <li
                            key={v.id}
                            className={`min-w-0 rounded-2xl border p-4 transition ${
                              available
                                ? "border-teal-200/90 border-l-4 border-l-teal-600 bg-white"
                                : "border-slate-200 bg-slate-50/70 opacity-80"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className={`mb-1 inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                                  isPartner
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-teal-200 bg-teal-50 text-teal-800"
                                }`}>
                                  {isPartner
                                    ? (v.partnerName || t("account.rewards.scopePartnerBadge"))
                                    : t("account.rewards.scopePlatformBadge")}
                                </span>
                                <p className="text-sm font-bold text-slate-900">{v.voucherTitle}</p>
                              </div>
                              <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
                                {t(st.labelKey)}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5">
                              <code className={`min-w-0 truncate font-mono text-xs font-bold ${available ? "text-teal-800" : "text-slate-400 line-through"}`}>
                                {v.userVoucherCode}
                              </code>
                              {available && v.userVoucherCode && (
                                <button
                                  type="button"
                                  onClick={() => copyCode(v.userVoucherCode)}
                                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-teal-300 hover:text-teal-700"
                                >
                                  {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                  {copied ? "OK" : "Copy"}
                                </button>
                              )}
                            </div>
                            <p className="mt-2 text-xs text-slate-500">
                              {v.expiryDate ? t("account.rewards.expiryDate", { date: longDate(v.expiryDate.slice(0, 10), locale) }) : ""}
                              {v.pointsSpent ? ` · ${t("account.rewards.redeemedWithPoints", { count: v.pointsSpent })}` : ""}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                    <Pager page={safeMinePage} totalPages={mineTotalPages} onChange={setMinePage} t={t} />
                  </>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    {mine.length ? t("account.rewards.vouchersEmptyFilter") : t("account.rewards.myVouchersEmpty")}
                  </p>
                )}
              </section>

              {shop.length > 0 && (
                <section className="rounded-3xl border border-slate-200 bg-white p-5" aria-labelledby="shop-vouchers">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="shop-vouchers" className="flex items-center gap-2 font-extrabold text-slate-900">
                      <Tag size={17} className="text-teal-700" />
                      {t("account.rewards.redeemHeading")}
                    </h2>
                    <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                      {[
                        { key: "PLATFORM", label: t("account.rewards.scopePlatform"), count: platformShop.length },
                        { key: "PARTNER", label: t("account.rewards.scopePartner"), count: partnerShop.length },
                      ].map(({ key, label, count }) => {
                        const active = shopScope === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => { setShopScope(key); setShopPage(1); }}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                              active
                                ? "bg-teal-700 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            <span>{label}</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
                              active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-600"
                            }`}>
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {shopScope === "PARTNER"
                      ? t("account.rewards.scopePartnerHint")
                      : t("account.rewards.scopePlatformHint")}
                  </p>
                  {visibleShop.length > 0 ? (
                    <>
                      <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {visibleShop.map((v) => {
                          const need = Number(v.pointsRequired || 0);
                          const can = balance >= need && v.active !== false && (v.remainingQuantity == null || v.remainingQuantity > 0);
                          const isPartner = v.voucherScope === "PARTNER" || v.partnerId != null;
                          return (
                            <li
                              key={v.id}
                              className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-teal-300/90"
                            >
                              <div className="mb-1.5 flex items-center gap-1.5">
                                <span className={`inline-block rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                                  isPartner
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-teal-200 bg-teal-50 text-teal-800"
                                }`}>
                                  {isPartner
                                    ? (v.partnerName || t("account.rewards.scopePartnerBadge"))
                                    : t("account.rewards.scopePlatformBadge")}
                                </span>
                              </div>
                              <p className="text-sm font-bold text-slate-900">{v.title}</p>
                              {v.description && <p className="mt-1 text-xs leading-relaxed text-slate-600">{v.description}</p>}
                              <p className="mt-2 text-sm font-extrabold text-orange-700">
                                {discountLabel(v, t)}{v.maxDiscountAmount ? ` ${t("account.rewards.maxDiscount", { amount: vnd(v.maxDiscountAmount) })}` : ""}
                              </p>
                              <p className="mt-1.5 inline-flex flex-wrap items-center gap-1 text-xs text-slate-500">
                                <Coins size={12} className="text-amber-600" />
                                <span className="font-bold text-slate-700">{need.toLocaleString(numLocale)} {t("account.points")}</span>
                                {v.minOrderAmount ? ` · ${t("account.rewards.minOrder", { amount: vnd(v.minOrderAmount) })}` : ""}
                                {v.validDays ? ` · ${t("account.rewards.validDays", { count: v.validDays })}` : ""}
                              </p>
                              <div className="mt-auto pt-3.5">
                                <button
                                  type="button"
                                  onClick={() => redeem(v)}
                                  disabled={!can || Boolean(redeeming)}
                                  className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                                >
                                  {redeeming === v.id && <Loader2 size={14} className="animate-spin" />}
                                  {can
                                    ? t("account.rewards.redeemBtn")
                                    : balance < need
                                      ? t("account.rewards.needMorePoints", { count: (need - balance).toLocaleString(numLocale) })
                                      : t("account.rewards.outOfVouchers")}
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      <Pager page={safeShopPage} totalPages={shopTotalPages} onChange={setShopPage} t={t} />
                    </>
                  ) : (
                    <p className="mt-4 text-sm text-slate-500">{t("account.rewards.scopeEmpty")}</p>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ── Tab 2: Lịch sử điểm (phân trang 10 giao dịch/trang) ── */}
          {tab === "history" && (
            <section className="rounded-3xl border border-slate-200 bg-white p-5" aria-labelledby="point-history">
              <h2 id="point-history" className="flex items-center gap-2 font-extrabold text-slate-900">
                <History size={17} className="text-teal-700" />
                {t("account.rewards.pointHistoryHeading")}
              </h2>
              {visibleHistory.length ? (
                <>
                  <ul className="mt-3 divide-y divide-slate-100">
                    {visibleHistory.map((h) => {
                      const plus = Number(h.amount) >= 0;
                      return (
                        <li key={h.id} className="flex items-center gap-3 py-2.5 text-sm">
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${plus ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}>
                            {plus ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-slate-800">{h.description || h.transactionType}</span>
                            <span className="text-xs text-slate-400">{dateTime(h.createdAt)}</span>
                          </span>
                          <span className={`shrink-0 font-bold tabular-nums ${plus ? "text-emerald-700" : "text-rose-600"}`}>
                            {plus ? "+" : ""}{h.amount}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <Pager page={safeHistoryPage} totalPages={historyTotalPages} onChange={setHistoryPage} t={t} />
                </>
              ) : <p className="mt-2 text-sm text-slate-500">{t("account.rewards.pointHistoryEmpty")}</p>}
            </section>
          )}
        </div>
      )}
    </AccountLayout>
  );
}
