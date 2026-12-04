"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Bell, CheckCheck, ArrowRight } from "lucide-react";
import AccountLayout from "./AccountLayout";
import { useNotifications } from "@/context/NotificationContext";
import { categoryLabel, formatNotificationText, metaOf, timeAgo } from "@/components/notifications/notificationMeta";
import { ROUTES } from "@/constants/routes";
import { useT, useI18n } from "@/i18n";

/**
 * Trang /account/notifications — danh sách thông báo đầy đủ của du khách.
 *
 * Dùng chung {@link NotificationProvider} với chuông ở header ⇒ không mở thêm
 * luồng SSE. Bấm vào thông báo có `link` sẽ chuyển tới đơn / tour / trang hoàn tiền.
 */
export default function NotificationsScreen() {
  const t = useT();
  return (
    <AccountLayout title={t("notif.title")} description={t("notif.description")}>
      {/* ⚠️ `useNotifications` phải được gọi BÊN TRONG <AccountLayout> (→ TouristShell →
          TouristNotificationProvider). Nếu gọi ở component ngoài thì useContext sẽ trả null
          ⇒ trang luôn hiện "Chưa có thông báo" dù chuông có dữ liệu. */}
      <NotificationList />
    </AccountLayout>
  );
}

/** Nội dung danh sách thông báo — nằm bên trong provider để đọc được context. */
function NotificationList() {
  const ctx = useNotifications();
  const { t, locale } = useI18n();
  const [tab, setTab] = useState("all");
  const [category, setCategory] = useState("ALL");

  const categories = useMemo(() => {
    const seen = new Set();
    for (const n of ctx?.items || []) {
      if (n.category) seen.add(n.category);
    }
    return Array.from(seen);
  }, [ctx?.items]);

  const items = useMemo(() => {
    let list = ctx?.items || [];
    if (tab === "unread") list = list.filter((n) => !n.read);
    if (category !== "ALL") list = list.filter((n) => n.category === category);
    return list;
  }, [ctx?.items, tab, category]);

  const unread = ctx?.unread || 0;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-sm font-semibold" role="tablist" aria-label={t("notif.filter")}>
          {[["all", t("common.all")], ["unread", `${t("notif.unread")}${unread ? ` (${unread})` : ""}`]].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`cursor-pointer rounded-lg px-4 py-2 transition active:scale-[0.98] ${
                tab === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => ctx?.markAllRead()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-bold text-teal-700 transition hover:border-teal-300 hover:bg-teal-50 active:scale-[0.98]"
          >
            <CheckCheck size={15} />{t("notif.markAllRead")}
          </button>
        )}
      </div>

      {categories.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {["ALL", ...categories].map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold transition active:scale-[0.98] ${
                  active
                    ? "border-teal-700 bg-teal-700 text-white shadow-2xs"
                    : "border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700"
                }`}
              >
                {cat === "ALL" ? t("common.all") : categoryLabel(t, cat)}
              </button>
            );
          })}
        </div>
      )}

      {ctx?.loading ? (
        <p className="flex gap-2 py-10 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Bell size={30} className="mx-auto text-teal-600" />
          <p className="mt-2 font-bold text-slate-800">
            {tab === "unread" ? t("notif.allRead") : t("notif.empty")}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {t("notif.emptyDesc")}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((n) => {
            const meta = metaOf(n.category);
            const Icon = meta.icon;
            // ⚠️ BUG-BIZ-06: thông báo lời mời (TOUR_INVITATION) phải dẫn tới màn
            // "Lời mời tham gia tour" — kể cả khi `link` còn null (thông báo cũ).
            const href = n.link || (n.refType === "TOUR_INVITATION" ? ROUTES.ACCOUNT_INVITATIONS : null);
            const Row = href ? Link : "div";
            return (
              <li key={n.id}>
                <Row
                  {...(href ? { href } : {})}
                  onClick={() => ctx?.markRead(n.id)}
                  className={`flex w-full cursor-pointer gap-3 rounded-2xl border bg-white p-4 text-left transition active:scale-[0.995] ${
                    n.read ? "border-slate-200" : "border-teal-200 bg-teal-50/30"
                  } ${href ? "hover:border-teal-300 hover:shadow-xs" : ""}`}
                >
                  <span className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset ${meta.tone}`}>
                    <Icon size={18} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2">
                      <span className={`flex-1 text-sm leading-snug ${n.read ? "font-semibold text-slate-700" : "font-extrabold text-slate-900"}`}>
                        {formatNotificationText(n.title, locale)}
                      </span>
                      {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange-500" aria-label={t("notif.unread")} />}
                    </span>
                    {n.body && <span className="mt-1 block text-[13px] leading-relaxed text-slate-600">{formatNotificationText(n.body, locale)}</span>}
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      <span>{categoryLabel(t, n.category)}</span>
                      <span aria-hidden="true">·</span>
                      <time dateTime={n.createdAt}>{timeAgo(n.createdAt, t, locale)}</time>
                      {href && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 font-semibold text-teal-700">
                            {t("common.view")} <ArrowRight size={11} />
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                </Row>
              </li>
            );
          })}
        </ul>
      )}

      {ctx?.hasMore && items.length > 0 && (
        <button
          type="button"
          onClick={() => ctx?.loadMore()}
          className="mt-4 w-full cursor-pointer rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-bold text-slate-600 transition hover:border-teal-300 hover:text-teal-700 active:scale-[0.99]"
        >
          {t("notif.loadOlder")}
        </button>
      )}
    </>
  );
}
