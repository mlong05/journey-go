package com.journeygo.common.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Batch 1.2.2 — Escape HTML trong email template.
 */
class EmailHtmlEscaperTest {

    @Test
    @DisplayName("1.2.2 - script tag bị escape")
    void escapesScriptTag() {
        String result = EmailHtmlEscaper.esc("<script>alert('xss')</script>");

        assertFalse(result.contains("<script>"));
        assertTrue(result.contains("&lt;script&gt;"));
    }

    @Test
    @DisplayName("1.2.2 - thuộc tính nguy hiểm (onerror) bị escape")
    void escapesEventHandler() {
        String result = EmailHtmlEscaper.esc("<img src=x onerror=alert(1)>");

        assertFalse(result.contains("<img"));
        assertTrue(result.contains("&lt;img"));
    }

    @Test
    @DisplayName("1.2.2 - null ⇒ chuỗi rỗng")
    void handlesNull() {
        assertEquals("", EmailHtmlEscaper.esc(null));
    }

    @Test
    @DisplayName("1.2.2 - URL http/https hợp lệ ⇒ giữ nguyên (đã escape)")
    void keepsValidHttpUrl() {
        assertEquals("https://journeygo.com/activate?token=1",
                EmailHtmlEscaper.escUrl("https://journeygo.com/activate?token=1"));
    }

    @Test
    @DisplayName("1.2.2 - URL javascript: ⇒ bị chặn")
    void blocksJavascriptUrl() {
        assertEquals("#", EmailHtmlEscaper.escUrl("javascript:alert(1)"));
    }

    @Test
    @DisplayName("1.2.2 - URL data: ⇒ bị chặn")
    void blocksDataUrl() {
        assertEquals("#", EmailHtmlEscaper.escUrl("data:text/html;base64,PHNjcmlwdD4="));
    }

    @Test
    @DisplayName("1.2.2 - URL null/rỗng ⇒ '#'")
    void handlesEmptyUrl() {
        assertEquals("#", EmailHtmlEscaper.escUrl(null));
        assertEquals("#", EmailHtmlEscaper.escUrl(""));
    }
}
