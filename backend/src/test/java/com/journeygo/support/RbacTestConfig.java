package com.journeygo.support;

import com.journeygo.config.CorsConfig;
import com.journeygo.config.SecurityConfig;
import com.journeygo.modules.auth.service.SessionService;
import com.journeygo.modules.auth.service.TokenBlacklistService;
import com.journeygo.security.CustomUserDetailsService;
import com.journeygo.security.JwtAuthenticationEntryPoint;
import com.journeygo.security.JwtAuthenticationFilter;
import com.journeygo.security.JwtTokenProvider;
import com.journeygo.security.oauth2.CustomOAuth2UserService;
import com.journeygo.security.oauth2.HttpCookieOAuth2AuthorizationRequestRepository;
import com.journeygo.security.oauth2.OAuth2AuthenticationFailureHandler;
import com.journeygo.security.oauth2.OAuth2AuthenticationSuccessHandler;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;

import java.util.Map;

import static org.mockito.Mockito.mock;

/**
 * Cấu hình dùng chung cho bộ test RBAC / IDOR (Phase 3.2).
 *
 * <p>Quan trọng: nạp CHÍNH {@link SecurityConfig} của production (không viết lại filter
 * chain riêng cho test) để test phản ánh đúng hành vi thật:
 * <ul>
 *   <li>Endpoint trong {@code PUBLIC_ENDPOINTS} / {@code PUBLIC_GET_ENDPOINTS} ⇒ truy cập không cần JWT.</li>
 *   <li>Endpoint còn lại ⇒ bắt buộc đăng nhập (401 nếu thiếu token).</li>
 *   <li>{@code @PreAuthorize} ⇒ 403 nếu role không phù hợp.</li>
 * </ul>
 *
 * <p>Các bean phụ thuộc nặng (đọc DB, Redis, gọi VNPay/Cloudinary) được thay bằng mock
 * vì {@code @WebMvcTest} chỉ nạp tầng Web.
 */
@TestConfiguration
@Import({SecurityConfig.class, JwtAuthenticationEntryPoint.class, CorsConfig.class})
public class RbacTestConfig {

    /**
     * Filter JWT thật (KHÔNG mock) — nếu mock thì {@code doFilter} bị nuốt mất và
     * request không bao giờ tới controller.
     *
     * <p>Token thật không cần: test dùng
     * {@code SecurityMockMvcRequestPostProcessors.user(...)} để gắn authentication.
     */
    @Bean
    public JwtAuthenticationFilter jwtAuthenticationFilter(JwtTokenProvider jwtTokenProvider,
                                                           CustomUserDetailsService customUserDetailsService,
                                                           TokenBlacklistService tokenBlacklistService,
                                                           SessionService sessionService) {
        return new JwtAuthenticationFilter(jwtTokenProvider, customUserDetailsService, tokenBlacklistService,
                sessionService);
    }

    /** ⚠️ SECURITY (SESSION-01): kiểm tra phiên đăng nhập (mock trong test). */
    @Bean
    public SessionService sessionService() {
        return mock(SessionService.class);
    }

    @Bean
    public JwtTokenProvider jwtTokenProvider() {
        return mock(JwtTokenProvider.class);
    }

    @Bean
    public CustomUserDetailsService customUserDetailsService() {
        return mock(CustomUserDetailsService.class);
    }

    @Bean
    public TokenBlacklistService tokenBlacklistService() {
        return mock(TokenBlacklistService.class);
    }

    @Bean
    public CustomOAuth2UserService customOAuth2UserService() {
        return mock(CustomOAuth2UserService.class);
    }

    @Bean
    public OAuth2AuthenticationSuccessHandler oAuth2AuthenticationSuccessHandler() {
        return mock(OAuth2AuthenticationSuccessHandler.class);
    }

    @Bean
    public OAuth2AuthenticationFailureHandler oAuth2AuthenticationFailureHandler() {
        return mock(OAuth2AuthenticationFailureHandler.class);
    }

    @Bean
    public HttpCookieOAuth2AuthorizationRequestRepository httpCookieOAuth2AuthorizationRequestRepository() {
        return mock(HttpCookieOAuth2AuthorizationRequestRepository.class);
    }

    /**
     * Đăng ký OAuth2 client "google" tối thiểu — {@code SecurityConfig} gọi
     * {@code http.oauth2Login(...)} nên Spring cần ít nhất một {@code ClientRegistration}.
     */
    @Bean
    public ClientRegistrationRepository clientRegistrationRepository() {
        ClientRegistration google = ClientRegistration.withRegistrationId("google")
                .clientId("test-client-id")
                .clientSecret("test-client-secret")
                .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .scope("email", "profile", "openid")
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth")
                .tokenUri("https://oauth2.googleapis.com/token")
                .userInfoUri("https://openidconnect.googleapis.com/v1/userinfo")
                .userNameAttributeName("sub")
                .jwkSetUri("https://www.googleapis.com/oauth2/v3/certs")
                .build();
        return new InMemoryClientRegistrationRepository(Map.of("google", google));
    }
}
