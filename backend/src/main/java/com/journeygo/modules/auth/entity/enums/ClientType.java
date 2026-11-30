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
 *
 * <p>⚠️ SECURITY (BUG-SES-02): {@link #UNKNOWN} KHÔNG còn được phép dùng cho phiên
 * đăng nhập MỚI. Lý do: client có thể cố tình gửi {@code UNKNOWN} (hoặc bỏ trống)
 * để lách chính sách "1 tài khoản chỉ 1 phiên Web" — đăng nhập ở nhiều trình duyệt
 * mà không bị đá phiên cũ.
 *
 * <p>⇒ Với phiên đăng nhập mới, backend chỉ chấp nhận {@code WEB} / {@code MOBILE}.
 * Token CŨ đã cấp trước khi siết (không có claim {@code sid}) vẫn dùng được trong
 * giai đoạn chuyển tiếp (xem {@code SessionService#LEGACY_TOKEN_GRACE_DAYS}).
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

    /**
     * ⚠️ SECURITY (BUG-SES-02): giá trị {@code clientType} HỢP LỆ cho phiên đăng nhập MỚI.
     *
     * <p>{@link #UNKNOWN} bị loại khỏi danh sách ⇒ client KHÔNG thể cố tình gửi
     * {@code UNKNOWN} để né chính sách "1 phiên Web".
     *
     * @return {@code true} nếu {@code value} là {@code WEB} hoặc {@code MOBILE}.
     */
    public static boolean isValidForNewSession(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        try {
            ClientType parsed = valueOf(value.trim().toUpperCase());
            return parsed == WEB || parsed == MOBILE;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
