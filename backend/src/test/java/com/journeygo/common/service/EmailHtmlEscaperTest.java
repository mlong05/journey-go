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

    // ── BUG-BIZ-05: deep link mở app (journeygo://) trong email mời ───────────

    @Test
    @DisplayName("BUG-BIZ-05 - deep link journeygo:// được giữ (KHÔNG bị lọc thành '#')")
    void keepsAppSchemeUrl() {
        String link = "journeygo://booking/invitations/accept?token=abc123";
        assertEquals(link,
                EmailHtmlEscaper.escAppUrl(link, EmailHtmlEscaper.APP_SCHEMES));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - deep link journeygo:// vẫn bị escape HTML")
    void escapesAppSchemeUrl() {
        String link = "journeygo://booking/invitations/accept?token=a&x='y'";
        String result = EmailHtmlEscaper.escAppUrl(link, EmailHtmlEscaper.APP_SCHEMES);
        // Không được giữ nguyên dấu nháy đơn ⇒ phải escape.
        assertFalse(result.contains("'y'"));
        assertTrue(result.contains("&amp;"));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - javascript: vẫn bị chặn kể cả khi whitelist app scheme")
    void blocksJavascriptEvenWithAppSchemeAllowed() {
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("javascript:alert(1)", EmailHtmlEscaper.APP_SCHEMES));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - data:/vbscript:/file: vẫn bị chặn")
    void blocksOtherDangerousSchemes() {
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("data:text/html,<script>alert(1)</script>",
                        EmailHtmlEscaper.APP_SCHEMES));
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("vbscript:msgbox(1)", EmailHtmlEscaper.APP_SCHEMES));
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("file:///etc/passwd", EmailHtmlEscaper.APP_SCHEMES));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - scheme không nằm trong whitelist ⇒ bị chặn")
    void blocksUnknownSchemes() {
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("evilapp://steal", EmailHtmlEscaper.APP_SCHEMES));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - scheme app rỗng (không có path/query) ⇒ bị chặn")
    void blocksEmptyAppUrl() {
        assertEquals("#",
                EmailHtmlEscaper.escAppUrl("journeygo:", EmailHtmlEscaper.APP_SCHEMES));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - escUrl (chỉ http/https) vẫn chặn journeygo://")
    void escUrlStillRejectsAppScheme() {
        assertEquals("#",
                EmailHtmlEscaper.escUrl("journeygo://booking/invitations/accept?token=abc"));
    }

    @Test
    @DisplayName("BUG-BIZ-05 - http/https vẫn hợp lệ qua escAppUrl")
    void escAppUrlAllowsWebUrls() {
        assertEquals("https://journeygo.com/invitations/abc",
                EmailHtmlEscaper.escAppUrl("https://journeygo.com/invitations/abc",
                        EmailHtmlEscaper.APP_SCHEMES));
    }
}
