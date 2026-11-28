package com.journeygo.modules.auth.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Entity
@Table(name = "password_reset_otps", indexes = {
        @Index(name = "idx_password_reset_otps_email", columnList = "email"),
        @Index(name = "idx_password_reset_otps_otp", columnList = "otp")
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PasswordResetOtp {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String email;

    @Column(nullable = false, length = 10)
    private String otp;

    @Column(name = "expiry_date", nullable = false)
    private Instant expiryDate;

    @Column(nullable = false)
    @Builder.Default
    private boolean used = false;

    /**
     * ⚠️ SECURITY (1.2.3): số lần người dùng đã nhập SAI mã OTP cho mã này.
     *
     * <p>Chặn brute-force 6 chữ số (1.000.000 khả năng / mã). Khi đạt ngưỡng,
     * mã bị vô hiệu hoá và người dùng phải yêu cầu mã mới.
     */
    @Column(name = "attempt_count", nullable = false)
    @Builder.Default
    private int attemptCount = 0;

    /** ⚠️ SECURITY (1.2.3): thời điểm gửi OTP gần nhất — dùng cho cooldown giữa 2 lần gửi. */
    @Column(name = "last_sent_at")
    private Instant lastSentAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
    }

    public boolean isExpired() {
        return Instant.now().isAfter(this.expiryDate);
    }
}
