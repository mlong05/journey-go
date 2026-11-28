package com.journeygo.modules.tour.repository;

import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface TourSlotRepository extends JpaRepository<TourSlot, Long> {

    List<TourSlot> findByTour_TourIdOrderBySlotDateAsc(Long tourId);

    Optional<TourSlot> findByTour_TourIdAndSlotDate(Long tourId, LocalDate slotDate);

    /** Slot của mọi tour do một đối tác tạo trong khoảng ngày (kèm tour). */
    @Query("""
            SELECT s FROM TourSlot s JOIN FETCH s.tour t
            WHERE t.createdBy.id = :providerId
              AND s.slotDate BETWEEN :from AND :to
            """)
    List<TourSlot> findProviderSlotsBetween(@Param("providerId") Long providerId,
                                            @Param("from") LocalDate from,
                                            @Param("to") LocalDate to);

    /** Slot của nhiều tour trong khoảng ngày — một truy vấn cho cả lịch khởi hành (tránh N+1). */
    @Query("""
            SELECT s FROM TourSlot s
            WHERE s.tour.tourId IN :tourIds
              AND s.slotDate BETWEEN :from AND :to
            ORDER BY s.slotDate ASC
            """)
    List<TourSlot> findByTourIdsBetween(@Param("tourIds") List<Long> tourIds,
                                        @Param("from") LocalDate from,
                                        @Param("to") LocalDate to);

    List<TourSlot> findByTour_TourIdAndSlotDateInAndStatus(Long tourId, List<LocalDate> dates, TourSlotStatus status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM TourSlot s WHERE s.id = :id")
    Optional<TourSlot> findByIdForUpdate(@Param("id") Long id);

    /**
     * Lấy slot kèm khóa pessimistic write — dùng khi cần đảm bảo tính nguyên tử khi
     * nhiều người đặt cùng một ngày.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM TourSlot s WHERE s.tour.tourId = :tourId AND s.slotDate = :slotDate")
    Optional<TourSlot> findByTourAndDateForUpdate(@Param("tourId") Long tourId,
                                                   @Param("slotDate") LocalDate slotDate);

    /**
     * Khoá TOÀN BỘ slot của một tour, sắp xếp theo {@code id} TĂNG DẦN.
     *
     * <p>Dùng trong {@code TourSlotService.syncSlots} để việc đồng bộ slot (đóng/mở bán,
     * đổi sức chứa) không chạy song song với {@code BookingService} đang giữ chỗ —
     * cả hai cùng khoá theo THỨ TỰ ID TĂNG DẦN ⇒ không có deadlock AB-BA.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM TourSlot s WHERE s.tour.tourId = :tourId ORDER BY s.id ASC")
    List<TourSlot> findByTour_TourIdForUpdateOrderByIdAsc(@Param("tourId") Long tourId);

    /**
     * Cập nhật RIÊNG cột {@code status} của slot — KHÔNG đụng tới {@code booked_count}.
     *
     * <p>⚠️ (CON-01 / Batch 0.4.1) Nếu dùng {@code save(entity)} cho slot đã có booking,
     * Hibernate sẽ ghi đè cả {@code booked_count} bằng giá trị CŨ trong entity ⇒ mất cập
     * nhật số chỗ đã đặt ⇒ overselling. Câu UPDATE có điều kiện này chỉ chạm đúng cột
     * {@code status}.
     */
    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Query("UPDATE TourSlot s SET s.status = :status WHERE s.id = :slotId")
    int updateStatusOnly(@Param("slotId") Long slotId, @Param("status") TourSlotStatus status);

    /**
     * Cập nhật RIÊNG cột {@code capacity} của slot — KHÔNG đụng tới {@code booked_count}.
     *
     * <p>⚠️ (CON-01 / Batch 0.4.1) Xem {@link #updateStatusOnly} — chỉ được dùng cho slot
     * CHƯA có booking (booked_count = 0), nếu không sức chứa có thể xuống dưới số chỗ
     * đã đặt.
     */
    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Query("UPDATE TourSlot s SET s.capacity = :capacity WHERE s.id = :slotId")
    int updateCapacityOnly(@Param("slotId") Long slotId, @Param("capacity") int capacity);

    /**
     * Giữ chỗ N slot trên một {@link TourSlot} bằng một câu UPDATE có điều kiện.
     *
     * <p>Trả về số hàng được cập nhật: {@code 1} = giữ chỗ thành công, {@code 0} = không
     * đủ chỗ (slot đã hết hoặc đã đóng). Nhờ điều kiện {@code booked_count + :n <= capacity}
     * nằm ngay trong câu UPDATE ⇒ không thể overselling kể cả khi nhiều request chạy song song.
     *
     * <p>⚠️ {@code clearAutomatically = false} là BẮT BUỘC: nếu để {@code true}, Hibernate sẽ
     * DETACH mọi entity đang được quản lý trong PersistenceContext — trong đó có
     * {@code Booking} — giữa transaction. Sau đó {@code BookingResponse.fromEntity(booking)}
     * truy cập collection lazy {@code booking.getSlotHolds()} sẽ ném
     * {@code LazyInitializationException: could not initialize proxy - no Session}.
     */
    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Query("""
            UPDATE TourSlot s
            SET s.bookedCount = s.bookedCount + :count
            WHERE s.id = :slotId
              AND s.status = com.journeygo.modules.tour.entity.TourSlotStatus.OPEN
              AND s.capacity > 0
              AND s.bookedCount + :count <= s.capacity
            """)
    int atomicReserveSlots(@Param("slotId") Long slotId, @Param("count") int count);

    /**
     * Đọc số chỗ đã đặt HIỆN TẠI trong DB (bypass PersistenceContext).
     *
     * <p>⚠️ (CON-06 / Phase 3.1) Cần thiết sau khi chạy một bulk UPDATE: giá trị trong
     * entity đang quản lý vẫn là giá trị CŨ (bulk UPDATE không cập nhật
     * PersistenceContext) ⇒ nếu ta ghi entity đó, Hibernate sẽ flush giá trị cũ xuống DB
     * ⇒ MẤT CẬP NHẬT (lost update) ⇒ overselling.
     *
     * <p>⇒ Đọc bằng scalar query trả về {@code Integer} — Hibernate KHÔNG cache kết quả
     * scalar của JPQL aggregate trong PersistenceContext ⇒ luôn trả về giá trị mới nhất
     * từ DB.
     *
     * @return số chỗ đã đặt, hoặc {@code null} nếu slot không tồn tại
     */
    @Query("SELECT s.bookedCount FROM TourSlot s WHERE s.id = :slotId")
    Integer findBookedCountForUpdate(@Param("slotId") Long slotId);

    /**
     * TĂNG {@code booked_count} của một slot trong doàn ghép (merged group).
     *
     * <p>⚠️ (CON-06 / Phase 3.1) KHÁC với {@link #atomicReserveSlots}: trong doàn ghép,
     * sức chứa là {@code mergedCapacity} — MỘT con số dùng chung cho CẢ HAI slot — nên
     * điều kiện {@code booked_count + n <= capacity} của từng slot KHÔNG áp dụng được
     * (sức chứa ghép có thể lớn hơn sức chứa từng slot).
     *
     * <p>⇒ Method này chỉ cộng thêm, KHÔNG kiểm tra sức chứa. Việc kiểm tra
     * {@code bookedA + bookedB + n <= mergedCapacity} đã được thực hiện trước đó trong
     * {@code BookingService} dưới khoá pessimistic write của CẢ HAI slot (theo id tăng
     * dần) ⇒ không thể vượt sức chứa ghép.
     *
     * <p>⚠️ {@code clearAutomatically = false} — xem giải thích ở {@link #atomicReserveSlots}.
     */
    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Query("""
            UPDATE TourSlot s
            SET s.bookedCount = s.bookedCount + :count
            WHERE s.id = :slotId
              AND s.status = com.journeygo.modules.tour.entity.TourSlotStatus.OPEN
            """)
    int atomicIncrementBookedCount(@Param("slotId") Long slotId, @Param("count") int count);

    /**
     * Giải phóng N slot trên một {@link TourSlot} — chỉ giảm khi còn đủ chỗ đã đặt.
     *
     * <p>⚠️ (CON-03 / Batch 0.4.2) Điều kiện cũ {@code s.bookedCount > 0} cho phép giảm
     * quá số chỗ đã đặt (ví dụ booked=1, count=3 ⇒ booked=-2) ⇒ số dư âm khiến sức chứa
     * thực tế vượt quá {@code capacity} ⇒ overselling. Điều kiện mới là
     * {@code s.bookedCount >= :count} ⇒ chỉ giải phóng được đúng số chỗ đã giữ.
     *
     * <p>⚠️ {@code clearAutomatically = false} — xem giải thích ở {@link #atomicReserveSlots}.
     *
     * @return số hàng được cập nhật (0 nghĩa là slot đã ở trạng thái 0 — không âm số dư)
     */
    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Query("""
            UPDATE TourSlot s
            SET s.bookedCount = s.bookedCount - :count
            WHERE s.id = :slotId
              AND s.bookedCount >= :count
            """)
    int atomicReleaseSlots(@Param("slotId") Long slotId, @Param("count") int count);
}
