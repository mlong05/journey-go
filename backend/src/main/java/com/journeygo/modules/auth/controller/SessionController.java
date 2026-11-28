package com.journeygo.modules.auth.controller;

import com.journeygo.common.dto.ApiResponse;
import com.journeygo.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * ⚠️ SECURITY (SESSION-01): endpoint "ping" kiểm tra phiên đăng nhập còn hiệu lực.
 *
 * <p><b>Vì sao cần?</b> Frontend chỉ phát hiện phiên bị thu hồi khi có một API request
 * trả 401. Nếu người dùng để tab nằm im (không thao tác), KHÔNG có request nào ⇒ phiên
 * cũ vẫn "sống" trên giao diện tới lúc người dùng bấm vào đâu đó.
 *
 * <p>Endpoint này cho phép client chủ động hỏi "phiên tôi còn sống không?" định kỳ
 * (heartbeat) ⇒ phiên bị đá sẽ bị phát hiện và đưa người dùng về trang đăng nhập ngay.
 *
 * <p>Trả về rất nhẹ (không query DB thêm) vì {@code JwtAuthenticationFilter} đã nạp
 * user + kiểm tra claim {@code sid} trước khi tới controller.
 */
@RestController
@RequestMapping("/api/v1/session")
@RequiredArgsConstructor
@Tag(name = "Phiên đăng nhập (Session)",
        description = "Kiểm tra nhanh phiên đăng nhập còn hiệu lực (SESSION-01)")
public class SessionController {

    @GetMapping("/ping")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Kiểm tra phiên đăng nhập còn hiệu lực",
            description = "Dùng làm heartbeat định kỳ. Nếu phiên đã bị thu hồi "
                    + "(tài khoản đăng nhập ở nơi khác) ⇒ trả 401 kèm header `X-Session-Revoked: true`.")
    public ResponseEntity<ApiResponse<Object>> ping(
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Phiên đăng nhập còn hiệu lực", null));
    }
}
