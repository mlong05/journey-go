package com.journeygo.modules.booking.dto.request;

import com.journeygo.modules.booking.entity.enums.PassengerAttendanceStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDate;

@Schema(description = "Điểm danh hàng loạt hành khách của một lịch khởi hành")
public record BulkAttendanceRequest(
        @NotNull(message = "tourId không được để trống")
        @Schema(description = "ID tour")
        Long tourId,

        @NotNull(message = "Ngày khởi hành không được để trống")
        @Schema(description = "Ngày khởi hành (yyyy-MM-dd)")
        LocalDate date,

        @NotNull(message = "Trạng thái điểm danh không được để trống")
        @Schema(description = "Trạng thái điểm danh áp dụng: PRESENT | ABSENT | UNMARKED")
        PassengerAttendanceStatus attendanceStatus
) {
}
