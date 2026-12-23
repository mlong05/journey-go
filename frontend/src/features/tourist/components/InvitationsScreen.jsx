"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, AlertTriangle, Mail, CheckCircle2, Clock, Ticket, X, XCircle, Compass } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import AccountLayout from "./AccountLayout";
import { touristService } from "../services/touristService";
import { emitBookingsChanged } from "../services/bookingEvents";
import { longDate, dateTime } from "../utils";
import { useI18n, translate, getLocale } from "@/i18n";

const INVITATION_STATUS = {
  PENDING: { labelKey: "trips.invStatusPending", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  ACCEPTED: { labelKey: "trips.invStatusAccepted", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  EXPIRED: { labelKey: "trips.invStatusExpired", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  REVOKED: { labelKey: "trips.invStatusRevoked", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

/**
 * Trang /account/invitations — các lời mời tham gia tour đang chờ tôi xác nhận.
 *
 * Dùng `GET /bookings/my-invitations` (không cần deep link) — endpoint này cũng tự
 * tạo thông báo cho những lời mời chưa từng được báo.
 */
export default function InvitationsScreen() {
  const { t, locale } = useI18n();
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [popup, setPopup] = useState(null); // { type: "accepted" | "cancelled", message: string }

  const showPopup = useCallback((type, message) => {
    setPopup({ type, message });
  }, []);

  useEffect(() => {
    if (!popup) return undefined;
    const timer = setTimeout(() => setPopup(null), 4000);
    return () => clearTimeout(timer);
  }, [popup]);

  const load = useCallback(() => touristService.myInvitations()
    .then((items) => setState({ loading: false, items, error: "" }))
    .catch((err) => setState({ loading: false, items: [], error: err?.message || translate(locale, "trips.invErrLoad") })), [locale]);
  useEffect(() => { load(); }, [load]);

  const confirm = async (inv) => {
    setBusyId(inv.id); setActionError("");
    try {
      await touristService.confirmInvitation(inv.id);
      // ⚠️ BUG-BIZ-06: báo cho màn "Chuyến đi của tôi" cập nhật ngay (không cần F5).
      emitBookingsChanged({ bookingId: inv.bookingId });
      setConfirmTarget(null);
      await load();
      showPopup("accepted", t("trips.invConfirmSuccessPopup", { title: inv.tourTitle || t("trips.invDefaultTour") }));
    } catch (err) {
      setConfirmTarget(null);
      setActionError(err?.message || t("trips.invErrConfirm"));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelConfirm = () => {
    const title = confirmTarget?.tourTitle || t("trips.invDefaultTour");
    setConfirmTarget(null);
    showPopup("cancelled", t("trips.invCancelConfirmPopup", { title }));
  };

  const pending = state.items.filter((i) => i.status === "PENDING" && i.usable);
  const others = state.items.filter((i) => !(i.status === "PENDING" && i.usable));

  return (
    <AccountLayout title={t("account.invitations")} description={t("trips.invDesc")}>
      {actionError && (
        <p role="alert" className="mb-4 flex items-start gap-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />{actionError}
        </p>
      )}

      {state.loading ? (
        <p className="flex gap-2 py-10 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{t("common.loading")}</p>
      ) : state.error ? (
        <p role="alert" className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          <AlertTriangle size={16} />{state.error}
        </p>
      ) : state.items.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-[0_10px_30px_-20px_rgba(15,23,42,0.16)]">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/60">
            <Mail size={26} strokeWidth={1.8} />
          </div>
          <p className="text-base font-extrabold text-slate-900">{t("trips.invEmptyTitle")}</p>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
            {t("trips.invEmptyDesc")}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link
              href={ROUTES.HOME}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.98]"
            >
              <Compass size={16} />
              {t("nav.explore")}
            </Link>
            <Link
              href={ROUTES.TRIPS}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/40 hover:text-teal-800 active:scale-[0.98]"
            >
              <Ticket size={16} />
              {t("nav.myTrips")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {pending.length > 0 && (
            <section aria-labelledby="pending-inv">
              <h2 id="pending-inv" className="flex items-center gap-2 font-extrabold text-slate-900">
                <Clock size={17} className="text-amber-600" />{t("trips.invPendingHeading", { count: pending.length })}
              </h2>
              <ul className="mt-3 space-y-3">
                {pending.map((inv) => (
                  <li key={inv.id} className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      {t("trips.invInvitedBy", { name: inv.inviterName || t("trips.invDefaultInviter") })}
                    </p>
                    <p className="mt-1 font-extrabold text-slate-900">{inv.tourTitle || t("trips.invDefaultTour")}</p>
                    <p className="mt-0.5 text-sm text-slate-600">
                      {inv.experienceDate ? longDate(inv.experienceDate, locale) : ""}
                      {inv.bookingCode ? ` · ${t("trips.invBookingCode", { code: inv.bookingCode })}` : ""}
                    </p>
                    {inv.expiresAt && (
                      <p className="mt-1 text-xs text-slate-500">{t("trips.invExpiresAt", { time: dateTime(inv.expiresAt) })}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmTarget(inv)}
                        disabled={busyId === inv.id}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.98] disabled:opacity-60"
                      >
                        {busyId === inv.id ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                        {t("trips.invConfirmBtn")}
                      </button>
                      {inv.bookingId && (
                        <Link
                          href={ROUTES.TRIP_DETAIL(inv.bookingId)}
                          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:border-teal-300 hover:text-teal-700 active:scale-[0.98]"
                        >
                          <Ticket size={15} />{t("trips.invViewBooking")}
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {others.length > 0 && (
            <section aria-labelledby="other-inv">
              <h2 id="other-inv" className="font-extrabold text-slate-900">{t("trips.invHandledHeading", { count: others.length })}</h2>
              <ul className="mt-3 space-y-2">
                {others.map((inv) => {
                  const st = INVITATION_STATUS[inv.status] || INVITATION_STATUS.EXPIRED;
                  return (
                    <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">{inv.tourTitle || t("trips.invDefaultTour")}</p>
                        <p className="text-xs text-slate-500">
                          {t("trips.invInvitedByAt", { name: inv.inviterName || t("trips.invDefaultInviter"), time: dateTime(inv.createdAt) })}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>{t(st.labelKey)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Hộp thoại xác nhận trước khi đồng ý tham gia tour */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inv-confirm-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
                  <CheckCircle2 size={20} />
                </span>
                <div>
                  <h3 id="inv-confirm-title" className="text-base font-extrabold text-slate-900">
                    {t("trips.invModalTitle")}
                  </h3>
                  <p className="text-xs text-slate-500">{t("trips.invModalSubtitle")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelConfirm}
                disabled={busyId === confirmTarget.id}
                aria-label={t("trips.invModalCloseAria")}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-sm">
              <p className="font-bold text-slate-900">
                {confirmTarget.tourTitle || t("trips.invDefaultTour")}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {t("trips.invInvitedBy", { name: confirmTarget.inviterName || t("trips.invDefaultInviter") })}
                {confirmTarget.bookingCode ? ` · ${t("trips.invBookingCode", { code: confirmTarget.bookingCode })}` : ""}
              </p>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              {t("trips.invModalQuestion")}
            </p>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCancelConfirm}
                disabled={busyId === confirmTarget.id}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => confirm(confirmTarget)}
                disabled={busyId === confirmTarget.id}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.98] disabled:opacity-60"
              >
                {busyId === confirmTarget.id ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {t("trips.invModalConfirmBtn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Thông báo pop-up kết quả (Đã chọn / Đã hủy) */}
      {popup && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-2xl border px-4 py-3.5 shadow-lg ${
            popup.type === "accepted"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {popup.type === "accepted" ? (
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
          ) : (
            <XCircle size={18} className="mt-0.5 shrink-0 text-amber-600" />
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-bold">
              {popup.type === "accepted" ? t("trips.invPopupAcceptedTitle") : t("trips.invPopupCancelledTitle")}
            </p>
            <p className="mt-0.5 text-xs opacity-90">{popup.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setPopup(null)}
            aria-label={t("trips.invPopupCloseAria")}
            className="rounded-md p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </AccountLayout>
  );
}
