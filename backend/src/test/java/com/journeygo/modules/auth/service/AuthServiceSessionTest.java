package com.journeygo.modules.auth.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.auth.dto.AuthResponse;
import com.journeygo.modules.auth.dto.GoogleAuthRequest;
import com.journeygo.modules.auth.dto.LoginRequest;
import com.journeygo.modules.auth.dto.OAuth2CodeExchangeRequest;
import com.journeygo.modules.auth.dto.RegisterRequest;
import com.journeygo.modules.auth.entity.RefreshToken;
import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.auth.repository.RefreshTokenRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.JwtTokenProvider;
import com.journeygo.security.oauth2.GoogleTokenVerifierService;
import com.journeygo.security.oauth2.GoogleUserInfo;
import com.journeygo.security.oauth2.OAuth2AuthorizationCodeService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (SESSION-01) — Chính sách "1 tài khoản chỉ 1 phiên Web".
 *
 * <p>Trước đây hệ thống KHÔNG có quản lý phiên ⇒ cùng một tài khoản đăng nhập được
 * đồng thời ở nhiều nơi (nhiều tab / nhiều profile trình duyệt) mà phiên cũ vẫn dùng được.
 */
@ExtendWith(MockitoExtension.class)
class AuthServiceSessionTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RoleRepository roleRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private AuthenticationManager authenticationManager;

    @Mock
    private JwtTokenProvider tokenProvider;

    @Mock
    private RefreshTokenService refreshTokenService;

    @Mock
    private TokenBlacklistService tokenBlacklistService;

    @Mock
    private GoogleTokenVerifierService googleTokenVerifierService;

    @Mock
    private LoginRateLimiterService loginRateLimiterService;

    @Mock
    private SessionService sessionService;

    @Mock
    private OAuth2AuthorizationCodeService oauth2AuthorizationCodeService;

    @Mock
    private com.journeygo.modules.auth.repository.PasswordResetOtpRepository passwordResetOtpRepository;

    @Mock
    private EmailService emailService;

    @Mock
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private AuthService authService;

    private User adminUser;

    @BeforeEach
    void setUp() {
        adminUser = User.builder()
                .id(1L)
                .email("admin@journeygo.com")
                .fullName("Admin")
                .role(new Role(1L, Role.ADMIN))
                .active(true)
                .createdAt(Instant.now())
                .build();
    }

    private void mockSuccessfulAuth() {
        Authentication auth = new UsernamePasswordAuthenticationToken(
                adminUser.getEmail(), null, java.util.List.of());
        when(authenticationManager.authenticate(any(UsernamePasswordAuthenticationToken.class)))
                .thenReturn(auth);
        when(userRepository.findByEmail("admin@journeygo.com")).thenReturn(Optional.of(adminUser));
    }

    // ── Login (email / mật khẩu) ───────────────────────────────────────────────

    @Test
    @DisplayName("SESSION-01: Login WEB moi phien => thu hoi cac phien WEB cu")
    void loginWeb_StartsNewSessionAndRevokesPrevious() {
        mockSuccessfulAuth();
        when(sessionService.startSession(eq(adminUser), eq(ClientType.WEB))).thenReturn("session-new");
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, "session-new", ClientType.WEB))
                .thenReturn("access-new");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(adminUser), eq(ClientType.WEB)))
                .thenReturn(RefreshToken.builder().token("refresh-new").user(adminUser).build());

        AuthResponse response = authService.login(
                new LoginRequest("admin@journeygo.com", "Password@123", "WEB"));

        assertNotNull(response);
        assertEquals("access-new", response.accessToken());
        assertEquals("refresh-new", response.refreshToken());
        // Phải mở phiên mới (⇒ thu hồi phiên cũ) và gắn sessionId vào access token.
        verify(sessionService).startSession(adminUser, ClientType.WEB);
        verify(tokenProvider).generateAccessToken("admin@journeygo.com", 1L, "session-new", ClientType.WEB);
        // Lưu user để persist web_session_id mới.
        verify(userRepository).save(adminUser);
    }

    @Test
    @DisplayName("SESSION-01: Login MOBILE => KHONG thu hoi phien Web (dung nhieu thiet bi)")
    void loginMobile_DoesNotRevokeWebSessions() {
        mockSuccessfulAuth();
        // Mobile ⇒ startSession trả null (không áp dụng chính sách phiên).
        when(sessionService.startSession(eq(adminUser), eq(ClientType.MOBILE))).thenReturn(null);
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, null, ClientType.MOBILE))
                .thenReturn("access-mobile");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(adminUser), eq(ClientType.MOBILE)))
                .thenReturn(RefreshToken.builder().token("refresh-mobile").user(adminUser).build());

        AuthResponse response = authService.login(
                new LoginRequest("admin@journeygo.com", "Password@123", "MOBILE"));

        assertNotNull(response);
        assertEquals("access-mobile", response.accessToken());
        verify(sessionService).startSession(adminUser, ClientType.MOBILE);
        // KHÔNG persist user (không có sessionId mới) ⇒ phiên Web cũ giữ nguyên.
        verify(userRepository, never()).save(any(User.class));
    }

    @Test
    @DisplayName("BUG-SES-02: clientType thiếu / sai => TU CHOI (không thể lách chính sách phiên)")
    void loginWithoutClientType_IsRejected() {
        mockSuccessfulAuth();

        AppException ex = assertThrows(AppException.class,
                () -> authService.login(
                        new LoginRequest("admin@journeygo.com", "Password@123", null)));

        assertEquals(ErrorCode.INVALID_CLIENT_TYPE, ex.getErrorCode());
        // KHÔNG được mở phiên / cấp token.
        verify(sessionService, never()).startSession(any(User.class), any(ClientType.class));
        verify(userRepository, never()).save(any(User.class));
    }

    @Test
    @DisplayName("BUG-SES-02: clientType=UNKNOWN (cố tình lách) => TU CHOI")
    void loginWithUnknownClientType_IsRejected() {
        mockSuccessfulAuth();

        AppException ex = assertThrows(AppException.class,
                () -> authService.login(
                        new LoginRequest("admin@journeygo.com", "Password@123", "UNKNOWN")));

        assertEquals(ErrorCode.INVALID_CLIENT_TYPE, ex.getErrorCode());
        verify(sessionService, never()).startSession(any(User.class), any(ClientType.class));
    }

    // ── Google OAuth ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("SESSION-01: Dang nhap Google WEB o profile Chrome thu 2 => thu hoi phien WEB cu")
    void googleWeb_StartsNewSessionAndRevokesPrevious() {
        GoogleUserInfo googleUser = GoogleUserInfo.builder()
                .sub("google-sub-1")
                .email("admin@journeygo.com")
                .emailVerified(true)
                .name("Admin")
                .build();
        when(googleTokenVerifierService.verify("id-token")).thenReturn(googleUser);
        when(userRepository.findByEmail("admin@journeygo.com")).thenReturn(Optional.of(adminUser));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(sessionService.startSession(eq(adminUser), eq(ClientType.WEB))).thenReturn("session-2");
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, "session-2", ClientType.WEB))
                .thenReturn("access-2");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(adminUser), eq(ClientType.WEB)))
                .thenReturn(RefreshToken.builder().token("refresh-2").user(adminUser).build());

        AuthResponse response = authService.processGoogleAuth(
                new GoogleAuthRequest("id-token", null, "WEB"));

        assertNotNull(response);
        assertEquals("access-2", response.accessToken());
        verify(sessionService).startSession(adminUser, ClientType.WEB);
        // web_session_id mới phải được persist (save có thể được gọi thêm lần cho avatar).
        verify(userRepository, org.mockito.Mockito.atLeastOnce()).save(adminUser);
    }

    // ── OAuth2 code exchange ──────────────────────────────────────────────────

    @Test
    @DisplayName("SESSION-01: Doi ma OAuth2 WEB => thu hoi phien WEB cu")
    void oauth2ExchangeWeb_StartsNewSession() {
        when(oauth2AuthorizationCodeService.consumeCode("code")).thenReturn(1L);
        when(userRepository.findById(1L)).thenReturn(Optional.of(adminUser));
        when(sessionService.startSession(eq(adminUser), eq(ClientType.WEB))).thenReturn("session-3");
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, "session-3", ClientType.WEB))
                .thenReturn("access-3");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(adminUser), eq(ClientType.WEB)))
                .thenReturn(RefreshToken.builder().token("refresh-3").user(adminUser).build());

        AuthResponse response = authService.exchangeOAuth2Code(
                new OAuth2CodeExchangeRequest("code", "WEB"));

        assertNotNull(response);
        verify(sessionService).startSession(adminUser, ClientType.WEB);
    }

    // ── Refresh ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("SESSION-01: Refresh token da bi thu hoi (phien bi da) => SESSION_REVOKED")
    void refreshRevokedToken_ThrowsSessionRevoked() {
        RefreshToken revoked = RefreshToken.builder()
                .token("old-refresh")
                .user(adminUser)
                .expiryDate(Instant.now().plusSeconds(3600))
                .revoked(true)
                .build();
        when(refreshTokenService.findByToken("old-refresh")).thenReturn(revoked);

        AppException ex = assertThrows(AppException.class,
                () -> authService.refreshToken(
                        new com.journeygo.modules.auth.dto.RefreshTokenRequest("old-refresh")));

        assertEquals(ErrorCode.SESSION_REVOKED, ex.getErrorCode());
    }

    @Test
    @DisplayName("SESSION-01: Refresh token hop le cua phien WEB => access token moi giu sessionId")
    void refreshWebToken_KeepsSessionId() {
        RefreshToken active = RefreshToken.builder()
                .token("web-refresh")
                .user(adminUser)
                .expiryDate(Instant.now().plusSeconds(3600))
                .revoked(false)
                .clientType(ClientType.WEB)
                .build();
        adminUser.setWebSessionId("session-live");
        when(refreshTokenService.findByToken("web-refresh")).thenReturn(active);
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, "session-live", ClientType.WEB))
                .thenReturn("access-refreshed");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);

        AuthResponse response = authService.refreshToken(
                new com.journeygo.modules.auth.dto.RefreshTokenRequest("web-refresh"));

        assertNotNull(response);
        assertEquals("access-refreshed", response.accessToken());
        verify(tokenProvider).generateAccessToken("admin@journeygo.com", 1L, "session-live", ClientType.WEB);
    }

    @Test
    @DisplayName("SESSION-01: Refresh token cua phien MOBILE => KHONG gan sessionId")
    void refreshMobileToken_DoesNotAttachSessionId() {
        RefreshToken active = RefreshToken.builder()
                .token("mobile-refresh")
                .user(adminUser)
                .expiryDate(Instant.now().plusSeconds(3600))
                .revoked(false)
                .clientType(ClientType.MOBILE)
                .build();
        when(refreshTokenService.findByToken("mobile-refresh")).thenReturn(active);
        when(tokenProvider.generateAccessToken("admin@journeygo.com", 1L, null, ClientType.MOBILE))
                .thenReturn("access-mobile-refreshed");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);

        authService.refreshToken(
                new com.journeygo.modules.auth.dto.RefreshTokenRequest("mobile-refresh"));

        verify(tokenProvider).generateAccessToken("admin@journeygo.com", 1L, null, ClientType.MOBILE);
    }

    // ── Register (đăng ký cũng tự cấp token) ──────────────────────────────────

    @Test
    @DisplayName("SESSION-01: Dang ky tren WEB => cung cap sessionId (khong thu hoi gi)")
    void registerWeb_StartsSession() {
        User newUser = User.builder()
                .id(99L)
                .email("new@journeygo.com")
                .fullName("New User")
                .role(new Role(2L, Role.TOURIST))
                .active(true)
                .createdAt(Instant.now())
                .build();
        when(userRepository.existsByEmail("new@journeygo.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenReturn(newUser);
        when(roleRepository.findByName(Role.TOURIST)).thenReturn(Optional.of(new Role(2L, Role.TOURIST)));
        when(sessionService.startSession(eq(newUser), eq(ClientType.WEB))).thenReturn("session-new-user");
        when(tokenProvider.generateAccessToken("new@journeygo.com", 99L, "session-new-user", ClientType.WEB))
                .thenReturn("access-new-user");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(newUser), eq(ClientType.WEB)))
                .thenReturn(RefreshToken.builder().token("rt-new").user(newUser)
                        .expiryDate(Instant.now().plusSeconds(3600)).revoked(false)
                        .clientType(ClientType.WEB).build());

        AuthResponse response = authService.register(new RegisterRequest(
                "new@journeygo.com", "Pass1234", "New User", "0900000000", null, "WEB"));

        assertNotNull(response);
        assertEquals("access-new-user", response.accessToken());
        verify(sessionService).startSession(newUser, ClientType.WEB);
        verify(tokenProvider).generateAccessToken("new@journeygo.com", 99L, "session-new-user", ClientType.WEB);
    }

    @Test
    @DisplayName("SESSION-01: Dang ky tren MOBILE => KHONG gan sessionId")
    void registerMobile_DoesNotStartSession() {
        User newUser = User.builder()
                .id(100L)
                .email("m@journeygo.com")
                .fullName("M User")
                .role(new Role(2L, Role.TOURIST))
                .active(true)
                .createdAt(Instant.now())
                .build();
        when(userRepository.existsByEmail("m@journeygo.com")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenReturn(newUser);
        when(roleRepository.findByName(Role.TOURIST)).thenReturn(Optional.of(new Role(2L, Role.TOURIST)));
        when(sessionService.startSession(eq(newUser), eq(ClientType.MOBILE))).thenReturn(null);
        when(tokenProvider.generateAccessToken("m@journeygo.com", 100L, null, ClientType.MOBILE))
                .thenReturn("access-m");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(newUser), eq(ClientType.MOBILE)))
                .thenReturn(RefreshToken.builder().token("rt-m").user(newUser)
                        .expiryDate(Instant.now().plusSeconds(3600)).revoked(false)
                        .clientType(ClientType.MOBILE).build());

        authService.register(new RegisterRequest(
                "m@journeygo.com", "Pass1234", "M User", "0900000000", null, "MOBILE"));

        verify(tokenProvider).generateAccessToken("m@journeygo.com", 100L, null, ClientType.MOBILE);
    }
}
