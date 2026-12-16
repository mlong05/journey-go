package com.journeygo.modules.partnerapplication.entity.enums;

/**
 * Hành động trong lịch sử kiểm duyệt đơn đăng ký đối tác.
 */
public enum PartnerApplicationAction {
    /** Người đăng ký gửi đơn (DRAFT → PENDING). */
    SUBMITTED,
    /** Luật sư xác nhận giấy tờ hợp lệ (vẫn giữ trạng thái PENDING chờ Admin duyệt). */
    LEGAL_VERIFIED,
    /** Luật sư đánh dấu giấy tờ không hợp lệ kèm lý do gửi Admin. */
    LEGAL_FLAGGED_INVALID,
    /** Admin duyệt (PENDING → APPROVED). */
    APPROVED,
    /** Admin từ chối (PENDING → REJECTED). */
    REJECTED,
    /** Người đăng ký sửa & gửi lại sau khi bị từ chối (REJECTED → PENDING). */
    RESUBMITTED
}
