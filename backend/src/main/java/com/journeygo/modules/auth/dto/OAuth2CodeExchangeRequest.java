package com.journeygo.modules.auth.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;

/**
 * Yêu cầu đổi mã OAuth2 một lần lấy access token + refresh token.
 *
 * @param code      mã đổi một lần do backend cấp khi chuyển hướng sau đăng nhập OAuth2.
 * @param clientType ⚠️ SECURITY (SESSION-01): nền tảng client ({@code WEB} | {@code MOBILE}).
 *                  Thiếu / sai định dạng ⇒ {@code UNKNOWN} ⇒ không thu hồi phiên cũ.
 */
@Schema(description = "Đổi mã OAuth2 một lần (từ query string) lấy token")
public record OAuth2CodeExchangeRequest(

        @Schema(description = "Mã đổi một lần do backend cấp khi chuyển hướng sau đăng nhập OAuth2",
                example = "0f3c9a1b7d2e4f5a8b6c1d0e9f8a7b6c")
        @NotBlank(message = "Mã xác thực không được để trống")
        String code,

        @Schema(description = "Nền tảng client: WEB | MOBILE (mặc định UNKNOWN — không áp dụng chính sách phiên)",
                example = "WEB")
        String clientType
) {
}
