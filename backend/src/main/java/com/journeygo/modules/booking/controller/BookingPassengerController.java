package com.journeygo.modules.booking.controller;

import com.journeygo.common.dto.ApiResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.BatchChangePassengerRequest;
import com.journeygo.modules.booking.dto.request.ChangePassengerRequest;
import com.journeygo.modules.booking.dto.request.SendMessageRequest;
import com.journeygo.modules.booking.dto.response.BookingMessagePageResponse;
import com.journeygo.modules.booking.dto.response.BookingMessageResponse;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.dto.response.InvitationResponse;
import com.journeygo.modules.booking.dto.response.PassengerChangeResponse;
import com.journeygo.modules.booking.dto.response.PendingInvitationResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.service.BookingChatService;
import com.journeygo.modules.booking.service.BookingInvitationNotificationService;
import com.journeygo.modules.booking.service.BookingInvitationService;
import com.journeygo.modules.booking.service.BookingPassengerChangeService;
import com.journeygo.modules.booking.service.BookingService;
import com.journeygo.modules.tour.service.TourTranslationService;
import com.journeygo.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * API quản lý hành khách trong Booking:
 * lời mời (Tour Invitation), yêu cầu thay đổi hành khách và khung chat hỗ trợ.
 */
@RestController
@RequestMapping("/api/v1/bookings")
@RequiredArgsConstructor
@Tag(name = "Booking (Hành khách & Lời mời)",
        description = "Mời hành khách, thay đổi hành khách, chat hỗ trợ trong booking")
public class BookingPassengerController {

    private final BookingService bookingService;
    private final BookingInvitationService invitationService;
    private final BookingInvitationNotificationService invitationNotificationService;
    private final BookingPassengerChangeService changeService;
    private final BookingChatService chatService;
    private final BookingPassengerRepository passengerRepository;
    private final BookingPassengerChangeRepository changeRepository;
    private final TourTranslationService tourTranslationService;

    // ── Hành khách ───────────────────────────────────────────────────────────

    @GetMapping("/{bookingId}/passengers")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Danh sách hành khách trong booking",
            description = "Hành khách được mời chỉ thấy thông tin cá nhân của chính mình; "
                    + "thông tin của hành khách khác bị ẩn.")
    public ResponseEntity<ApiResponse<List<BookingPassengerResponse>>> listPassengers(
            @PathVariable Long bookingId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        boolean isAdmin = isAdmin(userPrincipal);
        boolean isProvider = isTourProvider(booking, userPrincipal.getId());
        if (!isAdmin) {
            // ⚠️ BUG-BIZ-06: cho phép xem TRƯỚC khi xác nhận lời mời (xem thông tin tour).
            requireViewAccess(booking, userPrincipal.getId(), userPrincipal.getEmail());
        }
        // Admin và đối tác sở hữu tour được xem đầy đủ PII (CCCD, ngày sinh, email) để vận hành & đối chiếu.
        BookingResponse detail = bookingService.buildResponse(booking, userPrincipal.getId(), isAdmin || isProvider);
        List<BookingPassengerResponse> passengers =
                detail.passengers() != null ? detail.passengers() : List.of();
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách hành khách thành công", passengers));
    }

    // ── Lời mời ──────────────────────────────────────────────────────────────

    @PostMapping("/{bookingId}/passengers/{passengerId}/invitations")
    @PreAuthorize("hasAnyRole('TOURIST', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Gửi lời mời tham gia tour cho một hành khách",
            description = "Chỉ người đặt tour được gửi lời mời. Lời mời hết hạn sau 24 giờ, "
                    + "chỉ dùng được một lần và bị thu hồi khi booking bị hủy.")
    public ResponseEntity<ApiResponse<InvitationResponse>> invite(
            @PathVariable Long bookingId,
            @PathVariable Long passengerId,
            @RequestParam(required = false) String email,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireOwner(booking, userPrincipal.getId());
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success("Đã gửi lời mời",
                invitationService.invite(booking, passengerId, userPrincipal.getId(), email)));
    }

    @GetMapping("/invitations/{token}")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Xem thông tin lời mời (trước khi xác nhận)")
    public ResponseEntity<ApiResponse<InvitationResponse>> previewInvitation(@PathVariable String token) {
        return ResponseEntity.ok(ApiResponse.success("Lấy thông tin lời mời thành công",
                invitationService.preview(token)));
    }

    @PostMapping("/invitations/{token}/accept")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Xác nhận lời mời tham gia tour",
            description = "Email đang đăng nhập phải trùng email được mời. Xác nhận một lần duy nhất.")
    public ResponseEntity<ApiResponse<InvitationResponse>> acceptInvitation(
            @PathVariable String token,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Xác nhận lời mời thành công",
                invitationService.accept(token, userPrincipal.getId())));
    }

    // ── Lời mời trong app (không cần deep link) ───────────────────────────────
    //
    // ⚠️ Đường dẫn cố tình KHÁC `/invitations/{token}` (đang public) để không bị
    // matcher `/api/v1/bookings/invitations/*` mở ra ngoài — endpoint này phải
    // yêu cầu đăng nhập.

    @GetMapping("/my-invitations")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Các lời mời tham gia tour đang chờ tôi xác nhận",
            description = "Dùng khi người dùng đăng nhập/đăng ký bằng email đã được gửi lời mời: "
                    + "lời mời sẽ hiện trong trung tâm thông báo của app và có thể xác nhận tại đây. "
                    + "Lần gọi này cũng tạo thông báo cho các lời mời chưa được báo trước đó.")
    public ResponseEntity<ApiResponse<List<PendingInvitationResponse>>> listMyPendingInvitations(
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        String email = userPrincipal.getEmail();
        // Đồng bộ thông báo cho các lời mời chưa từng báo (VD: lời mời gửi sau lần đăng nhập).
        invitationNotificationService.notifyPendingInvitations(userPrincipal.getId(), email);
        List<PendingInvitationResponse> list = invitationNotificationService.listPending(userPrincipal.getId(), email);
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách lời mời thành công",
                tourTranslationService.localizePendingInvitations(list, LocaleContextHolder.getLocale())));
    }

    @PostMapping("/my-invitations/{invitationId}/confirm")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Xác nhận lời mời tham gia tour trong app",
            description = "Xác nhận bằng ID lời mời (từ thông báo trong app) — không cần deep link. "
                    + "Email đang đăng nhập phải trùng email được mời. "
                    + "Sau khi xác nhận, hành khách được liên kết với tài khoản và có quyền xem booking.")
    public ResponseEntity<ApiResponse<InvitationResponse>> confirmInvitation(
            @PathVariable Long invitationId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Xác nhận lời mời thành công",
                invitationService.acceptById(invitationId, userPrincipal.getId())));
    }

    // ── Thay đổi hành khách ──────────────────────────────────────────────────

    @PostMapping("/{bookingId}/change-requests")
    @PreAuthorize("hasAnyRole('TOURIST', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Gửi yêu cầu đổi NHIỀU hành khách trong một lô",
            description = "Chỉ người đặt tour được gửi yêu cầu. Gửi 1..N hành khách cùng lúc. "
                    + "Loại khách luôn được server tính lại từ ngày sinh. "
                    + "Yêu cầu làm TĂNG giá sẽ bị từ chối ngay; yêu cầu làm GIẢM giá yêu cầu "
                    + "cung cấp số tài khoản ngân hàng nhận tiền hoàn.")
    public ResponseEntity<ApiResponse<PassengerChangeResponse>> requestBatchChange(
            @PathVariable Long bookingId,
            @Valid @RequestBody BatchChangePassengerRequest request,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success("Đã gửu yêu cầu thay đổi hành khách",
                changeService.requestBatchChange(booking, userPrincipal.getId(), request)));
    }

    @PostMapping("/{bookingId}/passengers/{passengerId}/change-requests")
    @PreAuthorize("hasAnyRole('TOURIST', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Gửi yêu cầu thay đổi hành khách (một hành khách)",
            description = "Endpoint tương thích ngược — tương đương gửi lô 1 hành khách. "
                    + "Đối tác duyệt/từ chối sau đó.")
    public ResponseEntity<ApiResponse<PassengerChangeResponse>> requestChange(
            @PathVariable Long bookingId,
            @PathVariable Long passengerId,
            @Valid @RequestBody ChangePassengerRequest request,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success("Đã gửi yêu cầu thay đổi hành khách",
                changeService.requestChange(booking, passengerId, userPrincipal.getId(), request)));
    }

    @DeleteMapping("/{bookingId}/change-requests/{changeId}")
    @PreAuthorize("hasAnyRole('TOURIST', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Khách tự hủy yêu cầu đổi hành khách",
            description = "Chỉ người đặt tour được hủy và chỉ khi yêu cầu còn ở trạng thái PENDING.")
    public ResponseEntity<ApiResponse<PassengerChangeResponse>> cancelChange(
            @PathVariable Long bookingId,
            @PathVariable Long changeId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        BookingPassengerChange change = findChange(bookingId, changeId);
        return ResponseEntity.ok(ApiResponse.success("Đã hủy yêu cầu thay đổi hành khách",
                changeService.cancel(booking, change, userPrincipal.getId())));
    }

    @GetMapping("/{bookingId}/change-requests")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Lịch sử yêu cầu thay đổi hành khách của booking")
    public ResponseEntity<ApiResponse<List<PassengerChangeResponse>>> listChanges(
            @PathVariable Long bookingId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        boolean isAdmin = isAdmin(userPrincipal);
        boolean isOwner = booking.getTourist() != null && booking.getTourist().getId().equals(userPrincipal.getId());
        boolean isProvider = isTourProvider(booking, userPrincipal.getId());
        if (!isAdmin && !isOwner && !isProvider) {
            // Khách được mời vẫn có quyền truy cập booking nhưng KHÔNG được xem PII hành khách khác
            // và số tài khoản ngân hàng hoàn tiền của chủ đơn trong lịch sử đổi hành khách.
            requireAccess(booking, userPrincipal.getId());
            return ResponseEntity.ok(ApiResponse.success("Lấy lịch sử thay đổi hành khách thành công", List.of()));
        }
        return ResponseEntity.ok(ApiResponse.success("Lấy lịch sử thay đổi hành khách thành công",
                changeService.listChanges(bookingId)));
    }

    @PostMapping("/{bookingId}/change-requests/{changeId}/approve")
    @PreAuthorize("hasAnyRole('CONTENT_PROVIDER', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Đối tác duyệt yêu cầu thay đổi hành khách",
            description = "Chỉ đối tác sở hữu tour mới được xử lý. Nếu chênh lệch giá khác 0, "
                    + "đối tác phải xác nhận đã xử lý phần chênh lệch.")
    public ResponseEntity<ApiResponse<PassengerChangeResponse>> approveChange(
            @PathVariable Long bookingId,
            @PathVariable Long changeId,
            @RequestParam(defaultValue = "false") boolean acceptPriceDifference,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireTourProvider(booking, userPrincipal.getId());
        BookingPassengerChange change = findChange(bookingId, changeId);
        return ResponseEntity.ok(ApiResponse.success("Đã duyệt yêu cầu thay đổi hành khách",
                changeService.approve(change, userPrincipal.getId(), acceptPriceDifference)));
    }

    @PostMapping("/{bookingId}/change-requests/{changeId}/reject")
    @PreAuthorize("hasAnyRole('CONTENT_PROVIDER', 'ADMIN')")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Đối tác từ chối yêu cầu thay đổi hành khách")
    public ResponseEntity<ApiResponse<PassengerChangeResponse>> rejectChange(
            @PathVariable Long bookingId,
            @PathVariable Long changeId,
            @RequestParam(required = false) String reason,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireTourProvider(booking, userPrincipal.getId());
        BookingPassengerChange change = findChange(bookingId, changeId);
        return ResponseEntity.ok(ApiResponse.success("Đã từ chối yêu cầu thay đổi hành khách",
                changeService.reject(change, userPrincipal.getId(), reason)));
    }

    // ── Chat hỗ trợ ──────────────────────────────────────────────────────────

    @GetMapping("/{bookingId}/messages")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Danh sách tin nhắn hỗ trợ của booking")
    public ResponseEntity<ApiResponse<List<BookingMessageResponse>>> listMessages(
            @PathVariable Long bookingId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireAccess(booking, userPrincipal.getId());
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách tin nhắn thành công",
                chatService.list(booking, userPrincipal.getId())));
    }

    @PostMapping("/{bookingId}/messages")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Gửi tin nhắn hỗ trợ trong booking")
    public ResponseEntity<ApiResponse<BookingMessageResponse>> sendMessage(
            @PathVariable Long bookingId,
            @Valid @RequestBody SendMessageRequest request,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireAccess(booking, userPrincipal.getId());
        BookingMessageResponse response = chatService.send(booking, userPrincipal.getId(), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success("Đã gửi tin nhắn", response));
    }

    /**
     * Trang tin nhắn MỚI NHẤT của booking — phân trang kiểu "cuộn lên để load thêm".
     *
     * <p>⚠️ Mặc định chỉ trả về 10 tin MỚI NHẤT ⇒ mở khung chat không phải tải cả
     * lịch sử. Muốn xem tin cũ hơn thì gọi lại với {@code beforeId} =
     * {@code nextCursor} của lần trước.
     *
     * @param limit     số tin mỗi trang (mặc định 10, tối đa 100)
     * @param beforeId  id tin cũ nhất đã tải — lấy tin có id nhỏ hơn (null = mới nhất)
     */
    @GetMapping("/{bookingId}/messages/page")
    @SecurityRequirement(name = "Bearer Authentication")
    @Operation(summary = "Trang tin nhắn mới nhất của booking (cuộn lên để load thêm)",
            description = "Mặc định 10 tin mới nhất. Dùng nextCursor làm tham số 'beforeId' "
                    + "để tải tiếp lịch sử cũ.")
    public ResponseEntity<ApiResponse<BookingMessagePageResponse>> listMessagesPage(
            @PathVariable Long bookingId,
            @RequestParam(defaultValue = "10") int limit,
            @RequestParam(required = false) Long beforeId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        Booking booking = bookingService.findOrThrow(bookingId);
        requireAccess(booking, userPrincipal.getId());
        return ResponseEntity.ok(ApiResponse.success("Lấy trang tin nhắn thành công",
                chatService.listPage(booking, userPrincipal.getId(), limit, beforeId)));
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private BookingPassengerChange findChange(Long bookingId, Long changeId) {
        // ⚠️ Phải nạp SẴN `items` (collection lazy) — nếu dùng `findById` thì
        // `change.getItems()` trong service sẽ ném LazyInitializationException
        // ("could not initialize proxy - no Session").
        BookingPassengerChange change = changeRepository.findByIdWithRelations(changeId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_FOUND));
        if (change.getBooking() == null || !change.getBooking().getId().equals(bookingId)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_FOUND);
        }
        return change;
    }

    /** Người đặt tour — quyền quản lý booking. */
    private void requireOwner(Booking booking, Long userId) {
        if (booking.getTourist() == null || !booking.getTourist().getId().equals(userId)) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Chỉ người đặt tour mới được thực hiện thao tác này");
        }
    }

    /** Kiểm tra quyền ADMIN từ UserPrincipal. */
    private boolean isAdmin(UserPrincipal principal) {
        return principal != null && principal.getAuthorities() != null
                && principal.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }

    /** Kiểm tra caller có phải đối tác sở hữu tour của booking hay không. */
    private boolean isTourProvider(Booking booking, Long userId) {
        return userId != null && booking.getTour() != null && booking.getTour().getCreatedBy() != null
                && booking.getTour().getCreatedBy().getId().equals(userId);
    }

    /** Đối tác sở hữu tour. */
    private void requireTourProvider(Booking booking, Long userId) {
        if (!isTourProvider(booking, userId)) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Chỉ đối tác sở hữu tour mới được thực hiện thao tác này");
        }
    }

    /** Người đặt, đối tác sở hữu tour, hoặc hành khách đã liên kết tài khoản. */
    private void requireAccess(Booking booking, Long userId) {
        if (!chatService.canAccess(booking, userId)) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Bạn không có quyền truy cập thông tin của booking này");
        }
    }

    /**
     * Quyền XEM thông tin booking ở chế độ XEM TRƯỚC (read-only).
     *
     * <p>⚠️ BUG-BIZ-06: nút "Xem đơn" ở màn "Lời mời tham gia tour" phải xem được thông tin
     * tour TRƯỚC khi bấm "Xác nhận tham gia" (chỉ xem — không mua / thanh toán / hủy).
     *
     * <p>⇒ Người đang đăng nhập có lời mời còn hiệu lực cho booking này (đúng email) được
     * xem danh sách hành khách (PII của người khác vẫn bị che).
     */
    private void requireViewAccess(Booking booking, Long userId, String userEmail) {
        if (chatService.canAccess(booking, userId)) return;
        if (invitationService.hasUsablePendingInvitation(booking.getId(), userEmail)) return;
        throw new AppException(ErrorCode.UNAUTHORIZED,
                "Bạn không có quyền truy cập thông tin của booking này");
    }

    /** Danh sách hành khách chỉ hiển thị hành khách còn hiệu lực. */
    private List<BookingPassenger> activeOnly(List<BookingPassenger> passengers) {
        return passengers.stream()
                .filter(p -> p.getStatus() == BookingPassengerStatus.ACTIVE)
                .toList();
    }

    /** Yêu cầu thay đổi đang chờ xử lý. */
    private boolean hasPendingChange(Long bookingId) {
        return changeRepository
                .findByBooking_IdAndStatusOrderByCreatedAtDesc(bookingId, PassengerChangeStatus.PENDING)
                .stream()
                .findAny()
                .isPresent();
    }
}
