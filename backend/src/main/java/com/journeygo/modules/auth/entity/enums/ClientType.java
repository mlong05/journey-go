package com.journeygo.modules.auth.entity.enums;

/**
 * Nền tảng / lớp client đã cấp phiên đăng nhập.
 *
 * <p>⚠️ SECURITY (SESSION-01): dùng để áp dụng chính sách "1 tài khoản chỉ 1 phiên Web"
 * mà KHÔNG ảnh hưởng tới ứng dụng di động (mobile đăng nhập độc lập, nhiều thiết bị).
 *
 * <ul>
 *   <li>{@link #WEB} — trình duyệt: chỉ 1 phiên active tại một thời điểm. Đăng nhập ở
 *       nơi khác ⇒ phiên cũ bị thu hồi ngay.</li>
 *   <li>{@link #MOBILE} — ứng dụng di động: đăng nhập độc lập, không bị phiên Web đá.</li>
 *   <li>{@link #UNKNOWN} — client không khai báo (VD: bản mobile cũ chưa cập nhật):
 *       KHÔNG áp dụng chính sách thu hồi phiên để không đá phiên người dùng oan.</li>
 * </ul>
 */
public enum ClientType {

    WEB,
    MOBILE,
    UNKNOWN;

    /**
     * Chuyển chuỗi do client gửi lên thành enum.
     *
     * <p>Fail-safe: giá trị thiếu / không hợp lệ ⇒ {@link #UNKNOWN} (không thu hồi phiên).
     */
    public static ClientType from(String value) {
        if (value == null || value.isBlank()) {
            return UNKNOWN;
        }
        try {
            ClientType parsed = valueOf(value.trim().toUpperCase());
            return parsed == null ? UNKNOWN : parsed;
        } catch (IllegalArgumentException e) {
            return UNKNOWN;
        }
    }
}
