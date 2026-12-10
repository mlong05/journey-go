package com.journeygo.common.service;

import com.journeygo.common.exception.AppException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class CloudinaryServiceDocumentPreviewTest {

    private static final String CLOUD_NAME = "demo-cloud";

    @Test
    @DisplayName("Phân tích URL Cloudinary image/upload PDF tiêu chuẩn")
    void parsesImageUploadPdfUrl() {
        String url = "https://res.cloudinary.com/demo-cloud/image/upload/v1733820000/journeygo/partner-applications/abc123.pdf";

        CloudinaryService.ParsedCloudinaryDocument parsed =
                CloudinaryService.parsePartnerDocumentUrl(url, CLOUD_NAME);

        assertEquals("image", parsed.resourceType());
        assertEquals("upload", parsed.deliveryType());
        assertEquals("journeygo/partner-applications/abc123", parsed.publicId());
        assertEquals("pdf", parsed.format());
        assertEquals("abc123.pdf", parsed.filename());
    }

    @Test
    @DisplayName("Phân tích URL Cloudinary raw/upload PDF giữ nguyên phần mở rộng trong publicId")
    void parsesRawUploadPdfUrl() {
        String url = "https://res.cloudinary.com/demo-cloud/raw/upload/v1733820000/journeygo/partner-applications/license.pdf";

        CloudinaryService.ParsedCloudinaryDocument parsed =
                CloudinaryService.parsePartnerDocumentUrl(url, CLOUD_NAME);

        assertEquals("raw", parsed.resourceType());
        assertEquals("upload", parsed.deliveryType());
        assertEquals("journeygo/partner-applications/license.pdf", parsed.publicId());
        assertEquals("", parsed.format());
        assertEquals("license.pdf", parsed.filename());
    }

    @Test
    @DisplayName("Phân tích URL không có version và có transformation segment")
    void parsesUrlWithoutVersionAndWithTransformation() {
        String url = "https://res.cloudinary.com/demo-cloud/image/upload/fl_attachment,q_auto/journeygo/documents/gpkd%20moi.pdf";

        CloudinaryService.ParsedCloudinaryDocument parsed =
                CloudinaryService.parsePartnerDocumentUrl(url, CLOUD_NAME);

        assertEquals("image", parsed.resourceType());
        assertEquals("journeygo/documents/gpkd moi", parsed.publicId());
        assertEquals("pdf", parsed.format());
        assertEquals("gpkd moi.pdf", parsed.filename());
    }

    @Test
    @DisplayName("Chặn URL không phải HTTPS hoặc sai host (chống SSRF)")
    void rejectsNonHttpsOrForeignHost() {
        assertThrows(AppException.class, () -> CloudinaryService.parsePartnerDocumentUrl(
                "http://res.cloudinary.com/demo-cloud/image/upload/v1/journeygo/partner-applications/a.pdf",
                CLOUD_NAME));
        assertThrows(AppException.class, () -> CloudinaryService.parsePartnerDocumentUrl(
                "https://evil.example.com/demo-cloud/image/upload/v1/journeygo/partner-applications/a.pdf",
                CLOUD_NAME));
    }

    @Test
    @DisplayName("Chặn URL sai cloud name, path traversal hoặc thư mục ngoài whitelist")
    void rejectsWrongCloudNameTraversalAndDisallowedFolder() {
        assertThrows(AppException.class, () -> CloudinaryService.parsePartnerDocumentUrl(
                "https://res.cloudinary.com/other-cloud/image/upload/v1/journeygo/partner-applications/a.pdf",
                CLOUD_NAME));
        assertThrows(AppException.class, () -> CloudinaryService.parsePartnerDocumentUrl(
                "https://res.cloudinary.com/demo-cloud/image/upload/v1/journeygo/partner-applications/../secret.pdf",
                CLOUD_NAME));
        assertThrows(AppException.class, () -> CloudinaryService.parsePartnerDocumentUrl(
                "https://res.cloudinary.com/demo-cloud/image/upload/v1/journeygo/avatars/a.pdf",
                CLOUD_NAME));
    }
}
