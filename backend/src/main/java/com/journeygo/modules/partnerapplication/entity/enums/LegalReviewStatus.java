package com.journeygo.modules.partnerapplication.entity.enums;

/**
 * Kết quả thẩm định hồ sơ pháp lý của Kiểm duyệt viên đối với đơn đăng ký đối tác.
 *
 * <ul>
 *   <li>{@link #PENDING} — Chờ kiểm duyệt viên kiểm tra giấy tờ.</li>
 *   <li>{@link #VALID} — Kiểm duyệt viên xác nhận giấy tờ hợp lệ; Admin có thể duyệt.</li>
 *   <li>{@link #INVALID} — Kiểm duyệt viên báo giấy tờ không hợp lệ kèm lý do; Admin gửi thông báo cho đối tác sửa lại.</li>
 * </ul>
 */
public enum LegalReviewStatus {
    PENDING,
    VALID,
    INVALID
}
