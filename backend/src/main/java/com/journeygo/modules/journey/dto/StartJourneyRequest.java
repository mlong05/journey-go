package com.journeygo.modules.journey.dto;

import jakarta.validation.constraints.NotNull;

/**
 * Yêu cầu bắt đầu hành trình.
 *
 * <p>⚠️ {@code bookingId} là BẮT BUỘC: hành trình chỉ mở được từ một đơn đặt tour đã thanh toán.
 * Trước đây {@code bookingId} có thể để trống ⇒ khi đó {@code assertJourneyAllowed} không được
 * gọi ⇒ du khách mở được hành trình của một tour mình chưa mua (và không trả tiền).
 */
public record StartJourneyRequest(
        @NotNull(message = "bookingId không được để trống — hành trình chỉ mở từ đơn đặt tour đã thanh toán")
        Long bookingId,
        @NotNull(message = "tourId không được để trống")
        Long tourId
) {
}
