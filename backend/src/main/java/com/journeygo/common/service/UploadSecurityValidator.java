package com.journeygo.common.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * ⚠️ SECURITY (1.2.1) — Kiểm tra tệp tải lên (upload) TRƯỚC khi gửi lên Cloudinary.
 *
 * <p>Trước Batch 1.2, {@link CloudinaryService#validateImageFile(MultipartFile)} chỉ
 * dựa vào {@code Content-Type} (do client tự khai) hoặc đuôi tệp (cũng do client đặt).
 * ⇒ Một tệp {@code image/svg+xml} (chứa {@code <script>}) hoặc tệp HTML/JS được
 * đặt tên {@code .png} đều lọt qua, rồi được phục vụ lại từ CDN với MIME do
 * Cloudinary đoán ⇒ <b>XSS lưu trữ</b> trên domain của ứng dụng.
 *
 * <p>Ngoài ra {@code folder} do CLIENT gửi lên ⇒ người dùng có thể ghi file tùy ý
 * vào bất kỳ thư mục nào trên Cloudinary (đè ảnh của người khác nếu biết public_id).
 *
 * <p>⇒ Nay:
 * <ul>
 *   <li><b>Allowlist MIME</b> — chỉ nhận raster image (JPEG/PNG/WEBP/GIF/HEIC).
 *       SVG bị CẤM hoàn toàn (SVG là tài liệu có thể chứa script).</li>
 *   <li><b>Magic-byte validation</b> — kiểm tra chữ ký nhị phân thực sự của tệp,
 *       không tin {@code Content-Type}.</li>
 *   <li><b>Whitelist thư mục</b> — {@code folder} phải nằm trong danh sách hợp lệ.</li>
 * </ul>
 */
@Slf4j
@Component
public class UploadSecurityValidator {

    /** MIME type được phép + chữ ký nhị phân tương ứng (magic bytes). */
    private static final Map<String, byte[]> ALLOWED_IMAGE_SIGNATURES = new LinkedHashMap<>();

    static {
        // JPEG: FF D8 FF
        ALLOWED_IMAGE_SIGNATURES.put("image/jpeg", new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF});
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        ALLOWED_IMAGE_SIGNATURES.put("image/png", new byte[]{
                (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
        // GIF: "GIF8"
        ALLOWED_IMAGE_SIGNATURES.put("image/gif", new byte[]{0x47, 0x49, 0x46, 0x38});
        // WEBP: "RIFF" .... "WEBP" — kiểm tra 4 byte đầu + 4 byte tại offset 8
        ALLOWED_IMAGE_SIGNATURES.put("image/webp", new byte[]{0x52, 0x49, 0x46, 0x46});
    }

    /**
     * Thư mục Cloudinary được phép dùng.
     *
     * <p>Danh sách đóng — mọi thư mục ngoài danh sách đều bị từ chối.
     */
    private static final Set<String> ALLOWED_FOLDERS = new LinkedHashSet<>(Arrays.asList(
            "journeygo/uploads",
            "journeygo/avatars",
            "journeygo/profile-covers",
            "journeygo/community",
            "journeygo/refund-evidence",
            "journeygo/reviews",
            "journeygo/videos",
            "journeygo/documents",
            "journeygo/partner-applications",
            "journeygo/ai-documents",
            "journeygo/tours",
            "journeygo/tours/videos",
            "journeygo/destinations",
            "journeygo/badges",
            "journeygo/catalog"
    ));

    /** MIME được phép cho ảnh raster (kể cả các alias phổ biến từ trình duyệt/thiết bị). */
    private static final Set<String> ALLOWED_IMAGE_MIME = Set.of(
            "image/jpeg", "image/jpg", "image/pjpeg",
            "image/png", "image/x-png",
            "image/webp", "image/gif",
            "image/heic", "image/heif");

    /** MIME được phép cho tài liệu (hồ sơ đối tác): ảnh raster + PDF. */
    private static final Set<String> ALLOWED_DOCUMENT_MIME = Set.of(
            "image/jpeg", "image/jpg", "image/pjpeg",
            "image/png", "image/x-png",
            "image/webp", "image/gif", "image/heic", "image/heif",
            "application/pdf");

    /** Chữ ký nhị phân của PDF: "%PDF". */
    private static final byte[] PDF_SIGNATURE = new byte[]{0x25, 0x50, 0x44, 0x46};

    /**
     * Kiểm tra tệp ẢNH: allowlist MIME + magic bytes.
     *
     * @throws AppException nếu tệp không hợp lệ (kể cả SVG)
     */
    public void validateImage(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tệp tải lên không được để trống");
        }
        String contentType = normalizeMime(file.getContentType());
        String filename = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);

        // ── Chặn SVG rõ ràng (có thể chứa <script>) ──
        if (contentType.contains("svg") || filename.endsWith(".svg")) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Tệp SVG không được phép tải lên (có thể chứa mã độc)");
        }

        // ── Allowlist MIME (cho phép application/octet-stream từ mobile nếu đuôi là ảnh hợp lệ) ──
        boolean isOctetStreamWithImageExt = ("application/octet-stream".equals(contentType) || contentType.isEmpty())
                && filename.matches(".*\\.(png|jpe?g|webp|gif|heic|heif)$");
        boolean mimeAllowed = ALLOWED_IMAGE_MIME.contains(contentType) || isOctetStreamWithImageExt;
        if (!mimeAllowed) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Chỉ chấp nhận tệp hình ảnh (JPG, PNG, WEBP, GIF, HEIC)");
        }

        // ── Magic bytes: nội dung thật phải khớp một định dạng ảnh raster hợp lệ ──
        byte[] head = readHead(file, 12);
        if (head == null || head.length == 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Không đọc được nội dung tệp tải lên");
        }
        if (!hasValidRasterImageSignature(head)) {
            log.warn("Từ chối tệp upload: nội dung không khớp định dạng ảnh hợp lệ (mime={}, filename={})", contentType, filename);
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Nội dung tệp không hợp lệ — vui lòng tải lại đúng định dạng ảnh");
        }
    }

    /**
     * Kiểm tra tệp TÀI LIỆU (ảnh raster hoặc PDF) — magic bytes tương ứng.
     */
    public void validateDocument(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tệp tải lên không được để trống");
        }
        String contentType = normalizeMime(file.getContentType());
        String filename = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (contentType.contains("svg") || filename.endsWith(".svg")) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Tệp SVG không được phép tải lên (có thể chứa mã độc)");
        }
        boolean isOctetStreamWithDocExt = ("application/octet-stream".equals(contentType) || contentType.isEmpty())
                && filename.matches(".*\\.(png|jpe?g|webp|gif|heic|heif|pdf)$");
        if (!ALLOWED_DOCUMENT_MIME.contains(contentType) && !isOctetStreamWithDocExt) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Chỉ chấp nhận tệp ảnh (PNG, JPG, WEBP, GIF, HEIC) hoặc PDF");
        }
        byte[] head = readHead(file, 12);
        if (head == null || head.length == 0) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Không đọc được nội dung tệp tải lên");
        }
        boolean expectPdf = "application/pdf".equals(contentType) || filename.endsWith(".pdf");
        if (expectPdf) {
            if (!matchesAt(head, 0, PDF_SIGNATURE)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Nội dung tệp không phải PDF hợp lệ");
            }
            return;
        }
        if (!hasValidRasterImageSignature(head)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Nội dung tệp không hợp lệ — vui lòng tải lại đúng định dạng");
        }
    }

    /** Kiểm tra 12 byte đầu có khớp một trong các chữ ký ảnh raster (JPEG, PNG, GIF, WEBP, HEIC/HEIF) không. */
    private boolean hasValidRasterImageSignature(byte[] head) {
        if (matchesSignature(head, ALLOWED_IMAGE_SIGNATURES.get("image/jpeg"))
                || matchesSignature(head, ALLOWED_IMAGE_SIGNATURES.get("image/png"))
                || matchesSignature(head, ALLOWED_IMAGE_SIGNATURES.get("image/gif"))) {
            return true;
        }
        // WEBP: "RIFF" tại offset 0 VÀ "WEBP" tại offset 8
        if (head.length >= 12
                && matchesAt(head, 0, new byte[]{0x52, 0x49, 0x46, 0x46})
                && matchesAt(head, 8, new byte[]{0x57, 0x45, 0x42, 0x50})) {
            return true;
        }
        // HEIC/HEIF: box "ftyp" tại offset 4
        return head.length >= 12 && matchesAt(head, 4, new byte[]{0x66, 0x74, 0x79, 0x70});
    }

    /**
     * ⚠️ SECURITY (1.2.1): kiểm tra magic bytes của tệp VIDEO.
     *
     * <p>MP4 / MOV / M4V đều là ISO-BMFF ⇒ box {@code ftyp} tại offset 4.
     * WebM là EBML ⇒ chữ ký {@code 1A 45 DF A3}.
     */
    public void validateVideo(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Tệp tải lên không được để trống");
        }
        byte[] head = readHead(file, 12);
        if (head == null || head.length < 12) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Không đọc được nội dung tệp video");
        }
        boolean isIsoBmff = matchesAt(head, 4, new byte[]{0x66, 0x74, 0x79, 0x70}); // "ftyp"
        boolean isWebm = matchesAt(head, 0, new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3});
        if (!isIsoBmff && !isWebm) {
            log.warn("Từ chối tệp video: nội dung không khớp định dạng media");
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Nội dung tệp không hợp lệ — vui lòng tải lại đúng định dạng video");
        }
    }

    /**
     * ⚠️ SECURITY (1.2.1): kiểm tra thư mục Cloudinary do CLIENT gửi lên.
     *
     * <p>Chỉ chấp nhận thư mục trong {@link #ALLOWED_FOLDERS}. Trả về thư mục hợp lệ
     * đã chuẩn hoá (bỏ dấu "/" thừa).
     */
    public String resolveFolder(String requestedFolder, String defaultFolder) {
        if (requestedFolder == null || requestedFolder.isBlank()) {
            return ALLOWED_FOLDERS.contains(defaultFolder) ? defaultFolder : "journeygo/uploads";
        }
        String normalized = requestedFolder.trim().replaceAll("^/+", "").replaceAll("/+$", "");
        // Chặn đường dẫn traversal ("../") và ký tự lạ.
        if (normalized.contains("..") || normalized.contains("//")) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thư mục lưu trữ không hợp lệ");
        }
        if (!ALLOWED_FOLDERS.contains(normalized)) {
            log.warn("Từ chối thư mục upload không hợp lệ: {}", normalized);
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Thư mục lưu trữ không hợp lệ");
        }
        return normalized;
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private String normalizeMime(String contentType) {
        if (contentType == null) return "";
        int idx = contentType.indexOf(';');
        return (idx >= 0 ? contentType.substring(0, idx) : contentType).trim().toLowerCase(Locale.ROOT);
    }

    private byte[] readHead(MultipartFile file, int maxBytes) {
        try (InputStream in = file.getInputStream()) {
            return in.readNBytes(maxBytes);
        } catch (IOException e) {
            log.warn("Không đọc được tệp upload: {}", e.getMessage());
            return null;
        }
    }

    private boolean matchesSignature(byte[] head, byte[] signature) {
        if (signature == null || head.length < signature.length) return false;
        return matchesAt(head, 0, signature);
    }

    private boolean matchesAt(byte[] head, int offset, byte[] signature) {
        if (head.length < offset + signature.length) return false;
        for (int i = 0; i < signature.length; i++) {
            if (head[offset + i] != signature[i]) return false;
        }
        return true;
    }
}
