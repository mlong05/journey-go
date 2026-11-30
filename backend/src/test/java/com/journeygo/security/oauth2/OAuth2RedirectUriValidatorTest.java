package com.journeygo.security.oauth2;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OAuth2RedirectUriValidatorTest {

    private OAuth2RedirectUriValidator validator;

    @BeforeEach
    void setUp() {
        validator = new OAuth2RedirectUriValidator();
        ReflectionTestUtils.setField(validator, "authorizedRedirectUris", new String[]{
                "http://localhost:3000/oauth2/redirect",
                "http://127.0.0.1:3000/oauth2/redirect",
                "journeygo://oauth2/redirect",
                "journeygo://auth/callback"
        });
    }

    @Test
    @DisplayName("Web URI hop le duoc phep")
    void testWebUrisAllowed() {
        assertTrue(validator.isAuthorized("http://localhost:3000/oauth2/redirect"));
        assertTrue(validator.isAuthorized("http://127.0.0.1:3000/oauth2/redirect"));
    }

    @Test
    @DisplayName("Mobile deep link hop le duoc phep")
    void testMobileDeepLinksAllowed() {
        assertTrue(validator.isAuthorized("journeygo://oauth2/redirect"));
        assertTrue(validator.isAuthorized("journeygo://auth/callback"));
    }

    @Test
    @DisplayName("Open redirect bi tu choi")
    void testUnauthorizedRejected() {
        assertFalse(validator.isAuthorized("https://evil.com/phishing"));
        assertFalse(validator.isAuthorized("http://localhost:3000/other/path"));
        assertFalse(validator.isAuthorized("http://localhost:3001/oauth2/redirect"));
        assertFalse(validator.isAuthorized("journeygo://malicious/path"));
        assertFalse(validator.isAuthorized(""));
        assertFalse(validator.isAuthorized(null));
    }

    @Test
    @DisplayName("HTTPS khong bi ha xuong HTTP")
    void testHttpsNotDowngradedToHttp() {
        // Danh sach chi config "http://..." => "https://..." phai bi tu choi
        // (che doi duong dan https -> http cung bi chan).
        assertFalse(validator.isAuthorized("https://localhost:3000/oauth2/redirect"));
    }

    @Test
    @DisplayName("Protocol-relative URI bi tu choi")
    void testProtocolRelativeRejected() {
        assertFalse(validator.isAuthorized("//evil.com/oauth2/redirect"));
        assertFalse(validator.isAuthorized("/oauth2/redirect"));
    }

    @Test
    @DisplayName("Path con cua path duoc config duoc phep, path khac bi tu choi")
    void testPathPrefixRule() {
        assertTrue(validator.isAuthorized("http://localhost:3000/oauth2/redirect/sub"));
        assertFalse(validator.isAuthorized("http://localhost:3000/oauth2/redirectX"));
        assertFalse(validator.isAuthorized("http://localhost:3000/admin/dashboard"));
    }
}
