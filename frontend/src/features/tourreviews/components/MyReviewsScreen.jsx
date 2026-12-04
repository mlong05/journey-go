"use client";
/* eslint-disable @next/next/no-img-element -- ảnh review từ Cloudinary */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  Compass,
  EyeOff,
  Loader2,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { ROUTES } from "@/constants/routes";
import { useAuthSession } from "@/hooks";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import PaginationBar from "@/components/ui/PaginationBar";
import { PAGE_SIZE } from "@/lib/pagination";
import AccountLayout from "@/features/tourist/components/AccountLayout";
import { shortDate } from "@/features/tourist/utils";
import tourReviewService from "../services/tourReviewService";
import { StarDisplay } from "./StarRating";
import TourReviewModal from "./TourReviewModal";
import ReviewRepliesThread from "./ReviewRepliesThread";

/**
 * Trang /account/reviews — "Đánh giá của tôi" (E2g).
 *
 * <p>Danh sách toàn bộ đánh giá du khách đã gửi kèm:
 *  • trạng thái hiển thị (đang hiển thị / đã bị ẩn bởi kiểm duyệt),
 *  • phản hồi của nhà tour (kèm trạng thái duyệt),
 *  • thao tác sửa / xoá trong cửa sổ 7 ngày (E2h).
 */
export default function MyReviewsScreen() {
  const { t, locale } = useI18n();
  const auth = useAuthSession();
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [state, setState] = useState({ loading: true, items: [], totalPages: 1, totalElements: 0, page: 0, error: "" });
  const [busyId, setBusyId] = useState(null);
  const [editingReview, setEditingReview] = useState(null);

  const load = useCallback((page = 0) => {
    setState((s) => ({ ...s, loading: true }));
    return tourReviewService
      .getMyReviews({ page, size: PAGE_SIZE })
      .then((res) => {
        const items = Array.isArray(res?.content) ? res.content : [];
        setState({
          loading: false,
          items,
          totalPages: Math.max(1, Number(res?.totalPages || 1)),
          totalElements: Number(res?.totalElements ?? items.length),
          page,
          error: "",
        });
      })
      .catch((err) =>
        setState({
          loading: false,
          items: [],
          totalPages: 1,
          totalElements: 0,
          page,
          error: err?.payload?.message || err?.message || t("reviews.loadError"),
        }),
      );
  }, [t]);

  useEffect(() => {
    load(0);
  }, [load]);

  const handleDelete = async (review) => {
    const ok = await confirm({
      tone: "danger",
      icon: "reject",
      title: t("reviews.deleteConfirmTitle"),
      description: t("reviews.deleteConfirmDesc"),
      confirmLabel: t("reviews.deleteReview"),
      cancelLabel: t("reviews.cancel"),
    });
    if (!ok) return;
    setBusyId(review.id);
    try {
      await tourReviewService.deleteReview(review.id);
      await load(state.page);
    } catch (err) {
      setState((s) => ({ ...s, error: err?.payload?.message || err?.message || t("reviews.deleteError") }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AccountLayout title={t("reviews.myReviewsTitle")} description={t("reviews.myReviewsDesc")}>
      {confirmDialog}

      {state.error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          <AlertTriangle size={16} /> {state.error}
        </p>
      )}

      {state.loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin" /> {t("common.loading")}
        </p>
      ) : state.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Star size={30} className="mx-auto text-amber-400" />
          <p className="mt-2 font-bold text-slate-800">{t("reviews.myReviewsEmptyTitle")}</p>
          <p className="mt-1 text-sm text-slate-500">{t("reviews.myReviewsEmptyDesc")}</p>
          <button
            type="button"
            onClick={() => router.push("/trips")}
            className="mt-4 cursor-pointer rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
          >
            {t("reviews.myReviewsGoTrips")}
          </button>
        </div>
      ) : (
        <ul className="space-y-3">
          {state.items.map((r) => (
            <li key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {r.tourCoverImageUrl ? (
                    <Link href={ROUTES.TOUR_DETAIL(r.tourId)} className="h-12 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200">
                      <img src={r.tourCoverImageUrl} alt="" className="h-full w-full object-cover" />
                    </Link>
                  ) : (
                    <span className="grid h-12 w-16 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
                      <Compass size={18} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {r.tourId ? (
                      <Link href={ROUTES.TOUR_DETAIL(r.tourId)} className="block truncate text-sm font-bold text-slate-900 transition hover:text-teal-700">
                        {r.tourTitle}
                      </Link>
                    ) : (
                      <p className="truncate text-sm font-bold text-slate-900">{r.tourTitle}</p>
                    )}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="font-mono text-slate-400">#{r.bookingCode}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={11} className="text-slate-400" />
                        {t("reviews.verifiedDate", { date: shortDate(r.experienceDate, locale) })}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StarDisplay value={r.overallRating} size={15} />
                  {r.hidden ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                      <EyeOff size={11} /> {t("reviews.hiddenByModerator")}
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      {t("reviews.visibleBadge")}
                    </span>
                  )}
                </div>
              </div>

              {r.title && <p className="mt-2 text-sm font-bold text-slate-900">{r.title}</p>}
              <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{r.comment}</p>

              {r.imageUrls?.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {r.imageUrls.map((src, i) => (
                    <img key={src + i} src={src} alt="" className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                  ))}
                </div>
              )}

              <ReviewRepliesThread
                reviewId={r.id}
                legacyProviderReply={r.providerReply}
                legacyProviderRepliedByName={r.providerRepliedByName}
                currentUserId={auth?.user?.id ?? r.reviewerId ?? null}
                canReply={!r.hidden}
              />

              {r.providerReplyStatus === "PENDING" && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                  {t("reviews.replyPending")}
                </p>
              )}

              {r.hidden && r.hiddenReason && (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <b>{t("reviews.hideReasonLabel")}:</b> {r.hiddenReason}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {r.canEdit && (
                  <button
                    type="button"
                    onClick={() => setEditingReview(r)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil size={13} /> {t("reviews.editReview")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => handleDelete(r)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 size={13} /> {t("reviews.deleteReview")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!state.loading && state.items.length > 0 && (
        <div className="mt-4">
          <PaginationBar
            page={state.page}
            totalPages={state.totalPages}
            totalElements={state.totalElements}
            unit={t("reviews.unit")}
            onChange={(p) => load(p)}
            className="rounded-2xl border border-slate-200/80"
          />
        </div>
      )}
      {editingReview && (
        <TourReviewModal
          bookingId={editingReview.bookingId}
          tourTitle={editingReview.tourTitle}
          experienceDate={editingReview.experienceDate}
          existingReview={editingReview}
          onClose={() => setEditingReview(null)}
          onSaved={() => {
            setEditingReview(null);
            load(state.page);
          }}
        />
      )}
    </AccountLayout>
  );
}
