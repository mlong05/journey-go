import {
  Award,
  BadgeCheck,
  Bell,
  CircleAlert,
  ClipboardCheck,
  MessageCircle,
  MessagesSquare,
  Ticket,
  Undo2,
  Wallet,
} from "lucide-react";
import { formatDateVN } from "@/lib/money";
import { INTL_LOCALE } from "@/i18n/core";

/**
 * Biểu tượng + màu theo nhóm thông báo (backend: NotificationType.Category).
 * Bảng màu bám theo tông di sản của JourneyGo: ngọc bích, son, vàng đồng, chàm.
 */
export const CATEGORY_META = {
  REVIEW: { icon: ClipboardCheck, tone: "bg-indigo-50 text-indigo-600 ring-indigo-100", label: "Thẩm định" },
  COMMUNITY: { icon: MessagesSquare, tone: "bg-sky-50 text-sky-600 ring-sky-100", label: "Cộng đồng" },
  REFUND: { icon: Undo2, tone: "bg-amber-50 text-amber-600 ring-amber-100", label: "Hoàn tiền" },
  FINANCE: { icon: Wallet, tone: "bg-emerald-50 text-emerald-700 ring-emerald-100", label: "Tài chính" },
  APPROVED: { icon: BadgeCheck, tone: "bg-emerald-50 text-emerald-600 ring-emerald-100", label: "Đã duyệt" },
  REJECTED: { icon: CircleAlert, tone: "bg-rose-50 text-rose-600 ring-rose-100", label: "Cần xử lý" },
  BOOKING: { icon: Ticket, tone: "bg-teal-50 text-teal-600 ring-teal-100", label: "Đặt chỗ" },
  REWARD: { icon: Award, tone: "bg-amber-50 text-amber-600 ring-amber-100", label: "Phần thưởng" },
  CHAT: { icon: MessageCircle, tone: "bg-violet-50 text-violet-600 ring-violet-100", label: "Tin nhắn" },
};

const FALLBACK = { icon: Bell, tone: "bg-slate-100 text-slate-600 ring-slate-200", label: "Thông báo" };

export const metaOf = (category) => CATEGORY_META[category] || FALLBACK;

/** Nhãn nhóm thông báo theo ngôn ngữ ([t] từ useT() — khu du khách). */
export const categoryLabel = (t, category) =>
  t(CATEGORY_META[category] ? `notifCategory.${category}` : "notifCategory.FALLBACK");

/**
 * Làm sạch tiêu đề / nội dung thông báo từ backend trước khi hiển thị:
 *  - Bỏ emoji trang trí (🎉, ✨...) để giao diện gọn gàng, thực tế.
 *  - Đổi ngày ISO `YYYY-MM-DD` sang `DD/MM/YYYY` (tiếng Việt) và `(0 ngày nữa)` → `(hôm nay)`.
 */
export function formatNotificationText(text, locale = "vi") {
  if (!text) return "";
  let out = String(text)
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (locale === "vi") {
    out = out
      .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3/$2/$1")
      .replace(/\(\s*0\s+ngày nữa\s*\)/gi, "(hôm nay)");
  }
  return out;
}

/**
 * "Vừa xong", "5 phút trước", "Hôm qua", "03/11"...
 * Truyền [t] + [locale] (useI18n) để hiện theo ngôn ngữ đã chọn; không truyền ⇒ tiếng Việt (trang quản trị).
 */
export function timeAgo(value, t, locale = "vi") {
  if (!value) return "";
  const date = new Date(value);
  const diff = Math.max(0, (Date.now() - date.getTime()) / 1000);
  if (t) {
    if (diff < 60) return t("time.justNow");
    if (diff < 3600) return t("time.minutesAgo", { count: Math.floor(diff / 60) });
    if (diff < 86400) return t("time.hoursAgo", { count: Math.floor(diff / 3600) });
    if (diff < 172800) return t("time.yesterday");
    if (diff < 604800) return t("time.daysAgo", { count: Math.floor(diff / 86400) });
    if (locale !== "vi") return new Intl.DateTimeFormat(INTL_LOCALE[locale] || locale, { year: "numeric", month: "short", day: "numeric" }).format(date);
    return formatDateVN(value);
  }
  if (diff < 60) return "Vừa xong";
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  if (diff < 172800) return "Hôm qua";
  if (diff < 604800) return `${Math.floor(diff / 86400)} ngày trước`;
  return formatDateVN(value);
}
