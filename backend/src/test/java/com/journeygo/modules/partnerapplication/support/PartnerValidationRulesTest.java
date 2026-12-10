package com.journeygo.modules.partnerapplication.support;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PartnerValidationRulesTest {

    @Test
    @DisplayName("Chuẩn hóa khoảng trắng đầu/cuối và nhiều khoảng trắng liên tiếp")
    void normalizesWhitespace() {
        assertNull(PartnerValidationRules.normalizeRepresentativeName(null));
        assertNull(PartnerValidationRules.normalizeRepresentativeName("   \t\n  "));
        assertEquals(
                "Nguyễn Văn A",
                PartnerValidationRules.normalizeRepresentativeName("  Nguyễn   Văn   A  ")
        );
    }

    @Test
    @DisplayName("Chấp nhận tên tiếng Việt, tiếng Anh, tiếng Nhật và dấu hợp lệ (-, ', .)")
    void acceptsValidNames() {
        assertTrue(PartnerValidationRules.isValidRepresentativeName("Nguyễn Thị Minh Hằng"));
        assertTrue(PartnerValidationRules.isValidRepresentativeName("Jean-Luc O'Connor"));
        assertTrue(PartnerValidationRules.isValidRepresentativeName("Mr. Smith"));
        assertTrue(PartnerValidationRules.isValidRepresentativeName("山田 太郎"));
    }

    @Test
    @DisplayName("Từ chối tên chứa chữ số hoặc ký tự đặc biệt")
    void rejectsDigitsAndSpecialChars() {
        assertFalse(PartnerValidationRules.isValidRepresentativeName("Nguyễn Văn A1"));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("123456"));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("Nguyễn @ Văn"));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("Nguyen_Van_A"));
    }

    @Test
    @DisplayName("Từ chối chuỗi trống, quá ít chữ cái hoặc vượt quá 150 ký tự")
    void rejectsTooFewLettersOrTooLong() {
        assertFalse(PartnerValidationRules.isValidRepresentativeName(""));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("   "));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("A"));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("..."));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("- ' ."));
        assertFalse(PartnerValidationRules.isValidRepresentativeName("A".repeat(151)));
    }

    @Test
    @DisplayName("Chức vụ tùy chỉnh: chấp nhận chữ cái và dấu hợp lệ, chuẩn hóa khoảng trắng")
    void validatesCustomPositionTitles() {
        assertEquals("Phó Tổng Giám Đốc",
                PartnerValidationRules.normalizePositionOther("  Phó   Tổng   Giám Đốc "));
        assertTrue(PartnerValidationRules.isValidPositionOther("Phó Tổng Giám Đốc"));
        assertTrue(PartnerValidationRules.isValidPositionOther("Trưởng phòng Kinh doanh / Đối ngoại"));
        assertTrue(PartnerValidationRules.isValidPositionOther("Co-Founder (CEO)"));
        assertTrue(PartnerValidationRules.isValidPositionOther("マーケティング部長"));

        assertFalse(PartnerValidationRules.isValidPositionOther("Quản lý 123"));
        assertFalse(PartnerValidationRules.isValidPositionOther("Giám đốc @@@"));
        assertFalse(PartnerValidationRules.isValidPositionOther("A"));
        assertFalse(PartnerValidationRules.isValidPositionOther("A".repeat(101)));
    }
}
