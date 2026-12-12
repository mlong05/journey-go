package com.journeygo.modules.journey.entity.enums;

public enum JourneyStatus {
    NOT_STARTED,
    IN_PROGRESS,
    COMPLETED,
    /** Hết hạn / kết thúc mà chưa check-in điểm nào (No-show trên app): không mở quyền Verified Review. */
    EXPIRED,
    CANCELLED
}
