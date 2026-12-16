package com.journeygo.modules.partnerapplication.entity.enums;

/**
 * Kết quả thẩm định hồ sơ pháp lý của Luật sư đối với đơn đăng ký đối tác.
 *
 * <ul>
 *   <li>{@link #PENDING} — Chờ luật sư kiểm tra giấy tờ.</li>
 *   <li>{@link #VALID} — Luật sư xác nhận giấy tờ hợp lệ; Admin có thể duyệt.</li>
 *   <li>{@link #INVALID} — Luật sư báo giấy tờ không hợp lệ kèm lý do; Admin gửi thông báo cho đối tác sửa lại.</li>
 * </ul>
 */
public enum LegalReviewStatus {
    PENDING,
    VALID,
    INVALID
}
