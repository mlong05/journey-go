package com.journeygo.modules.payment.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.service.BookingInvitationService;
import com.journeygo.modules.booking.service.BookingService;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.config.VnPayProperties;
import com.journeygo.modules.payment.dto.response.PaymentVerificationResponse;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.entity.enums.PaymentStatus;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.providerrevenue.service.ProviderRevenueService;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tourmerge.repository.TourMergeRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class PaymentServiceCoreTest {

    @Mock private PaymentRepository paymentRepository;
    @Mock private RefundRequestRepository refundRepository;
    @Mock private BookingRepository bookingRepository;
    @Mock private BookingService bookingService;
    @Mock private BookingInvitationService invitationService;
    @Mock private TourMergeRepository tourMergeRepository;
    @Mock private VnPayClient vnPayClient;
    @Mock private VnPayProperties vnPayProperties;
    @Mock private ProviderRevenueService providerRevenueService;
    @Mock private PaymentMethodService paymentMethodService;
    @Mock private FinanceProperties financeProperties;
    @Mock private ApplicationEventPublisher eventPublisher;

    private PaymentService paymentService;

    private static final Long TOURIST_ID = 100L;
    private static final Long BOOKING_ID = 500L;
    private static final Long PAYMENT_ID = 900L;
    private static final String TXN_REF = "JG500TESTTXNREF";
    private static final BigDecimal AMOUNT = new BigDecimal("1000000");

    @BeforeEach
    void setUp() {
        NotificationPublisher notifications = new NotificationPublisher(eventPublisher);
        paymentService = new PaymentService(
                paymentRepository, refundRepository, bookingRepository, bookingService,
                invitationService, tourMergeRepository, notifications, vnPayClient,
                vnPayProperties, providerRevenueService, paymentMethodService, financeProperties);
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refundRepository.save(any(RefundRequest.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(anyLong())).thenReturn(List.of());
    }

    private Booking pendingBooking(Instant deadline) {
        User tourist = User.builder().id(TOURIST_ID).fullName("Nguyễn Văn A").email("tourist@journeygo.com").build();
        return Booking.builder()
                .id(BOOKING_ID)
                .bookingCode("JG-500")
                .tourist(tourist)
                .experienceDate(LocalDate.now().plusDays(10))
                .totalAmount(AMOUNT)
                .currency("VND")
                .status(BookingStatus.PENDING_PAYMENT)
                .paymentDeadline(deadline)
                .build();
    }

    private Payment paymentFor(Booking booking, PaymentStatus status) {
        return Payment.builder()
                .id(PAYMENT_ID)
                .booking(booking)
                .txnRef(TXN_REF)
                .amount(AMOUNT)
                .currency("VND")
                .status(status)
                .build();
    }

    private Map<String, String> vnpParams(String responseCode, String txStatus, String vnpAmount) {
        String payDateNow = java.time.LocalDateTime.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh"))
                .format(java.time.format.DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
        Map<String, String> params = new HashMap<>();
        params.put("vnp_TxnRef", TXN_REF);
        params.put("vnp_ResponseCode", responseCode);
        params.put("vnp_TransactionStatus", txStatus);
        params.put("vnp_Amount", vnpAmount);
        params.put("vnp_TransactionNo", "14567890");
        params.put("vnp_PayDate", payDateNow);
        params.put("vnp_SecureHash", "valid-sig");
        return params;
    }

    @Test
    @DisplayName("initiatePayment trên booking quá hạn ⇒ expire ngoài lock (không self-deadlock) rồi ném BOOKING_ALREADY_EXPIRED")
    void initiatePayment_expiredBooking_expiresWithoutLockThenThrows() {
        Booking expired = pendingBooking(Instant.now().minus(2, ChronoUnit.MINUTES));
        when(bookingRepository.findById(BOOKING_ID)).thenReturn(Optional.of(expired));

        AppException ex = assertThrows(AppException.class,
                () -> paymentService.initiatePayment(BOOKING_ID, TOURIST_ID, "127.0.0.1", "VNBANK", false));

        assertEquals(ErrorCode.BOOKING_ALREADY_EXPIRED, ex.getErrorCode());
        verify(bookingService).expireIfNeededInCurrentTransaction(BOOKING_ID);
        // Không được giữ findByIdForUpdate trước khi gọi REQUIRES_NEW!
        verify(bookingRepository, never()).findByIdForUpdate(anyLong());
    }

    @Test
    @DisplayName("processIpn: sai chữ ký ⇒ trả RspCode 97")
    void processIpn_invalidSignature_returns97() {
        Map<String, String> params = vnpParams("00", "00", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(false);

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("97", res.get("RspCode"));
        verify(paymentRepository, never()).findByTxnRefForUpdate(anyString());
    }

    @Test
    @DisplayName("processIpn: không tìm thấy txnRef ⇒ trả RspCode 01")
    void processIpn_orderNotFound_returns01() {
        Map<String, String> params = vnpParams("00", "00", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.empty());

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("01", res.get("RspCode"));
    }

    @Test
    @DisplayName("processIpn: lệch vnp_Amount ⇒ trả RspCode 04 (không xác nhận đơn)")
    void processIpn_amountMismatch_returns04() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        Payment payment = paymentFor(booking, PaymentStatus.PENDING);
        // 1.000.000 VND × 100 = 100000000, nhưng VNPay gửi 50000000 (500.000 VND)
        Map<String, String> params = vnpParams("00", "00", "50000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(payment));

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("04", res.get("RspCode"));
        assertEquals(PaymentStatus.PENDING, payment.getStatus());
        assertEquals(BookingStatus.PENDING_PAYMENT, booking.getStatus());
    }

    @Test
    @DisplayName("processIpn: giao dịch hợp lệ lần đầu ⇒ trả RspCode 00, xác nhận Booking & tự động mời bạn")
    void processIpn_validFirstSuccess_confirmsBookingAndReturns00() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        Payment payment = paymentFor(booking, PaymentStatus.PENDING);
        Map<String, String> params = vnpParams("00", "00", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(payment));
        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("00", res.get("RspCode"));
        assertEquals(PaymentStatus.SUCCESS, payment.getStatus());
        assertEquals(BookingStatus.CONFIRMED, booking.getStatus());
        verify(providerRevenueService).recordRevenueForBooking(booking, payment);
        verify(invitationService).autoInviteForNewBooking(booking, TOURIST_ID);
    }

    @Test
    @DisplayName("processIpn: callback trùng cho cùng giao dịch đã SUCCESS ⇒ trả RspCode 02")
    void processIpn_alreadyConfirmedSamePayment_returns02() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        booking.setStatus(BookingStatus.CONFIRMED);
        Payment payment = paymentFor(booking, PaymentStatus.SUCCESS);
        payment.setPaidAt(Instant.now().minusSeconds(30));
        Map<String, String> params = vnpParams("00", "00", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(payment));

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("02", res.get("RspCode"));
        verify(providerRevenueService, never()).recordRevenueForBooking(any(), any());
    }

    @Test
    @DisplayName("processIpn: giao dịch THỨ 2 thành công trên booking đã CONFIRMED ⇒ đánh dấu duplicatePayment & tự tạo RefundRequest DUPLICATE_PAYMENT")
    void processIpn_secondPaymentOnConfirmedBooking_marksDuplicateAndAutoCreatesRefund() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        booking.setStatus(BookingStatus.CONFIRMED);
        Payment dupPayment = paymentFor(booking, PaymentStatus.SUPERSEDED);
        Map<String, String> params = vnpParams("00", "00", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(dupPayment));
        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));

        Map<String, Object> res = paymentService.processIpn(params);

        assertEquals("00", res.get("RspCode"));
        assertTrue(dupPayment.isDuplicatePayment());
        ArgumentCaptor<RefundRequest> captor = ArgumentCaptor.forClass(RefundRequest.class);
        verify(refundRepository).save(captor.capture());
        assertEquals("DUPLICATE_PAYMENT", captor.getValue().getRefundSource());
        assertEquals(0, AMOUNT.compareTo(captor.getValue().getProposedAmount()));
        verify(providerRevenueService, never()).recordRevenueForBooking(any(), any());
    }

    @Test
    @DisplayName("processIpn: callback hủy (24) hoặc lỗi (02) đến muộn KHÔNG được hạ cấp giao dịch đã SUCCESS")
    void processIpn_lateCancelOrFailure_neverDowngradesSuccessPayment() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        booking.setStatus(BookingStatus.CONFIRMED);
        Payment payment = paymentFor(booking, PaymentStatus.SUCCESS);
        Map<String, String> cancelParams = vnpParams("24", "02", "100000000");
        when(vnPayClient.isValidSignature(cancelParams)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(payment));

        paymentService.processIpn(cancelParams);

        assertEquals(PaymentStatus.SUCCESS, payment.getStatus());
    }

    @Test
    @DisplayName("processReturn: khách bấm hủy trên VNPay (24) ⇒ chuyển giao dịch CANCELLED, giữ Booking PENDING_PAYMENT")
    void processReturn_customerCancelled_marksPaymentCancelledAndKeepsBookingPending() {
        Booking booking = pendingBooking(Instant.now().plus(5, ChronoUnit.MINUTES));
        Payment payment = paymentFor(booking, PaymentStatus.PENDING);
        Map<String, String> params = vnpParams("24", "02", "100000000");
        when(vnPayClient.isValidSignature(params)).thenReturn(true);
        when(paymentRepository.findByTxnRefForUpdate(TXN_REF)).thenReturn(Optional.of(payment));

        PaymentVerificationResponse res = paymentService.processReturn(params, TOURIST_ID, "127.0.0.1");

        assertEquals("CANCELLED", res.status());
        assertEquals("PENDING_PAYMENT", res.bookingStatus());
        assertFalse(res.duplicatePayment());
        assertFalse(res.requiresRefund());
    }
}
