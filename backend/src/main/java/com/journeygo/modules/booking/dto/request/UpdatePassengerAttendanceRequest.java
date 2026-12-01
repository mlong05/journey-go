package com.journeygo.modules.booking.dto.request;

import com.journeygo.modules.booking.entity.enums.PassengerAttendanceStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;

@Schema(description = "Cập nhật trạng thái điểm danh của một hành khách")
public record UpdatePassengerAttendanceRequest(
        @NotNull(message = "Trạng thái điểm danh không được để trống")
        @Schema(description = "Trạng thái điểm danh: PRESENT | ABSENT | UNMARKED")
        PassengerAttendanceStatus attendanceStatus
) {
}
