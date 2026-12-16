/**
 * Test hồi quy cho BUG-WEB-02 — layout staff phải kiểm tra ROLE.
 *
 * ── VÌ SAO CÓ FILE NÀY? ──────────────────────────────────────────────────
 * Trước đây `useRequireLogin()` CHỈ kiểm tra "đã đăng nhập chưa", không kiểm tra
 * vai trò. Hệ quả: một tài khoản TOURIST gõ trực tiếp URL `/admin/settlements`
 * vẫn thấy TOÀN BỘ menu sidebar Admin + header Admin, phải đợi API trả 403 mới
 * biết mình không có quyền. Vừa lộ cấu trúc quản trị, vừa trải nghiệm rất tệ.
 *
 * ⇒ Nay `useRequireLogin` nhận `allowedRoles` và chuyển hướng ngay về trang chủ
 * của vai trò thật khi role không khớp.
 */
import { describe, it, expect } from "vitest";
import {
  STAFF_AREA_ROLES,
  staffAreaForPath,
  sessionRole,
  homeForRole,
} from "@/hooks/useRequireLogin";

describe("BUG-WEB-02 — guard vai trò ở layout staff", () => {
  it("mỗi khu vực staff có đúng một vai trò được phép", () => {
    expect(STAFF_AREA_ROLES["/admin"]).toEqual(["ADMIN"]);
    expect(STAFF_AREA_ROLES["/moderator"]).toEqual(["CONTENT_MODERATOR"]);
    expect(STAFF_AREA_ROLES["/lawyer"]).toEqual(["LAWYER"]);
    expect(STAFF_AREA_ROLES["/provider"]).toEqual(["CONTENT_PROVIDER"]);
  });

  it("staffAreaForPath nhận diện khu vực theo đường dẫn (kể cả đường dẫn con)", () => {
    expect(staffAreaForPath("/admin")?.area).toBe("/admin");
    expect(staffAreaForPath("/admin/settlements")?.area).toBe("/admin");
    expect(staffAreaForPath("/admin/exports")?.roles).toEqual(["ADMIN"]);
    expect(staffAreaForPath("/moderator/reviews")?.area).toBe("/moderator");
    expect(staffAreaForPath("/lawyer")?.roles).toEqual(["LAWYER"]);
    expect(staffAreaForPath("/provider/finance/wallet")?.area).toBe("/provider");
  });

  it("staffAreaForPath trả null cho trang công khai / trang du khách", () => {
    expect(staffAreaForPath("/")).toBeNull();
    expect(staffAreaForPath("/tours")).toBeNull();
    expect(staffAreaForPath("/my-trips")).toBeNull();
    expect(staffAreaForPath(null)).toBeNull();
  });

  it("sessionRole chuẩn hoá về HOA từ mọi biến thể lưu trữ", () => {
    expect(sessionRole({ role: "admin" })).toBe("ADMIN");
    expect(sessionRole({ roleRaw: "content_moderator" })).toBe("CONTENT_MODERATOR");
    expect(sessionRole({ user: { role: "content_provider" } })).toBe("CONTENT_PROVIDER");
    expect(sessionRole({ role: "tourist" })).toBe("TOURIST");
    expect(sessionRole(null)).toBe("");
  });

  it("homeForRole trả trang chủ đúng theo vai trò", () => {
    expect(homeForRole("ADMIN")).toBe("/admin");
    expect(homeForRole("CONTENT_MODERATOR")).toBe("/moderator");
    expect(homeForRole("LAWYER")).toBe("/lawyer");
    expect(homeForRole("CONTENT_PROVIDER")).toBe("/provider");
    // Du khách bị đẩy ra khỏi khu vực staff ⇒ về trang chủ.
    expect(homeForRole("TOURIST")).toBe("/");
    expect(homeForRole("")).toBe("/");
  });

  it("TOURIST không thuộc bất kỳ vai trò nào của khu vực staff", () => {
    const staffRoles = Object.values(STAFF_AREA_ROLES).flat();
    expect(staffRoles).not.toContain("TOURIST");
    for (const roles of Object.values(STAFF_AREA_ROLES)) {
      expect(roles.includes(sessionRole({ role: "tourist" }))).toBe(false);
    }
  });
});
