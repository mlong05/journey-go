package com.journeygo.config;

import com.journeygo.security.oauth2.CookieUtils;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Khởi tạo khoá ký HMAC cho cookie OAuth2.
 *
 * <p>⚠️ SECURITY (SEC-01): cookie {@code oauth2_auth_request} giờ được ký HMAC-SHA256
 * trước khi gửi cho client. Khoá ký dùng chung với {@code jwt.secret} để không phải
 * cấu hình thêm một secret mới (một nguồn sự thật cho toàn bộ cơ chế xác thực).
 */
@Slf4j
@Configuration
public class OAuth2CookieSigningConfig {

    /**
     * Thiết lập khoá ký trước khi ứng dụng phục vụ request đầu tiên.
     *
     * <p>Dùng {@link ApplicationRunner} (chạy sau khi context đã sẵn sàng, trước khi
     * nhận traffic) vì {@link CookieUtils} là lớp tĩnh — không thể inject dependency.
     */
    @Bean
    public ApplicationRunner oauth2CookieSigningKeyInitializer(
            @Value("${jwt.secret}") String jwtSecret) {
        return args -> {
            CookieUtils.configureSigningKey(jwtSecret);
            log.info("[Security] Đã khởi tạo khoá ký HMAC cho cookie OAuth2.");
        };
    }
}
