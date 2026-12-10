package com.journeygo.modules.partnerapplication.support;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Quy tắc chuẩn hóa và kiểm tra hợp lệ các trường thông tin đối tác dùng chung
 * giữa luồng đăng ký mới ({@code PartnerApplicationService}) và cập nhật hồ sơ
 * ({@code PartnerProfileUpdateService}).
 */
public final class PartnerValidationRules {

    public static final int REPRESENTATIVE_NAME_MAX_LENGTH = 150;
    public static final int REPRESENTATIVE_NAME_MIN_LETTERS = 2;
    public static final int POSITION_OTHER_MAX_LENGTH = 100;

    public static final String REPRESENTATIVE_NAME_INVALID_MESSAGE =
            "Họ tên người đại diện không hợp lệ (không chứa số hoặc ký tự đặc biệt, tối thiểu 2 chữ cái)";
    public static final String POSITION_OTHER_INVALID_MESSAGE =
            "Tên chức vụ không hợp lệ (tối thiểu 2 chữ cái, không chứa số hoặc ký tự đặc biệt, tối đa 100 ký tự)";

    private static final Pattern REPRESENTATIVE_NAME_PATTERN =
            Pattern.compile("^[\\p{L}\\s'.-]+$");
    private static final Pattern POSITION_OTHER_PATTERN =
            Pattern.compile("^[\\p{L}\\s'.,/()-]+$");
    private static final Pattern UNICODE_LETTER_PATTERN = Pattern.compile("\\p{L}");

    private PartnerValidationRules() {
    }

    /**
     * Cắt khoảng trắng đầu/cuối và gom nhiều khoảng trắng liên tiếp thành một dấu cách.
     */
    public static String normalizeRepresentativeName(String raw) {
        if (raw == null) {
            return null;
        }
        String normalized = raw.trim().replaceAll("\\s+", " ");
        return normalized.isEmpty() ? null : normalized;
    }

    /**
     * Kiểm tra họ tên người đại diện: chỉ chứa chữ cái Unicode, khoảng trắng và dấu
     * {@code ' . -}; không chứa chữ số hay ký tự đặc biệt; có tối thiểu 2 chữ cái
     * và tối đa 150 ký tự sau chuẩn hóa.
     */
    public static boolean isValidRepresentativeName(String raw) {
        String normalized = normalizeRepresentativeName(raw);
        if (normalized == null || normalized.length() > REPRESENTATIVE_NAME_MAX_LENGTH) {
            return false;
        }
        if (!REPRESENTATIVE_NAME_PATTERN.matcher(normalized).matches()) {
            return false;
        }
        return hasAtLeastLetters(normalized, REPRESENTATIVE_NAME_MIN_LETTERS);
    }

    /**
     * Chuẩn hóa tên chức vụ cụ thể (khi chọn "Khác").
     */
    public static String normalizePositionOther(String raw) {
        return normalizeRepresentativeName(raw);
    }

    /**
     * Kiểm tra tên chức vụ cụ thể: tối đa 100 ký tự, không chứa số hay ký tự đặc biệt,
     * cho phép chữ cái Unicode, khoảng trắng và các dấu {@code ' . , / ( ) -}, tối thiểu 2 chữ cái.
     */
    public static boolean isValidPositionOther(String raw) {
        String normalized = normalizePositionOther(raw);
        if (normalized == null || normalized.length() > POSITION_OTHER_MAX_LENGTH) {
            return false;
        }
        if (!POSITION_OTHER_PATTERN.matcher(normalized).matches()) {
            return false;
        }
        return hasAtLeastLetters(normalized, REPRESENTATIVE_NAME_MIN_LETTERS);
    }

    private static boolean hasAtLeastLetters(String text, int minLetters) {
        Matcher letterMatcher = UNICODE_LETTER_PATTERN.matcher(text);
        int letterCount = 0;
        while (letterMatcher.find()) {
            letterCount++;
            if (letterCount >= minLetters) {
                return true;
            }
        }
        return false;
    }
}
