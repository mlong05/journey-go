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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.when;

/**
 * Batch 0.3.1 — chống hoàn vượt quá số tiền thanh toán khi có refund đang chờ.
 *
 * <p>Trước đây {@code maxRefundable = paymentAmount − alreadyRefunded} ⇒ hai yêu cầu
 * 50% cho cùng một payment đều được duyệt ⇒ tổng hoàn 100%. Sau mục 0.3.1:
 * {@code maxRefundable = paymentAmount − alreadyRefunded − pending}.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServiceReviewRefundTest {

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
    private static final BigDecimal PAYMENT_AMOUNT = new BigDecimal("1000000");

    @BeforeEach
    void setUp() {
        notifications = new NotificationPublisher(eventPublisher);
        refundService = new RefundService(
                refundRepository, auditLogRepository, paymentRepository, bookingRepository,
                passengerRepository, userRepository, vnPayClient, financeProperties,
                eventPublisher, notifications, reasonConfig, new ObjectMapper());
    }

    private Payment payment() {
        Booking booking = Booking.builder().build();
        booking.setId(100L);
        booking.setExperienceDate(LocalDate.now().plusDays(10));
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

    private RefundRequest refundWith(Long id, RefundStatus status, BigDecimal approved,
                                     BigDecimal proposed) {
        RefundRequest r = RefundRequest.builder()
                .refundCode("RF" + id)
                .payment(payment())
                .status(status)
                .approvedAmount(approved)
                .proposedAmount(proposed)
                .build();
        r.setId(id);
        r.setCreatedAt(Instant.now());
        return r;
    }

    private void stubCommon(RefundRequest current, BigDecimal alreadyRefunded) {
        when(refundRepository.findByIdForUpdate(current.getId())).thenReturn(Optional.of(current));
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment()));
        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(alreadyRefunded);

        User admin = User.builder().build();
        admin.setId(ADMIN_ID);
        when(userRepository.findById(ADMIN_ID)).thenReturn(Optional.of(admin));

        // Nhóm PROVIDER_FAULT ⇒ tỷ lệ hoàn 100%
        when(reasonConfig.refundRateOf(RefundReason.PROVIDER_FAULT)).thenReturn(BigDecimal.ONE);
        when(reasonConfig.getGroups(false)).thenReturn(List.of());
    }

    private ReviewRefundRequest approvalRequest() {
        return new ReviewRefundRequest(
                true, RefundReason.PROVIDER_FAULT, null, null,
                RefundMethod.MANUAL_BANK_TRANSFER, null, null);
    }

    @Test
    @DisplayName("0.3.1: refund đang chờ 500.000 chặn duyệt thêm (tổng vượt số tiền thanh toán)")
    void pendingRefundBlocksSecondApproval() {
        RefundRequest current = refundWith(2L, RefundStatus.PENDING_REVIEW, null, null);
        stubCommon(current, BigDecimal.ZERO);

        // Một yêu cầu khác đang chờ 500.000
        RefundRequest other = refundWith(3L, RefundStatus.APPROVED,
                new BigDecimal("500000"), new BigDecimal("500000"));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID))
                .thenReturn(List.of(other, current));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.reviewRefund(current.getId(), approvalRequest(), ADMIN_ID));
        assertEquals("REFUND_EXCEEDS_PAYMENT_AMOUNT", ex.getErrorCode().name());
    }

    @Test
    @DisplayName("0.3.1: yêu cầu CHƯA duyệt (chỉ có proposedAmount) cũng tính vào số tiền đang chờ")
    void pendingReviewRequestCountsProposedAmount() {
        RefundRequest current = refundWith(2L, RefundStatus.PENDING_REVIEW, null, null);
        stubCommon(current, BigDecimal.ZERO);

        // Yêu cầu khác chưa duyệt, chỉ có proposedAmount = 600.000
        RefundRequest other = refundWith(3L, RefundStatus.PENDING_REVIEW,
                null, new BigDecimal("600000"));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID))
                .thenReturn(List.of(other, current));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.reviewRefund(current.getId(), approvalRequest(), ADMIN_ID));
        assertEquals("REFUND_EXCEEDS_PAYMENT_AMOUNT", ex.getErrorCode().name());
    }

    @Test
    @DisplayName("0.3.1: số tiền đã hoàn trừ khỏi số tiền còn có thể hoàn")
    void alreadyRefundedIsSubtracted() {
        RefundRequest current = refundWith(2L, RefundStatus.PENDING_REVIEW, null, null);
        stubCommon(current, new BigDecimal("700000"));

        RefundRequest other = refundWith(3L, RefundStatus.PENDING_REVIEW,
                null, new BigDecimal("200000"));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID))
                .thenReturn(List.of(other, current));

        // 1.000.000 − 700.000 − 200.000 = 100.000 ⇒ policyAmount 1.000.000 vượt ⇒ lỗi
        AppException ex = assertThrows(AppException.class,
                () -> refundService.reviewRefund(current.getId(), approvalRequest(), ADMIN_ID));
        assertEquals("REFUND_EXCEEDS_PAYMENT_AMOUNT", ex.getErrorCode().name());
    }

    @Test
    @DisplayName("0.3.1: không có refund nào khác ⇒ duyệt 1.000.000 thành công")
    void noPendingRefunds_allowsFullApproval() {
        RefundRequest current = refundWith(2L, RefundStatus.PENDING_REVIEW, null, null);
        stubCommon(current, BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID))
                .thenReturn(List.of(current));

        var response = refundService.reviewRefund(current.getId(), approvalRequest(), ADMIN_ID);
        assertEquals(RefundStatus.MANUAL_TRANSFER_PENDING, response.status());
        assertEquals(0, response.approvedAmount().compareTo(PAYMENT_AMOUNT));
    }
}
