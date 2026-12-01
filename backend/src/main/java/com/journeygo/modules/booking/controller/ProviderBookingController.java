package com.journeygo.modules.booking.controller;

import com.journeygo.common.dto.ApiResponse;
import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.booking.dto.request.BulkAttendanceRequest;
import com.journeygo.modules.booking.dto.request.UpdatePassengerAttendanceRequest;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.dto.response.ProviderDepartureResponse;
import com.journeygo.modules.booking.dto.response.ProviderPassengerChangeResponse;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.service.ProviderBookingService;
import com.journeygo.security.UserPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

/**
 * Góc nhìn đối tác (Content Provider) — xem khách hàng đã đặt tour của mình
 * và danh sách hành khách đầy đủ.
 */
@RestController
@RequestMapping("/api/v1/provider/bookings")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('CONTENT_PROVIDER', 'ADMIN')")
@SecurityRequirement(name = "Bearer Authentication")
@Tag(name = "Provider (Booking của khách)",
        description = "Đối tác xem danh sách khách đặt tour và hành khách trong nhóm")
public class ProviderBookingController {

    private final ProviderBookingService providerBookingService;

    @GetMapping
    @Operation(summary = "Danh sách khách đã đặt tour của các tour tôi tạo",
            description = "Lọc tuỳ chọn theo tourId, ngày khởi hành (date) và trạng thái (status, nhiều giá trị). "
                    + "⚠️ Chỉ trả đơn ĐÃ THANH TOÁN (CONFIRMED/COMPLETED) và KHÔNG bị hoàn tiền — "
                    + "đây là danh sách khách tham gia để đối tác quản lý chuyến đi.")
    public ResponseEntity<ApiResponse<PageResponse<BookingResponse>>> list(
            @RequestParam(required = false) Long tourId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) List<BookingStatus> status,
            @ParameterObject @PageableDefault(page = 0, size = 20, sort = "createdAt",
                    direction = Sort.Direction.DESC) Pageable pageable,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách booking thành công",
                providerBookingService.listProviderBookings(userPrincipal.getId(), tourId, date, status, pageable)));
    }

    @GetMapping("/departures")
    @Operation(summary = "Lịch khởi hành (tour × ngày) kèm số khách đã đăng ký và tiến độ điểm danh",
            description = "scope = ONGOING (mặc định) | UPCOMING | ENDED (hoặc PAST) | ALL; from/to ghi đè khoảng ngày. "
                    + "Mặc định chỉ trả ngày đã có đơn; includeEmpty=true trả cả slot chưa có ai đặt. "
                    + "Khách đã đăng ký = đơn CONFIRMED/COMPLETED KHÔNG bị hoàn tiền; "
                    + "đơn PENDING_PAYMENT tính riêng là đang giữ chỗ.")
    public ResponseEntity<ApiResponse<PageResponse<ProviderDepartureResponse>>> departures(
            @RequestParam(required = false) Long tourId,
            @RequestParam(required = false) ProviderBookingService.DepartureScope scope,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "false") boolean includeEmpty,
            @ParameterObject @PageableDefault(page = 0, size = 20) Pageable pageable,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Lấy lịch khởi hành thành công",
                providerBookingService.listDepartures(userPrincipal.getId(), tourId, scope, from, to,
                        includeEmpty, pageable)));
    }

    @PatchMapping("/{bookingId}/passengers/{passengerId}/attendance")
    @Operation(summary = "Điểm danh hành khách (Có mặt / Vắng mặt)",
            description = "Chỉ cho phép khi chuyến đi đang tiến hành (date <= today <= endDate), "
                    + "thuộc tour của đối tác và hành khách đang hoạt động.")
    public ResponseEntity<ApiResponse<BookingPassengerResponse>> updatePassengerAttendance(
            @PathVariable Long bookingId,
            @PathVariable Long passengerId,
            @Valid @RequestBody UpdatePassengerAttendanceRequest request,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Cập nhật điểm danh thành công",
                providerBookingService.updatePassengerAttendance(
                        userPrincipal.getId(), bookingId, passengerId, request.attendanceStatus())));
    }

    @PatchMapping("/departures/attendance/bulk")
    @Operation(summary = "Điểm danh hàng loạt hành khách của một lịch khởi hành",
            description = "Cập nhật trạng thái điểm danh cho toàn bộ hành khách hợp lệ của (tourId × date) "
                    + "khi chuyến đi đang tiến hành.")
    public ResponseEntity<ApiResponse<java.util.Map<String, Integer>>> bulkUpdateAttendance(
            @Valid @RequestBody BulkAttendanceRequest request,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        int updatedCount = providerBookingService.bulkUpdateDepartureAttendance(
                userPrincipal.getId(), request.tourId(), request.date(), request.attendanceStatus());
        return ResponseEntity.ok(ApiResponse.success("Cập nhật điểm danh hàng loạt thành công",
                java.util.Map.of("updatedCount", updatedCount)));
    }

    @GetMapping("/{bookingId}")
    @Operation(summary = "Chi tiết booking kèm danh sách hành khách")
    public ResponseEntity<ApiResponse<BookingResponse>> getById(
            @PathVariable Long bookingId,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Lấy thông tin booking thành công",
                providerBookingService.getProviderBooking(bookingId, userPrincipal.getId())));
    }

    /**
     * Danh sách yêu cầu đổi hành khách của các tour do đối tác tạo.
     *
     * <p>Đây là màn "xét duyệt" riêng: trước đây đối tác phải mở từng đơn ở tab
     * "Theo đơn" mới thấy yêu cầu đổi hành khách ⇒ dễ bỏ sót yêu cầu đang chờ.
     *
     * @param status lọc theo trạng thái (PENDING | APPROVED | REJECTED | CANCELLED);
     *              bỏ trống ⇒ trả tất cả
     * @param tourId lọc theo tour (bỏ trống ⇒ tất cả tour của đối tác)
     */
    @GetMapping("/change-requests")
    @Operation(summary = "Yêu cầu đổi hành khách của các tour tôi tạo",
            description = "Dùng cho màn xét duyệt yêu cầu đổi hành khách. "
                    + "Mặc định trả tất cả trạng thái; lọc status=PENDING để xem việc đang chờ. "
                    + "Chỉ trả yêu cầu thuộc tour do chính đối tác tạo.")
    public ResponseEntity<ApiResponse<PageResponse<ProviderPassengerChangeResponse>>> listChangeRequests(
            @RequestParam(required = false) PassengerChangeStatus status,
            @RequestParam(required = false) Long tourId,
            @ParameterObject @PageableDefault(page = 0, size = 20, sort = "createdAt",
                    direction = Sort.Direction.DESC) Pageable pageable,
            @AuthenticationPrincipal UserPrincipal userPrincipal) {
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách yêu cầu đổi hành khách thành công",
                providerBookingService.listPassengerChanges(userPrincipal.getId(), status, tourId, pageable)));
    }
}
