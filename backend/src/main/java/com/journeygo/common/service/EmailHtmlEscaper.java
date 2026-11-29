package com.journeygo.common.service;

import org.springframework.web.util.HtmlUtils;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.Set;

/**
 * ⚠️ SECURITY (1.2.2) — Chuẩn hoá dữ liệu chèn vào email HTML.
 *
 * <p>Trước Batch 1.2, các template email chèn thẳng giá trị do người dùng nhập
 * (tên hiển thị, tên doanh nghiệp, lý do từ chối, tên tour…) vào HTML mà KHÔNG escape.
 * ⇒ Tên như {@code <img src=x onerror=alert(1)>} sẽ chạy script trong email client
 * của người nhận (HTML injection / XSS qua email).
 *
 * <p>Ngoài ra link kích hoạt / link đăng nhập được chèn vào {@code href} — nếu là
 * {@code javascript:...} thì khi người nhận bấm sẽ chạy script.
 *
 * <p>⇒ Cung cấp 3 hàm:
 * <ul>
 *   <li>{@link #esc(String)} — escape HTML (text thuần trong body).</li>
 *   <li>{@link #escUrl(String)} — escape + bắt buộc scheme http/https (cho {@code href}).</li>
 *   <li>{@link #escAppUrl(String, Set)} — escape + cho phép thêm custom scheme của
 *       app di động (vd. {@code journeygo://}) cho deep link mở app.</li>
 * </ul>
 */
public final class EmailHtmlEscaper {

    /**
     * Custom scheme của ứng dụng JourneyGo (deep link mở app).
     *
     * <p>⚠️ BUG-BIZ-05: email mời tham gia tour dùng deep link {@code journeygo://...}.
     * Trước đây {@link #escUrl(String)} chỉ chấp nhận http/https ⇒ deep link bị lọc
     * thành {@code "#"} ⇒ nút "Mở app JourneyGo để xác nhận" trong email KHÔNG bấm được
     * ⇒ người được mời không xác nhận được lời mời.
     */
    public static final Set<String> APP_SCHEMES = Set.of("journeygo");

    private EmailHtmlEscaper() {
    }

    /**
     * Escape giá trị để chèn thành TEXT trong HTML.
     *
     * @param value giá trị có thể null
     * @return chuỗi đã escape HTML ({@code null} ⇒ chuỗi rỗng)
     */
    public static String esc(String value) {
        return value == null ? "" : HtmlUtils.htmlEscape(value);
    }

    /**
     * Escape giá trị để chèn vào thuộc tính {@code href}.
     *
     * <p>Chỉ chấp nhận URL có scheme {@code http}/{@code https} — chặn
     * {@code javascript:}, {@code data:}, {@code vbscript:}…
     *
     * @param value URL có thể null
     * @return chuỗi đã escape, hoặc {@code "#"} nếu URL không hợp lệ
     */
    public static String escUrl(String value) {
        return escAppUrl(value, Set.of());
    }

    /**
     * Escape giá trị để chèn vào thuộc tính {@code href}, cho phép thêm custom scheme.
     *
     * <p>⚠️ BUG-BIZ-05: dùng cho DEEP LINK mở app ({@code journeygo://...}). Scheme
     * {@code journeygo} được chấp nhận NHƯNG các scheme nguy hiểm khác
     * ({@code javascript:}, {@code data:}, {@code vbscript:}, {@code file:}) vẫn bị chặn.
     *
     * <p>Với custom scheme KHÔNG có "host" theo nghĩa HTTP, ta chỉ yêu cầu có scheme
     * hợp lệ + không rỗng ⇒ vẫn chặn được {@code javascript:alert(1)} vì scheme
     * đó không nằm trong whitelist.
     *
     * @param value           URL có thể null
     * @param allowedSchemes  các scheme ngoài http/https được phép (vd. {@code journeygo})
     * @return chuỗi đã escape, hoặc {@code "#"} nếu URL không hợp lệ
     */
    public static String escAppUrl(String value, Set<String> allowedSchemes) {
        if (value == null || value.isBlank()) {
            return "#";
        }
        String trimmed = value.trim();
        try {
            URI uri = new URI(trimmed);
            String scheme = uri.getScheme();
            if (scheme == null || scheme.isBlank()) {
                return "#";
            }
            String lower = scheme.toLowerCase(Locale.ROOT);
            boolean isWeb = "http".equals(lower) || "https".equals(lower);
            boolean isApp = allowedSchemes.stream()
                    .anyMatch(s -> s != null && s.toLowerCase(Locale.ROOT).equals(lower));
            if (!isWeb && !isApp) {
                return "#";
            }
            if (isWeb && (uri.getHost() == null || uri.getHost().isBlank())) {
                return "#";
            }
            // Scheme custom: bắt buộc có path hoặc query — `journeygo:` rỗng là vô nghĩa.
            if (isApp && uri.getPath() == null && uri.getQuery() == null) {
                return "#";
            }
            return HtmlUtils.htmlEscape(trimmed);
        } catch (URISyntaxException e) {
            return "#";
        }
    }
}
