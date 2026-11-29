package com.journeygo.modules.auth.service;

import com.journeygo.modules.auth.repository.RefreshTokenRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.Instant;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (BUG-SES-01): đăng xuất từ MOBILE KHÔNG được làm mất phiên WEB.
 *
 * <p>Trước đây {@code logout} luôn xoá {@code users.web_session_id} ⇒ khách hàng đang
 * mở Web trên laptop bị văng đăng xuất chỉ vì họ bấm "Đăng xuất" trên app Mobile
 * (để đổi sang tài khoản khác) — vi phạm quy tắc "Mobile độc lập với Web".
 */
@ExtendWith(MockitoExtension.class)
class AuthServiceLogoutSessionTest {

    @Mock
    private UserRepository userRepository;
    @Mock
    private RoleRepository roleRepository;
    @Mock
    private org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;
    @Mock
    private org.springframework.security.authentication.AuthenticationManager authenticationManager;
    @Mock
    private JwtTokenProvider tokenProvider;
    @Mock
    private RefreshTokenService refreshTokenService;
    @Mock
    private TokenBlacklistService tokenBlacklistService;
    @Mock
    private com.journeygo.security.oauth2.GoogleTokenVerifierService googleTokenVerifierService;
    @Mock
    private LoginRateLimiterService loginRateLimiterService;
    @Mock
    private SessionService sessionService;
    @Mock
    private com.journeygo.security.oauth2.OAuth2AuthorizationCodeService oauth2AuthorizationCodeService;
    @Mock
    private com.journeygo.modules.auth.repository.PasswordResetOtpRepository passwordResetOtpRepository;
    @Mock
    private EmailService emailService;
    @Mock
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private AuthService authService;

    private User user;

    @BeforeEach
    void setUp() {
        user = User.builder()
                .id(1L)
                .email("khachhang@gmail.com")
                .fullName("Khách Hàng")
                .role(new Role(2L, Role.TOURIST))
                .active(true)
                .createdAt(Instant.now())
                .build();
        user.setWebSessionId("web-session-live");

        Authentication auth = new UsernamePasswordAuthenticationToken(
                user.getEmail(), null, java.util.List.of());
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    @Test
    @DisplayName("BUG-SES-01: đăng xuất từ MOBILE => KHÔNG thu hồi phiên Web")
    void logoutFromMobile_DoesNotRevokeWebSession() {
        when(userRepository.findByEmail("khachhang@gmail.com")).thenReturn(Optional.of(user));
        when(tokenProvider.getClientTypeFromToken("mobile-token"))
                .thenReturn(com.journeygo.modules.auth.entity.enums.ClientType.MOBILE);

        authService.logout("mobile-token", "mobile-refresh");

        verify(sessionService, never()).revokeCurrentWebSession(any(User.class));
        verify(userRepository, never()).save(any(User.class));
    }

    @Test
    @DisplayName("BUG-SES-01: đăng xuất từ WEB => thu hồi phiên Web hiện tại")
    void logoutFromWeb_RevokesWebSession() {
        when(userRepository.findByEmail("khachhang@gmail.com")).thenReturn(Optional.of(user));
        when(tokenProvider.getClientTypeFromToken("web-token"))
                .thenReturn(com.journeygo.modules.auth.entity.enums.ClientType.WEB);

        authService.logout("web-token", "web-refresh");

        verify(sessionService).revokeCurrentWebSession(user);
        verify(userRepository).save(user);
    }

    @Test
    @DisplayName("BUG-SES-01: token legacy có `sid` khớp phiên Web => coi là phiên Web")
    void logoutFromLegacyTokenWithMatchingSid_RevokesWebSession() {
        when(userRepository.findByEmail("khachhang@gmail.com")).thenReturn(Optional.of(user));
        when(tokenProvider.getClientTypeFromToken("legacy-token"))
                .thenReturn(com.journeygo.modules.auth.entity.enums.ClientType.UNKNOWN);
        when(tokenProvider.getSessionIdFromToken("legacy-token")).thenReturn("web-session-live");

        authService.logout("legacy-token", "legacy-refresh");

        verify(sessionService).revokeCurrentWebSession(user);
    }

    @Test
    @DisplayName("BUG-SES-01: token legacy có `sid` LỆCH phiên Web ⇒ KHÔNG đá nhầm phiên đang chạy")
    void logoutFromLegacyTokenWithStaleSid_DoesNotRevokeCurrentWebSession() {
        when(userRepository.findByEmail("khachhang@gmail.com")).thenReturn(Optional.of(user));
        when(tokenProvider.getClientTypeFromToken("legacy-token"))
                .thenReturn(com.journeygo.modules.auth.entity.enums.ClientType.UNKNOWN);
        when(tokenProvider.getSessionIdFromToken("legacy-token")).thenReturn("web-session-OLD");

        authService.logout("legacy-token", "legacy-refresh");

        verify(sessionService, never()).revokeCurrentWebSession(any(User.class));
    }

    @Test
    @DisplayName("BUG-SES-01: token legacy KHÔNG có `sid` (mobile cũ) ⇒ không đụng phiên Web")
    void logoutFromLegacyTokenWithoutSid_DoesNotRevokeWebSession() {
        when(userRepository.findByEmail("khachhang@gmail.com")).thenReturn(Optional.of(user));
        when(tokenProvider.getClientTypeFromToken("legacy-token"))
                .thenReturn(com.journeygo.modules.auth.entity.enums.ClientType.UNKNOWN);
        when(tokenProvider.getSessionIdFromToken("legacy-token")).thenReturn(null);

        authService.logout("legacy-token", "legacy-refresh");

        verify(sessionService, never()).revokeCurrentWebSession(any(User.class));
    }
}
