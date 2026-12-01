package com.journeygo.modules.booking.entity.enums;

/**
 * Trạng thái điểm danh của một hành khách trong ngày trải nghiệm tour.
 *
 * <ul>
 *   <li>{@link #UNMARKED} — chưa điểm danh (mặc định).</li>
 *   <li>{@link #PRESENT} — có mặt tham gia chuyến đi.</li>
 *   <li>{@link #ABSENT} — vắng mặt.</li>
 * </ul>
 */
public enum PassengerAttendanceStatus {
    UNMARKED,
    PRESENT,
    ABSENT
}
