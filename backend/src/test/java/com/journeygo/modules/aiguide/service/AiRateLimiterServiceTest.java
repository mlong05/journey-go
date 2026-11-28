package com.journeygo.modules.aiguide.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.aiguide.config.GeminiAiProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Hợp đồng rate limit cho AI Virtual Guide.
 *
 * <p>Mục đích: mỗi câu hỏi đều tốn tiền (Gemini) ⇒ cần chặn spam để không đốt
 * quota và không bị Google trả 429 làm hỏng chức năng cho tất cả du khách.
 *
 * <p>Phủ 2 nhánh: dùng Redis (bộ nhớ dùng chung, đúng khi scale nhiều instance)
 * và fallback bộ nhớ cục bộ (khi Redis chết ⇒ AI vẫn chạy, chỉ mất chống-spam
 * trong phạm vi 1 instance).
 *
 * <p>Batch 2.4: Redis dùng Lua script (INCR + PEXPIRE atomic) thay vì 2 lệnh
 * riêng ⇒ không còn khoảng thời gian "đã tăng nhưng chưa đặt hạn" ⇒ key không
 * bao giờ tồn tại vô hạn.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AiRateLimiterServiceTest {

    @Mock
    private StringRedisTemplate stringRedisTemplate;

    private GeminiAiProperties properties;
    private AiRateLimiterService service;

    @BeforeEach
    void setUp() {
        properties = new GeminiAiProperties();
        service = new AiRateLimiterService(properties, stringRedisTemplate);
    }

    /** Stub: script Lua trả về số lượt đã dùng trong cửa sổ. */
    private void givenRedisCount(long count) {
        when(stringRedisTemplate.execute(any(RedisScript.class), anyList(), any(Object[].class)))
                .thenReturn(count);
    }

    @Test
    @DisplayName("Chưa vượt giới hạn ⇒ cho qua")
    void withinLimit_passes() {
        properties.setRateLimitPerMinute(20);
        givenRedisCount(5L);

        assertDoesNotThrow(() -> service.checkAndConsume(1L));
    }

    @Test
    @DisplayName("Vượt giới hạn ⇒ ném 429 (AI_RATE_LIMITED)")
    void exceedsLimit_throws() {
        properties.setRateLimitPerMinute(20);
        givenRedisCount(21L);

        AppException ex = assertThrows(AppException.class, () -> service.checkAndConsume(1L));
        assertEquals(ErrorCode.AI_RATE_LIMITED, ex.getErrorCode());
    }

    @Test
    @DisplayName("Redis được gọi bằng script Lua (INCR + PEXPIRE atomic)")
    void usesAtomicLuaScript() {
        properties.setRateLimitPerMinute(20);
        givenRedisCount(1L);

        service.checkAndConsume(1L);

        verify(stringRedisTemplate).execute(any(RedisScript.class), anyList(), any(Object[].class));
    }

    @Test
    @DisplayName("Rate limit = 0 ⇒ tắt, không gọi Redis")
    void disabled_skipsRedis() {
        properties.setRateLimitPerMinute(0);

        service.checkAndConsume(1L);

        verify(stringRedisTemplate, never()).execute(any(RedisScript.class), anyList(), any(Object[].class));
    }

    @Test
    @DisplayName("userId null ⇒ bỏ qua (không xác định được chủ sở hữu)")
    void nullUser_skips() {
        properties.setRateLimitPerMinute(20);

        assertDoesNotThrow(() -> service.checkAndConsume(null));
        verify(stringRedisTemplate, never()).execute(any(RedisScript.class), anyList(), any(Object[].class));
    }

    @Test
    @DisplayName("Redis lỗi ⇒ fallback bộ nhớ cục bộ, KHÔNG chặn người dùng")
    void redisFailure_fallsBackToLocalMemory() {
        properties.setRateLimitPerMinute(20);
        when(stringRedisTemplate.execute(any(RedisScript.class), anyList(), any(Object[].class)))
                .thenThrow(new RuntimeException("Redis down"));

        // Lần 1: Redis chết ⇒ fallback local, vẫn cho qua (còn dưới ngưỡng).
        assertDoesNotThrow(() -> service.checkAndConsume(1L),
                "Sự cố Redis không được làm hỏng chức năng chat AI");

        // Các lần sau vẫn bị đếm trong bộ nhớ cục bộ ⇒ vẫn chống spam.
        for (int i = 1; i < 20; i++) {
            service.checkAndConsume(1L);
        }
        assertThrows(AppException.class, () -> service.checkAndConsume(1L),
                "Bộ nhớ cục bộ phải vẫn chống spam khi Redis không khả dụng");
    }

    @Test
    @DisplayName("Không có Redis ⇒ dùng bộ nhớ cục bộ ngay từ đầu")
    void withoutRedis_usesLocalMemory() {
        properties.setRateLimitPerMinute(3);
        AiRateLimiterService localOnly = new AiRateLimiterService(properties, null);

        assertDoesNotThrow(() -> localOnly.checkAndConsume(99L));
        assertDoesNotThrow(() -> localOnly.checkAndConsume(99L));
        assertDoesNotThrow(() -> localOnly.checkAndConsume(99L));
        assertThrows(AppException.class, () -> localOnly.checkAndConsume(99L));
    }

    @Test
    @DisplayName("Bộ nhớ cục bộ có giới hạn ⇒ không phình vô hạn khi bị spam userId khác nhau")
    void localCounterMapIsBounded() {
        properties.setRateLimitPerMinute(1_000_000);
        AiRateLimiterService localOnly = new AiRateLimiterService(properties, null);

        for (long i = 0; i < 12_000; i++) {
            localOnly.checkAndConsume(i);
        }

        assertTrue(localOnly.localCounterSize() <= 10_000,
                "Bộ đếm cục bộ phải được chặn trên (không phình vô hạn), thực tế = "
                        + localOnly.localCounterSize());    }
}
