package com.journeygo.config;

import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.provider.jdbc.JdbcLockProvider;
import net.javacrumbs.shedlock.spring.annotation.EnableSchedulerLock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import javax.sql.DataSource;

/**
 * Khoá phân tán cho các tác vụ nền ({@code @Scheduled}) — Batch 2.6.
 *
 * <p>⚠️ Vì sao cần?
 * Khi backend chạy NHIỀU INSTANCE (Docker Compose scale, Kubernetes…), mỗi instance
 * đều kích hoạt {@code @Scheduled} ⇒ cùng một tác vụ chạy trùng:
 * <ul>
 *   <li>Quét booking quá hạn ⇒ giải phóng slot 2 lần (đã có khoá pessimistic nên
 *       không sai dữ liệu, nhưng tốn tài nguyên + log loạn).</li>
 *   <li>Refresh refund ⇒ gọi VNPay 2 lần ⇒ dồn audit log trùng lặp + tốn quota.</li>
 *   <li>Gửi nhắc nhở ⇒ khách nhận 2 email.</li>
 * </ul>
 *
 * <p>ShedLock dùng bảng {@code shedlock} (migration {@code V71}) làm khoá phân tán:
 * chỉ MỘT instance được giữ khoá và chạy tác vụ tại mỗi thời điểm.
 *
 * <p>⚠️ Ngữ nghĩa "at-least-once": nếu instance giữ khoá chết giữa chừng, khoá sẽ
 * hết hạn sau {@code lockAtMostFor} và tác vụ chạy lại. Mọi tác vụ được khoá ở đây
 * đều idempotent (quét + cập nhật trạng thái theo điều kiện) nên chạy lại không làm
 * sai dữ liệu.
 */
@Configuration
@EnableSchedulerLock(defaultLockAtMostFor = "PT10M")
public class ShedLockConfig {

    /**
     * Khoá dựa trên bảng {@code shedlock} (JDBC) — dùng chung cơ sở dữ liệu với
     * bảng nghiệp vụ nên không cần thêm hạ tầng (Redis/DB riêng).
     */
    @Bean
    public LockProvider lockProvider(DataSource dataSource) {
        return new JdbcLockProvider(dataSource);
    }
}
