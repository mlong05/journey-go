package com.journeygo.modules.booking.dto.response;

import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.tour.entity.GuestType;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;

/**
 * Chi tiết một hành khách bị thay đổi trong lô yêu cầu.
 */
@Builder
@Schema(description = "Chi tiết một hành khách bị thay trong lô đổi hành khách")
public record PassengerChangeItemResponse(

        @Schema(description = "ID item") Long id,
        @Schema(description = "ID hành khách bị thay thế") Long passengerId,
        @Schema(description = "Họ tên hành khách bị thay thế") String passengerName,
        @Schema(description = "JSON hành khách trước khi thay đổi") String oldData,
        @Schema(description = "JSON hành khách sau khi thay đổi") String newData,
        @Schema(description = "Chênh lệch giá của riêng item này") BigDecimal priceDelta
) {

    public static PassengerChangeItemResponse fromEntity(BookingPassengerChangeItem item, String passengerName) {
        if (item == null) {
            return null;
        }
        return PassengerChangeItemResponse.builder()
                .id(item.getId())
                .passengerId(item.getPassenger() != null ? item.getPassenger().getId() : null)
                .passengerName(passengerName)
                .oldData(item.getOldData())
                .newData(item.getNewData())
                .priceDelta(item.getPriceDelta())
                .build();
    }

    /**
     * Loại khách của hành khách MỚI (đọc từ JSON {@code newData}).
     *
     * <p>Trả về {@code null} nếu dữ liệu không hợp lệ.
     */
    public GuestType newGuestType() {
        if (newData == null) {
            return null;
        }
        try {
            var node = new ObjectMapper().readTree(newData);
            String value = node.path("guestType").asText(null);
            return value == null ? null : GuestType.valueOf(value);
        } catch (Exception e) {
            return null;
        }
    }
}
