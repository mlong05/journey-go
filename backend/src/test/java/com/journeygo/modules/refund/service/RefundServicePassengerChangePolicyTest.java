package com.journeygo.modules.refund.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.payment.service.VnPayClient;
import com.journeygo.modules.refund.dto.request.ReviewRefundRequest;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundMethod;
import com.journeygo.modules.refund.entity.enums.RefundReason;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundAuditLogRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.user.entity.User;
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
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.when;

/**
 * ⚠️ (BUG-FIN-01) — yêu cầu hoàn sinh ra từ ĐỔI HÀNH KHÁCH phải áp chính sách
 * trên đúng GỐC TIỀN và đúng MỐC THỜI GIAN.
 *
 * <p>Kịch bản thực tế:
 * <ul>
 *   <li>Khách thanh toán 2.000.000đ (2 người lớn).</li>
 *   <li>Còn 7 ngày trước ngày trải nghiệm ⇒ gửi yêu cầu đổi 1 người lớn sang trẻ em
 *       ⇒ tổng mới 1.600.000đ ⇒ chênh lệch giảm 400.000đ.</li>
 *   <li>Chính sách cá nhân (PERSONAL) tại mốc 7 ngày ⇒ hoàn 80% × 400.000đ =
 *       <b>320.000đ</b>.</li>
 *   <li>2 ngày sau Provider mới bấm duyệt ⇒ lúc này còn 5 ngày ⇒ bậc 50%.</li>
 * </ul>
 *
 * <p>BUG: hệ thống dùng {@code payment.getAmount()} (2.000.000đ) làm gốc và
 * {@code refund.getCreatedAt()} (lúc Provider duyệt / tạo yêu cầu) làm mốc ⇒
 * (1) Admin duyệt 320.000đ / 400.000đ đều bị chặn {@code REFUND_AMOUNT_MISMATCH},
 * để trống thì hoàn nhầm 2.000.000đ; (2) bậc chính sách bị lệch (80% → 50%).
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServicePassengerChangePolicyTest {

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

    private static final Long ADMIN_ID = 1L;
    private static final Long PAYMENT_ID = 10L;
    /** Khách đã trả 2.000.000đ cho 2 người lớn. */
    private static final BigDecimal PAYMENT_AMOUNT = new BigDecimal("2000000");
    /** Chênh lệch giảm khi đổi 1 người lớn → trẻ em. */
    private static final BigDecimal DELTA = new BigDecimal("400000");

    @BeforeEach
    void setUp() {
        notifications = new NotificationPublisher(eventPublisher);
        refundService = new RefundService(
                refundRepository, auditLogRepository, paymentRepository, bookingRepository,
                passengerRepository, userRepository, vnPayClient, financeProperties,
                eventPublisher, notifications, reasonConfig, new ObjectMapper());

        when(financeProperties.effectiveRefundNoShowWindowHours()).thenReturn(72);
        when(reasonConfig.getGroups(false)).thenReturn(List.of());
    }

    private Payment payment(LocalDate experienceDate) {
        Booking booking = Booking.builder().build();
        booking.setId(100L);
        booking.setExperienceDate(experienceDate);
        Payment p = Payment.builder()
                .amount(PAYMENT_AMOUNT)
                .txnRef("TXN-1")
                .vnpTransactionNo("PAY-TXN-NO")
                .build();
        p.setId(PAYMENT_ID);
        p.setBooking(booking);
        p.setCreatedAt(Instant.now());
        return p;
    }

    /**
     * Yêu cầu hoàn do đổi hành khách: gốc tiền = chênh lệch, mốc = lúc khách gửi
     * yêu cầu đổi hành khách.
     */
    private RefundRequest passengerChangeRefund(LocalDate experienceDate,
                                              Instant customerRequestTime,
                                              Instant refundCreatedAt) {
        RefundRequest r = RefundRequest.builder()
                .refundCode("RF-PC")
                .payment(payment(experienceDate))
                .status(RefundStatus.PENDING_REVIEW)
                .declaredReason(RefundReason.PERSONAL)
                .reasonSummary("PASSENGER_CHANGE")
                .proposedAmount(DELTA)
                .policyBaseAmount(DELTA)
                .policyRequestTime(customerRequestTime)
                .build();
        r.setId(2L);
        r.setCreatedAt(refundCreatedAt);
        return r;
    }

    private void stubCommon(RefundRequest current) {
        when(refundRepository.findByIdForUpdate(current.getId())).thenReturn(Optional.of(current));
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(current.getPayment()));

        User admin = User.builder().build();
        admin.setId(ADMIN_ID);
        when(userRepository.findById(ADMIN_ID)).thenReturn(Optional.of(admin));
    }

    private ReviewRefundRequest approvalRequest(RefundReason reason, BigDecimal amount) {
        return new ReviewRefundRequest(
                true, reason, null, amount,
                RefundMethod.MANUAL_BANK_TRANSFER, null, null);
    }

    @Test
    @DisplayName("BUG-FIN-01: chính sách PERSONAL áp trên CHÊNH LỆCH (400k) chứ không phải tổng tiền (2tr)")
    void personalPolicy_appliesOnDeltaNotTotalPayment() {
        // Ngày trải nghiệm 10 ngày nữa. Khách gửi yêu cầu đổi hành khách 7 ngày trước
        // ⇒ bậc 80%. Provider duyệt 2 ngày sau ⇒ lúc tạo yêu cầu hoàn chỉ còn 5 ngày.
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(7, java.time.temporal.ChronoUnit.DAYS);
        Instant refundCreated = Instant.now().minus(5, java.time.temporal.ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, refundCreated);
        stubCommon(refund);
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(refund));

        // 80% × 400.000 = 320.000
        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, new BigDecimal("320000")), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(new BigDecimal("320000")));
    }

    @Test
    @DisplayName("BUG-FIN-01: Admin duyệt 320.000đ KHÔNG bị chặn REFUND_AMOUNT_MISMATCH")
    void approvingDeltaBasedAmount_doesNotThrowMismatch() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(7, java.time.temporal.ChronoUnit.DAYS);
        Instant refundCreated = Instant.now().minus(5, java.time.temporal.ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, refundCreated);
        stubCommon(refund);
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(refund));

        assertDoesNotThrow(() -> refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, new BigDecimal("320000")), ADMIN_ID));
    }

    @Test
    @DisplayName("BUG-FIN-01: mốc thời gian là lúc KHÁCH gửi yêu cầu ⇒ bậc 80% (không phải 50%)")
    void policyTierUsesCustomerRequestTimeNotApprovalTime() {
        // Khách gửi yêu cầu lúc còn >= 7 ngày ⇒ bậc 80% = 320.000đ.
        // Nếu dùng nhầm refund.getCreatedAt() (lúc Provider duyệt, còn 5 ngày)
        // ⇒ bậc 50% = 200.000đ ⇒ duyệt 320.000đ sẽ bị chặn MISMATCH.
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, java.time.temporal.ChronoUnit.DAYS);
        Instant refundCreated = Instant.now().minus(3, java.time.temporal.ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, refundCreated);
        stubCommon(refund);
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(refund));

        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, new BigDecimal("320000")), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(new BigDecimal("320000")));
    }

    @Test
    @DisplayName("BUG-FIN-01: yêu cầu hoàn THÔNG THƯỜNG vẫn áp trên tổng tiền thanh toán")
    void normalRefund_stillUsesTotalPaymentAmount() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Payment p = payment(experienceDate);

        RefundRequest refund = RefundRequest.builder()
                .refundCode("RF-NORMAL")
                .payment(p)
                .status(RefundStatus.PENDING_REVIEW)
                .declaredReason(RefundReason.PROVIDER_FAULT)
                .proposedAmount(PAYMENT_AMOUNT)
                .build();
        refund.setId(3L);
        refund.setCreatedAt(Instant.now());

        stubCommon(refund);
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(refund));
        // PROVIDER_FAULT ⇒ 100%
        when(reasonConfig.refundRateOf(RefundReason.PROVIDER_FAULT)).thenReturn(BigDecimal.ONE);

        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PROVIDER_FAULT, PAYMENT_AMOUNT), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(PAYMENT_AMOUNT));
    }

    @Test
    @DisplayName("BUG-FIN-01: duyệt số tiền vượt gốc chính sách vẫn bị chặn MISMATCH")
    void approvingAmountBeyondPolicyBase_stillRejected() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(7, java.time.temporal.ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(refund));

        // 400.000đ (100% của gốc 400.000) vượt bậc 80% (320.000) ⇒ phải bị chặn.
        AppException ex = assertThrows(AppException.class, () -> refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, DELTA), ADMIN_ID));
        assertEquals("REFUND_AMOUNT_MISMATCH", ex.getErrorCode().name());
    }
}
