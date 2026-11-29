package com.journeygo.modules.auth.repository;

import com.journeygo.modules.auth.entity.RefreshToken;
import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.user.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface RefreshTokenRepository extends JpaRepository<RefreshToken, Long> {

    Optional<RefreshToken> findByToken(String token);

    @Modifying
    @Query("UPDATE RefreshToken r SET r.revoked = true WHERE r.user = :user AND r.revoked = false")
    int revokeAllUserTokens(@Param("user") User user);

    @Modifying
    @Query("UPDATE RefreshToken r SET r.revoked = true WHERE r.token = :token")
    int revokeByToken(@Param("token") String token);

    @Modifying
    @Query("DELETE FROM RefreshToken r WHERE r.expiryDate < :now OR r.revoked = true")
    int deleteExpiredOrRevokedTokens(@Param("now") Instant now);

    // ── SESSION-01: quản lý phiên đăng nhập ────────────────────────────────────

    /**
     * Thu hồi các phiên WEB của tài khoản (đánh dấu {@code revoked = true}).
     *
     * <p>KHÔNG xoá bản ghi để giữ lịch sử kiểm toán và để client cũ nhận được lỗi
     * "phiên đã bị thu hồi" thay vì "token không tồn tại".
     */
    @Modifying
    @Query("""
            UPDATE RefreshToken r
               SET r.revoked = true
             WHERE r.user = :user
               AND r.revoked = false
               AND r.clientType = :clientType
            """)
    int revokeUserTokensByClientType(@Param("user") User user,
                                     @Param("clientType") ClientType clientType);

    /**
     * Lấy các phiên còn hiệu lực của tài khoản (màn hình "thiết bị đang đăng nhập").
     */
    @Query("""
            SELECT r FROM RefreshToken r
             WHERE r.user.id = :userId
               AND r.revoked = false
               AND r.expiryDate > :now
             ORDER BY r.createdAt DESC
            """)
    List<RefreshToken> findActiveSessionsByUserId(@Param("userId") Long userId, @Param("now") Instant now);
}
