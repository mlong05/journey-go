package com.journeygo.modules.booking.repository;

import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface BookingPassengerRepository extends JpaRepository<BookingPassenger, Long> {

    List<BookingPassenger> findByBooking_IdOrderByCreatedAtAsc(Long bookingId);

    List<BookingPassenger> findByBooking_IdAndStatusOrderByCreatedAtAsc(Long bookingId,
                                                                       BookingPassengerStatus status);

    Optional<BookingPassenger> findByIdAndBooking_Id(Long id, Long bookingId);

    boolean existsByBooking_IdAndLinkedUserIdAndStatus(Long bookingId, Long linkedUserId, BookingPassengerStatus status);

    /** Hành khách đã liên kết với một User cụ thể (dùng để kiểm tra quyền truy cập). */
    List<BookingPassenger> findByLinkedUserIdAndStatus(Long linkedUserId, BookingPassengerStatus status);

    /**
     * Tất cả hành khách đang hoạt động của một User (dùng để tính quyền xem tour).
     *
     * <p>⚠️ BUG-BIZ-03: chỉ lấy hành khách {@code ACTIVE}. Hành khách đã bị THAY THẾ
     * ({@code REPLACED}) hoặc bị THU HỒI ({@code REVOKED}) không còn quyền xem tour
     * của booking đó.
     */
    @Query("""
            SELECT p FROM BookingPassenger p
            WHERE p.linkedUserId = :linkedUserId
              AND p.status = com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE
              AND p.booking.status IN :statuses
            """)
    List<BookingPassenger> findByLinkedUserIdAndBooking_StatusIn(@Param("linkedUserId") Long linkedUserId,
                                                                @Param("statuses") List<com.journeygo.modules.booking.entity.enums.BookingStatus> statuses);

    /**
     * Thống kê hành khách ĐANG HOẠT ĐỘNG theo (tour, ngày, trạng thái booking, loại khách)
     * cho các tour của một đối tác — dùng cho màn "Theo lịch khởi hành".
     *
     * <p>Mỗi dòng: {@code [tourId, experienceDate, bookingStatus, guestType, guestCount, seatCount]}.
     *
     * <p>⚠️ Hành khách của đơn đã được Admin duyệt hoàn tiền bị LOẠI — khách đã
     * hoàn tiền thì không còn tham gia chuyến đi.
     *
     * <p>⚠️ (BUG-REF-01) CHỈ loại đơn bị hoàn vì KHÁCH TỪ HỦY. Yêu cầu hoàn do
     * ĐỔI HÀNH KHÁCH chỉ hoàn phần chênh lệch giá ⇒ khách VẪN đi tour ⇒ phải giữ.
     */
    @Query("""
            SELECT b.tour.tourId, b.experienceDate, b.status, p.guestType,
                   COUNT(p), SUM(CASE WHEN p.countsTowardSlot = true THEN 1 ELSE 0 END)
            FROM BookingPassenger p JOIN p.booking b
            WHERE b.tour.createdBy.id = :providerId
              AND b.experienceDate BETWEEN :from AND :to
              AND p.status = com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE
              AND NOT EXISTS (
                  SELECT rr.id FROM RefundRequest rr
                  WHERE rr.payment.booking.id = b.id
                    AND rr.status IN :refundStatuses
                    AND (rr.refundSource IS NULL OR rr.refundSource NOT IN ('PASSENGER_CHANGE', 'DUPLICATE_PAYMENT'))
              )
            GROUP BY b.tour.tourId, b.experienceDate, b.status, p.guestType
            """)
    List<Object[]> aggregateProviderPassengers(@Param("providerId") Long providerId,
                                               @Param("from") LocalDate from,
                                               @Param("to") LocalDate to,
                                               @Param("refundStatuses") List<RefundStatus> refundStatuses);

    /**
     * Thống kê tiến độ điểm danh hành khách ĐANG HOẠT ĐỘNG theo (tour, ngày, trạng thái điểm danh)
     * cho các đơn đã thanh toán (CONFIRMED / COMPLETED) và chưa bị hoàn tiền hủy đơn.
     *
     * <p>Mỗi dòng: {@code [tourId, experienceDate, attendanceStatus, guestCount]}.
     */
    @Query("""
            SELECT b.tour.tourId, b.experienceDate, p.attendanceStatus, COUNT(p)
            FROM BookingPassenger p JOIN p.booking b
            WHERE b.tour.createdBy.id = :providerId
              AND b.experienceDate BETWEEN :from AND :to
              AND b.status IN :attendingStatuses
              AND p.status = com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE
              AND NOT EXISTS (
                  SELECT rr.id FROM RefundRequest rr
                  WHERE rr.payment.booking.id = b.id
                    AND rr.status IN :refundStatuses
                    AND (rr.refundSource IS NULL OR rr.refundSource NOT IN ('PASSENGER_CHANGE', 'DUPLICATE_PAYMENT'))
              )
            GROUP BY b.tour.tourId, b.experienceDate, p.attendanceStatus
            """)
    List<Object[]> aggregateProviderAttendance(
            @Param("providerId") Long providerId,
            @Param("from") LocalDate from,
            @Param("to") LocalDate to,
            @Param("attendingStatuses") List<com.journeygo.modules.booking.entity.enums.BookingStatus> attendingStatuses,
            @Param("refundStatuses") List<RefundStatus> refundStatuses);

    /**
     * Lấy tất cả hành khách ACTIVE thuộc các đơn hợp lệ (đã thanh toán, chưa hoàn tiền hủy đơn)
     * của một lịch khởi hành (tour × ngày) để đối tác điểm danh hàng loạt.
     */
    @Query("""
            SELECT p FROM BookingPassenger p JOIN FETCH p.booking b
            WHERE b.tour.createdBy.id = :providerId
              AND b.tour.tourId = :tourId
              AND b.experienceDate = :experienceDate
              AND b.status IN :attendingStatuses
              AND p.status = com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE
              AND NOT EXISTS (
                  SELECT rr.id FROM RefundRequest rr
                  WHERE rr.payment.booking.id = b.id
                    AND rr.status IN :refundStatuses
                    AND (rr.refundSource IS NULL OR rr.refundSource NOT IN ('PASSENGER_CHANGE', 'DUPLICATE_PAYMENT'))
              )
            ORDER BY b.id ASC, p.createdAt ASC
            """)
    List<BookingPassenger> findActiveAttendingPassengersForDeparture(
            @Param("providerId") Long providerId,
            @Param("tourId") Long tourId,
            @Param("experienceDate") LocalDate experienceDate,
            @Param("attendingStatuses") List<com.journeygo.modules.booking.entity.enums.BookingStatus> attendingStatuses,
            @Param("refundStatuses") List<RefundStatus> refundStatuses);

    /**
     * Danh sách hành khách đang tham gia (đã thanh toán, chưa hoàn tiền) thuộc các TourSlot chỉ định —
     * dùng cho bảng tổng hợp hành khách đoàn ghép (Passenger Manifest) của 2 tour ghép.
     *
     * <p>Mỗi dòng: {@code [BookingPassenger, bookingCode, tourId, tourTitle, providerUserId, tourSlotId]}.
     *
     * <p>⚠️ (BUG-REF-01) Đơn chỉ bị loại khi KHÁCH TỪ HỦY (không có
     * {@code refund_source} hoặc khác {@code PASSENGER_CHANGE}). Yêu cầu hoàn do
     * đổi hành khách ⇒ khách vẫn đi tour ⇒ vẫn phải có mặt trong manifest.
     */
    @Query("""
            SELECT p, b.bookingCode, t.tourId, t.title, t.createdBy.id, h.tourSlot.id
            FROM BookingPassenger p
            JOIN p.booking b
            JOIN b.tour t
            JOIN b.slotHolds h
            WHERE h.tourSlot.id IN :slotIds
              AND h.released = false
              AND p.status = com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE
              AND b.status IN :attendingStatuses
              AND NOT EXISTS (
                  SELECT rr.id FROM RefundRequest rr
                  WHERE rr.payment.booking.id = b.id
                    AND rr.status IN :refundStatuses
                    AND (rr.refundSource IS NULL OR rr.refundSource NOT IN ('PASSENGER_CHANGE', 'DUPLICATE_PAYMENT'))
              )
            ORDER BY h.tourSlot.id ASC, b.id ASC, p.createdAt ASC
            """)
    List<Object[]> findAttendingPassengersByTourSlotIds(
            @Param("slotIds") List<Long> slotIds,
            @Param("attendingStatuses") List<com.journeygo.modules.booking.entity.enums.BookingStatus> attendingStatuses,
            @Param("refundStatuses") List<RefundStatus> refundStatuses);
}
