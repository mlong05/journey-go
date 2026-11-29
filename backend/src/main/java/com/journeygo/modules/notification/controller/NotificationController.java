package com.journeygo.modules.notification.controller;

import com.journeygo.common.dto.ApiResponse;
import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.notification.dto.NotificationResponse;
import com.journeygo.modules.notification.service.NotificationService;
import com.journeygo.modules.notification.service.SseHub;
import com.journeygo.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/notifications")
@RequiredArgsConstructor
@Slf4j
@SecurityRequirement(name = "Bearer Authentication")
@Tag(name = "Notification (Thông báo)", description = "Thông báo trong ứng dụng và luồng thời gian thực (SSE)")
public class NotificationController {

    private final NotificationService notificationService;
    private final SseHub hub;
    /** ⚠️ SECURITY (BUG-SES-03): kiểm tra phiên trước khi mở luồng SSE. */
    private final com.journeygo.security.JwtTokenProvider tokenProvider;
    /** ⚠️ SECURITY (BUG-SES-03): kiểm tra phiên trước khi mở luồng SSE. */
    private final com.journeygo.modules.auth.service.SessionService sessionService;

    @GetMapping
    @Operation(summary = "Danh sách thông báo của tôi (mới nhất trước)")
    public ResponseEntity<ApiResponse<PageResponse<NotificationResponse>>> getMine(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @ParameterObject @PageableDefault(size = 20) Pageable pageable) {
        return ResponseEntity.ok(ApiResponse.success(
                notificationService.getMine(principal.getId(), unreadOnly, pageable)));
    }

    @GetMapping("/unread-count")
    @Operation(summary = "Số thông báo chưa đọc")
    public ResponseEntity<ApiResponse<Map<String, Long>>> unreadCount(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(ApiResponse.success(Map.of("count", notificationService.unreadCount(principal.getId()))));
    }

    @PatchMapping("/{id}/read")
    @Operation(summary = "Đánh dấu một thông báo đã đọc")
    public ResponseEntity<ApiResponse<Map<String, Long>>> markRead(
            @PathVariable Long id, @AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(ApiResponse.success(Map.of("count", notificationService.markRead(id, principal.getId()))));
    }

    @PatchMapping("/read-all")
    @Operation(summary = "Đánh dấu tất cả đã đọc")
    public ResponseEntity<ApiResponse<Map<String, Long>>> markAllRead(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(ApiResponse.success(Map.of("count", notificationService.markAllRead(principal.getId()))));
    }

    /**
     * Luồng thời gian thực. Gửi kèm header {@code Authorization: Bearer ...} (web đọc bằng fetch stream,
     * không dùng EventSource vì EventSource không gửi được header). Sự kiện: {@code notification},
     * {@code unread-count}, {@code queue-changed}; dòng chú thích {@code :ping} mỗi 25 giây.
     *
     * <p>⚠️ SECURITY (BUG-SES-03): nếu phiên WEB đã bị thu hồi (đăng nhập ở nơi
     * khác) ⇒ trả 401 kèm header {@code X-Session-Revoked: true} ⇒ client biết
     * đây là "bị đá" (khác với "hết hạn") và chuyển người dùng về trang đăng nhập
     * kèm lý do, thay vì âm thầm thử lại mãi.
     */
    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Luồng thông báo thời gian thực (Server-Sent Events)")
    public SseEmitter stream(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) throws IOException {
        // ⚠️ SECURITY (BUG-SES-03): kiểm tra phiên trước khi mở luồng.
        String token = extractBearerToken(request);
        if (token != null && !isSessionStillValid(token, principal)) {
            log.warn("[SSE] Từ chối mở luồng: phiên đăng nhập đã bị thu hồi (user={})",
                    principal.getEmail());
            // `SESSION_REVOKED` ⇒ GlobalExceptionHandler gắn header `X-Session-Revoked: true`
            // ⇒ frontend biết đây là "bị đá" (khác với "hết hạn") và chuyển về Login.
            throw new com.journeygo.common.exception.AppException(
                    com.journeygo.common.exception.ErrorCode.SESSION_REVOKED);
        }

        SseEmitter emitter = hub.register(principal.getId());
        // Gửi ngay số chưa đọc: client vừa (kết nối lại) có số đúng mà không cần gọi thêm API
        emitter.send(SseEmitter.event().name(NotificationService.EVENT_UNREAD)
                .data(Map.of("count", notificationService.unreadCount(principal.getId())), MediaType.APPLICATION_JSON));
        return emitter;
    }

    /** Lấy access token từ header {@code Authorization: Bearer ...}. */
    private String extractBearerToken(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            return header.substring(7).trim();
        }
        return null;
    }

    /**
     * ⚠️ SECURITY (BUG-SES-03): token mang claim {@code sid} ⇒ so khớp
     * {@code users.web_session_id}; token MOBILE / legacy ⇒ không áp dụng.
     */
    private boolean isSessionStillValid(String token, UserPrincipal principal) {
        try {
            String tokenSessionId = tokenProvider.getSessionIdFromToken(token);
            if (tokenSessionId == null || tokenSessionId.isBlank()) {
                if (tokenProvider.getClientTypeFromToken(token)
                        == com.journeygo.modules.auth.entity.enums.ClientType.UNKNOWN) {
                    java.util.Date issuedAt = tokenProvider.getIssuedAtFromToken(token);
                    return sessionService.isLegacyTokenWithinGracePeriod(
                            issuedAt == null ? null : issuedAt.toInstant());
                }
                return true;
            }
            String currentSessionId = principal.getWebSessionId();
            return currentSessionId != null && currentSessionId.equals(tokenSessionId);
        } catch (Exception e) {
            log.warn("[SSE] Không kiểm tra được phiên: {}", e.getMessage());
            return false;
        }
    }
}
