package com.journeygo.security.oauth2;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CookieUtilsTest {

    private static final String TEST_SECRET =
            "404E635266556A586E3272357538782F413F4428472B4B6250645367566B5970";

    @BeforeEach
    void setUp() {
        CookieUtils.configureSigningKey(TEST_SECRET);
    }

    @Test
    @DisplayName("SEC-01: Payload cookie OAuth2 luôn là JSON (không Java Serialization)")
    void testSerializeProducesJsonNotJavaSerialization() {
        OAuth2AuthorizationRequest request = OAuth2AuthorizationRequest.authorizationCode()
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth")
                .clientId("test-client-id")
                .redirectUri("http://localhost:8088/login/oauth2/code/google")
                .state("sample-state")
                .build();

        String serialized = CookieUtils.serialize(
                OAuth2AuthorizationRequestPayload.from(request));
        assertNotNull(serialized);
        assertFalse(serialized.isBlank());

        // Java Serialization luôn bắt đầu bằng magic 0xACED 0x0005 => base64 "rO0ABQ".
        assertFalse(serialized.startsWith("rO0ABQ"),
                "Cookie OAuth2 KHÔNG được phép dùng Java Serialization");
        // Định dạng mới: base64url(payload).base64url(hmac)
        assertTrue(serialized.contains("."));
    }

    @Test
    @DisplayName("SEC-01: Round-trip serialize -> deserialize giữ nguyên dữ liệu")
    void testSerializationAndDeserializationRoundTrip() {
        OAuth2AuthorizationRequest request = OAuth2AuthorizationRequest.authorizationCode()
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth")
                .clientId("test-client-id")
                .redirectUri("http://localhost:8088/login/oauth2/code/google")
                .state("sample-state")
                .build();

        String serialized = CookieUtils.serialize(
                OAuth2AuthorizationRequestPayload.from(request));

        Cookie cookie = new Cookie("test_cookie", serialized);
        OAuth2AuthorizationRequestPayload payload =
                CookieUtils.deserialize(cookie, OAuth2AuthorizationRequestPayload.class);

        assertNotNull(payload);
        assertEquals("test-client-id", payload.getClientId());
        assertEquals("sample-state", payload.getState());
        assertEquals("http://localhost:8088/login/oauth2/code/google", payload.getRedirectUri());

        OAuth2AuthorizationRequest restored = payload.toAuthorizationRequest();
        assertEquals("test-client-id", restored.getClientId());
        assertEquals("sample-state", restored.getState());
    }

    @Test
    @DisplayName("SEC-01: Cookie bị can thiệp (giả mạo payload) bị từ chối")
    void testTamperedPayloadRejected() {
        String serialized = CookieUtils.serialize("http://localhost:3000/oauth2/redirect");
        String payload = serialized.substring(0, serialized.lastIndexOf('.'));
        String signature = serialized.substring(serialized.lastIndexOf('.') + 1);

        // Đổi payload nhưng giữ nguyên chữ ký cũ => phải bị từ chối.
        String tamperedPayload = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("http://evil.com/steal".getBytes(java.nio.charset.StandardCharsets.UTF_8));

        Cookie tampered = new Cookie("redirect_uri", tamperedPayload + "." + signature);
        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(tampered, String.class));
    }

    @Test
    @DisplayName("SEC-01: Cookie không đúng định dạng bị từ chối (fail-safe, không 500)")
    void testMalformedCookieRejected() {
        Cookie malformed = new Cookie("redirect_uri", "not-a-signed-cookie");
        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(malformed, String.class));

        Cookie empty = new Cookie("redirect_uri", "");
        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(empty, String.class));

        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(null, String.class));
    }

    @Test
    @DisplayName("SEC-01: Cookie ký bằng khoá khác bị từ chối")
    void testCookieSignedWithDifferentKeyRejected() {
        String serialized = CookieUtils.serialize("http://localhost:3000/oauth2/redirect");

        // Đổi khoá ký => chữ ký cũ không còn hợp lệ.
        CookieUtils.configureSigningKey("another-completely-different-secret-value-0123456789");

        Cookie cookie = new Cookie("redirect_uri", serialized);
        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(cookie, String.class));
    }

    @Test
    @DisplayName("SEC-02: redirect_uri trong cookie được ký, không thể sửa từ client")
    void testRedirectUriCookieIsSigned() {
        String allowed = "http://localhost:3000/oauth2/redirect";
        String serialized = CookieUtils.serialize(allowed);

        Cookie cookie = new Cookie("redirect_uri", serialized);
        assertEquals(allowed, CookieUtils.deserialize(cookie, String.class));

        // Client tự sửa giá trị (giả mạo payload) => server phải từ chối.
        String forged = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("http://evil.com".getBytes(java.nio.charset.StandardCharsets.UTF_8))
                + "." + serialized.substring(serialized.lastIndexOf('.') + 1);
        Cookie forgedCookie = new Cookie("redirect_uri", forged);
        assertThrows(IllegalArgumentException.class,
                () -> CookieUtils.deserialize(forgedCookie, String.class));
    }
}
