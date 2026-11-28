package com.journeygo.modules.auth.repository;

import com.journeygo.modules.auth.entity.PasswordResetOtp;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;

@Repository
public interface PasswordResetOtpRepository extends JpaRepository<PasswordResetOtp, Long> {

    Optional<PasswordResetOtp> findTopByEmailAndUsedFalseOrderByCreatedAtDesc(String email);

    Optional<PasswordResetOtp> findTopByEmailAndOtpAndUsedFalseOrderByCreatedAtDesc(String email, String otp);

    /** ⚠️ SECURITY (1.2.3): đếm số OTP đã gửi cho email trong khoảng thời gian (rate limit). */
    long countByEmailAndCreatedAtBetween(String email, Instant from, Instant to);

    /** ⚠️ SECURITY (1.2.3): OTP gần nhất của email (dùng cho cooldown giữa 2 lần gửi). */
    Optional<PasswordResetOtp> findTopByEmailOrderByCreatedAtDesc(String email);

    void deleteByEmail(String email);

    void deleteByExpiryDateBefore(Instant now);
}
