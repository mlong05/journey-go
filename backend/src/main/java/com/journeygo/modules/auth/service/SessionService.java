package com.journeygo.modules.auth.service;

import com.journeygo.modules.auth.entity.RefreshToken;
import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.auth.repository.RefreshTokenRepository;
import com.journeygo.modules.user.entity.User;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;

/**
 * ⚠️ SECURITY (SESSION-01) — Quản lý phiên đăng nhập.
 *
 * <p><b>Vấn đề đã sửa:</b> trước đây hệ thống KHÔNG có khái niệm "phiên". Mỗi lần
 * đăng nhập đều tạo một refresh token mới và access token là JWT stateless ⇒ cùng một
 * tài khoản có thể đăng nhập đồng thời ở vô hạn nơi (nhiều tab, nhiều profile trình
 * duyệt, nhiều thiết bị), và phiên cũ vẫn dùng được.
 *
 * <p><b>Chính sách mới (Web):</b> 1 tài khoản chỉ có <b>MỘT</b> phiên Web active.
 * Khi có phiên Web mới ⇒ mọi phiên Web cũ của tài khoản đó bị thu hồi ngay ⇒ phiên cũ
 * không refresh được token nữa, và access token cũ bị từ chối nhờ claim {@code sid}.
 *
 * <p><b>Mobile:</b> đăng nhập độc lập, KHÔNG bị phiên Web đá (người dùng có thể dùng
 * app trên nhiều thiết bị).
 *
 * <p><b>Cơ chế:</b>
 * <ul>
 *   <li>Mỗi phiên có 1 {@code sessionId} (chuỗi ngẫu nhiên 32 byte hex).</li>
 *   <li>Nguồn sự thật bền vững: {@code users.web_session_id} (cột DB) ⇒ không mất
 *       phiên khi Redis restart.</li>
 *   <li>Access token mang claim {@code sid}; {@link #isSessionValid} so sánh với
 *       {@code users.web_session_id} ⇒ phát hiện phiên đã bị đá.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SessionService {

    private static final SecureRandom RANDOM = new SecureRandom();

    /**
     * Grace period cho token CU khong co claim {@code sid}.
     */
    public static final int LEGACY_TOKEN_GRACE_DAYS = 7;

    /**
     * ⚠️ SECURITY (SESSION-01): attribute request đánh dấu "phiên đã bị thu hồi vì
     * tài khoản đăng nhập ở nơi khác".
     *
     * <p>{@code JwtAuthenticationFilter} đặt attribute này khi từ chối xác thực;
     * {@code JwtAuthenticationEntryPoint} đọc để trả 401 kèm header
     * {@code X-Session-Revoked} ⇒ client biết đây là "bị đá" chứ không phải "hết hạn".
     */
    public static final String REQUEST_ATTR_SESSION_REVOKED = "journeygo.session.revoked";

    private final RefreshTokenRepository refreshTokenRepository;

    /**
     * Sinh sessionId mới (256-bit ngẫu nhiên, hex).
     */
    public String newSessionId() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    /**
     * Mở phiên Web MỚI cho tài khoản và thu hồi các phiên Web cũ.
     *
     * <p>Chỉ áp dụng cho {@link ClientType#WEB}. Phiên MOBILE không bị ảnh hưởng.
     *
     * @param user   tài khoản vừa đăng nhập.
     * @param clientType loại client đã đăng nhập.
     * @return sessionId của phiên mới (null nếu không áp dụng chính sách phiên).
     */
    @Transactional
    public String startSession(User user, ClientType clientType) {
        if (user == null || user.getId() == null) {
            return null;
        }
        // Chỉ Web mới bị áp dụng chính sách "1 phiên". Mobile/Unknown ⇒ không sinh
        // sessionId ⇒ không ảnh hưởng tới người dùng đang dùng app.
        if (clientType != ClientType.WEB) {
            return null;
        }

        String sessionId = newSessionId();

        // 1. Thu hồi các phiên WEB cũ (đánh dấu revoked) — phiên cũ sẽ không refresh được.
        int revoked = refreshTokenRepository.revokeUserTokensByClientType(user, ClientType.WEB);
        if (revoked > 0) {
            log.info("[SESSION-01] Thu hồi {} phiên WEB cũ của user id={}", revoked, user.getId());
        }

        // 2. Ghi sessionId mới vào users.web_session_id (nguồn sự thật bền vững).
        user.setWebSessionId(sessionId);
        return sessionId;
    }

    /**
     * Kiểm tra phiên của access token còn hiệu lực hay không.
     *
     * <p>Chỉ kiểm tra khi token mang claim {@code sid}. Token không có {@code sid}
     * (mobile / token cũ) ⇒ không áp dụng chính sách phiên ⇒ coi như hợp lệ.
     *
     * @param tokenSessionId  claim {@code sid} của access token.
     * @param currentSessionId sessionId của phiên Web đang hoạt động
     *                        ({@code users.web_session_id}); null = không có phiên Web.
     * @return true nếu phiên còn hiệu lực.
     */
    @Transactional(readOnly = true)
    public boolean isSessionValid(String tokenSessionId, String currentSessionId) {
        if (tokenSessionId == null || tokenSessionId.isBlank()) {
            // Token không mang claim sid ⇒ không áp dụng chính sách phiên.
            return true;
        }
        if (currentSessionId == null || currentSessionId.isBlank()) {
            // Không có phiên Web nào đang hoạt động ⇒ token này là của phiên đã bị đá.
            return false;
        }
        return currentSessionId.equals(tokenSessionId);
    }

    /**
     * Kiểm tra phiên của access token còn hiệu lực hay không (theo user).
     *
     * @see #isSessionValid(String, String)
     */
    @Transactional(readOnly = true)
    public boolean isSessionValid(String tokenSessionId, User user) {
        return isSessionValid(tokenSessionId, user == null ? null : user.getWebSessionId());
    }

    /**
     * ⚠️ SECURITY (BUG-SES-02): token LEGACY (không có claim {@code sid} / {@code ct})
     * còn nằm trong giai đoạn chuyển tiếp hay không.
     *
     * <p>Token cũ được cấp TRƯỚC khi siết chính sách "1 tài khoản chỉ 1 phiên Web"
     * (thiếu claim {@code sid}) vẫn phải dùng được trong một khoảng thời gian để
     * người dùng không bị đăng xuất oan khi deploy ⇒ grace period
     * {@link #LEGACY_TOKEN_GRACE_DAYS} ngày kể từ lúc token được cấp.
     *
     * <p>Sau thời hạn ⇒ token bị từ chối ⇒ client buộc đăng nhập lại (nhận token mới
     * có đầy đủ claim ⇒ áp dụng chính sách đầy đủ).
     *
     * @param issuedAt thời điểm cấp token ({@code iat}); null ⇒ coi như hết hạn.
     * @return true nếu token legacy còn trong grace period.
     */
    @Transactional(readOnly = true)
    public boolean isLegacyTokenWithinGracePeriod(Instant issuedAt) {
        if (issuedAt == null) {
            return false;
        }
        Instant cutoff = Instant.now().minus(Duration.ofDays(LEGACY_TOKEN_GRACE_DAYS));
        return issuedAt.isAfter(cutoff);
    }

    /**
     * Thu hồi phiên Web hiện tại của tài khoản (dùng khi đăng xuất từ web).
     */
    @Transactional
    public void revokeCurrentWebSession(User user) {
        if (user == null || user.getId() == null) {
            return;
        }
        user.setWebSessionId(null);
        refreshTokenRepository.revokeUserTokensByClientType(user, ClientType.WEB);
    }

    /**
     * Kiểm tra phiên (theo refresh token) còn hiệu lực hay không.
     */
    @Transactional(readOnly = true)
    public boolean isRefreshTokenActive(RefreshToken refreshToken) {
        if (refreshToken == null || refreshToken.isRevoked()) {
            return false;
        }
        return refreshToken.getExpiryDate() != null
                && refreshToken.getExpiryDate().isAfter(Instant.now());
    }

    /**
     * Xoá các refresh token đã hết hạn / bị thu hồi (dọn dẹp định kỳ).
     */
    @Transactional
    public int purgeExpiredTokens() {
        return refreshTokenRepository.deleteExpiredOrRevokedTokens(Instant.now());
    }

    /**
     * Lấy danh sách phiên đang hoạt động của tài khoản.
     */
    @Transactional(readOnly = true)
    public List<RefreshToken> findActiveSessions(Long userId) {
        return refreshTokenRepository.findActiveSessionsByUserId(userId, Instant.now());
    }
}
