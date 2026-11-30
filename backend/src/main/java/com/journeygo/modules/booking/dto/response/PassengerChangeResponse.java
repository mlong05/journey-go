package com.journeygo.modules.booking.dto.response;

import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Builder;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * Yêu cầu / biên bản thay đổi hành khách (mô hình HEADER + ITEMS).
 *
 * <p>Header = 1 lô đổi hành khách; {@link #items()} = danh sách 1..N hành khách bị thay.
 * {@link #priceDelta()} = TỔNG chênh lệch giá của cả lô (âm = giảm giá ⇒ cần hoàn tiền).
 */
@Builder
@Schema(description = "Yêu cầu / biên bản thay đổi hành khách (lô)")
public record PassengerChangeResponse(

        @Schema(description = "ID yêu cầu") Long id,
        @Schema(description = "ID booking") Long bookingId,
        @Schema(description = "ID hành khách đại diện (hành khách đầu tiên trong lô)")
        Long passengerId,
        @Schema(description = "Họ tên hành khách đại diện") String passengerName,
        @Schema(description = "Số lượng hành khách bị thay trong lô") Integer passengerCount,
        @Schema(description = "Người gửi yêu cầu") Long requestedBy,
        @Schema(description = "Đối tác xử lý") Long processedBy,
        @Schema(description = "JSON hành khách trước khi thay đổi (hành khách đại diện)")
        String oldData,
        @Schema(description = "JSON hành khách sau khi thay đổi (hành khách đại diện)")
        String newData,
        @Schema(description = "Tổng chênh lệch giá của cả lô (âm = giảm giá)") BigDecimal priceDelta,
        @Schema(description = "Tổng chênh lệch giá của cả lô (alias của priceDelta)")
        BigDecimal totalPriceDelta,
        @Schema(description = "Lý do") String reason,
        @Schema(description = "Trạng thái: PENDING | APPROVED | REJECTED | CANCELLED")
        PassengerChangeStatus status,
        @Schema(description = "Số tài khoản nhận tiền hoàn") String bankAccountNumber,
        @Schema(description = "Tên chủ tài khoản nhận tiền hoàn") String bankAccountName,
        @Schema(description = "Tên ngân hàng") String bankName,
        @Schema(description = "Chi tiết từng hành khách bị thay") List<PassengerChangeItemResponse> items,
        @Schema(description = "Thời điểm gửi") Instant createdAt,
        @Schema(description = "Thời điểm xử lý") Instant processedAt
) {

    public static PassengerChangeResponse fromEntity(BookingPassengerChange c, String passengerName) {
        if (c == null) {
            return null;
        }
        List<BookingPassengerChangeItem> entityItems = c.getItems();
        List<PassengerChangeItemResponse> items = entityItems == null ? List.of() : entityItems.stream()
                .map(i -> PassengerChangeItemResponse.fromEntity(i,
                        i.getPassenger() != null ? i.getPassenger().getFullName() : null))
                .toList();
        return PassengerChangeResponse.builder()
                .id(c.getId())
                .bookingId(c.getBooking() != null ? c.getBooking().getId() : null)
                .passengerId(c.getPassenger() != null ? c.getPassenger().getId() : null)
                .passengerName(passengerName)
                .passengerCount(items.isEmpty() ? 1 : items.size())
                .requestedBy(c.getRequestedBy())
                .processedBy(c.getProcessedBy())
                .oldData(c.getOldData())
                .newData(c.getNewData())
                .priceDelta(c.getPriceDelta())
                .totalPriceDelta(c.getPriceDelta())
                .reason(c.getReason())
                .status(c.getStatus())
                .bankAccountNumber(c.getBankAccountNumber())
                .bankAccountName(c.getBankAccountName())
                .bankName(c.getBankName())
                .items(items)
                .createdAt(c.getCreatedAt())
                .processedAt(c.getProcessedAt())
                .build();
    }
}
