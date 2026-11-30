package com.journeygo.modules.export;

import com.journeygo.common.i18n.Messages;
import org.springframework.stereotype.Component;

import java.util.Locale;
import java.util.Map;

/**
 * Dịch mã trạng thái enum sang nhãn tiếng Việt (có đa ngôn ngữ) cho file xuất.
 *
 * <p>⚠️ Vì sao cần?
 * File Excel / CSV xuất ra bị quản trị viên đối soát và đọc trực tiếp — hiển thị
 * mã enum thô ({@code CONFIRMED}, {@code PENDING_PAYMENT}, {@code REFUNDED}…) khiến
 * người đọc phải tự tra cứu, dễ hiểu nhầm {@code COMPLETED} (đã hoàn thành) với
 * {@code SUCCESS} (thanh toán thành công).
 *
 * <p>Nguyên tắc:
 * <ul>
 *   <li>Mã enum VẪN được giữ trong file (không mất thông tin để đối soát máy) —
 *       nhưng hiển thị ra là nhãn tiếng Việt rõ ràng.</li>
 *   <li>Nhãn lấy từ {@code messages*.properties} theo {@code Accept-Language} của
 *       request (vi mặc định) ⇒ đa ngôn ngữ nhất quán với phần còn lại của hệ thống.</li>
 *   <li>Trạng thái lạ (không có trong bảng) ⇒ trả về chính mã gốc, KHÔNG làm hỏng export.</li>
 * </ul>
 */
@Component
public class ExportStatusTranslator {

    /**
     * Nhãn tiếng Việt cho từng mã trạng thái.
     *
     * <p>Khoá trong file i18n: {@code export.status.<MÃ>}.
     */
    private static final Map<String, String> VIETNAMESE = Map.ofEntries(
            Map.entry("PENDING_PAYMENT", "Chờ thanh toán"),
            Map.entry("CONFIRMED", "Đã xác nhận"),
            Map.entry("COMPLETED", "Đã hoàn thành"),
            Map.entry("EXPIRED", "Đã hết hạn"),
            Map.entry("CANCELLED", "Đã hủy"),
            Map.entry("PENDING", "Đang chờ"),
            Map.entry("PROCESSING", "Đang xử lý"),
            Map.entry("SUCCESS", "Thành công"),
            Map.entry("FAILED", "Thất bại"),
            Map.entry("SUPERSEDED", "Đã bị thay thế"),
            Map.entry("PENDING_REVIEW", "Chờ quản trị viên xem xét"),
            Map.entry("APPROVED", "Đã duyệt"),
            Map.entry("VNPAY_PROCESSING", "Đang chờ VNPay xác nhận"),
            Map.entry("MANUAL_TRANSFER_PENDING", "Chờ chuyển khoản thủ công"),
            Map.entry("REFUNDED", "Đã hoàn tiền"),
            Map.entry("REJECTED", "Đã từ chối"),
            Map.entry("REFUND_PROCESSING", "Đang xử lý hoàn tiền"),
            Map.entry("ELIGIBLE", "Đủ điều kiện tất toán"),
            Map.entry("IN_SETTLEMENT", "Đang trong đợt tất toán"),
            Map.entry("SETTLED", "Đã tất toán"),
            Map.entry("HIDDEN", "Đã ẩn"),
            Map.entry("VISIBLE", "Đang hiển thị"),
            Map.entry("DENIED", "Bị từ chối"),
            Map.entry("FAILURE", "Không thành công"),
            Map.entry("VNPAY_API", "Qua VNPay"),
            Map.entry("MANUAL_BANK_TRANSFER", "Chuyển khoản thủ công"),
            // Nhóm thao tác trong nhật ký kiểm toán hệ thống.
            Map.entry("AUTH", "Xác thực"),
            Map.entry("RBAC", "Phân quyền"),
            Map.entry("CONTENT", "Nội dung"),
            Map.entry("FINANCE", "Tài chính"),
            Map.entry("MODERATION", "Kiểm duyệt"),
            Map.entry("REVIEW", "Đánh giá"),
            Map.entry("SYSTEM", "Hệ thống")
    );

    /**
     * Dịch một mã trạng thái sang nhãn hiển thị.
     *
     * @param code mã trạng thái (VD {@code CONFIRMED}); null/blank ⇒ trả về chuỗi rỗng
     * @return nhãn tiếng Việt, hoặc chính mã gốc nếu không có bản dịch
     */
    public String translate(String code) {
        if (code == null || code.isBlank()) {
            return "";
        }
        String normalized = code.trim().toUpperCase(Locale.ROOT);

        String fromMessages = Messages.getOrDefault("export.status." + normalized, null);
        if (fromMessages != null && !fromMessages.equals("export.status." + normalized)) {
            return fromMessages;
        }

        String fallback = VIETNAMESE.get(normalized);
        return fallback != null ? fallback : code;
    }

    /**
     * Dịch trạng thái của enum (gọi {@code name()} trước).
     *
     * @param enumValue mã trạng thái đã lấy từ enum
     * @return nhãn hiển thị
     */
    public String translate(Enum<?> enumValue) {
        return enumValue == null ? "" : translate(enumValue.name());
    }

    /**
     * Chuyen nhanh (nho dau) nguoc lai: nhan tieng Viet -> ma enum.
     *
     * <p>Dung cho bo loc "Trang thai" tren trang Xuat du lieu: nguoi dung co the
     * go "Da xac nhan" thay vi "CONFIRMED".
     *
     * @param label nhan tieng Viet hoac ma enum
     * @return ma enum chuan hoa (uppercase), hoac chinh chuoi goc neu khong khop
     */
    public String toStatusCode(String label) {
        if (label == null || label.isBlank()) {
            return null;
        }
        String trimmed = label.trim();

        // Da la ma enum -> giu nguyen (uppercase).
        String upper = trimmed.toUpperCase(Locale.ROOT);
        if (VIETNAMESE.containsKey(upper)) {
            return upper;
        }

        // Tim nhan tieng Viet (khong phan biet hoa thuong / dau tieng Viet).
        String normalized = normalizeVietnamese(trimmed);
        for (Map.Entry<String, String> entry : VIETNAMESE.entrySet()) {
            if (normalizeVietnamese(entry.getValue()).equals(normalized)) {
                return entry.getKey();
            }
        }
        return trimmed;
    }

    /** Bo dau tieng Viet + lower-case de so sanh "Da xac nhan" == "da xac nhan". */
    private static String normalizeVietnamese(String value) {
        String normalized = java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD);
        StringBuilder sb = new StringBuilder(normalized.length());
        for (char c : normalized.toLowerCase(Locale.ROOT).toCharArray()) {
            if (Character.getType(c) != Character.NON_SPACING_MARK) {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
