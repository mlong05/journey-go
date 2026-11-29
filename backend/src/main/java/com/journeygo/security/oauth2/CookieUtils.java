package com.journeygo.security.oauth2;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Optional;

/**
 * Tiện ích đọc/ghi cookie của luồng OAuth2.
 *
 * <p>⚠️ SECURITY (SEC-01): TRƯỚC đây cookie {@code oauth2_auth_request} được serialize bằng
 * <b>Java Serialization</b> ({@code ObjectOutputStream} / {@code ObjectInputStream}) rồi gửi lên
 * cho client. Cookie là dữ liệu do CLIENT kiểm soát ⇒ kẻ tấn công có thể gửi payload
 * tuỳ ý ⇒ deserialization không kiểm tra chữ ký ⇒ RCE/DoS (nếu classpath có gadget).
 *
 * <p>⇒ Nay dùng <b>JSON (Jackson) + HMAC-SHA256</b>:
 * <ul>
 *   <li>Payload là JSON thuần ⇒ không còn đường deserialization gadget.</li>
 *   <li>Chữ ký HMAC bảo đảm payload không bị sửa ⇒ server từ chối cookie bị can thiệp.</li>
 *   <li>So sánh chữ ký dùng {@link MessageDigest#isEqual} (constant-time) ⇒ không bị timing attack.</li>
 * </ul>
 *
 * <p>Cấu trúc giá trị cookie: {@code <base64url(payload)>.<base64url(hmacSha256(payload))>}.
 *
 * <p>⚠️ SECURITY (SEC-02): cookie cũng được đặt {@code HttpOnly} + {@code SameSite=Lax} và
 * {@code Secure} (khi request tới qua HTTPS) ⇒ không bị đính kèm vào request chéo (CSRF)
 * và không bị gửi qua kênh không mã hoá.
 */
@Slf4j
public final class CookieUtils {

    /** Thuật toán chữ ký HMAC. */
    private static final String HMAC_ALGORITHM = "HmacSHA256";

    /** Dấu phân tách giữa payload và chữ ký. */
    private static final String SIGNATURE_SEPARATOR = ".";

    /** Thời gian sống (giây) của cookie luồng OAuth2 (authorization request + redirect_uri). */
    public static final int OAUTH2_COOKIE_EXPIRE_SECONDS = 180;

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    /** Khóa ký HMAC — suy ra từ {@code jwt.secret} để không phải cấu hình thêm secret mới. */
    private static volatile byte[] signingKey;

    private CookieUtils() {
    }

    /**
     * Thiết lập khóa ký HMAC cho cookie OAuth2.
     *
     * <p>Được gọi 1 lần lúc khởi tạo ứng dụng (xem {@code OAuth2CookieSigningConfig}).
     */
    public static void configureSigningKey(String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("Không thể thiết lập khóa ký cookie OAuth2: secret rỗng");
        }
        byte[] keyBytes;
        try {
            keyBytes = Base64.getDecoder().decode(secret.trim());
        } catch (IllegalArgumentException e) {
            keyBytes = secret.getBytes(StandardCharsets.UTF_8);
        }
        // HMAC-SHA256 cần khoá tối thiểu 256 bit ⇒ nếu secret ngắn thì băm SHA-256 một lần nữa.
        if (keyBytes.length < 32) {
            try {
                keyBytes = MessageDigest.getInstance("SHA-256").digest(keyBytes);
            } catch (Exception e) {
                throw new IllegalStateException("Không thể băm khoá ký cookie OAuth2: " + e.getMessage(), e);
            }
        }
        signingKey = keyBytes;
        log.info("[CookieUtils] Đã thiết lập khóa ký HMAC-SHA256 cho cookie OAuth2 ({} bytes).", keyBytes.length);
    }

    /**
     * Đọc cookie theo tên.
     */
    public static Optional<Cookie> getCookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null && cookies.length > 0) {
            for (Cookie cookie : cookies) {
                if (cookie.getName().equals(name)) {
                    return Optional.of(cookie);
                }
            }
        }
        return Optional.empty();
    }

    /**
     * Ghi cookie (HttpOnly + SameSite=Lax + Secure khi qua HTTPS).
     *
     * @param maxAge thời gian sống (giây); {@code <= 0} ⇒ cookie phiên.
     */
    public static void addCookie(HttpServletRequest request, HttpServletResponse response,
                                 String name, String value, int maxAge) {
        response.addHeader(HttpHeaders.SET_COOKIE, buildCookie(request, name, value, maxAge).toString());
    }

    /**
     * Xoá cookie (set maxAge = 0) với cùng thuộc tính (path/samesite/secure) ⇒ browser xoá đúng.
     */
    public static void deleteCookie(HttpServletRequest request, HttpServletResponse response, String name) {
        response.addHeader(HttpHeaders.SET_COOKIE, buildCookie(request, name, "", 0).toString());
    }

    private static ResponseCookie buildCookie(HttpServletRequest request, String name, String value, int maxAge) {
        ResponseCookie.ResponseCookieBuilder builder = ResponseCookie.from(name, value)
                .path("/")
                .httpOnly(true)
                // Lax: cookie KHÔNG đính kèm vào POST chéo từ site khác ⇒ chặn CSRF,
                // nhưng vẫn được gửi khi Google chuyển hướng (GET) về ⇒ luồng OAuth2 vẫn chạy.
                .sameSite("Lax")
                .maxAge(maxAge);
        // `request.isSecure()` phản ánh X-Forwarded-Proto khi chạy sau reverse proxy
        // (forward-headers-strategy=framework) ⇒ prod (HTTPS) có Secure, dev (HTTP) thì không.
        if (request != null && request.isSecure()) {
            builder.secure(true);
        }
        return builder.build();
    }

    /**
     * Serialize đối tượng thành chuỗi cookie đã ký HMAC.
     *
     * @param object đối tượng cần lưu (JSON-serializable).
     * @return chuỗi {@code base64url(payload).base64url(signature)}.
     */
    public static String serialize(Object object) {
        try {
            byte[] payload = OBJECT_MAPPER.writeValueAsBytes(object);
            String encodedPayload = Base64.getUrlEncoder().withoutPadding().encodeToString(payload);
            String signature = sign(encodedPayload);
            return encodedPayload + SIGNATURE_SEPARATOR + signature;
        } catch (Exception e) {
            throw new IllegalArgumentException("Không thể serialize đối tượng cho cookie OAuth2: " + e.getMessage(), e);
        }
    }

    /**
     * Đọc + xác thực chữ ký, rồi deserialize đối tượng từ cookie.
     *
     * @throws IllegalArgumentException nếu cookie không hợp lệ / chữ ký sai / payload hỏng.
     */
    public static <T> T deserialize(Cookie cookie, Class<T> cls) {
        if (cookie == null || cookie.getValue() == null || cookie.getValue().isBlank()) {
            throw new IllegalArgumentException("Cookie OAuth2 rỗng");
        }
        String raw = cookie.getValue();
        int separatorIndex = raw.lastIndexOf(SIGNATURE_SEPARATOR);
        if (separatorIndex <= 0 || separatorIndex == raw.length() - 1) {
            throw new IllegalArgumentException("Cookie OAuth2 không đúng định dạng đã ký");
        }
        String encodedPayload = raw.substring(0, separatorIndex);
        String providedSignature = raw.substring(separatorIndex + 1);

        // ⚠️ Chữ ký phải khớp CHÍNH XÁC, so sánh constant-time.
        String expectedSignature = sign(encodedPayload);
        if (!MessageDigest.isEqual(
                expectedSignature.getBytes(StandardCharsets.US_ASCII),
                providedSignature.getBytes(StandardCharsets.US_ASCII))) {
            throw new IllegalArgumentException("Chữ ký cookie OAuth2 không hợp lệ");
        }

        try {
            byte[] payload = Base64.getUrlDecoder().decode(encodedPayload);
            return OBJECT_MAPPER.readValue(payload, cls);
        } catch (Exception e) {
            throw new IllegalArgumentException("Không thể đọc payload cookie OAuth2: " + e.getMessage(), e);
        }
    }

    /**
     * Tính chữ ký HMAC-SHA256 (base64url, không padding) của chuỗi đã cho.
     */
    private static String sign(String value) {
        byte[] key = signingKey;
        if (key == null) {
            throw new IllegalStateException(
                    "Chưa thiết lập khóa ký HMAC cho cookie OAuth2 — hãy gọi CookieUtils.configureSigningKey(...)");
        }
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(key, HMAC_ALGORITHM));
            byte[] signature = mac.doFinal(value.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(signature);
        } catch (Exception e) {
            throw new IllegalStateException("Không thể tính chữ ký HMAC cho cookie OAuth2: " + e.getMessage(), e);
        }
    }
}
