package com.journeygo.modules.booking.dto.response;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * (BUG-REF-01) So tien RONG cua don sau khi hoan tien do DOI HANH KHACH.
 */
class BookingResponseNetAmountTest {

    private Booking bookingWithTotal(String total) {
        return Booking.builder()
                .bookingCode("JGNET001")
                .totalAmount(new BigDecimal(total))
                .discountAmount(BigDecimal.ZERO)
                .currency("VND")
                .status(BookingStatus.CONFIRMED)
                .build();
    }

    @Test
    @DisplayName("Khong co hoan doi hanh khach => netAmount bang totalAmount")
    void netAmountEqualsTotalWhenNoRefund() {
        BookingResponse res = BookingResponse.fromEntity(
                bookingWithTotal("4890000"), null, null, null, null);

        assertEquals(new BigDecimal("4890000"), res.totalAmount());
        assertEquals(BigDecimal.ZERO, res.passengerChangeRefundAmount());
        assertEquals(new BigDecimal("4890000"), res.netAmount());
    }

    @Test
    @DisplayName("Da hoan 710.000 do doi hanh khach => netAmount = 4.180.000")
    void netAmountSubtractsPassengerChangeRefund() {
        BookingResponse res = BookingResponse.fromEntity(
                bookingWithTotal("4890000"), null, null, null, new BigDecimal("710000"));

        // totalAmount giu nguyen la so tien DA CHOT luc thanh toan.
        assertEquals(new BigDecimal("4890000"), res.totalAmount());
        assertEquals(new BigDecimal("710000"), res.passengerChangeRefundAmount());
        assertEquals(new BigDecimal("4180000"), res.netAmount());
    }

    @Test
    @DisplayName("netAmount khong bao gio am")
    void netAmountNeverNegative() {
        BookingResponse res = BookingResponse.fromEntity(
                bookingWithTotal("500000"), null, null, null, new BigDecimal("710000"));

        assertEquals(BigDecimal.ZERO, res.netAmount());
    }
}
