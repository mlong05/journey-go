"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { usePathname } from "next/navigation";
import { Scale } from "lucide-react";
import { useRequireLogin } from "@/hooks";
import { useLogout, LogoutModal } from "@/features/auth";
import { Sidebar, DashboardHeader, NotificationBell } from "@/components/layout";
import { NotificationProvider, useQueueRefresh } from "@/context/NotificationContext";
import NotificationToaster from "@/components/notifications/NotificationToaster";
import { getLawyerStats } from "@/features/partnerapplication/services/partnerApplicationService";

const LAWYER_NAV_ITEMS = [
  {
    id: "partner-legal-review",
    label: "Thẩm định hồ sơ đối tác",
    href: "/lawyer",
    icon: Scale,
    group: "Pháp chế",
    badge: null,
  },
];

function LawyerLayoutInner({ children }) {
  const pathname = usePathname();
  const authData = useRequireLogin({ allowedRoles: ["LAWYER"], areaPath: "/lawyer" });
  const { performLogout, logoutModal } = useLogout();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarWide, setIsSidebarWide] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);

  const loadBadges = useCallback(async () => {
    try {
      const stats = await getLawyerStats();
      setPendingCount(Number(stats?.PENDING ?? 0));
    } catch {
      // Badge phụ — không chặn hiển thị trang
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => loadBadges());
  }, [loadBadges, pathname]);

  useQueueRefresh(["partner-legal-review"], () => loadBadges());

  const navItemsWithBadges = useMemo(
    () =>
      LAWYER_NAV_ITEMS.map((item) => {
        if (!pendingCount || pendingCount < 1) return item;
        return {
          ...item,
          badge: {
            text: pendingCount > 99 ? "99+" : String(pendingCount),
            color: "bg-amber-50 text-amber-800 ring-amber-200/80",
          },
        };
      }),
    [pendingCount],
  );

  return (
    <div className="fixed inset-0 h-screen h-[100dvh] w-screen max-w-full max-h-full overflow-hidden flex bg-[#f8f7f4] m-0 p-0 text-slate-800 font-sans antialiased">
      <Sidebar
        role="lawyer"
        navItems={navItemsWithBadges}
        onLogout={performLogout}
        isOpenMobile={isSidebarOpen}
        onCloseMobile={() => setIsSidebarOpen(false)}
        isWide={isSidebarWide}
        onToggleWide={() => setIsSidebarWide((prev) => !prev)}
      />

      <div className="flex-1 min-w-0 w-full h-full max-h-full flex flex-col overflow-hidden">
        <DashboardHeader
          role="lawyer"
          user={authData?.user}
          section="Pháp chế"
          title="Thẩm định hồ sơ đối tác"
          onOpenMenu={() => setIsSidebarOpen(true)}
        >
          <NotificationBell
            hint="Hồ sơ đối tác mới cần xác minh giấy tờ pháp lý sẽ hiện ở đây."
            openLinks={false}
          />
        </DashboardHeader>

        <main className="flex-1 min-h-0 h-full w-full overflow-hidden flex flex-col p-3 sm:p-4 lg:p-5 bg-[#f8f7f4]">
          <div className="w-full max-w-[1600px] mx-auto flex-1 min-h-0 flex flex-col overflow-hidden">
            {children}
          </div>
        </main>
      </div>

      <LogoutModal
        isOpen={logoutModal.isOpen}
        status={logoutModal.status}
        message={logoutModal.message}
      />
    </div>
  );
}

export default function LawyerLayout({ children }) {
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  return (
    <NotificationProvider>
      <LawyerLayoutInner>{children}</LawyerLayoutInner>
      <NotificationToaster openLinks={false} />
    </NotificationProvider>
  );
}
