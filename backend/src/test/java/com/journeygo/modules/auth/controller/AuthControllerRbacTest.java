package com.journeygo.modules.auth.controller;

import com.journeygo.common.service.CloudinaryService;
import com.journeygo.modules.auth.dto.ChangePasswordRequest;
import com.journeygo.modules.auth.dto.ForgotPasswordRequest;
import com.journeygo.modules.auth.dto.GoogleAuthRequest;
import com.journeygo.modules.auth.dto.LoginRequest;
import com.journeygo.modules.auth.dto.OAuth2CodeExchangeRequest;
import com.journeygo.modules.auth.dto.RefreshTokenRequest;
import com.journeygo.modules.auth.dto.RegisterRequest;
import com.journeygo.modules.auth.dto.ResetPasswordRequest;
import com.journeygo.modules.auth.dto.UpdateLanguageRequest;
import com.journeygo.modules.auth.dto.UpdateProfileRequest;
import com.journeygo.modules.auth.dto.VerifyOtpRequest;
import com.journeygo.modules.auth.service.AuthService;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 3.2 — RBAC cho {@code AuthController}.
 *
 * <p>Kiểm chứng ranh giới PUBLIC / PRIVATE của luồng xác thực:
 * <ul>
 *   <li>{@code /api/v1/auth/**} là PUBLIC (đăng nhập, đăng ký, quên mật khẩu, OTP).</li>
 *   <li>{@code /me}, {@code /profile}, {@code /change-password} yêu cầu đăng nhập ⇒ 401 khi thiếu token.</li>
 * </ul>
 */
@WebMvcTest(controllers = AuthController.class)
@Import(RbacTestConfig.class)
class AuthControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private AuthService authService;

    @MockBean
    private UserRepository userRepository;

    @MockBean
    private CloudinaryService cloudinaryService;

    /**
     * ⚠️ `AuthController` dùng `GoogleTokenVerifierService` cho endpoint
     * `GET /auth/google/config` (danh sách client id hợp lệ).
     * `@WebMvcTest` KHÔNG quét được bean `@Service` ngoài tầng controller ⇒ phải mock.
     */
    @MockBean
    private com.journeygo.security.oauth2.GoogleTokenVerifierService googleTokenVerifierService;

    @Test
    @DisplayName("3.2 - dang nhap la PUBLIC — khong can JWT")
    void loginIsPublic() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType("application/json")
                        .content("""
                                {"email":"a@gmail.com","password":"Password@123"}
                                """))
                .andExpect(status().isOk());

        verify(authService).login(any(LoginRequest.class));
    }

    @Test
    @DisplayName("3.2 - quen mat khau la PUBLIC")
    void forgotPasswordIsPublic() throws Exception {
        mockMvc.perform(post("/api/v1/auth/forgot-password")
                        .contentType("application/json")
                        .content("{\"email\":\"a@gmail.com\"}"))
                .andExpect(status().isOk());

        verify(authService).forgotPassword(any(ForgotPasswordRequest.class));
    }

    @Test
    @DisplayName("3.2 - xac thuc OTP la PUBLIC")
    void verifyOtpIsPublic() throws Exception {
        when(authService.verifyOtp(any(VerifyOtpRequest.class))).thenReturn(true);

        mockMvc.perform(post("/api/v1/auth/verify-otp")
                        .contentType("application/json")
                        .content("{\"email\":\"a@gmail.com\",\"otp\":\"123456\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").value(true));

        verify(authService).verifyOtp(any(VerifyOtpRequest.class));
    }

    @Test
    @DisplayName("3.2 - doi mat khau bang OTP la PUBLIC")
    void resetPasswordIsPublic() throws Exception {
        mockMvc.perform(post("/api/v1/auth/reset-password")
                        .contentType("application/json")
                        .content("""
                                {"email":"a@gmail.com","otp":"123456","newPassword":"NewPass@123",
                                 "confirmPassword":"NewPass@123"}
                                """))
                .andExpect(status().isOk());

        verify(authService).resetPassword(any(ResetPasswordRequest.class));
    }

    @Test
    @DisplayName("3.2 - doi OAuth2 code la PUBLIC")
    void oauth2ExchangeIsPublic() throws Exception {
        mockMvc.perform(post("/api/v1/auth/oauth2/exchange")
                        .contentType("application/json")
                        .content("{\"code\":\"abc\"}"))
                .andExpect(status().isOk());

        verify(authService).exchangeOAuth2Code(any(OAuth2CodeExchangeRequest.class));
    }

    @Test
    @DisplayName("3.2 - lay cau hinh Google la PUBLIC (client id hop le)")
    void googleConfigIsPublic() throws Exception {
        when(googleTokenVerifierService.getAllowedClientIds())
                .thenReturn(java.util.Set.of("web-client-id.apps.googleusercontent.com"));

        mockMvc.perform(get("/api/v1/auth/google/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0]").value("web-client-id.apps.googleusercontent.com"));
    }

    @Test
    @DisplayName("3.2 - lam moi token la PUBLIC")
    void refreshTokenIsPublic() throws Exception {
        mockMvc.perform(post("/api/v1/auth/refresh")
                        .contentType("application/json")
                        .content("{\"refreshToken\":\"rt\"}"))
                .andExpect(status().isOk());

        verify(authService).refreshToken(any(RefreshTokenRequest.class));
    }

    @Test
    @DisplayName("3.2 - /me BAT BUOC dang nhap")
    void getMeRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("3.2 - /me tra ve thong tin cua principal")
    void getMeReturnsCurrentUser() throws Exception {
        User user = User.builder().id(42L).email("a@gmail.com").fullName("Nguyen A").build();
        when(userRepository.findById(42L)).thenReturn(Optional.of(user));

        mockMvc.perform(get("/api/v1/auth/me").with(user(SecurityTestSupport.tourist(42L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value("a@gmail.com"));
    }

    @Test
    @DisplayName("3.2 - cap nhat profile BAT BUOC dang nhap")
    void updateProfileRequiresAuthentication() throws Exception {
        mockMvc.perform(put("/api/v1/auth/profile")
                        .contentType("application/json")
                        .content("{\"fullName\":\"Nguyen B\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("3.2 - doi mat khau BAT BUOC dang nhap")
    void changePasswordRequiresAuthentication() throws Exception {
        mockMvc.perform(post("/api/v1/auth/change-password")
                        .contentType("application/json")
                        .content("""
                                {"currentPassword":"Old@123","newPassword":"New@123",
                                 "confirmPassword":"New@123"}
                                """))
                .andExpect(status().isUnauthorized());

        verify(authService, never()).changePassword(anyLong(), any(ChangePasswordRequest.class));
    }

    @Test
    @DisplayName("3.2 - doi mat khau khi dang nhap duoc chuyen dung userId")
    void changePasswordUsesPrincipalId() throws Exception {
        mockMvc.perform(post("/api/v1/auth/change-password")
                        .with(user(SecurityTestSupport.tourist(42L)))
                        .contentType("application/json")
                        .content("""
                                {"currentPassword":"Old@123","newPassword":"New@123",
                                 "confirmPassword":"New@123"}
                                """))
                .andExpect(status().isOk());

        verify(authService).changePassword(org.mockito.ArgumentMatchers.eq(42L),
                any(ChangePasswordRequest.class));
    }

    @Test
    @DisplayName("3.2 - cap nhat ngon ngu uu tien lay theo userId cua principal")
    void updateLanguageUsesPrincipalId() throws Exception {
        User user = User.builder().id(42L).email("a@gmail.com").build();
        when(userRepository.findById(42L)).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .patch("/api/v1/auth/me/language")
                        .with(user(SecurityTestSupport.tourist(42L)))
                        .contentType("application/json")
                        .content("{\"preferredLanguage\":\"en\"}"))
                .andExpect(status().isOk());

        verify(userRepository).save(any(User.class));
    }
}
