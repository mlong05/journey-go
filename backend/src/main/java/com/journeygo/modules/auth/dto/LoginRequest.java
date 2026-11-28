package com.journeygo.modules.auth.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu đăng nhập.
 *
 * @param email    email người dùng.
 * @param password mật khẩu.
 * @param clientType ⚠️ SECURITY (SESSION-01): nền tảng client đang đăng nhập
 *                  ({@code WEB} | {@code MOBILE}).
 *                  <p>Chỉ {@code WEB} mới chịu chính sách "1 tài khoản chỉ 1 phiên Web".
 *                  Thiếu / sai định dạng ⇒ coi như {@code UNKNOWN} ⇒ KHÔNG thu hồi
 *                  phiên cũ (fail-safe, không đá phiên người dùng oan).
 */
@Schema(description = "Yêu cầu đăng nhập")
public record LoginRequest(
        @Schema(description = "Email người dùng", example = "user@journeygo.com")
        @NotBlank(message = "Email không được để trống")
        @Email(message = "Email không đúng định dạng")
        String email,

        @Schema(description = "Mật khẩu", example = "Password123@")
        @NotBlank(message = "Mật khẩu không được để trống")
        @Size(min = 6, message = "Mật khẩu phải có tối thiểu 6 ký tự")
        String password,

        @Schema(description = "Nền tảng client: WEB | MOBILE (mặc định UNKNOWN — không áp dụng chính sách phiên)",
                example = "WEB")
        String clientType
) {
}
