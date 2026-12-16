"use client";
/* eslint-disable @next/next/no-img-element -- ảnh bìa tour đến từ nhiều nguồn (Cloudinary, Wikimedia) */

import Link from "next/link";
import {
  PenLine, TrendingUp, ShieldCheck, Camera, Heart, Ban,
  UserRound, Compass, Clock, Flame, FileText,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { getTourPreview } from "../services/touristService";
import { Avatar } from "./CommunityUI";
import { useT } from "@/i18n";

/** Thẻ "Chia sẻ chuyến đi của bạn" — bấm vào mở hộp viết bài. */
export function ShareCard({ user, onCompose }) {
  const t = useT();
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="flex items-center gap-3">
        {user ? (
          <Avatar name={user.fullName || t("community.you")} url={user.avatarUrl} size={40} />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-50 text-teal-700 ring-1 ring-teal-100">
            <UserRound size={18} />
          </span>
        )}
        <button
          type="button"
          onClick={onCompose}
          className="flex-1 cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-sm text-slate-500 transition hover:border-teal-300 hover:bg-white"
        >
          {t("community.whereDidYouGo")}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><Compass size={13} className="shrink-0 text-teal-600" />{t("community.tipMoment")}</span>
        <span className="inline-flex items-center gap-1.5"><Camera size={13} className="shrink-0 text-teal-600" />{t("community.tipPhoto")}</span>
        <span className="inline-flex items-center gap-1.5"><PenLine size={13} className="shrink-0 text-orange-500" />{t("community.tipAdvice")}</span>
      </div>
    </section>
  );
}

/** Thanh điều hướng nhanh bên trái trên màn hình rộng (xl+) — tận dụng hợp lý không gian hai bên. */
export function CommunityNavCard({ sort, onSort, isTourist, canUseCommunity, onCompose }) {
  const t = useT();
  const showMyPosts = canUseCommunity ?? isTourist;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
      <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        {t("nav.community")}
      </p>
      <nav className="mt-2 space-y-1">
        {[
          { key: "createdAt,desc", label: t("community.sortLatest"), Icon: Clock },
          { key: "likesCount,desc", label: t("community.sortPopular"), Icon: Flame },
        ].map(({ key, label, Icon }) => {
          const active = sort === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSort(key)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                active
                  ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200/70"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Icon size={16} className={active ? "text-teal-700" : "text-slate-400"} />
              <span>{label}</span>
            </button>
          );
        })}

        {showMyPosts && (
          <Link
            href={ROUTES.ACCOUNT_POSTS}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <FileText size={16} className="text-slate-400" />
            <span>{t("account.myPosts")}</span>
          </Link>
        )}

        <Link
          href={ROUTES.HOME}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
        >
          <Compass size={16} className="text-slate-400" />
          <span>{t("footer.exploreTours")}</span>
        </Link>
      </nav>

      <button
        type="button"
        onClick={onCompose}
        className="mt-3 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-700 active:scale-[0.98]"
      >
        <PenLine size={15} />
        {t("community.writePost")}
      </button>
    </section>
  );
}

/** "Tour được nhắc nhiều" — đếm từ các bài đang tải; bấm để lọc bảng tin theo tour. */
export function TopToursCard({ tours, publishedTours = [], activeTourId, onPick }) {
  const tr = useT();
  const validTours = (tours || [])
    .map((t) => {
      const matched = publishedTours.find((pt) => String(pt.tourId) === String(t.tourId));
      const cover = matched?.coverImageUrl || getTourPreview(t.tourId)?.coverImageUrl;
      const rawTitle = (matched?.title || t.title || "").trim();
      const isFallbackId = /^Tour\s*#\d+$/i.test(rawTitle);
      return rawTitle && !isFallbackId ? { ...t, cover, displayTitle: rawTitle } : null;
    })
    .filter(Boolean);

  if (!validTours.length) return null;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
        <TrendingUp size={16} className="text-orange-600" />
        {tr("community.topTours")}
      </h2>
      <ul className="mt-3 space-y-1">
        {validTours.map((t, i) => {
          const { cover, displayTitle } = t;
          const on = String(activeTourId) === String(t.tourId);
          return (
            <li key={t.tourId}>
              <button
                type="button"
                onClick={() => onPick(on ? "" : String(t.tourId))}
                aria-pressed={on}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl p-2 text-left transition ${
                  on ? "bg-teal-50 ring-1 ring-teal-200" : "hover:bg-slate-50"
                }`}
              >
                <span className="relative shrink-0">
                  {cover ? (
                    <img src={cover} alt="" className="h-12 w-12 rounded-xl object-cover" />
                  ) : (
                    <span className="grid h-12 w-12 place-items-center rounded-xl bg-teal-50 text-teal-600 ring-1 ring-teal-100">
                      <Compass size={18} />
                    </span>
                  )}
                  <span className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-teal-800 text-[10px] font-bold text-white ring-2 ring-white">
                    {i + 1}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-bold leading-snug text-slate-800">
                    {displayTitle}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    {tr("community.postCount", { count: t.count })}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Quy tắc cộng đồng ngắn gọn. */
export function GuidelinesCard() {
  const t = useT();
  return (
    <section className="rounded-3xl border border-slate-200 bg-gradient-to-b from-teal-50/70 to-white p-4 shadow-2xs">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
        <ShieldCheck size={16} className="text-teal-700" />
        {t("community.guidelines")}
      </h2>
      <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
        <li className="flex gap-2"><Camera size={14} className="mt-px shrink-0 text-teal-600" />{t("community.ruleRealPhotos")}</li>
        <li className="flex gap-2"><Heart size={14} className="mt-px shrink-0 text-rose-500" />{t("community.ruleRespect")}</li>
        <li className="flex gap-2"><Ban size={14} className="mt-px shrink-0 text-slate-500" />{t("community.ruleNoAds")}</li>
      </ul>
      <p className="mt-3 rounded-xl bg-white/80 px-3 py-2 text-[11px] text-slate-500 ring-1 ring-slate-100">
        {t("community.moderated")}
      </p>
    </section>
  );
}
