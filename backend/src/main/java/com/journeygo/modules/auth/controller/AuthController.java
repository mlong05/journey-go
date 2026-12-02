package com.journeygo.modules.auth.controller;

import com.journeygo.common.dto.ApiResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.auth.dto.*;
import com.journeygo.modules.auth.service.AuthService;
import com.journeygo.security.oauth2.GoogleTokenVerifierService;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
@Tag(name = "Xác thực (Authentication)", description = "Các API đăng nhập, đăng ký, cấp mới token và đăng xuất")
public class AuthController {

    private final AuthService authService;
    private final UserRepository userRepository;
    private final com.journeygo.common.service.CloudinaryService cloudinaryService;
    private final GoogleTokenVerifierService googleTokenVerifierService;

    @PostMapping("/login")
    @Operation(summary = "Đăng nhập", description = "Đăng nhập bằng email và mật khẩu, trả về Access Token và Refresh Token")
    public ResponseEntity<ApiResponse<AuthResponse>> login(@Valid @RequestBody LoginRequest request) {
        AuthResponse authResponse = authService.login(request);
        return ResponseEntity.ok(ApiResponse.success("Đăng nhập thành công", authResponse));
    }

    @PostMapping("/register")
    @Operation(summary = "Đăng ký tài khoản", description = "Tạo tài khoản mới và tự động đăng nhập trả về Access Token và Refresh Token")
    public ResponseEntity<ApiResponse<AuthResponse>> register(@Valid @RequestBody RegisterRequest request) {
        AuthResponse authResponse = authService.register(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Đăng ký tài khoản thành công", authResponse));
    }

    @PostMapping("/google")
    @Operation(summary = "Đăng ký hoặc đăng nhập với Google OAuth2", description = "Xác thực Google ID Token gửi từ client (Web/Mobile), tự động tạo tài khoản nếu chưa tồn tại và trả về JWT")
    public ResponseEntity<ApiResponse<AuthResponse>> googleAuth(@Valid @RequestBody GoogleAuthRequest request) {
        AuthResponse authResponse = authService.processGoogleAuth(request);
        return ResponseEntity.ok(ApiResponse.success("Xác thực tài khoản Google thành công", authResponse));
    }

    @GetMapping("/google/config")
    @Operation(summary = "Lấy cấu hình Google OAuth2 của máy chủ",
            description = "Trả về danh sách client id mà máy chủ CHẤP NHẬN (audience hợp lệ của idToken) "
                    + "để client (Web/Mobile) tự kiểm tra cấu hình trước khi mở Google SDK. "
                    + "Mục đích: phát hiện sớm sai cấu hình (client ID thuộc Google Cloud project khác) "
                    + "thay vì để backend từ chối idToken với thông báo chung chung.")
    public ResponseEntity<ApiResponse<List<String>>> googleConfig() {
        return ResponseEntity.ok(ApiResponse.success(
                "Lấy cấu hình Google thành công",
                new java.util.ArrayList<>(googleTokenVerifierService.getAllowedClientIds())));
    }

    @PostMapping("/oauth2/exchange")
    @Operation(summary = "Đổi mã OAuth2 một lần lấy token",
            description = "Nhận mã đổi một lần (do backend cấp trên query string sau khi đăng nhập OAuth2) "
                    + "và trả về Access Token + Refresh Token. Mã chỉ dùng được 1 lần và tự hết hạn sau 60 giây. "
                    + "Mục đích: token KHÔNG BAO GIỜ nằm trên URL (tránh rò rỉ qua lịch sử trình duyệt / Referer / log proxy).")
    public ResponseEntity<ApiResponse<AuthResponse>> exchangeOAuth2Code(
            @Valid @RequestBody OAuth2CodeExchangeRequest request) {
        AuthResponse authResponse = authService.exchangeOAuth2Code(request);
        return ResponseEntity.ok(ApiResponse.success("Đổi mã đăng nhập thành công", authResponse));
    }

    @PostMapping("/refresh")
    @Operation(summary = "Làm mới Access Token", description = "Cung cấp Refresh Token hợp lệ để nhận Access Token mới")
    public ResponseEntity<ApiResponse<AuthResponse>> refreshToken(@Valid @RequestBody RefreshTokenRequest request) {
        AuthResponse authResponse = authService.refreshToken(request);
        return ResponseEntity.ok(ApiResponse.success("Làm mới token thành công", authResponse));
    }

    @PostMapping("/logout")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Đăng xuất", description = "Hủy phiên làm việc, thu hồi Refresh Token và vô hiệu hóa Access Token")
    public ResponseEntity<ApiResponse<Void>> logout(
            HttpServletRequest request,
            @RequestBody(required = false) RefreshTokenRequest refreshTokenRequest) {
        String bearerToken = request.getHeader("Authorization");
        String accessToken = null;
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            accessToken = bearerToken.substring(7);
        }

        String refreshToken = refreshTokenRequest != null ? refreshTokenRequest.refreshToken() : null;
        authService.logout(accessToken, refreshToken);
        return ResponseEntity.ok(ApiResponse.success("Đăng xuất thành công", null));
    }

    @GetMapping("/me")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Lấy thông tin người dùng hiện tại", description = "Lấy thông tin tài khoản đang đăng nhập từ JWT Bearer token")
    public ResponseEntity<ApiResponse<UserResponse>> getCurrentUser(
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        if (userPrincipal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(401, "Người dùng chưa đăng nhập"));
        }

        User user = userRepository.findById(userPrincipal.getId())
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        return ResponseEntity.ok(ApiResponse.success("Lấy thông tin thành công", UserResponse.fromEntity(user)));
    }

    @PutMapping("/profile")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Cập nhật thông tin cá nhân", description = "Cập nhật họ tên, số điện thoại, avatar của người dùng hiện tại")
    public ResponseEntity<ApiResponse<UserResponse>> updateProfile(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @Valid @RequestBody UpdateProfileRequest request) {
        if (userPrincipal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(401, "Người dùng chưa đăng nhập"));
        }

        User user = userRepository.findById(userPrincipal.getId())
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        if (StringUtils.hasText(request.fullName())) {
            user.setFullName(request.fullName().trim());
        }
        if (request.phone() != null) {
            user.setPhone(request.phone().trim());
        }
        String newAvatar = request.avatarUrl() != null ? request.avatarUrl().trim()
                : (request.avatar() != null ? request.avatar().trim() : null);
        if (newAvatar != null) {
            user.setAvatarUrl(newAvatar.isEmpty() ? null : newAvatar);
        }
        if (request.coverImageUrl() != null) {
            String cover = request.coverImageUrl().trim();
            user.setCoverImageUrl(cover.isEmpty() ? null : cover);
        }

        user = userRepository.save(user);
        return ResponseEntity.ok(ApiResponse.success("Cập nhật thông tin thành công", UserResponse.fromEntity(user)));
    }

    @PatchMapping("/me/language")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Cập nhật ngôn ngữ ưa thích", description = "Lưu ngôn ngữ hiển thị (vi, en, ja) gắn với tài khoản đang đăng nhập để đồng bộ giữa Web và App")
    public ResponseEntity<ApiResponse<UserResponse>> updatePreferredLanguage(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @Valid @RequestBody UpdateLanguageRequest request) {
        if (userPrincipal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(401, "Người dùng chưa đăng nhập"));
        }

        User user = userRepository.findById(userPrincipal.getId())
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        user.setPreferredLanguage(request.preferredLanguage().trim().toLowerCase());
        user = userRepository.save(user);
        return ResponseEntity.ok(ApiResponse.success("Cập nhật ngôn ngữ thành công", UserResponse.fromEntity(user)));
    }

    @PostMapping(value = "/profile/avatar", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Tải ảnh đại diện lên Cloudinary cho tài khoản hiện tại")
    public ResponseEntity<ApiResponse<UserResponse>> uploadProfileAvatar(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file) {
        if (userPrincipal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(401, "Người dùng chưa đăng nhập"));
        }

        User user = userRepository.findById(userPrincipal.getId())
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        String avatarUrl = cloudinaryService.uploadImage(file, "journeygo/avatars");
        user.setAvatarUrl(avatarUrl);
        user = userRepository.save(user);

        return ResponseEntity.ok(ApiResponse.success("Cập nhật ảnh đại diện thành công", UserResponse.fromEntity(user)));
    }

    @PostMapping("/forgot-password")
    @Operation(summary = "Quên mật khẩu - Gửi mã OTP", description = "Gửi mã OTP 6 chữ số đến email của người dùng để xác thực khôi phục mật khẩu")
    public ResponseEntity<ApiResponse<Void>> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        authService.forgotPassword(request);
        return ResponseEntity.ok(ApiResponse.success("Mã OTP khôi phục mật khẩu đã được gửi đến email của bạn", null));
    }

    @PostMapping("/verify-otp")
    @Operation(summary = "Xác thực mã OTP", description = "Kiểm tra mã OTP 6 chữ số có hợp lệ và còn hiệu lực hay không trước khi đổi mật khẩu")
    public ResponseEntity<ApiResponse<Boolean>> verifyOtp(@Valid @RequestBody VerifyOtpRequest request) {
        boolean valid = authService.verifyOtp(request);
        return ResponseEntity.ok(ApiResponse.success("Mã OTP hợp lệ", valid));
    }

    @PostMapping("/reset-password")
    @Operation(summary = "Đặt lại mật khẩu mới bằng OTP", description = "Xác thực OTP và đặt mật khẩu mới cho tài khoản (không cần đăng nhập)")
    public ResponseEntity<ApiResponse<Void>> resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ResponseEntity.ok(ApiResponse.success("Đặt lại mật khẩu thành công, vui lòng đăng nhập bằng mật khẩu mới", null));
    }

    @PostMapping("/change-password")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Đổi mật khẩu tài khoản", description = "Người dùng đang đăng nhập đổi mật khẩu tài khoản bằng mật khẩu hiện tại")
    public ResponseEntity<ApiResponse<Void>> changePassword(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @Valid @RequestBody ChangePasswordRequest request) {
        if (userPrincipal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(401, "Người dùng chưa đăng nhập"));
        }

        authService.changePassword(userPrincipal.getId(), request);
        return ResponseEntity.ok(ApiResponse.success("Đổi mật khẩu thành công", null));
    }
}
