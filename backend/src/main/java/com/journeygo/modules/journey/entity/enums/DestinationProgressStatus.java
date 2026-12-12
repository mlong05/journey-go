package com.journeygo.modules.journey.entity.enums;

public enum DestinationProgressStatus {
    NOT_STARTED,
    IN_PROGRESS,
    /** Đã check-in thật nhưng chưa làm / đang làm dở Câu đố khi đã sang điểm kế tiếp. */
    PARTIAL,
    /** Đã sang điểm kế tiếp nhưng quên check-in điểm này (có thể quay lại check-in thật hoặc check-in bù). */
    MISSED,
    /** Đã khôi phục bằng check-in bù trong ngày tour. */
    RECOVERED,
    /** Miễn do thời tiết / bất khả kháng. */
    EXEMPTED,
    COMPLETED,
    NO_SHOW,
    SKIPPED
}
