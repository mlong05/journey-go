import { Suspense } from "react";
import AdminPartnersClient from "./PartnersClient";

/**
 * Trang "Quản lý đối tác" (Admin).
 *
 * ⚠️ Client component đọc `?tab=` (để thẻ KPI "Đối tác đang hoạt động" ở trang
 * `/admin` trỏ tới đúng danh sách) ⇒ `useSearchParams` cần nằm trong Suspense
 * để Next.js build không lỗi.
 */
export default function AdminPartnersPage() {
  return (
    <Suspense fallback={null}>
      <AdminPartnersClient />
    </Suspense>
  );
}
