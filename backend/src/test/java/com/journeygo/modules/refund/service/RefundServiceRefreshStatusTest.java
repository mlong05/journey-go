package com.journeygo.modules.refund.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.payment.service.VnPayClient;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundMethod;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundAuditLogRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.user.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Batch 0.3.2 — {@code refreshStatus} phải truy vấn ĐÚNG giao dịch HOÀN.
 *
 * <p>Trước đây luôn truy vấn theo {@code payment.getVnpTransactionNo()} ⇒ trả về trạng
 * thái giao dịch THANH TOÁN (luôn 00/00) ⇒ hệ thống đánh dấu REFUNDED giả.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServiceRefreshStatusTest {

    @Mock
    private RefundRequestRepository refundRepository;
    @Mock
    private RefundAuditLogRepository auditLogRepository;
    @Mock
    private PaymentRepository paymentRepository;
    @Mock
    private BookingRepository bookingRepository;
    @Mock
    private BookingPassengerRepository passengerRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private VnPayClient vnPayClient;
    @Mock
    private FinanceProperties financeProperties;
    @Mock
    private ApplicationEventPublisher eventPublisher;
    @Mock
    private RefundReasonConfigService reasonConfig;

    private RefundService refundService;
    private NotificationPublisher notifications;

    private static final Long REFUND_ID = 5L;
    private static final String PAY_TXN_NO = "PAY-TXN-NO";
    private static final String REFUND_TXN_NO = "REFUND-TXN-NO";

    @BeforeEach
    void setUp() {
        notifications = new NotificationPublisher(eventPublisher);
        refundService = new RefundService(
                refundRepository, auditLogRepository, paymentRepository, bookingRepository,
                passengerRepository, userRepository, vnPayClient, financeProperties,
                eventPublisher, notifications, reasonConfig, new ObjectMapper());
        when(vnPayClient.formatDate(any())).thenReturn("20261127120000");
    }

    private Payment payment() {
        Booking booking = Booking.builder().build();
        booking.setId(100L);
        Payment p = Payment.builder()
                .amount(new BigDecimal("1000000"))
                .txnRef("TXN-1")
                .vnpTransactionNo(PAY_TXN_NO)
                .build();
        p.setId(10L);
        p.setBooking(booking);
        p.setCreatedAt(Instant.now());
        return p;
    }

    private RefundRequest pendingRefund(String refundTxnNo, String responseCode) {
        RefundRequest r = RefundRequest.builder()
                .refundCode("RF5")
                .payment(payment())
                .status(RefundStatus.VNPAY_PROCESSING)
                .method(RefundMethod.VNPAY_API)
                .approvedAmount(new BigDecimal("1000000"))
                .vnpTxnRef("TXN-1")
                .vnpTransactionNo(refundTxnNo)
                .vnpResponseCode(responseCode)
                .vnpRequestedAt(Instant.now())
                .build();
        r.setId(REFUND_ID);
        r.setCreatedAt(Instant.now());
        return r;
    }

    @Test
    @DisplayName("0.3.2: truy vấn theo mã giao dịch HOÀN (không phải giao dịch thanh toán gốc)")
    void queriesRefundTransactionNotPayment() {
        RefundRequest refund = pendingRefund(REFUND_TXN_NO, "00");
        when(refundRepository.findByIdForUpdate(REFUND_ID)).thenReturn(Optional.of(refund));

        Map<String, String> response = new HashMap<>();
        response.put("vnp_ResponseCode", "00");
        response.put("vnp_TransactionStatus", "00");
        response.put("vnp_TransactionNo", REFUND_TXN_NO);
        when(vnPayClient.queryTransaction(anyString(), anyString(), anyString(), anyString(), isNull()))
                .thenReturn(response);

        var result = refundService.refreshStatus(REFUND_ID);

        // Đã truy vấn đúng mã giao dịch HOÀN
        verify(vnPayClient).queryTransaction(eq("TXN-1"), eq(REFUND_TXN_NO), anyString(), anyString(), isNull());
        // Yêu cầu hoàn thành công ⇒ chuyển REFUNDED
        assertEquals(RefundStatus.REFUNDED, result.status());
        assertEquals("00", result.vnpResponseCode());
        assertEquals("00", result.vnpTransactionStatus());
    }

    @Test
    @DisplayName("0.3.2: truy vấn giao dịch thanh toán gốc KHÔNG được dùng để đánh dấu REFUNDED giả")
    void doesNotMarkRefundedBasedOnOriginalPaymentTransaction() {
        // Chưa có mã giao dịch hoàn riêng ⇒ truy vấn theo giao dịch thanh toán gốc
        RefundRequest refund = pendingRefund(null, "00");
        when(refundRepository.findByIdForUpdate(REFUND_ID)).thenReturn(Optional.of(refund));

        Map<String, String> response = new HashMap<>();
        // Giao dịch thanh toán gốc luôn 00/00 vì khách đã trả
        response.put("vnp_ResponseCode", "00");
        response.put("vnp_TransactionStatus", "00");
        response.put("vnp_TransactionNo", PAY_TXN_NO);
        when(vnPayClient.queryTransaction(anyString(), anyString(), anyString(), anyString(), isNull()))
                .thenReturn(response);

        var result = refundService.refreshStatus(REFUND_ID);

        verify(vnPayClient).queryTransaction(eq("TXN-1"), eq(PAY_TXN_NO), anyString(), anyString(), isNull());
        // Không được đánh dấu REFUNDED chỉ vì giao dịch thanh toán gốc thành công
        assertEquals(RefundStatus.VNPAY_PROCESSING, result.status());
    }

    @Test
    @DisplayName("0.3.2: kết quả giao dịch HOÀN với trạng thái 09 ⇒ đánh dấu FAILED")
    void refundTransactionRejected_marksFailed() {
        RefundRequest refund = pendingRefund(REFUND_TXN_NO, "00");
        when(refundRepository.findByIdForUpdate(REFUND_ID)).thenReturn(Optional.of(refund));

        Map<String, String> response = new HashMap<>();
        response.put("vnp_ResponseCode", "00");
        response.put("vnp_TransactionStatus", "09");
        response.put("vnp_TransactionNo", REFUND_TXN_NO);
        when(vnPayClient.queryTransaction(anyString(), anyString(), anyString(), anyString(), isNull()))
                .thenReturn(response);

        var result = refundService.refreshStatus(REFUND_ID);

        assertEquals(RefundStatus.FAILED, result.status());
        assertEquals("09", result.vnpTransactionStatus());
    }

    /**
     * ⚠️ SECURITY (BUG-FIN-03): lệnh refund gửi đi bị TIMEOUT ⇒
     * {@code vnpResponseCode} trong DB vẫn là {@code null}, trạng thái
     * {@code VNPAY_PROCESSING}. Nhưng VNPay đã xử lý hoàn tiền THÀNH CÔNG.
     *
     * <p>TRƯỚC đây {@code refreshStatus} kiểm tra biến CŨ (đọc từ DB trước khi
     * cập nhật) ⇒ luôn thấy {@code null} ⇒ rơi vào nhánh "vẫn đang xử lý" ⇒ đơn
     * hoàn tiền KẸT VĨNH VIỄN ở {@code VNPAY_PROCESSING} dù tiền đã về tài khoản.
     *
     * <p>⇒ Sau khi sửa: kết quả truy vấn "00" là nguồn sự thật ⇒ chuyển
     * {@code REFUNDED}.
     */
    @Test
    @DisplayName("BUG-FIN-03: vnpResponseCode cũ = null nhưng truy vấn trả 00 ⇒ phải chuyển REFUNDED")
    void nullPreviousResponseCode_withAuthoritativeSuccess_marksRefunded() {
        // Lệnh refund gửi đi bị timeout ⇒ chưa có mã phản hồi nào trong DB.
        RefundRequest refund = pendingRefund(REFUND_TXN_NO, null);
        assertNull(refund.getVnpResponseCode());

        when(refundRepository.findByIdForUpdate(REFUND_ID)).thenReturn(Optional.of(refund));

        Map<String, String> response = new HashMap<>();
        response.put("vnp_ResponseCode", "00");
        response.put("vnp_TransactionStatus", "00");
        response.put("vnp_TransactionNo", REFUND_TXN_NO);
        when(vnPayClient.queryTransaction(anyString(), anyString(), anyString(), anyString(), isNull()))
                .thenReturn(response);

        var result = refundService.refreshStatus(REFUND_ID);

        assertEquals(RefundStatus.REFUNDED, result.status());
        assertEquals("00", result.vnpResponseCode());
        assertEquals("00", result.vnpTransactionStatus());
    }

    /**
     * ⚠️ SECURITY (BUG-FIN-03): kết quả truy vấn KHÔNG phải "00" ⇒ vẫn phải giữ
     * {@code VNPAY_PROCESSING} (không được đánh dấu hoàn xong giả).
     */
    @Test
    @DisplayName("BUG-FIN-03: truy vấn trả mã lỗi ⇒ vẫn giữ VNPAY_PROCESSING")
    void nonAuthoritativeQuery_keepsProcessing() {
        RefundRequest refund = pendingRefund(REFUND_TXN_NO, null);
        when(refundRepository.findByIdForUpdate(REFUND_ID)).thenReturn(Optional.of(refund));

        Map<String, String> response = new HashMap<>();
        response.put("vnp_ResponseCode", "99");
        response.put("vnp_TransactionStatus", "05");
        response.put("vnp_TransactionNo", REFUND_TXN_NO);
        when(vnPayClient.queryTransaction(anyString(), anyString(), anyString(), anyString(), isNull()))
                .thenReturn(response);

        var result = refundService.refreshStatus(REFUND_ID);

        assertEquals(RefundStatus.VNPAY_PROCESSING, result.status());
    }
}
