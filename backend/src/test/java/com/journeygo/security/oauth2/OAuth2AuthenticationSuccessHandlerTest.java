package com.journeygo.security.oauth2;

import com.journeygo.modules.user.entity.AuthProvider;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OAuth2AuthenticationSuccessHandlerTest {

    private static final String TEST_SECRET =
            "404E635266556A586E3272357538782F413F4428472B4B6250645367566B5970";

    @Mock
    private UserRepository userRepository;

    @Mock
    private RoleRepository roleRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private HttpCookieOAuth2AuthorizationRequestRepository httpCookieOAuth2AuthorizationRequestRepository;

    @Mock
    private OAuth2AuthorizationCodeService authorizationCodeService;

    @Mock
    private OAuth2RedirectUriValidator redirectUriValidator;

    @Mock
    private HttpServletRequest request;

    @Mock
    private HttpServletResponse response;

    @Mock
    private Authentication authentication;

    @Mock
    private OAuth2User oAuth2User;

    @InjectMocks
    private OAuth2AuthenticationSuccessHandler successHandler;

    @BeforeEach
    void setUp() {
        CookieUtils.configureSigningKey(TEST_SECRET);
        ReflectionTestUtils.setField(successHandler, "defaultRedirectUri", "http://localhost:3000/oauth2/redirect");
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    private Cookie signedRedirectCookie(String redirectUri) {
        return new Cookie(
                HttpCookieOAuth2AuthorizationRequestRepository.REDIRECT_URI_PARAM_COOKIE_NAME,
                CookieUtils.serialize(redirectUri));
    }

    private void mockOAuth2User(String email, String name, String sub) {
        when(authentication.getPrincipal()).thenReturn(oAuth2User);
        Map<String, Object> attributes = new java.util.HashMap<>();
        attributes.put("email", email);
        attributes.put("name", name);
        attributes.put("sub", sub);
        attributes.put("email_verified", true);
        when(oAuth2User.getAttributes()).thenReturn(attributes);
    }

    // ---------------------------------------------------------------------
    // SEC-02: Email verified
    // ---------------------------------------------------------------------

    @Test
    @DisplayName("SEC-02: Tu choi dang nhap khi email Google chua xac minh")
    void testUnverifiedEmailRejected() {
        when(request.getCookies()).thenReturn(new Cookie[]{signedRedirectCookie("http://localhost:3000/oauth2/redirect")});
        when(redirectUriValidator.isAuthorized(anyString())).thenReturn(true);

        when(authentication.getPrincipal()).thenReturn(oAuth2User);
        when(oAuth2User.getAttributes()).thenReturn(Map.of(
                "email", "unverified@gmail.com",
                "name", "Unverified User",
                "sub", "sub-unverified"
        ));

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);

        assertNotNull(targetUrl);
        assertTrue(targetUrl.contains("error="));
        assertTrue(targetUrl.contains("ch"));
        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
    }

    @Test
    @DisplayName("SEC-02: Tu choi dang nhap khi provider khong cung cap email_verified")
    void testMissingEmailVerifiedRejected() {
        when(request.getCookies()).thenReturn(new Cookie[]{signedRedirectCookie("http://localhost:3000/oauth2/redirect")});
        when(redirectUriValidator.isAuthorized(anyString())).thenReturn(true);

        when(authentication.getPrincipal()).thenReturn(oAuth2User);
        when(oAuth2User.getAttributes()).thenReturn(Map.of(
                "email", "noverify@gmail.com",
                "name", "No Verify",
                "sub", "sub-noverify"
        ));

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);
        assertNotNull(targetUrl);
        assertTrue(targetUrl.contains("error="));
    }

    // ---------------------------------------------------------------------
    // SEC-02: Role escalation
    // ---------------------------------------------------------------------

    @Test
    @DisplayName("SEC-02: Tai khoan moi qua OAuth2 LUON la TOURIST, khong doc role tu cookie")
    void testNewUserAlwaysTourist() {
        when(request.getCookies()).thenReturn(new Cookie[]{
                signedRedirectCookie("http://localhost:3000/oauth2/redirect"),
                // Client cố gắng leo thang quyen qua cookie "role".
                new Cookie(HttpCookieOAuth2AuthorizationRequestRepository.ROLE_PARAM_COOKIE_NAME, "CONTENT_PROVIDER")
        });
        when(redirectUriValidator.isAuthorized(anyString())).thenReturn(true);
        mockOAuth2User("new.tourist@gmail.com", "New Tourist", "google-new-999");

        when(userRepository.findByEmail("new.tourist@gmail.com")).thenReturn(Optional.empty());
        Role touristRole = new Role(Role.TOURIST, "Khách du lịch");
        when(roleRepository.findByName(Role.TOURIST)).thenReturn(Optional.of(touristRole));
        when(passwordEncoder.encode(anyString())).thenReturn("hashed-pass");
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> {
            User u = invocation.getArgument(0);
            u.setId(101L);
            return u;
        });
        when(authorizationCodeService.issueCode(101L)).thenReturn("one-time-code-abc");

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);

        assertNotNull(targetUrl);
        assertTrue(targetUrl.startsWith("http://localhost:3000/oauth2/redirect"));
        // Chỉ có mã một lần, KHÔNG có JWT trên URL.
        assertTrue(targetUrl.contains("code=one-time-code-abc"));
        assertFalse(targetUrl.contains("token="));
        assertFalse(targetUrl.contains("refreshToken="));

        // Role phải là TOURIST, không phải CONTENT_PROVIDER.
        verify(userRepository).save(org.mockito.Mockito.argThat(u ->
                "new.tourist@gmail.com".equals(u.getEmail())
                        && u.getRole() != null
                        && Role.TOURIST.equals(u.getRole().getName())
                        && u.getAuthProvider() == AuthProvider.GOOGLE));
        // Không được tìm role CONTENT_PROVIDER trong DB (tránh cấp quyền vô tình).
        verify(roleRepository, org.mockito.Mockito.never()).findByName(Role.CONTENT_PROVIDER);
    }

    // ---------------------------------------------------------------------
    // SEC-02: Token leak qua URL
    // ---------------------------------------------------------------------

    @Test
    @DisplayName("SEC-02: Redirect chi kem ma mot lan, khong kem JWT")
    void testRedirectContainsOnlyOneTimeCode() {
        when(request.getCookies()).thenReturn(new Cookie[]{signedRedirectCookie("journeygo://oauth2/redirect")});
        when(redirectUriValidator.isAuthorized(anyString())).thenReturn(true);
        mockOAuth2User("tourist.mobile@gmail.com", "Mobile Tourist", "google-sub-12345");

        User existingUser = User.builder()
                .id(99L)
                .email("tourist.mobile@gmail.com")
                .fullName("Mobile Tourist")
                .role(new Role(Role.TOURIST, "Khách du lịch"))
                .providerId("google-sub-12345")
                .avatarUrl("https://avatar.google.com/pic.jpg")
                .active(true)
                .build();
        when(userRepository.findByEmail("tourist.mobile@gmail.com")).thenReturn(Optional.of(existingUser));
        when(authorizationCodeService.issueCode(99L)).thenReturn("one-time-code-xyz");

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);

        assertNotNull(targetUrl);
        assertTrue(targetUrl.startsWith("journeygo://oauth2/redirect"));
        assertTrue(targetUrl.contains("code=one-time-code-xyz"));
        assertFalse(targetUrl.contains("token="));
    }

    // ---------------------------------------------------------------------
    // SEC-02: Redirect URI tam truc
    // ---------------------------------------------------------------------

    @Test
    @DisplayName("SEC-02: Redirect URI khong hop le (open redirect) bi bo qua, dung mac dinh")
    void testUnauthorizedRedirectUriFallsBackToDefault() {
        // Cookie redirect_uri chi co gia tri khi duoc ky dung => nhung o day client sua tay
        // (gia mao) => khong xac thuc duoc => dung URI mac dinh.
        Cookie forged = new Cookie(
                HttpCookieOAuth2AuthorizationRequestRepository.REDIRECT_URI_PARAM_COOKIE_NAME,
                "http://evil.com/steal");
        when(request.getCookies()).thenReturn(new Cookie[]{forged});

        mockOAuth2User("tourist@gmail.com", "Tourist", "sub-1");

        User existingUser = User.builder()
                .id(5L)
                .email("tourist@gmail.com")
                .fullName("Tourist")
                .role(new Role(Role.TOURIST, "Khách du lịch"))
                .active(true)
                .build();
        when(userRepository.findByEmail("tourist@gmail.com")).thenReturn(Optional.of(existingUser));
        when(authorizationCodeService.issueCode(5L)).thenReturn("code-default");

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);

        assertNotNull(targetUrl);
        assertTrue(targetUrl.startsWith("http://localhost:3000/oauth2/redirect"));
        assertFalse(targetUrl.contains("evil.com"));
    }

    @Test
    @DisplayName("SEC-02: Tai khoan bi vo hieu hoa bi tu choi")
    void testInactiveUserRejected() {
        when(request.getCookies()).thenReturn(new Cookie[]{signedRedirectCookie("http://localhost:3000/oauth2/redirect")});
        when(redirectUriValidator.isAuthorized(anyString())).thenReturn(true);
        mockOAuth2User("blocked@gmail.com", "Blocked", "sub-blocked");

        User blocked = User.builder()
                .id(7L)
                .email("blocked@gmail.com")
                .fullName("Blocked")
                .role(new Role(Role.TOURIST, "Khách du lịch"))
                .active(false)
                .build();
        when(userRepository.findByEmail("blocked@gmail.com")).thenReturn(Optional.of(blocked));

        String targetUrl = successHandler.determineTargetUrl(request, response, authentication);

        assertNotNull(targetUrl);
        assertTrue(targetUrl.contains("error="));
        verify(authorizationCodeService, org.mockito.Mockito.never()).issueCode(org.mockito.ArgumentMatchers.anyLong());
    }
}
