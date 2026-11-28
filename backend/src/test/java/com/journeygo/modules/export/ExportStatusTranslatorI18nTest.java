package com.journeygo.modules.export;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Kiểm thử tích hợp: cột "Trạng thái đơn" trong file xuất phải là nhãn tiếng Việt,
 * KHÔNG phải mã enum thô.
 *
 * <p>Dùng {@code @SpringBootTest} để {@link ExportStatusTranslator} có
 * {@code MessageSource} thật ⇒ kiểm chứng khoá i18n {@code export.status.*}
 * thực sự tồn tại trong {@code messages.properties}.
 */
@SpringBootTest
class ExportStatusTranslatorI18nTest {

    @Autowired
    private ExportStatusTranslator translator;

    @Test
    @DisplayName("Nhãn trạng thái được lấy từ file i18n tiếng Việt")
    void readsVietnameseLabelFromMessageSource() {
        assertThat(translator.translate("CONFIRMED")).isEqualTo("Đã xác nhận");
        assertThat(translator.translate("COMPLETED")).isEqualTo("Đã hoàn thành");
        assertThat(translator.translate("PENDING_PAYMENT")).isEqualTo("Chờ thanh toán");
        assertThat(translator.translate("REFUNDED")).isEqualTo("Đã hoàn tiền");
        assertThat(translator.translate("SETTLED")).isEqualTo("Đã tất toán");
    }

    @Test
    @DisplayName("Dịch ngược nhãn tiếng Việt về mã enum cho bộ lọc")
    void reverseTranslatesVietnameseLabel() {
        assertThat(translator.toStatusCode("Đã xác nhận")).isEqualTo("CONFIRMED");
        assertThat(translator.toStatusCode("Đã hoàn thành")).isEqualTo("COMPLETED");
        assertThat(translator.toStatusCode("Chờ thanh toán")).isEqualTo("PENDING_PAYMENT");
        assertThat(translator.toStatusCode("CONFIRMED")).isEqualTo("CONFIRMED");
    }
}
