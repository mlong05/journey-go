package com.journeygo.modules.auth.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.auth.dto.AuthResponse;
import com.journeygo.modules.auth.dto.OAuth2CodeExchangeRequest;
import com.journeygo.modules.auth.entity.RefreshToken;
import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.JwtTokenProvider;
import com.journeygo.security.oauth2.GoogleTokenVerifierService;
import com.journeygo.security.oauth2.OAuth2AuthorizationCodeService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * SEC-02 — Đổi mã OAuth2 một lần lấy token.
 */
@ExtendWith(MockitoExtension.class)
class AuthServiceOAuth2ExchangeTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RoleRepository roleRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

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

    /** ⚠️ SECURITY (SESSION-01): quản lý phiên đăng nhập. */
    @Mock
    private SessionService sessionService;

    @Mock
    private OAuth2AuthorizationCodeService oauth2AuthorizationCodeService;

    @Mock
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private AuthService authService;

    private User activeUser;

    @BeforeEach
    void setUp() {
        activeUser = User.builder()
                .id(77L)
                .email("tourist@example.com")
                .fullName("Tourist")
                .role(new Role(1L, Role.TOURIST))
                .active(true)
                .createdAt(Instant.now())
                .build();
    }

    @Test
    @DisplayName("SEC-02: Doi ma hop le => tra access token + refresh token")
    void exchangeValidCode_ReturnsTokens() {
        when(oauth2AuthorizationCodeService.consumeCode("valid-code")).thenReturn(77L);
        when(userRepository.findById(77L)).thenReturn(Optional.of(activeUser));
        when(tokenProvider.generateAccessToken("tourist@example.com", 77L, null, ClientType.WEB)).thenReturn("jwt-access");
        when(tokenProvider.getAccessTokenExpirationMs()).thenReturn(900000L);
        when(refreshTokenService.createRefreshToken(eq(activeUser), any()))
                .thenReturn(RefreshToken.builder().token("jwt-refresh").user(activeUser).build());

        AuthResponse response = authService.exchangeOAuth2Code(new OAuth2CodeExchangeRequest("valid-code", "WEB"));

        assertNotNull(response);
        assertEquals("jwt-access", response.accessToken());
        assertEquals("jwt-refresh", response.refreshToken());
        assertEquals("Bearer", response.tokenType());
        assertEquals("tourist@example.com", response.user().email());
    }

    @Test
    @DisplayName("SEC-02: Ma khong hop le / het han bi tu choi")
    void exchangeInvalidCode_Throws() {
        when(oauth2AuthorizationCodeService.consumeCode("bad-code")).thenReturn(null);

        AppException ex = assertThrows(AppException.class,
                () -> authService.exchangeOAuth2Code(new OAuth2CodeExchangeRequest("bad-code", null)));
        assertEquals(ErrorCode.INVALID_TOKEN, ex.getErrorCode());
        assertTrue(ex.getMessage().contains("không hợp lệ"));
    }

    @Test
    @DisplayName("SEC-02: Ma hop le nhung user da bi vo hieu hoa bi tu choi")
    void exchangeCodeForInactiveUser_Throws() {
        User inactive = User.builder()
                .id(88L)
                .email("blocked@example.com")
                .fullName("Blocked")
                .active(false)
                .createdAt(Instant.now())
                .build();
        when(oauth2AuthorizationCodeService.consumeCode("code-inactive")).thenReturn(88L);
        when(userRepository.findById(88L)).thenReturn(Optional.of(inactive));

        AppException ex = assertThrows(AppException.class,
                () -> authService.exchangeOAuth2Code(new OAuth2CodeExchangeRequest("code-inactive", null)));
        assertEquals(ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }

    @Test
    @DisplayName("SEC-02: User khong ton tai (da xoa) bi tu choi")
    void exchangeCodeForDeletedUser_Throws() {
        when(oauth2AuthorizationCodeService.consumeCode("code-ghost")).thenReturn(999L);
        when(userRepository.findById(999L)).thenReturn(Optional.empty());

        AppException ex = assertThrows(AppException.class,
                () -> authService.exchangeOAuth2Code(new OAuth2CodeExchangeRequest("code-ghost", null)));
        assertEquals(ErrorCode.INVALID_TOKEN, ex.getErrorCode());
    }
}
