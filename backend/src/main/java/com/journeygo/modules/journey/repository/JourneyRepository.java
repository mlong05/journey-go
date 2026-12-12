package com.journeygo.modules.journey.repository;

import com.journeygo.modules.journey.entity.Journey;
import com.journeygo.modules.journey.entity.enums.JourneyStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface JourneyRepository extends JpaRepository<Journey, Long> {

    List<Journey> findByUserIdOrderByCreatedAtDesc(Long userId);

    List<Journey> findByUserIdAndStatus(Long userId, JourneyStatus status);

    /** Du khách đã từng bắt đầu hành trình của tour (dùng để đánh dấu bài viết cộng đồng đáng tin). */
    boolean existsByUserIdAndTourId(Long userId, Long tourId);

    Optional<Journey> findByUserIdAndBookingId(Long userId, Long bookingId);

    Optional<Journey> findFirstByUserIdAndBookingIdOrderByCreatedAtDesc(Long userId, Long bookingId);

    /**
     * Hành trình ĐANG DIỄN RA (chưa đi xong) của MỘT ĐƠN cụ thể.
     *
     * <p>⚠️ BUG-BIZ-04: PHẢI lọc theo {@code bookingId} — KHÔNG được lọc theo {@code tourId}.
     * Nếu lọc theo {@code tourId}, du khách đã mua tour "Phố cổ Hội An" (Booking #101) và
     * đã check-in điểm đầu thì khi mở Booking #205 (mua lại cùng tour) ⇒ hệ thống trả về
     * hành trình CŨ của Booking #101 ⇒ check-in bị ghi nhầm sang hành trình cũ thay vì
     * tạo hành trình mới cho Booking #205.
     */
    Optional<Journey> findFirstByUserIdAndBookingIdAndStatusInOrderByCreatedAtDesc(
            Long userId, Long bookingId, List<JourneyStatus> statuses
    );

    @Query("SELECT j FROM Journey j LEFT JOIN FETCH j.destinations WHERE j.id = :id")
    Optional<Journey> findByIdWithDestinations(@Param("id") Long id);

    @Query("SELECT j FROM Journey j LEFT JOIN FETCH j.destinations WHERE j.id = :id AND j.userId = :userId")
    Optional<Journey> findByIdAndUserIdWithDestinations(@Param("id") Long id, @Param("userId") Long userId);

    @Query("SELECT DISTINCT j FROM Journey j LEFT JOIN FETCH j.destinations WHERE j.status = :status")
    List<Journey> findByStatusWithDestinations(@Param("status") JourneyStatus status);
}
