package com.journeygo.modules.user.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Entity
@Table(name = "users", indexes = {
        @Index(name = "idx_users_email", columnList = "email", unique = true)
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 100)
    private String email;

    @Column(name = "password")
    private String password;

    @Column(name = "full_name", nullable = false, length = 150)
    private String fullName;

    @Column(length = 20)
    private String phone;

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "role_id")
    private Role role;

    @Enumerated(EnumType.STRING)
    @Column(name = "auth_provider", length = 30)
    @Builder.Default
    private AuthProvider authProvider = AuthProvider.LOCAL;

    @Column(name = "provider_id", length = 100)
    private String providerId;

    @Column(name = "avatar_url", columnDefinition = "TEXT")
    private String avatarUrl;

    /** Ảnh bìa trang hồ sơ du khách; null = dùng ảnh mặc định. */
    @Column(name = "cover_image_url", columnDefinition = "TEXT")
    private String coverImageUrl;

    @Column(name = "preferred_language", nullable = false, length = 5)
    @Builder.Default
    private String preferredLanguage = "vi";

    @Column(nullable = false)
    @Builder.Default
    private boolean active = true;

    /**
     * ⚠️ SECURITY (SESSION-01): sessionId của phiên đăng nhập WEB đang hoạt động.
     *
     * <p>Chính sách "1 tài khoản chỉ 1 phiên Web": mỗi lần đăng nhập Web sinh một
     * sessionId mới và ghi đè giá trị này. Access token mang claim {@code sid} —
     * khi request đến, server so sánh {@code sid} với giá trị này; lệch ⇒ phiên đã
     * bị đá ⇒ 401.
     *
     * <p>null = chưa có phiên Web nào (hoặc client không khai báo Web) ⇒ không áp dụng
     * chính sách (fail-safe, không đá phiên người dùng ngoài ý muốn).
     */
    @Column(name = "web_session_id", length = 64)
    private String webSessionId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at")
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
        this.updatedAt = Instant.now();
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = Instant.now();
    }
}
