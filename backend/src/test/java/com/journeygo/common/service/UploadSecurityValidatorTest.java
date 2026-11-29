package com.journeygo.common.service;

import com.journeygo.common.exception.AppException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;

/**
 * Batch 1.2 — Kiểm tra tệp upload & escape HTML email.
 */
class UploadSecurityValidatorTest {

    private final UploadSecurityValidator validator = new UploadSecurityValidator();

    private static byte[] pngBytes() {
        return new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01, 0x02, 0x03};
    }

    @Test
    @DisplayName("1.2.1 - PNG hợp lệ (magic bytes đúng) ⇒ chấp nhận")
    void acceptsValidPng() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.png", "image/png", pngBytes());
        validator.validateImage(file);
    }

    @Test
    @DisplayName("1.2.1 - SVG bị CẤM (có thể chứa <script>)")
    void rejectsSvg() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "logo.svg", "image/svg+xml",
                "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"
                        .getBytes(StandardCharsets.UTF_8));
        AppException ex = org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.validateImage(file));
        org.junit.jupiter.api.Assertions.assertTrue(ex.getMessage().contains("SVG"));
    }

    @Test
    @DisplayName("1.2.1 - File .png nhưng nội dung là HTML/script ⇒ bị chặn (magic bytes)")
    void rejectsDisguisedScriptFile() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.png", "image/png",
                "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8));
        AppException ex = org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.validateImage(file));
        org.junit.jupiter.api.Assertions.assertTrue(ex.getMessage().contains("không hợp lệ"));
    }

    @Test
    @DisplayName("1.2.1 - MIME không nằm trong allowlist ⇒ bị chặn")
    void rejectsDisallowedMime() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "x.exe", "application/x-msdownload", new byte[]{0x4D, 0x5A});
        org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.validateImage(file));
    }

    @Test
    @DisplayName("1.2.1 - folder ngoài whitelist ⇒ bị chặn")
    void rejectsFolderOutsideAllowlist() {
        AppException ex = org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.resolveFolder("someone-else-folder", "journeygo/uploads"));
        org.junit.jupiter.api.Assertions.assertTrue(ex.getMessage().contains("không hợp lệ"));
    }

    @Test
    @DisplayName("1.2.1 - folder traversal (..) ⇒ bị chặn")
    void rejectsFolderTraversal() {
        org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.resolveFolder("journeygo/../../etc", "journeygo/uploads"));
    }

    @Test
    @DisplayName("1.2.1 - folder hợp lệ ⇒ trả về nguyên vẹn")
    void acceptsAllowlistedFolder() {
        org.junit.jupiter.api.Assertions.assertEquals(
                "journeygo/community",
                validator.resolveFolder("journeygo/community", "journeygo/uploads"));
    }

    @Test
    @DisplayName("1.2.1 - PDF hợp lệ ⇒ chấp nhận")
    void acceptsValidPdf() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "gpkd.pdf", "application/pdf",
                "%PDF-1.7\n...".getBytes(StandardCharsets.UTF_8));
        validator.validateDocument(file);
    }

    @Test
    @DisplayName("1.2.1 - Video MP4 (ftyp box) ⇒ chấp nhận")
    void acceptsValidMp4() {
        byte[] mp4 = new byte[]{0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6D, 0x70, 0x34, 0x32};
        MockMultipartFile file = new MockMultipartFile("file", "v.mp4", "video/mp4", mp4);
        validator.validateVideo(file);
    }

    @Test
    @DisplayName("1.2.1 - Video giả (không có ftyp) ⇒ bị chặn")
    void rejectsFakeVideo() {
        MockMultipartFile file = new MockMultipartFile(
                "file", "v.mp4", "video/mp4", "<html>fake</html>".getBytes(StandardCharsets.UTF_8));
        org.junit.jupiter.api.Assertions.assertThrows(
                AppException.class, () -> validator.validateVideo(file));
    }

    @Test
    @DisplayName("Các thư mục Frontend dùng (tours, tours/videos, destinations, badges, catalog) ⇒ hợp lệ")
    void acceptsFrontendFolders() {
        for (String folder : new String[]{
                "journeygo/tours",
                "journeygo/tours/videos",
                "journeygo/destinations",
                "journeygo/badges",
                "journeygo/catalog"}) {
            org.junit.jupiter.api.Assertions.assertEquals(
                    folder, validator.resolveFolder(folder, "journeygo/uploads"));
        }
    }

    @Test
    @DisplayName("Ảnh JPEG đổi đuôi .png hoặc gửi MIME image/jpg / octet-stream ⇒ vẫn chấp nhận nhờ magic bytes")
    void acceptsJpegAliasAndOctetStream() {
        byte[] jpeg = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01};
        validator.validateImage(new MockMultipartFile("file", "photo.jpg", "image/jpg", jpeg));
        validator.validateImage(new MockMultipartFile("file", "photo.png", "image/png", jpeg));
        validator.validateImage(new MockMultipartFile("file", "photo.jpg", "application/octet-stream", jpeg));
    }
}
