package com.journeygo.modules.export;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Kiểm thử {@link ExportStatusTranslator} — cột trạng thái trong file xuất phải là
 * nhãn tiếng Việt, KHÔNG phải mã enum thô ({@code CONFIRMED}, {@code COMPLETED}…).
 */
class ExportStatusTranslatorTest {

    private final ExportStatusTranslator translator = new ExportStatusTranslator();

    @Test
    @DisplayName("Trạng thái booking được dịch sang tiếng Việt")
    void translatesBookingStatus() {
        assertThat(translator.translate("CONFIRMED")).isEqualTo("Đã xác nhận");
        assertThat(translator.translate("COMPLETED")).isEqualTo("Đã hoàn thành");
        assertThat(translator.translate("PENDING_PAYMENT")).isEqualTo("Chờ thanh toán");
        assertThat(translator.translate("EXPIRED")).isEqualTo("Đã hết hạn");
        assertThat(translator.translate("CANCELLED")).isEqualTo("Đã hủy");
    }

    @Test
    @DisplayName("Trạng thái hoàn tiền được dịch sang tiếng Việt")
    void translatesRefundStatus() {
        assertThat(translator.translate("PENDING_REVIEW")).isEqualTo("Chờ quản trị viên xem xét");
        assertThat(translator.translate("APPROVED")).isEqualTo("Đã duyệt");
        assertThat(translator.translate("REFUNDED")).isEqualTo("Đã hoàn tiền");
        assertThat(translator.translate("REJECTED")).isEqualTo("Đã từ chối");
        assertThat(translator.translate("VNPAY_PROCESSING")).isEqualTo("Đang chờ VNPay xác nhận");
        assertThat(translator.translate("MANUAL_TRANSFER_PENDING")).isEqualTo("Chờ chuyển khoản thủ công");
    }

    @Test
    @DisplayName("Trạng thái doanh thu đối tác được dịch sang tiếng Việt")
    void translatesProviderRevenueStatus() {
        assertThat(translator.translate("PENDING")).isEqualTo("Đang chờ");
        assertThat(translator.translate("ELIGIBLE")).isEqualTo("Đủ điều kiện tất toán");
        assertThat(translator.translate("IN_SETTLEMENT")).isEqualTo("Đang trong đợt tất toán");
        assertThat(translator.translate("SETTLED")).isEqualTo("Đã tất toán");
    }

    @Test
    @DisplayName("Nhóm thao tác & kết quả nhật ký kiểm toán được dịch sang tiếng Việt")
    void translatesAuditCategoryAndOutcome() {
        assertThat(translator.translate("AUTH")).isEqualTo("Xác thực");
        assertThat(translator.translate("FINANCE")).isEqualTo("Tài chính");
        assertThat(translator.translate("DENIED")).isEqualTo("Bị từ chối");
        assertThat(translator.translate("FAILURE")).isEqualTo("Không thành công");
    }

    @Test
    @DisplayName("Mã trạng thái lạ trả về nguyên bản — không làm hỏng file xuất")
    void keepsUnknownStatusAsIs() {
        assertThat(translator.translate("SOME_FUTURE_STATUS")).isEqualTo("SOME_FUTURE_STATUS");
    }

    @Test
    @DisplayName("null / rỗng trả về chuỗi rỗng")
    void handlesBlankInput() {
        assertThat(translator.translate((String) null)).isEmpty();
        assertThat(translator.translate("   ")).isEmpty();
    }

    @Test
    @DisplayName("Truyền enum trực tiếp cũng dịch đúng")
    void translatesEnumDirectly() {
        assertThat(translator.translate(
                com.journeygo.modules.booking.entity.enums.BookingStatus.CONFIRMED)).isEqualTo("Đã xác nhận");
        assertThat(translator.translate((Enum<?>) null)).isEmpty();
    }

    @Test
    @DisplayName("Bỏ qua khoảng trắng và phân biệt hoa thường")
    void normalizesInput() {
        assertThat(translator.translate("  confirmed  ")).isEqualTo("Đã xác nhận");
        assertThat(translator.translate("Completed")).isEqualTo("Đã hoàn thành");
    }
}
