package com.journeygo.modules.auth.service;

import com.journeygo.modules.auth.entity.enums.ClientType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * ⚠️ SECURITY (SESSION-01): phân tích {@code clientType} từ client.
 */
class ClientTypeTest {

    @Test
    @DisplayName("clientType hop le => dung enum")
    void fromValidValues() {
        assertEquals(ClientType.WEB, ClientType.from("WEB"));
        assertEquals(ClientType.MOBILE, ClientType.from("MOBILE"));
        assertEquals(ClientType.WEB, ClientType.from("web"));
        assertEquals(ClientType.MOBILE, ClientType.from(" mobile "));
    }

    @Test
    @DisplayName("clientType thieu / sai => UNKNOWN (fail-safe: KHONG thu hoi phien)")
    void fromInvalidValues() {
        assertEquals(ClientType.UNKNOWN, ClientType.from(null));
        assertEquals(ClientType.UNKNOWN, ClientType.from(""));
        assertEquals(ClientType.UNKNOWN, ClientType.from("   "));
        assertEquals(ClientType.UNKNOWN, ClientType.from("desktop"));
        assertEquals(ClientType.UNKNOWN, ClientType.from("TABLET"));
    }

    @Test
    @DisplayName("WEB va MOBILE la hai loai rieng biet")
    void webDiffersFromMobile() {
        assertNotEquals(ClientType.WEB, ClientType.MOBILE);
        assertNotEquals(ClientType.WEB, ClientType.UNKNOWN);
    }
}
