package com.journeygo.security.oauth2;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.UUID;

/**
 * Mã đổi token một lần cho luồng OAuth2 (thay cho việc truyền JWT trên URL).
 *
 * <p>⚠️ SECURITY (SEC-02): TRƯỚC đây sau khi đăng nhập OAuth2 thành công, backend chuyển
 * hướng tới client kèm {@code ?token=<JWT>&refreshToken=<...>} trên query string. JWT trên
 * URL bị rò rỉ qua:
 * <ul>
 *   <li>lịch sử trình duyệt / bookmark;</li>
 *   <li>header {@code Referer} khi trang đích tải tài nguyên ngoài;</li>
 *   <li>log của proxy / CDN / analytics.</li>
 * </ul>
 *
 * <p>⇒ Nay backend chỉ chuyển hướng với {@code ?code=<mã ngẫu nhiên>}. Mã này:
 * <ul>
 *   <li><b>Ngẫu nhiên</b> 256-bit (UUID v4 ngẫu nhiên), không suy đoán được;</li>
 *   <li><b>Hạn ngắn</b> (mặc định 60 giây) — chỉ đủ để client POST sang endpoint đổi;</li>
 *   <li><b>Một lần</b> — dùng xong bị xoá ngay (GET + DEL ⇒ chỉ một request chiếm được);</li>
 *   <li><b>Không chứa bí mật</b> — server chỉ lưu id người dùng, không lưu JWT.</li>
 * </ul>
 *
 * <p>Client đổi mã lấy token qua <b>POST</b> (body) ⇒ token không bao giờ nằm trên URL.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class OAuth2AuthorizationCodeService {

    private static final String CODE_PREFIX = "auth:oauth2_code:";

    private final StringRedisTemplate stringRedisTemplate;

    /** Thời gian sống của mã đổi (giây). */
    @Value("${app.oauth2.authorization-code-ttl-seconds:60}")
    private long codeTtlSeconds;

    /**
     * Cấp mã đổi một lần cho user đã xác thực.
     *
     * @return mã ngẫu nhiên để đưa vào query string khi chuyển hướng.
     */
    public String issueCode(Long userId) {
        if (userId == null) {
            throw new AppException(ErrorCode.UNAUTHENTICATED, "Không thể cấp mã đổi token cho người dùng chưa xác thực");
        }
        String code = UUID.randomUUID().toString().replace("-", "");
        try {
            stringRedisTemplate.opsForValue().set(
                    CODE_PREFIX + code,
                    userId.toString(),
                    Duration.ofSeconds(Math.max(10, codeTtlSeconds)));
        } catch (Exception ex) {
            // Redis lỗi ⇒ KHÔNG được rơi về truyền token trên URL (đó là lỗ hổng).
            log.error("[OAuth2] Không lưu được mã đổi token vào Redis: {}", ex.getMessage());
            throw new AppException(ErrorCode.UNAUTHENTICATED,
                    "Không thể hoàn tất đăng nhập OAuth2 lúc này, vui lòng thử lại");
        }
        return code;
    }

    /**
     * Đổi mã lấy id người dùng. Mã bị xoá sau lần dùng đầu tiên.
     *
     * @return userId, hoặc {@code null} nếu mã không hợp lệ / đã hết hạn / đã dùng.
     */
    public Long consumeCode(String code) {
        if (code == null || code.isBlank()) {
            return null;
        }
        String key = CODE_PREFIX + code.trim();
        try {
            // GETDEL: lấy và xoá trong MỘT thao tác nguyên tử ⇒ chỉ một request chiếm được mã.
            String userIdValue = stringRedisTemplate.opsForValue().getAndDelete(key);
            if (userIdValue == null) {
                return null;
            }
            return Long.parseLong(userIdValue);
        } catch (NumberFormatException ex) {
            log.warn("[OAuth2] Mã đổi token không đúng định dạng.");
            return null;
        } catch (Exception ex) {
            log.error("[OAuth2] Không đọc được mã đổi token từ Redis: {}", ex.getMessage());
            return null;
        }
    }
}
