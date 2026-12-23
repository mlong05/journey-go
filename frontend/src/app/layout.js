import { Suspense } from "react";
import { Geist, Geist_Mono, Inter, Plus_Jakarta_Sans, Dancing_Script } from "next/font/google";
import LocaleSync from "@/components/common/LocaleSync";
import SessionHeartbeat from "@/components/common/SessionHeartbeat";
import "./globals.css";

/**
 * Font chuẩn của JourneyGo: Geist (sans) + Geist Mono (mono).
 *
 * LƯU Ý QUAN TRỌNG về subset "vietnamese":
 * - Ứng dụng là tiếng Việt, nên BẮT BUỘC phải nạp subset "vietnamese".
 * - Nếu chỉ nạp "latin", các ký tự có dấu (ệ, ễ, ữ, ị, ạ, ỗ...) sẽ bị
 *   trình duyệt fallback sang font hệ thống (Arial/Segoe UI), gây vỡ
 *   hiệu ứng "phông chữ lạc" giữa tiêu đề và con số.
 * - Geist_Mono cũng cần subset "vietnamese" vì các bảng quản trị hiển thị
 *   giá tiền và mã định danh bằng font-mono.
 */
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext", "vietnamese"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext", "vietnamese"],
  display: "swap",
});

/**
 * Inter — font cho các màn hình quản trị dạng SaaS (trang Tổng quan vận hành).
 * Nạp subset "vietnamese" với lý do giống trên.
 */
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext", "vietnamese"],
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const dancingScript = Dancing_Script({
  variable: "--font-script",
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["600", "700"],
  display: "swap",
});

export const metadata = {
  title: "Journey Go - Nền tảng Du lịch & Di sản Việt Nam",
  description: "Cổng thông tin, số hóa điểm đến và quản trị du lịch di sản Việt Nam.",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      // data-bisskin="disabled" — vô hiệu hoá Browser Identity Service (BIS) extension
      // BIS chèn thuộc tính bis_skin_checked="1" vào DOM và phá vỡ hydration của React.
      // Đặt attribute này trên <html> giúp BIS bỏ qua toàn bộ trang.
      data-bisskin="disabled"
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${plusJakartaSans.variable} ${dancingScript.variable} font-sans h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <Suspense fallback={null}>
          <LocaleSync />
        </Suspense>
        <Suspense fallback={null}>
          {/* ⚠️ SECURITY (SESSION-01): phát hiện phiên bị đá mà không cần reload trang. */}
          <SessionHeartbeat />
        </Suspense>
        {children}
        {/* ⚠️ KHÔNG nạp Google Identity Services (GSI) ở đây nữa.
            Đăng nhập Google dùng luồng REDIRECT OAuth2 chuẩn của backend
            (`/oauth2/authorization/google`) ⇒ không cần script bên thứ ba,
            tránh One Tap/FedCM và giảm rủi ro bên thứ ba. */}
      </body>
    </html>
  );
}
