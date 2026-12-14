"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle, Clock3, Loader2, AlertTriangle, CreditCard, RefreshCw } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import TouristShell from "./TouristShell";
import { notifyPaymentCompleted } from "./PendingBooking";
import { touristService } from "../services/touristService";
import { vnd } from "../utils";
import { useT } from "@/i18n";

const MAX_POLL_ATTEMPTS = 24; // Tối đa 24 lần × 5 giây = 2 phút

const VIEW = {
  SUCCESS: { Icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600 ring-emerald-50", titleKey: "home.payment.SUCCESS.title", textKey: "home.payment.SUCCESS.text" },
  NEEDS_REFUND: { Icon: AlertTriangle, tone: "bg-amber-50 text-amber-600 ring-amber-50", title: "Đã nhận thanh toán — cần đối soát hoàn tiền", text: "Giao dịch đã được trừ tiền nhưng không thể áp dụng cho đơn (đơn đã hết chỗ hoặc bị thanh toán trùng). Hệ thống đã tạo yêu cầu hoàn tiền tự động." },
  FAILED: { Icon: XCircle, tone: "bg-rose-50 text-rose-600 ring-rose-50", titleKey: "home.payment.FAILED.title", textKey: "home.payment.FAILED.text" },
  CANCELLED: { Icon: XCircle, tone: "bg-slate-100 text-slate-500 ring-slate-50", titleKey: "home.payment.CANCELLED.title", textKey: "home.payment.CANCELLED.text" },
  PENDING: { Icon: Clock3, tone: "bg-amber-50 text-amber-600 ring-amber-50", titleKey: "home.payment.PENDING.title", textKey: "home.payment.PENDING.text" },
};

/** Trạng thái Booking đã được xác nhận ⇒ đơn KHÔNG còn chờ thanh toán. */
const PAID_BOOKING_STATUSES = ["CONFIRMED", "COMPLETED"];

/**
 * Trạng thái Payment + Booking mà backend trả về ⇒ màn hình tương ứng.
 *
 * ⚠️ Nếu giao dịch bị đánh dấu thanh toán trùng (`duplicatePayment`), cần hoàn tiền
 * (`requiresRefund`), hoặc giao dịch SUCCESS nhưng Booking không ở trạng thái đã xác nhận
 * (ví dụ đã hết chỗ / quá hạn) ⇒ hiển thị cảnh báo `NEEDS_REFUND`, KHÔNG báo thành công ảo.
 */
function viewKeyFor(result) {
  if (!result) return "PENDING";
  if (result.requiresRefund || result.duplicatePayment) return "NEEDS_REFUND";
  if (result.status === "SUCCESS" && result.bookingStatus && !PAID_BOOKING_STATUSES.includes(result.bookingStatus)) {
    return "NEEDS_REFUND";
  }
  const status = result.status;
  if (status === "SUCCESS" || status === "SUPERSEDED") return "SUCCESS";
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "FAILED" || status === "EXPIRED") return "FAILED";
  return "PENDING";
}

/** Trang /payment/result — VNPay chuyển trình duyệt về đây kèm tham số vnp_* đã ký. */
export default function PaymentResultScreen() {
  const t = useT();
  const [state, setState] = useState({ loading: true, result: null, error: "", errorKey: "" });
  const [pollExhausted, setPollExhausted] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [retryingPay, setRetryingPay] = useState(false);
  const [retryError, setRetryError] = useState("");

  /**
   * Đồng bộ lại trạng thái đơn từ server.
   *
   * ⚠️ Không ghi đè thành SUCCESS nếu giao dịch bị đánh dấu trùng lặp hoặc cần hoàn tiền.
   */
  const syncBooking = useCallback(async (result) => {
    if (!result?.bookingId) return result;
    try {
      const booking = await touristService.booking(result.bookingId);
      if (result.duplicatePayment || result.requiresRefund) {
        return { ...result, bookingStatus: booking?.status || result.bookingStatus };
      }
      if (booking && PAID_BOOKING_STATUSES.includes(booking.status)) {
        return { ...result, status: "SUCCESS", bookingStatus: booking.status };
      }
      return { ...result, bookingStatus: booking?.status || result.bookingStatus };
    } catch {
      return result;
    }
  }, []);

  useEffect(() => {
    const search = window.location.search;
    if (!/vnp_/.test(search)) {
      queueMicrotask(() => setState({ loading: false, result: null, error: "", errorKey: "home.payment.noParams" }));
      return;
    }
    let cancelled = false;
    touristService.verifyReturn(search)
      .then((result) => syncBooking(result))
      .then((result) => {
        if (cancelled) return;
        setState({ loading: false, result, error: "", errorKey: "" });
        const nextKey = viewKeyFor(result);
        if (nextKey === "SUCCESS" || nextKey === "NEEDS_REFUND") notifyPaymentCompleted();
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, result: null, error: err?.message || "", errorKey: "home.payment.verifyError" });
      });
    return () => { cancelled = true; };
  }, [syncBooking]);

  /**
   * Tự cập nhật khi còn đang chờ — tối đa MAX_POLL_ATTEMPTS (2 phút) để tránh gọi vô hạn.
   */
  useEffect(() => {
    const { loading, result, error, errorKey } = state;
    if (loading || error || errorKey || !result || pollExhausted) return;
    if (viewKeyFor(result) !== "PENDING") return;

    let attempts = 0;
    let cancelled = false;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts >= MAX_POLL_ATTEMPTS) {
        clearInterval(timer);
        if (!cancelled) setPollExhausted(true);
      }
      touristService.verifyReturn(window.location.search)
        .then(syncBooking)
        .then((next) => {
          if (cancelled) return;
          setState((prev) => ({ ...prev, result: next }));
          const nextKey = viewKeyFor(next);
          if (nextKey !== "PENDING") {
            clearInterval(timer);
            setPollExhausted(false);
            if (nextKey === "SUCCESS" || nextKey === "NEEDS_REFUND") notifyPaymentCompleted();
          }
        })
        .catch(() => { /* giữ nguyên, lần poll sau thử lại */ });
    }, 5000);
    return () => { cancelled = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.loading, state.error, state.errorKey, state.result?.status, state.result?.bookingId, pollExhausted]);

  const checkAgain = async () => {
    setCheckingNow(true);
    setRetryError("");
    try {
      const next = await syncBooking(await touristService.verifyReturn(window.location.search));
      setState((prev) => ({ ...prev, result: next }));
      const nextKey = viewKeyFor(next);
      if (nextKey === "SUCCESS" || nextKey === "NEEDS_REFUND") {
        notifyPaymentCompleted();
        setPollExhausted(false);
      }
    } catch (err) {
      setRetryError(err?.message || "Không thể kiểm tra lại trạng thái thanh toán lúc này.");
    } finally {
      setCheckingNow(false);
    }
  };

  const retryPayment = async () => {
    if (!state.result?.bookingId) return;
    setRetryingPay(true);
    setRetryError("");
    try {
      const payment = await touristService.initPayment(state.result.bookingId);
      if (!payment?.paymentUrl) throw new Error("Không nhận được đường dẫn thanh toán VNPay.");
      window.location.href = payment.paymentUrl;
    } catch (err) {
      setRetryError(err?.message || "Không thể khởi tạo thanh toán lại.");
      setRetryingPay(false);
      // Đồng bộ lại trạng thái đơn để tự ẩn nút "Thanh toán lại ngay" nếu đơn vừa hết hạn.
      if (state.result) {
        syncBooking(state.result).then((synced) => {
          setState((prev) => ({ ...prev, result: synced }));
        }).catch(() => {});
      }
    }
  };

  const { loading, result, error, errorKey } = state;
  const errorText = error || (errorKey ? t(errorKey) : "");
  const key = viewKeyFor(result);
  const view = VIEW[key];
  const canRetryPayment =
    Boolean(result?.bookingId)
    && (key === "FAILED" || key === "CANCELLED")
    && result?.bookingStatus === "PENDING_PAYMENT";
  const viewTitle = view.titleKey ? t(view.titleKey) : view.title;
  const viewText = key === "NEEDS_REFUND" && result?.message
    ? result.message
    : (view.textKey ? t(view.textKey) : view.text);

  return (
    <TouristShell>
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-[0_10px_30px_rgba(16,32,29,0.08)]">
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 size={18} className="animate-spin" />{t("home.payment.verifying")}</p>
          ) : errorText ? (
            <>
              <XCircle size={40} className="mx-auto text-rose-500" />
              <h1 className="mt-3 text-lg font-bold text-slate-900">{t("home.payment.errorTitle")}</h1>
              <p className="mt-1 text-sm text-slate-600">{errorText}</p>
            </>
          ) : (
            <>
              <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full ring-8 ${view.tone}`}><view.Icon size={30} /></span>
              <h1 className="mt-4 text-xl font-extrabold text-slate-900">{viewTitle}</h1>
              <p className="mt-2 text-sm text-slate-600">{viewText}</p>
              {key === "PENDING" && pollExhausted && (
                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <p>Hệ thống chưa nhận được phản hồi cuối từ cổng thanh toán sau 2 phút. Bạn có thể bấm kiểm tra lại hoặc xem chi tiết đơn.</p>
                  <button
                    type="button"
                    onClick={checkAgain}
                    disabled={checkingNow}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                  >
                    {checkingNow ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                    Kiểm tra lại
                  </button>
                </div>
              )}
              <dl className="mt-5 grid grid-cols-2 gap-y-2 rounded-2xl bg-slate-50 p-4 text-left text-sm">
                {result.bookingCode && <><dt className="text-slate-500">{t("home.payment.bookingCode")}</dt><dd className="text-right font-bold text-slate-900">{result.bookingCode}</dd></>}
                {result.amount != null && <><dt className="text-slate-500">{t("home.payment.amount")}</dt><dd className="text-right font-bold tabular-nums text-slate-900">{vnd(result.amount)}</dd></>}
                {result.vnpTransactionNo && <><dt className="text-slate-500">{t("home.payment.vnpTxNo")}</dt><dd className="text-right font-mono text-slate-900">{result.vnpTransactionNo}</dd></>}
              </dl>
              {retryError && (
                <p role="alert" className="mt-3 text-xs font-semibold text-rose-600">{retryError}</p>
              )}
            </>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {canRetryPayment && (
              <button
                type="button"
                onClick={retryPayment}
                disabled={retryingPay}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
              >
                {retryingPay ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
                Thanh toán lại ngay
              </button>
            )}
            {key === "NEEDS_REFUND" && (
              <Link href={`${ROUTES.TRIPS}?tab=refunds`} className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-700">
                Theo dõi hoàn tiền
              </Link>
            )}
            {result?.bookingId && <Link href={ROUTES.TRIP_DETAIL(result.bookingId)} className="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800">{t("home.payment.viewBooking")}</Link>}
            <Link href={ROUTES.TRIPS} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-700 hover:border-teal-300">{t("nav.myTrips")}</Link>
          </div>
        </div>
      </div>
    </TouristShell>
  );
}
