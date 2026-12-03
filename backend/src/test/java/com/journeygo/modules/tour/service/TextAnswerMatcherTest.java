package com.journeygo.modules.tour.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class TextAnswerMatcherTest {

    @Test
    void matchesVietnameseIgnoringCaseAccentsAndExtraSpaces() {
        assertTrue(TextAnswerMatcher.matches("ly thai to", "Lý Thái Tổ; Lý Công Uẩn"));
        assertTrue(TextAnswerMatcher.matches("  LÝ   CÔNG  UẨN ", "Lý Thái Tổ; Lý Công Uẩn"));
        assertTrue(TextAnswerMatcher.matches("dinh doc lap", "Đinh Độc Lập"));
        assertFalse(TextAnswerMatcher.matches("Lê Lợi", "Lý Thái Tổ; Lý Công Uẩn"));
    }

    @Test
    void matchesAnyAcrossVietnameseEnglishAndJapanese() {
        String vi = "Lễ hội công nghệ; Cuộc thi lập trình";
        String en = "Hackathon; Coding competition";
        String ja = "ハッカソン；プログラミング大会";

        assertTrue(TextAnswerMatcher.matchesAny("le hoi cong nghe", vi, en, ja));
        assertTrue(TextAnswerMatcher.matchesAny("  HACKATHON ", vi, en, ja));
        assertTrue(TextAnswerMatcher.matchesAny("Coding competition", vi, en, ja));
        assertTrue(TextAnswerMatcher.matchesAny("ハッカソン", vi, en, ja));
        assertTrue(TextAnswerMatcher.matchesAny("プログラミング大会", vi, en, ja));
        // Full-width ASCII and spaces from Japanese keyboard
        assertTrue(TextAnswerMatcher.matchesAny("　Ｈａｃｋａｔｈｏｎ　", vi, en, ja));
        assertFalse(TextAnswerMatcher.matchesAny("Workshop", vi, en, ja));
    }

    @Test
    void preservesJapaneseDakutenDistinction() {
        assertTrue(TextAnswerMatcher.matchesAny("ばなな", null, null, "ばなな"));
        assertFalse(TextAnswerMatcher.matchesAny("はなな", null, null, "ばなな"));
    }
}
