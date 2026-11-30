package com.journeygo.modules.aiguide.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.aiguide.config.GeminiAiProperties;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Rate Limiter chong spam API hoi dap AI Virtual Guide theo tung nguoi dung.
 *
 * <p>Uu tien dung Redis (fixed-window 60 giay), tu dong fallback sang bo nho cuc
 * bo neu Redis khong kha dung.
 */
@Slf4j
@Service
public class AiRateLimiterService {

    private static final String KEY_PREFIX = "ai:chat:rate:";
    private static final long WINDOW_MS = 60_000L;

    /**
     * Script Lua thuc hien INCR + EXPIRE mot lan (atomic).
     *
     * <p>Neu tach INCR va EXPIRE thanh hai lenh rieng, co khoang thoi gian ma khoa
     * da tang nhung chua dat han → key ton tai vo han → nguoi dung bi chan vinh
     * vien. Lua script chay nguyen trong mot lan xu ly cua Redis ⇒ khong co
     * khoang thoi gian do.
     */
    private static final String INCR_EXPIRE_SCRIPT = """
            local count = redis.call('INCR', KEYS[1])
            if count == 1 then
              redis.call('PEXPIRE', KEYS[1], ARGV[1])
            end
            return count
            """;

    private static final DefaultRedisScript<Long> INCR_EXPIRE =
            new DefaultRedisScript<>(INCR_EXPIRE_SCRIPT, Long.class);

    /**
     * So user duoc giu trong bo dem cuc bo (fallback khi Redis down).
     */
    private static final int MAX_LOCAL_COUNTERS = 10_000;

    private final GeminiAiProperties properties;
    private final StringRedisTemplate stringRedisTemplate;

    /**
     * Batch 2.4 — bo dem cuc bo BO CHAN (Caffeine, LRU + TTL).
     *
     * <p>Truoc day la {@code ConcurrentHashMap} khong gioi han ⇒ attacker gui request
     * voi userId khac nhau lam map phinh vo han → OutOfMemoryError.
     *
     * <p>Caffeine dam bao khong qua {@link #MAX_LOCAL_COUNTERS} muc (LRU loai muc
     * cu nhat khi vuot tran) VA tu don rac sau 1 phut ⇒ muc het han bi thay the.
     */
    private final Cache<Long, WindowCounter> localCounters = Caffeine.newBuilder()
            .maximumSize(MAX_LOCAL_COUNTERS)
            .expireAfterWrite(Duration.ofMillis(WINDOW_MS))
            .build();

    public AiRateLimiterService(GeminiAiProperties properties,
                                @Autowired(required = false) StringRedisTemplate stringRedisTemplate) {
        this.properties = properties;
        this.stringRedisTemplate = stringRedisTemplate;
    }

    /**
     * Kiem tra va tieu thu 1 luot hoi AI cua {@code userId} trong cua so 1 phut.
     * Nem {@link ErrorCode#AI_RATE_LIMITED} neu vuot nguong.
     */
    public void checkAndConsume(Long userId) {
        if (userId == null) {
            return;
        }
        int limit = properties.getRateLimitPerMinute();
        if (limit <= 0) {
            return;
        }

        if (stringRedisTemplate != null) {
            try {
                String key = KEY_PREFIX + userId;
                Long count = stringRedisTemplate.execute(
                        INCR_EXPIRE,
                        List.of(key),
                        String.valueOf(WINDOW_MS));
                if (count != null && count > limit) {
                    throw new AppException(ErrorCode.AI_RATE_LIMITED);
                }
                return;
            } catch (AppException ex) {
                throw ex;
            } catch (Exception ex) {
                log.debug("Redis rate limit fallback sang bo nho cuc bo: {}", ex.getMessage());
            }
        }

        checkLocalWindow(userId, limit);
    }

    /**
     * Dem cuc bo (fallback khi Redis khong dung).
     *
     * <p>⚠️ Batch 2.4: bo dem cuc bo duoc CHAN trong {@link #MAX_LOCAL_COUNTERS}
     * (Caffeine LRU) va tu don rac sau 1 phut ⇒ attacker gui request voi userId
     * khac nhau khong lam map phinh vo han.
     */
    private void checkLocalWindow(Long userId, int limit) {
        long now = System.currentTimeMillis();

        // ⚠️ `asMap().compute` là atomic cho từng key ⇒ 2 request song song cùng user
        // không thể cùng đọc count=1 rồi cùng ghi count=1 (mất 1 lượt).
        WindowCounter counter = localCounters.asMap().compute(userId, (id, existing) -> {
            if (existing == null || now - existing.windowStartMs() >= WINDOW_MS) {
                return new WindowCounter(now, new AtomicInteger(1));
            }
            existing.count().incrementAndGet();
            return existing;
        });

        if (counter.count().get() > limit) {
            throw new AppException(ErrorCode.AI_RATE_LIMITED);
        }
    }

    /**
     * Trang thai cua so dem cuc bo (test/doi chieu).
     */
    public long localCounterSize() {
        localCounters.cleanUp();
        return localCounters.estimatedSize();
    }

    private record WindowCounter(long windowStartMs, AtomicInteger count) {}
}
