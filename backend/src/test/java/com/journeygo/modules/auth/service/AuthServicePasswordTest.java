package com.journeygo.modules.auth.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.auth.dto.ChangePasswordRequest;
import com.journeygo.modules.auth.dto.ForgotPasswordRequest;
import com.journeygo.modules.auth.dto.ResetPasswordRequest;
import com.journeygo.modules.auth.dto.VerifyOtpRequest;
import com.journeygo.modules.auth.entity.PasswordResetOtp;
import com.journeygo.modules.auth.repository.PasswordResetOtpRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuthServicePasswordTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private RefreshTokenService refreshTokenService;

    @Mock
    private PasswordResetOtpRepository passwordResetOtpRepository;

    @Mock
    private EmailService emailService;

    @Mock
    private LoginRateLimiterService loginRateLimiterService;

    /** ⚠️ SECURITY (SESSION-01): quản lý phiên đăng nhập. */
    @Mock
    private SessionService sessionService;

    @InjectMocks
    private AuthService authService;

    private User sampleUser;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(authService, "otpExpirationMinutes", 10);

        sampleUser = User.builder()
                .id(1L)
                .email("test@journeygo.com")
                .password("encoded-old-password")
                .fullName("Nguyễn Văn A")
                .role(Role.valueOf(Role.TOURIST))
                .active(true)
                .build();
    }

    @Test
    void forgotPassword_WhenUserExists_ShouldGenerateOtpAndSendEmail() {
        // Arrange
        ForgotPasswordRequest request = new ForgotPasswordRequest("test@journeygo.com");
        when(userRepository.findByEmail("test@journeygo.com")).thenReturn(Optional.of(sampleUser));
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("test@journeygo.com"), any(), any()))
                .thenReturn(0L);
        when(passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.empty());

        // Act
        authService.forgotPassword(request);

        // Assert
        verify(passwordResetOtpRepository).save(argThat(otp ->
                otp.getEmail().equals("test@journeygo.com") &&
                otp.getOtp().length() == 6 &&
                !otp.isUsed() &&
                otp.getAttemptCount() == 0 &&
                otp.getLastSentAt() != null
        ));
        verify(emailService).sendPasswordResetOtp(eq("test@journeygo.com"), eq("Nguyễn Văn A"), anyString(), eq(10));
    }

    /**
     * ⚠️ SECURITY (1.2.3): OTP cũ bị vô hiệu hoá (không xoá hẳn) để giữ lịch sử
     * rate-limit theo ngày.
     */
    @Test
    void forgotPassword_InvalidatesPreviousOtp_InsteadOfDeleting() {
        ForgotPasswordRequest request = new ForgotPasswordRequest("test@journeygo.com");
        when(userRepository.findByEmail("test@journeygo.com")).thenReturn(Optional.of(sampleUser));
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("test@journeygo.com"), any(), any()))
                .thenReturn(0L);
        when(passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.empty());

        PasswordResetOtp previous = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("111111")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .build();
        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(previous));

        authService.forgotPassword(request);

        assertTrue(previous.isUsed());
        verify(passwordResetOtpRepository, never()).deleteByEmail(anyString());
    }

    /**
     * ⚠️ SECURITY (1.2.3): vượt quá số lần gửi trong ngày ⇒ bị chặn, KHÔNG gửi email.
     */
    @Test
    void forgotPassword_WhenSendLimitExceeded_ShouldThrowAndNotSendEmail() {
        ForgotPasswordRequest request = new ForgotPasswordRequest("test@journeygo.com");
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("test@journeygo.com"), any(), any()))
                .thenReturn((long) AuthService.MAX_OTP_SENDS_PER_DAY);

        AppException ex = assertThrows(AppException.class, () -> authService.forgotPassword(request));

        assertEquals(ErrorCode.OTP_SEND_LIMIT_EXCEEDED, ex.getErrorCode());
        verify(emailService, never()).sendPasswordResetOtp(anyString(), anyString(), anyString(), anyInt());
    }

    /**
     * ⚠️ SECURITY (1.2.3): gửi lại quá sớm (cooldown) ⇒ bị chặn.
     */
    @Test
    void forgotPassword_WhenResendCooldownActive_ShouldThrow() {
        ForgotPasswordRequest request = new ForgotPasswordRequest("test@journeygo.com");
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("test@journeygo.com"), any(), any()))
                .thenReturn(0L);

        PasswordResetOtp lastSent = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("111111")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(true)
                .lastSentAt(Instant.now().minusSeconds(5))
                .build();
        when(passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(lastSent));

        AppException ex = assertThrows(AppException.class, () -> authService.forgotPassword(request));

        assertEquals(ErrorCode.OTP_RESEND_COOLDOWN, ex.getErrorCode());
        verify(emailService, never()).sendPasswordResetOtp(anyString(), anyString(), anyString(), anyInt());
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-01): email KHÔNG tồn tại ⇒ KHÔNG ném lỗi (HTTP 404) vì
     * như vậy kẻ xấu dò được email nào đã đăng ký (user enumeration).
     * Hàm trả về im lặng — giống hệt hành vi khi email tồn tại (về mặt HTTP).
     */
    @Test
    void forgotPassword_WhenUserNotFound_ShouldNotLeakUserExistence() {
        ForgotPasswordRequest request = new ForgotPasswordRequest("unknown@journeygo.com");
        when(userRepository.findByEmail("unknown@journeygo.com")).thenReturn(Optional.empty());
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("unknown@journeygo.com"), any(), any()))
                .thenReturn(0L);
        when(passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc("unknown@journeygo.com"))
                .thenReturn(Optional.empty());

        // Không ném AppException ⇒ HTTP 200 cho cả email tồn tại lẫn không tồn tại.
        assertDoesNotThrow(() -> authService.forgotPassword(request));

        // Không được tạo mã OTP mới cho email không tồn tại.
        verify(passwordResetOtpRepository, never()).save(any(PasswordResetOtp.class));
        verify(emailService, never()).sendPasswordResetOtp(anyString(), anyString(), anyString(), anyInt());
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-01): tài khoản bị VÔ HIỆU HOÁ cũng phải trả về im lặng
     * (không lộ ra trạng thái tài khoản qua khác biệt mã lỗi).
     */
    @Test
    void forgotPassword_WhenUserInactive_ShouldNotLeakUserExistence() {
        ForgotPasswordRequest request = new ForgotPasswordRequest("inactive@journeygo.com");
        User inactive = User.builder()
                .id(2L)
                .email("inactive@journeygo.com")
                .role(Role.valueOf(Role.TOURIST))
                .active(false)
                .build();
        when(userRepository.findByEmail("inactive@journeygo.com")).thenReturn(Optional.of(inactive));
        when(passwordResetOtpRepository.countByEmailAndCreatedAtBetween(eq("inactive@journeygo.com"), any(), any()))
                .thenReturn(0L);
        when(passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc("inactive@journeygo.com"))
                .thenReturn(Optional.empty());

        assertDoesNotThrow(() -> authService.forgotPassword(request));

        verify(emailService, never()).sendPasswordResetOtp(anyString(), anyString(), anyString(), anyInt());
    }

    @Test
    void verifyOtp_WhenOtpValid_ShouldReturnTrue() {
        // Arrange
        VerifyOtpRequest request = new VerifyOtpRequest("test@journeygo.com", "123456");
        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));

        // Act
        boolean result = authService.verifyOtp(request);

        // Assert
        assertTrue(result);
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-01): mã HẾT HẠN ⇒ báo {@code OTP_EXPIRED} (không phải
     * {@code INVALID_OTP}) — đồng nhất với luồng {@code resetPassword}.
     */
    @Test
    void verifyOtp_WhenOtpExpired_ShouldThrowException() {
        // Arrange
        VerifyOtpRequest request = new VerifyOtpRequest("test@journeygo.com", "123456");
        PasswordResetOtp expiredOtp = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().minus(5, ChronoUnit.MINUTES))
                .used(false)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(expiredOtp));

        // Act & Assert
        AppException ex = assertThrows(AppException.class, () -> authService.verifyOtp(request));
        assertEquals(ErrorCode.OTP_EXPIRED, ex.getErrorCode());
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-01 — chống brute-force): {@code verifyOtp} phải dùng CHUNG
     * cơ chế đếm/khóa với {@code resetPassword} ⇒ nhập sai mã ⇒ tăng
     * {@code attemptCount}.
     *
     * <p>TRƯỚC đây {@code verifyOtp} chạy {@code readOnly} và tra theo đúng cặp
     * (email, otp) ⇒ không tăng bộ đếm ⇒ kẻ xấu thử vô hạn số lần.
     */
    @Test
    void verifyOtp_WhenOtpWrong_IncrementsAttemptCount() {
        VerifyOtpRequest request = new VerifyOtpRequest("test@journeygo.com", "999999");

        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .attemptCount(0)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));

        AppException ex = assertThrows(AppException.class, () -> authService.verifyOtp(request));

        assertEquals(ErrorCode.INVALID_OTP, ex.getErrorCode());
        assertEquals(1, otpEntity.getAttemptCount());
        assertFalse(otpEntity.isUsed());
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-01 — chống brute-force): đạt ngưỡng 5 lần nhập sai qua
     * endpoint {@code /verify-otp} ⇒ mã bị vô hiệu hoá, không thể thử tiếp.
     */
    @Test
    void verifyOtp_WhenAttemptLimitReached_ShouldInvalidateOtp() {
        VerifyOtpRequest request = new VerifyOtpRequest("test@journeygo.com", "999999");

        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .attemptCount(AuthService.MAX_OTP_ATTEMPTS - 1)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));

        AppException ex = assertThrows(AppException.class, () -> authService.verifyOtp(request));

        assertEquals(ErrorCode.OTP_ATTEMPT_LIMIT_EXCEEDED, ex.getErrorCode());
        assertTrue(otpEntity.isUsed());
    }

    @Test
    void resetPassword_WhenValidOtp_ShouldUpdatePassword() {
        // Arrange
        ResetPasswordRequest request = new ResetPasswordRequest(
                "test@journeygo.com", "123456", "NewPassword123@", "NewPassword123@"
        );

        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));
        when(userRepository.findByEmail("test@journeygo.com")).thenReturn(Optional.of(sampleUser));
        when(passwordEncoder.matches("NewPassword123@", "encoded-old-password")).thenReturn(false);
        when(passwordEncoder.encode("NewPassword123@")).thenReturn("encoded-new-password");

        // Act
        authService.resetPassword(request);

        // Assert
        assertEquals("encoded-new-password", sampleUser.getPassword());
        assertTrue(otpEntity.isUsed());
        verify(userRepository).save(sampleUser);
        verify(passwordResetOtpRepository).save(otpEntity);
        verify(refreshTokenService).revokeAllUserTokens(sampleUser);
    }

    /**
     * ⚠️ SECURITY (1.2.3): OTP sai ⇒ tăng bộ đếm attempt.
     */
    @Test
    void resetPassword_WhenOtpWrong_IncrementsAttemptCount() {
        ResetPasswordRequest request = new ResetPasswordRequest(
                "test@journeygo.com", "999999", "NewPassword123@", "NewPassword123@"
        );

        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .attemptCount(0)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));

        AppException ex = assertThrows(AppException.class, () -> authService.resetPassword(request));

        assertEquals(ErrorCode.INVALID_OTP, ex.getErrorCode());
        assertEquals(1, otpEntity.getAttemptCount());
        assertFalse(otpEntity.isUsed());
    }

    /**
     * ⚠️ SECURITY (1.2.3): đạt ngưỡng 5 lần sai ⇒ vô hiệu hoá OTP, bắt yêu cầu mã mới.
     */
    @Test
    void resetPassword_WhenAttemptLimitReached_ShouldInvalidateOtp() {
        ResetPasswordRequest request = new ResetPasswordRequest(
                "test@journeygo.com", "999999", "NewPassword123@", "NewPassword123@"
        );

        PasswordResetOtp otpEntity = PasswordResetOtp.builder()
                .email("test@journeygo.com")
                .otp("123456")
                .expiryDate(Instant.now().plus(10, ChronoUnit.MINUTES))
                .used(false)
                .attemptCount(AuthService.MAX_OTP_ATTEMPTS - 1)
                .build();

        when(passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@journeygo.com"))
                .thenReturn(Optional.of(otpEntity));

        AppException ex = assertThrows(AppException.class, () -> authService.resetPassword(request));

        assertEquals(ErrorCode.OTP_ATTEMPT_LIMIT_EXCEEDED, ex.getErrorCode());
        assertTrue(otpEntity.isUsed());
    }

    @Test
    void resetPassword_WhenPasswordMismatch_ShouldThrowException() {
        // Arrange
        ResetPasswordRequest request = new ResetPasswordRequest(
                "test@journeygo.com", "123456", "Pass1", "Pass2"
        );

        // Act & Assert
        AppException ex = assertThrows(AppException.class, () -> authService.resetPassword(request));
        assertEquals(ErrorCode.PASSWORD_NOT_MATCH, ex.getErrorCode());
    }

    @Test
    void changePassword_WhenValidCurrentPassword_ShouldUpdatePassword() {
        // Arrange
        ChangePasswordRequest request = new ChangePasswordRequest(
                "OldPass123@", "NewPass123@", "NewPass123@"
        );

        when(userRepository.findById(1L)).thenReturn(Optional.of(sampleUser));
        when(passwordEncoder.matches("OldPass123@", "encoded-old-password")).thenReturn(true);
        when(passwordEncoder.matches("NewPass123@", "encoded-old-password")).thenReturn(false);
        when(passwordEncoder.encode("NewPass123@")).thenReturn("new-encoded-pass");

        // Act
        authService.changePassword(1L, request);

        // Assert
        assertEquals("new-encoded-pass", sampleUser.getPassword());
        verify(userRepository).save(sampleUser);
        verify(refreshTokenService).revokeAllUserTokens(sampleUser);
    }

    @Test
    void changePassword_WhenWrongCurrentPassword_ShouldThrowException() {
        // Arrange
        ChangePasswordRequest request = new ChangePasswordRequest(
                "WrongOldPass", "NewPass123@", "NewPass123@"
        );

        when(userRepository.findById(1L)).thenReturn(Optional.of(sampleUser));
        when(passwordEncoder.matches("WrongOldPass", "encoded-old-password")).thenReturn(false);

        // Act & Assert
        AppException ex = assertThrows(AppException.class, () -> authService.changePassword(1L, request));
        assertEquals(ErrorCode.WRONG_CURRENT_PASSWORD, ex.getErrorCode());
    }
}
