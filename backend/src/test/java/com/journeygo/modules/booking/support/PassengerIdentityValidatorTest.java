package com.journeygo.modules.booking.support;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PassengerIdentityValidatorTest {

    @Test
    @DisplayName("CCCD 12 chữ số hợp lệ — chuẩn hóa xóa khoảng trắng")
    void acceptsValid12DigitCccd() {
        assertEquals("001200012345",
                PassengerIdentityValidator.normalizeAndValidate(" 0012 0001 2345 ", 25, "Nguyễn Văn B"));
    }

    @Test
    @DisplayName("Hộ chiếu 6-20 ký tự chữ & số hợp lệ — tự động in hoa")
    void acceptsValidPassportAndUppercases() {
        assertEquals("B12345678",
                PassengerIdentityValidator.normalizeAndValidate("b1234 5678", 30, "John Doe"));
    }

    @Test
    @DisplayName("Hành khách >= 14 tuổi bắt buộc nhập CCCD hoặc Hộ chiếu")
    void rejectsBlankForAge14AndAbove() {
        AppException ex14 = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate("   ", 14, "Học sinh 14 tuổi"));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex14.getErrorCode());

        AppException exAdult = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate(null, 26, "Nguyễn Văn B"));
        assertEquals(ErrorCode.VALIDATION_ERROR, exAdult.getErrorCode());
    }

    @Test
    @DisplayName("Hành khách < 14 tuổi được phép để trống CCCD/Hộ chiếu")
    void allowsBlankForUnder14() {
        assertNull(PassengerIdentityValidator.normalizeAndValidate(null, 13, "Bé 13 tuổi"));
        assertNull(PassengerIdentityValidator.normalizeAndValidate("   ", 5, "Trẻ em"));
        assertNull(PassengerIdentityValidator.normalizeAndValidate("", 0, "Em bé"));
    }

    @Test
    @DisplayName("Trẻ < 14 tuổi nếu vẫn nhập giấy tờ thì phải đúng định dạng")
    void validatesFormatEvenWhenUnder14() {
        assertEquals("C987654",
                PassengerIdentityValidator.normalizeAndValidate("c987654", 8, "Trẻ em có hộ chiếu"));

        AppException ex = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate("12345", 8, "Trẻ em"));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.getErrorCode());
    }

    @Test
    @DisplayName("Từ chối số toàn chữ số khác 12 ký tự (9 số, 11 số, 13 số) hoặc ký tự đặc biệt")
    void rejectsInvalidFormats() {
        for (String bad : new String[]{"123456789", "00120001234", "0012000123456", "AB-12345", "A1234"}) {
            AppException ex = assertThrows(AppException.class,
                    () -> PassengerIdentityValidator.normalizeAndValidate(bad, 20, "Test"),
                    "Kỳ vọng từ chối: " + bad);
            assertEquals(ErrorCode.VALIDATION_ERROR, ex.getErrorCode());
        }
    }
}
