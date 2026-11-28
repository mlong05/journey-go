/**
 * Thiết lập chung cho Vitest.
 *
 * - `@testing-library/jest-dom` bổ sung các matcher DOM (toBeInTheDocument, ...).
 * - `window.matchMedia` — jsdom không có sẵn ⇒ các hook dùng `prefers-reduced-motion`
 *   hay responsive sẽ văng lỗi.
 * - Polyfill `localStorage` / `sessionStorage` (xem giải thích bên dưới).
 */
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

/**
 * ⚠️ Vì sao phải GHI ĐÈ (không chỉ "nếu chưa có")?
 *
 * Node 22+ có `localStorage` built-in (experimental) và expose nó qua một getter
 * trên `globalThis`. Getter đó trả về một store **SQLite-backed**
 * (`--localstorage-file`).
 *
 * jsdom 31 thấy `globalThis.localStorage` ĐÃ tồn tại nên KHÔNG ghi đè bằng
 * `localStorage` của chính nó ⇒ trong môi trường test, `window.localStorage`
 * là `undefined` ⇒ mọi test chạm vào storage đều sập với
 * `TypeError: Cannot read properties of undefined (reading 'getItem')`.
 *
 * Ngoài ra, store SQLite của Node được **dùng chung giữa các worker song song**
 * của Vitest ⇒ chạy đồng thời sẽ kẹt "database is locked" ⇒ `getLocale()` ném lỗi
 * ⇒ các test khác hỏng theo (false failure ở file khác).
 *
 * ⇒ Ta cài MỘT bản `Storage` in-memory đúng chuẩn W3C, ghi đè cả hai nơi.
 * Cách này không phụ thuộc phiên bản Node ⇒ hoạt động ổn định trên mọi máy/CI.
 */
class MemoryStorage {
  constructor() {
    this._map = new Map();
  }

  get length() {
    return this._map.size;
  }

  key(index) {
    const keys = Array.from(this._map.keys());
    return index >= 0 && index < keys.length ? keys[index] : null;
  }

  getItem(key) {
    const k = String(key);
    return this._map.has(k) ? this._map.get(k) : null;
  }

  setItem(key, value) {
    this._map.set(String(key), String(value));
  }

  removeItem(key) {
    this._map.delete(String(key));
  }

  clear() {
    this._map.clear();
  }
}

function installStorage(name) {
  if (typeof window === "undefined") return;
  const descriptor = {
    value: new MemoryStorage(),
    writable: true,
    configurable: true,
    enumerable: true,
  };
  Object.defineProperty(window, name, descriptor);
  // Ghi đè luôn getter của Node trên `globalThis` (nếu có) để không ai chạm
  // tới store SQLite dùng chung.
  try {
    Object.defineProperty(globalThis, name, descriptor);
  } catch {
    // globalThis không cho ghi đè (vd: property không configurable) ⇒ bỏ qua,
    // `window` vẫn đã được cài đúng.
  }
}

installStorage("localStorage");
installStorage("sessionStorage");

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}
