package com.journeygo.modules.auth.entity;

import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.user.entity.User;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Entity
@Table(name = "refresh_tokens", indexes = {
        @Index(name = "idx_refresh_tokens_token", columnList = "token", unique = true)
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RefreshToken {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 500)
    private String token;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "expiry_date", nullable = false)
    private Instant expiryDate;

    @Column(nullable = false)
    @Builder.Default
    private boolean revoked = false;

    /**
     * ⚠️ SECURITY (SESSION-01): nền tảng / lớp client đã cấp phiên này.
     *
     * <p>Dùng để áp dụng chính sách "1 tài khoản chỉ 1 phiên Web": khi có phiên WEB
     * mới, mọi phiên WEB cũ của cùng tài khoản bị thu hồi; phiên MOBILE giữ nguyên.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "client_type", nullable = false, length = 20)
    @Builder.Default
    private ClientType clientType = ClientType.UNKNOWN;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
    }
}
