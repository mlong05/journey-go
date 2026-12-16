package com.journeygo.modules.booking.support;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PassengerIdentityValidatorTest {

    @Test
    @DisplayName("Người lớn >= 14 tuổi — CCCD 12 chữ số hợp lệ, tự động chuẩn hóa xóa khoảng trắng")
    void acceptsValid12DigitCccdForAdult() {
        assertEquals("001200012345",
                PassengerIdentityValidator.normalizeAndValidate(" 0012 0001 2345 ", true, 25, "Nguyễn Văn B"));
    }

    @Test
    @DisplayName("Người lớn >= 14 tuổi — Hộ chiếu 6-20 ký tự chữ & số hợp lệ, tự động in hoa")
    void acceptsValidPassportAndUppercasesForAdult() {
        assertEquals("B12345678",
                PassengerIdentityValidator.normalizeAndValidate("b1234 5678", true, 30, "John Doe"));
    }

    @Test
    @DisplayName("Người lớn từ đủ 14 tuổi trở lên bắt buộc nhập CCCD hoặc Hộ chiếu")
    void rejectsBlankForAdultAge14AndAbove() {
        AppException ex14 = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate("   ", true, 14, "Học sinh 14 tuổi"));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex14.getErrorCode());

        AppException exAdult = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate(null, true, 26, "Nguyễn Văn B"));
        assertEquals(ErrorCode.VALIDATION_ERROR, exAdult.getErrorCode());
    }

    @Test
    @DisplayName("Người lớn 12–13 tuổi (trước 14 tuổi) được phép để trống CCCD/Hộ chiếu, nhưng nếu nhập thì phải đúng định dạng")
    void allowsBlankForAdultAge12To13ButValidatesIfProvided() {
        assertNull(PassengerIdentityValidator.normalizeAndValidate(null, true, 12, "Bé 12 tuổi"));
        assertNull(PassengerIdentityValidator.normalizeAndValidate("   ", true, 13, "Bé 13 tuổi"));

        assertEquals("C987654",
                PassengerIdentityValidator.normalizeAndValidate("c987654", true, 13, "Bé 13 tuổi có hộ chiếu"));

        AppException ex = assertThrows(AppException.class,
                () -> PassengerIdentityValidator.normalizeAndValidate("12345", true, 12, "Bé 12 tuổi"));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.getErrorCode());
    }

    @Test
    @DisplayName("Không phải Người lớn (Trẻ em / Trẻ nhỏ / Em bé) không cần CCCD và luôn trả về null")
    void returnsNullForNonAdult() {
        assertNull(PassengerIdentityValidator.normalizeAndValidate(null, false, 8, "Trẻ em"));
        assertNull(PassengerIdentityValidator.normalizeAndValidate("   ", false, 3, "Trẻ nhỏ"));
        assertNull(PassengerIdentityValidator.normalizeAndValidate("001200012345", false, 1, "Em bé"));
    }

    @Test
    @DisplayName("Người lớn — từ chối số toàn chữ số khác 12 ký tự (9, 11, 13 số) hoặc ký tự đặc biệt")
    void rejectsInvalidFormatsForAdult() {
        for (String bad : new String[]{"123456789", "00120001234", "0012000123456", "AB-12345", "A1234"}) {
            AppException ex = assertThrows(AppException.class,
                    () -> PassengerIdentityValidator.normalizeAndValidate(bad, true, 20, "Test"),
                    "Kỳ vọng từ chối: " + bad);
            assertEquals(ErrorCode.VALIDATION_ERROR, ex.getErrorCode());
        }
    }
}
