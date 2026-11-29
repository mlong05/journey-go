package com.journeygo.modules.gamification.repository;

import com.journeygo.modules.gamification.entity.UserPoint;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface UserPointRepository extends JpaRepository<UserPoint, Long> {

    Optional<UserPoint> findByUserId(Long userId);

    boolean existsByUserId(Long userId);

    /**
     * ⚠️ BUG-CON-01 — đọc `user_points` dưới khoá pessimistic (SELECT ... FOR UPDATE).
     *
     * <p>Bối cảnh: {@code UserPoint} có {@code @Version} ⇒ hai luồng cùng cộng/trừ
     * điểm cho MỘT user sẽ đụng nhau và ném
     * {@code ObjectOptimisticLockingFailureException} (lỗi 500) hoặc mất điểm.
     * Trước đây {@link #findByUserId(Long)} đọc KHÔNG khoá ⇒ hai luồng cùng đọc
     * được số dư cũ rồi cùng ghi đè.
     *
     * <p>⇒ Mọi luồng cộng/trừ điểm phải dùng hàm này để serialize trên DB.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from UserPoint p where p.userId = :userId")
    Optional<UserPoint> findByUserIdForUpdate(@Param("userId") Long userId);
}
