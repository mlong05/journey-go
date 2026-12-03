package com.journeygo.modules.tour.service;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Chấm câu trả lời nhập chữ của khách so với "đáp án đúng" của đối tác (hỗ trợ đa ngôn ngữ VI / EN / JA).
 * <ul>
 *   <li>Không phân biệt hoa thường, dấu tiếng Việt (kể cả đ/Đ), ký tự full-width (bàn phím Nhật) và khoảng trắng thừa.</li>
 *   <li>Giữ nguyên dấu dakuten / handakuten của tiếng Nhật (tránh làm sai nghĩa giữa ば và は).</li>
 *   <li>Đáp án đúng có thể gồm nhiều đáp án chấp nhận, cách nhau bằng dấu {@code ;} hoặc {@code ；}
 *       (vd. "Lý Thái Tổ; Lý Công Uẩn").</li>
 * </ul>
 */
public final class TextAnswerMatcher {

    public static final String SEPARATOR = ";";
    private static final Pattern SEPARATOR_PATTERN = Pattern.compile("[;；]");

    private TextAnswerMatcher() {}

    public static boolean matches(String answer, String expected) {
        String given = normalize(answer);
        if (given.isEmpty()) return false;
        return acceptedAnswers(expected).stream().anyMatch(given::equals);
    }

    /**
     * Khớp nếu câu trả lời của du khách trùng với BẤT KỲ đáp án nào trong các bộ ngôn ngữ (VI / EN / JA).
     */
    public static boolean matchesAny(String answer, String... expectedSets) {
        String given = normalize(answer);
        if (given.isEmpty() || expectedSets == null) return false;
        for (String expected : expectedSets) {
            if (expected == null || expected.isBlank()) continue;
            if (acceptedAnswers(expected).stream().anyMatch(given::equals)) {
                return true;
            }
        }
        return false;
    }

    /** Trả về true nếu có ít nhất một đáp án hợp lệ trong các bộ ngôn ngữ. */
    public static boolean hasAnyExpected(String... expectedSets) {
        if (expectedSets == null) return false;
        for (String expected : expectedSets) {
            if (!acceptedAnswers(expected).isEmpty()) return true;
        }
        return false;
    }

    /** Các đáp án chấp nhận (đã chuẩn hóa, bỏ mục rỗng). */
    public static List<String> acceptedAnswers(String expected) {
        if (expected == null) return List.of();
        return Arrays.stream(SEPARATOR_PATTERN.split(expected))
                .map(TextAnswerMatcher::normalize)
                .filter(s -> !s.isEmpty())
                .toList();
    }

    static String normalize(String value) {
        if (value == null) return "";
        // NFKC: quy chuẩn khoảng trắng / chữ / số full-width (như bàn phím Nhật) mà vẫn giữ nguyên kana + dakuten (ば, ぱ).
        String nfkc = Normalizer.normalize(value, Normalizer.Form.NFKC);
        StringBuilder sb = new StringBuilder(nfkc.length());
        for (int i = 0; i < nfkc.length(); i++) {
            char ch = nfkc.charAt(i);
            if (ch == 'đ' || ch == 'Đ') {
                sb.append('d');
            } else if (isLatinLetter(ch)) {
                // Chỉ bỏ dấu cho ký tự Latin (tiếng Việt / châu Âu), không đụng tới Hiragana/Katakana/Kanji.
                String decomposed = Normalizer.normalize(String.valueOf(ch), Normalizer.Form.NFD);
                for (int j = 0; j < decomposed.length(); j++) {
                    char dc = decomposed.charAt(j);
                    if (Character.getType(dc) != Character.NON_SPACING_MARK) {
                        sb.append(dc);
                    }
                }
            } else {
                sb.append(ch);
            }
        }
        return sb.toString().toLowerCase(Locale.ROOT).trim().replaceAll("\\s+", " ");
    }

    private static boolean isLatinLetter(char ch) {
        Character.UnicodeBlock block = Character.UnicodeBlock.of(ch);
        return block == Character.UnicodeBlock.BASIC_LATIN
                || block == Character.UnicodeBlock.LATIN_1_SUPPLEMENT
                || block == Character.UnicodeBlock.LATIN_EXTENDED_A
                || block == Character.UnicodeBlock.LATIN_EXTENDED_B
                || block == Character.UnicodeBlock.LATIN_EXTENDED_ADDITIONAL;
    }
}
