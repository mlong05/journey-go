package com.journeygo.common.service;

import org.springframework.web.util.HtmlUtils;

import java.net.URI;
import java.net.URISyntaxException;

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
 * <p>⇒ Cung cấp 2 hàm:
 * <ul>
 *   <li>{@link #esc(String)} — escape HTML (text thuần trong body).</li>
 *   <li>{@link #escUrl(String)} — escape + bắt buộc scheme http/https (cho {@code href}).</li>
 * </ul>
 */
public final class EmailHtmlEscaper {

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
        if (value == null || value.isBlank()) {
            return "#";
        }
        try {
            URI uri = new URI(value.trim());
            String scheme = uri.getScheme();
            if (scheme == null) {
                return "#";
            }
            String lower = scheme.toLowerCase();
            if (!"http".equals(lower) && !"https".equals(lower)) {
                return "#";
            }
            if (uri.getHost() == null || uri.getHost().isBlank()) {
                return "#";
            }
            return HtmlUtils.htmlEscape(value.trim());
        } catch (URISyntaxException e) {
            return "#";
        }
    }
}
