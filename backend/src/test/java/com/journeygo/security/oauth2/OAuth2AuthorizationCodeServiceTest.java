package com.journeygo.security.oauth2;

import com.journeygo.common.exception.AppException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OAuth2AuthorizationCodeServiceTest {

    @Mock
    private StringRedisTemplate stringRedisTemplate;

    @Mock
    private ValueOperations<String, String> valueOperations;

    private OAuth2AuthorizationCodeService service;

    @BeforeEach
    void setUp() {
        service = new OAuth2AuthorizationCodeService(stringRedisTemplate);
        ReflectionTestUtils.setField(service, "codeTtlSeconds", 60L);
    }

    @Test
    @DisplayName("SEC-02: Cap ma doi giu trong Redis voi TTL ngan")
    void testIssueCodeStoresWithTtl() {
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOperations);

        String code = service.issueCode(42L);

        assertNotNull(code);
        assertTrue(code.length() >= 32, "Ma doi phai du dai / kho suy doan duoc");
        org.mockito.Mockito.verify(valueOperations).set(
                org.mockito.ArgumentMatchers.startsWith("auth:oauth2_code:"),
                org.mockito.ArgumentMatchers.eq("42"),
                org.mockito.ArgumentMatchers.eq(Duration.ofSeconds(60)));
    }

    @Test
    @DisplayName("SEC-02: Ma doi chi dung duoc mot lan (getAndDelete)")
    void testConsumeCodeIsSingleUse() {
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOperations);
        when(valueOperations.getAndDelete(anyString())).thenReturn("42");

        Long userId = service.consumeCode("some-code");
        assertEquals(42L, userId);

        // Lan thu hai: gia tri da bi xoa => null.
        when(valueOperations.getAndDelete(anyString())).thenReturn(null);
        assertNull(service.consumeCode("some-code"));
    }

    @Test
    @DisplayName("SEC-02: Ma khong hop le / rong tra ve null")
    void testConsumeInvalidCode() {
        assertNull(service.consumeCode(null));
        assertNull(service.consumeCode(""));
        assertNull(service.consumeCode("   "));
    }

    @Test
    @DisplayName("SEC-02: Redis loi thi KHONG duoc cap ma (khong ro ri token len URL)")
    void testIssueCodeFailsWhenRedisDown() {
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOperations);
        org.mockito.Mockito.doThrow(new RuntimeException("Redis down"))
                .when(valueOperations).set(anyString(), anyString(), any(Duration.class));

        AppException ex = assertThrows(AppException.class, () -> service.issueCode(42L));
        assertTrue(ex.getMessage().contains("thử lại") || ex.getMessage().contains("Không thể"));
    }
}
