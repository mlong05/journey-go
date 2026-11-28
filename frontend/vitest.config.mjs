import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    // ⚠️ Node 22+ có `localStorage` built-in (experimental). jsdom 31 phát hiện sự tồn tại
    // của global này và NHƯỜNG việc cấp `localStorage` cho jsdom ⇒ với Node 26 (chưa bật
    // `--localstorage-file`), `localStorage` bị undefined ⇒ mọi test chạm vào storage đều sập.
    // ⇒ Tắt global experimental của Node để jsdom tự cấp storage của riêng nó.
    server: {
      deps: {
        // Không liên quan — giữ mặc định.
      },
    },
    environmentOptions: {
      jsdom: {
        // jsdom chỉ cấp `localStorage`/`sessionStorage` cho origin KHÔNG OPAQUE.
        // Mặc định jsdom dùng `about:blank` (opaque) ⇒ `localStorage` là `undefined`.
        url: "http://localhost:3000",
      },
    },
    globals: true,
    setupFiles: ["./vitest.setup.js"],
    include: ["src/**/*.{test,spec}.{js,jsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.{js,jsx}"],
      exclude: [
        "src/**/*.test.{js,jsx}",
        "src/app/**/page.jsx",
      ],
    },
  },
});
