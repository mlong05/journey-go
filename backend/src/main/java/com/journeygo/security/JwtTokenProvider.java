package com.journeygo.security;

import com.journeygo.modules.auth.entity.enums.ClientType;
import io.jsonwebtoken.*;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Slf4j
@Component
public class JwtTokenProvider {

    @Value("${jwt.secret}")
    private String jwtSecret;

    @Value("${jwt.access-token-expiration-ms:900000}")
    private long accessTokenExpirationMs;

    @Value("${jwt.refresh-token-expiration-ms:604800000}")
    private long refreshTokenExpirationMs;

    private SecretKey getSigningKey() {
        byte[] keyBytes;
        try {
            keyBytes = Decoders.BASE64.decode(jwtSecret);
        } catch (IllegalArgumentException e) {
            keyBytes = jwtSecret.getBytes(StandardCharsets.UTF_8);
        }
        return Keys.hmacShaKeyFor(keyBytes);
    }

    public String generateAccessToken(Authentication authentication) {
        UserPrincipal userPrincipal = (UserPrincipal) authentication.getPrincipal();
        return generateAccessToken(userPrincipal.getUsername(), userPrincipal.getId());
    }

    public String generateAccessToken(String email, Long userId) {
        return generateAccessToken(email, userId, null);
    }

    /**
     * Cấp access token kèm claim {@code sid} (sessionId) và {@code ct} (clientType).
     *
     * <p>⚠️ SECURITY (SESSION-01): claim {@code sid} cho phép server phát hiện phiên đã
     * bị "đá" (đăng nhập ở nơi khác) kể cả khi access token chưa hết hạn.
     *
     * <p>⚠️ SECURITY (BUG-SES-02): claim {@code ct} cho biết token thuộc nền tảng nào
     * (WEB / MOBILE) mà KHÔNG cần tin {@code User-Agent} (có thể giả mạo). Token MOBILE
     * không bao giờ mang {@code sid} ⇒ đăng nhập/đăng xuất trên Mobile KHÔNG ảnh hưởng
     * phiên Web.
     *
     * @param sessionId sessionId của phiên hiện tại, null nếu không áp dụng chính sách phiên.
     * @param clientType nền tảng client, null nếu không xác định.
     */
    public String generateAccessToken(String email, Long userId, String sessionId) {
        return generateAccessToken(email, userId, sessionId, null);
    }

    /**
     * Cấp access token kèm claim {@code sid} (sessionId) và {@code ct} (clientType).
     */
    public String generateAccessToken(String email, Long userId, String sessionId, ClientType clientType) {
        Date now = new Date();
        Date expiryDate = new Date(now.getTime() + accessTokenExpirationMs);

        var builder = Jwts.builder()
                .subject(email)
                .claim("userId", userId)
                .issuedAt(now)
                .expiration(expiryDate);
        if (sessionId != null && !sessionId.isBlank()) {
            builder.claim("sid", sessionId);
        }
        if (clientType != null) {
            builder.claim("ct", clientType.name());
        }
        return builder.signWith(getSigningKey()).compact();
    }

    public String generateRefreshToken(String email) {
        Date now = new Date();
        Date expiryDate = new Date(now.getTime() + refreshTokenExpirationMs);

        return Jwts.builder()
                .subject(email)
                .issuedAt(now)
                .expiration(expiryDate)
                .signWith(getSigningKey())
                .compact();
    }

    public String getUsernameFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        return claims.getSubject();
    }

    /**
     * Lấy {@code userId} trong claims của access token.
     *
     * <p>Dùng cho WebSocket: sau khi xác thực token ở bước STOMP CONNECT, server cần biết
     * id người dùng để định tuyến tin nhắn tới đúng hội thoại.
     */
    public Long getUserIdFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        Object userId = claims.get("userId");
        if (userId == null) {
            return null;
        }
        return userId instanceof Number number ? number.longValue() : Long.valueOf(userId.toString());
    }

    /**
     * Lấy {@code sid} (sessionId) trong claims của access token.
     *
     * <p>⚠️ SECURITY (SESSION-01): dùng để kiểm tra phiên còn hiệu lực hay không.
     * Trả về null nghĩa là token không mang claim này ⇒ không áp dụng chính sách phiên.
     */
    public String getSessionIdFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        Object sid = claims.get("sid");
        return sid == null ? null : String.valueOf(sid);
    }

    /**
     * Lấy {@code ct} (clientType) trong claims của access token.
     *
     * <p>⚠️ SECURITY (BUG-SES-02): nền tảng client đã cấp token. KHÔNG dùng
     * {@code User-Agent} (có thể giả mạo). Trả về null nghĩa là token cũ (không có
     * claim này) ⇒ coi như {@code UNKNOWN}.
     */
    public ClientType getClientTypeFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        Object ct = claims.get("ct");
        return ct == null ? ClientType.UNKNOWN : ClientType.from(String.valueOf(ct));
    }

    public Date getExpirationFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        return claims.getExpiration();
    }

    /**
     * Lấy thời điểm cấp token ({@code iat}).
     *
     * <p>⚠️ SECURITY (BUG-SES-02): dùng để kiểm tra token LEGACY (không có claim
     * {@code sid} / {@code ct}) còn nằm trong giai đoạn chuyển tiếp hay không.
     */
    public Date getIssuedAtFromToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();

        return claims.getIssuedAt();
    }

    public boolean validateToken(String token) {
        try {
            Jwts.parser()
                    .verifyWith(getSigningKey())
                    .build()
                    .parseSignedClaims(token);
            return true;
        } catch (SecurityException | MalformedJwtException e) {
            log.error("Chữ ký JWT không hợp lệ: {}", e.getMessage());
        } catch (ExpiredJwtException e) {
            log.error("Token JWT đã hết hạn: {}", e.getMessage());
        } catch (UnsupportedJwtException e) {
            log.error("Token JWT không được hỗ trợ: {}", e.getMessage());
        } catch (IllegalArgumentException e) {
            log.error("Chuỗi claims JWT trống: {}", e.getMessage());
        }
        return false;
    }

    public long getAccessTokenExpirationMs() {
        return accessTokenExpirationMs;
    }

    public long getRefreshTokenExpirationMs() {
        return refreshTokenExpirationMs;
    }
}
