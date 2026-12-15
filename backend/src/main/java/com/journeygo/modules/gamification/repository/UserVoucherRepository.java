package com.journeygo.modules.gamification.repository;

import com.journeygo.modules.gamification.entity.UserVoucher;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserVoucherRepository extends JpaRepository<UserVoucher, Long> {

    @Query("SELECT uv FROM UserVoucher uv JOIN FETCH uv.voucher WHERE uv.userId = :userId ORDER BY uv.redeemedAt DESC")
    List<UserVoucher> findByUserIdWithVoucher(@Param("userId") Long userId);

    @Query("SELECT uv FROM UserVoucher uv JOIN FETCH uv.voucher WHERE uv.userId = :userId AND uv.status = :status ORDER BY uv.expiryDate ASC")
    List<UserVoucher> findByUserIdAndStatusWithVoucher(@Param("userId") Long userId, @Param("status") UserVoucherStatus status);

    Optional<UserVoucher> findByUserVoucherCode(String userVoucherCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT uv FROM UserVoucher uv WHERE uv.userVoucherCode = :code")
    Optional<UserVoucher> findByUserVoucherCodeForUpdate(@Param("code") String userVoucherCode);

    @Query("SELECT uv FROM UserVoucher uv JOIN FETCH uv.voucher WHERE uv.userVoucherCode = :code AND uv.userId = :userId")
    Optional<UserVoucher> findByUserVoucherCodeAndUserId(@Param("code") String userVoucherCode, @Param("userId") Long userId);

    /**
     * (CON-04 / Batch 1.5.3) Lấy {@code UserVoucher} kèm khoá PESSIMISTIC_WRITE.
     *
     * <p>Voucher là tài nguyên HẠN CHẾ (mỗi mã chỉ dùng 1 lần). Nếu không khoá, hai
     * request đặt tour song song có thể cùng đọc trạng thái {@code AVAILABLE} rồi cùng
     * đánh dấu {@code USED} ⇒ voucher bị dùng 2 lần ⇒ mất tiền thật.
     *
     * <p>Khoá ở tầng DB (không phải {@code @Version}) ⇒ chỉ 1 request được đi tiếp,
     * request còn lại chờ ⇒ không cần retry logic ở tầng service.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT uv FROM UserVoucher uv JOIN FETCH uv.voucher WHERE uv.userVoucherCode = :code AND uv.userId = :userId")
    Optional<UserVoucher> findByUserVoucherCodeAndUserIdForUpdate(@Param("code") String userVoucherCode,
                                                                  @Param("userId") Long userId);

    boolean existsByUserVoucherCode(String userVoucherCode);

    long countByVoucher_Id(Long voucherId);
}
