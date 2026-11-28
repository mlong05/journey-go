package com.journeygo.modules.aiguide.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.aiguide.config.GeminiAiProperties;
import com.journeygo.support.IntegrationTestBase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Phase 3.1 — kiểm thử TÍCH HỢP rate limiter AI trên Redis THẬT (Testcontainers).
 *
 * <p>Mục tiêu: chứng minh script Lua {@code INCR + PEXPIRE} hoạt động đúng trên Redis
 * production:
 * <ul>
 *   <li>Key CÓ TTL (không tồn tại vô hạn) — Batch 2.4.</li>
 *   <li>Đếm chính xác khi nhiều luồng gọi SONG SONG (không mất lượt).</li>
 *   <li>Vượt ngưỡng ⇒ ném {@code AI_RATE_LIMITED}.</li>
 * </ul>
 */
@SpringBootTest
class AiRateLimiterRedisIT extends IntegrationTestBase {

    @Autowired
    private StringRedisTemplate stringRedisTemplate;

    @Autowired
    private GeminiAiProperties properties;

    private AiRateLimiterService service;

    @BeforeEach
    void setUp() {
        service = new AiRateLimiterService(properties, stringRedisTemplate);
        Set<String> keys = stringRedisTemplate.keys("ai:chat:rate:*");
        if (keys != null && !keys.isEmpty()) {
            stringRedisTemplate.delete(keys);
        }
    }

    @Test
    @DisplayName("3.1 - Lua script tao key co TTL (INCR + PEXPIRE atomic)")
    void luaScriptSetsTtlOnRedis() {
        properties.setRateLimitPerMinute(20);

        service.checkAndConsume(9001L);

        String key = "ai:chat:rate:9001";
        assertTrue(stringRedisTemplate.hasKey(key), "Key rate limit phai ton tai tren Redis");
        Long ttl = stringRedisTemplate.getExpire(key, TimeUnit.MILLISECONDS);
        assertTrue(ttl != null && ttl > 0 && ttl <= 60_000L,
                "Key phai co TTL trong cua so 60 giay, thuc te = " + ttl + "ms");
    }

    @Test
    @DisplayName("3.1 - 50 luong SONG SANG tren cung 1 user => dem dung, khong mat luot")
    void concurrentRequestsAreCountedExactly() throws Exception {
        final int limit = 20;
        final int threads = 50;
        properties.setRateLimitPerMinute(limit);

        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger allowed = new AtomicInteger(0);
        AtomicInteger rejected = new AtomicInteger(0);

        try {
            for (int i = 0; i < threads; i++) {
                pool.submit(() -> {
                    try {
                        start.await();
                        service.checkAndConsume(9002L);
                        allowed.incrementAndGet();
                    } catch (AppException ex) {
                        rejected.incrementAndGet();
                    } catch (Exception ex) {
                        rejected.incrementAndGet();
                    }
                });
            }
            start.countDown();
            pool.shutdown();
            assertTrue(pool.awaitTermination(2, TimeUnit.MINUTES), "Cac luong phai ket thuc");
        } finally {
            pool.shutdownNow();
        }

        assertEquals(limit, allowed.get(), "Dinh duong nguong phai duoc cho qua");
        assertEquals(threads - limit, rejected.get(), "Luot vuot nguong phai bi tu choi");
        assertEquals(threads, allowed.get() + rejected.get(), "Khong duoc mat luot nao");
    }

    @Test
    @DisplayName("3.1 - Vuot nguong tren Redis that => nem AI_RATE_LIMITED")
    void exceedingLimitOnRealRedisThrows() {
        properties.setRateLimitPerMinute(3);

        assertDoesNotThrow(() -> service.checkAndConsume(9003L));
        assertDoesNotThrow(() -> service.checkAndConsume(9003L));
        assertDoesNotThrow(() -> service.checkAndConsume(9003L));

        AppException ex = assertThrows(AppException.class, () -> service.checkAndConsume(9003L));
        assertEquals(ErrorCode.AI_RATE_LIMITED, ex.getErrorCode());
    }

    @Test
    @DisplayName("3.1 - User khac nhau co key rieng biet (khong chan nhau)")
    void differentUsersHaveIndependentCounters() {
        properties.setRateLimitPerMinute(2);

        assertDoesNotThrow(() -> service.checkAndConsume(9101L));
        assertDoesNotThrow(() -> service.checkAndConsume(9101L));
        assertThrows(AppException.class, () -> service.checkAndConsume(9101L));

        // User 9102 phai chua bi lan.
        assertDoesNotThrow(() -> service.checkAndConsume(9102L));
        assertDoesNotThrow(() -> service.checkAndConsume(9102L));
        assertThrows(AppException.class, () -> service.checkAndConsume(9102L));
    }
}
