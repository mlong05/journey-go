package com.journeygo.modules.refund.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.entity.enums.PaymentStatus;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.payment.service.VnPayClient;
import com.journeygo.modules.refund.dto.request.CreateRefundRequest;
import com.journeygo.modules.refund.dto.response.RefundResponse;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundReason;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundAuditLogRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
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
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServiceCreateRefundTest {

    @Mock private RefundRequestRepository refundRepository;
    @Mock private RefundAuditLogRepository auditLogRepository;
    @Mock private PaymentRepository paymentRepository;
    @Mock private BookingRepository bookingRepository;
    @Mock private BookingPassengerRepository passengerRepository;
    @Mock private UserRepository userRepository;
    @Mock private VnPayClient vnPayClient;
    @Mock private FinanceProperties financeProperties;
    @Mock private ApplicationEventPublisher eventPublisher;
    @Mock private RefundReasonConfigService reasonConfig;

    private RefundService refundService;

    private static final Long TOURIST_ID = 10L;
    private static final Long PAYMENT_ID = 77L;
    private static final BigDecimal AMOUNT = new BigDecimal("1200000");

    @BeforeEach
    void setUp() {
        NotificationPublisher notifications = new NotificationPublisher(eventPublisher);
        refundService = new RefundService(
                refundRepository, auditLogRepository, paymentRepository, bookingRepository,
                passengerRepository, userRepository, vnPayClient, financeProperties,
                eventPublisher, notifications, reasonConfig, new ObjectMapper());
        User tourist = User.builder().id(TOURIST_ID).fullName("Nguyễn Văn A").email("tourist@journeygo.com").build();
        when(userRepository.findById(TOURIST_ID)).thenReturn(Optional.of(tourist));
        when(refundRepository.findOpenOrCompletedByPayment(eq(PAYMENT_ID), anyList())).thenReturn(List.of());
        when(refundRepository.save(any(RefundRequest.class))).thenAnswer(inv -> {
            RefundRequest r = inv.getArgument(0);
            if (r.getId() == null) r.setId(999L);
            return r;
        });
        when(reasonConfig.getGroups(false)).thenReturn(List.of());
    }

    private Payment paidPayment(BookingStatus bookingStatus, LocalDate expDate, boolean duplicate) {
        User tourist = User.builder().id(TOURIST_ID).fullName("Nguyễn Văn A").email("tourist@journeygo.com").build();
        Booking booking = Booking.builder()
                .id(50L)
                .bookingCode("JG-50")
                .tourist(tourist)
                .status(bookingStatus)
                .experienceDate(expDate)
                .totalAmount(AMOUNT)
                .currency("VND")
                .build();
        return Payment.builder()
                .id(PAYMENT_ID)
                .booking(booking)
                .txnRef("TXN-50")
                .amount(AMOUNT)
                .currency("VND")
                .status(PaymentStatus.SUCCESS)
                .duplicatePayment(duplicate)
                .paidAt(Instant.now().minusSeconds(60))
                .build();
    }

    private CreateRefundRequest requestWithImages(List<String> images) {
        return new CreateRefundRequest(
                PAYMENT_ID,
                null,
                null,
                "Thay đổi kế hoạch cá nhân",
                "Gia đình có việc đột xuất nên không thể tham gia tour như dự kiến.",
                null,
                images,
                "1234567890",
                "NGUYEN VAN A",
                "Vietcombank",
                "0912345678",
                "tourist@journeygo.com"
        );
    }

    @Test
    @DisplayName("WF-03 Unhappy 3a: gửi yêu cầu hoàn tiền thiếu ảnh biên lai ⇒ chặn REFUND_EVIDENCE_REQUIRED")
    void createRefund_missingReceiptImage_throwsEvidenceRequired() {
        Payment payment = paidPayment(BookingStatus.CONFIRMED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(10), false);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.createRefund(requestWithImages(List.of()), TOURIST_ID));

        assertEquals(ErrorCode.REFUND_EVIDENCE_REQUIRED, ex.getErrorCode());
        verify(refundRepository, never()).save(any());
    }

    @Test
    @DisplayName("WF-03 Unhappy 3b: gửi trùng khi đã có yêu cầu đang PENDING_REVIEW ⇒ chặn REFUND_ALREADY_EXISTS")
    void createRefund_duplicateOpenRefund_throwsAlreadyExists() {
        Payment payment = paidPayment(BookingStatus.CONFIRMED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(10), false);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));
        RefundRequest open = RefundRequest.builder()
                .id(1L)
                .refundCode("RF-EXISTING")
                .status(RefundStatus.PENDING_REVIEW)
                .build();
        when(refundRepository.findOpenOrCompletedByPayment(eq(PAYMENT_ID), anyList()))
                .thenReturn(List.of(open));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.createRefund(requestWithImages(List.of("https://cdn.test/receipt.jpg")), TOURIST_ID));

        assertEquals(ErrorCode.REFUND_ALREADY_EXISTS, ex.getErrorCode());
    }

    @Test
    @DisplayName("Gửi hoàn tiền hủy tour vào đúng ngày đi hoặc sau ngày đi ⇒ chặn REFUND_TOUR_ALREADY_STARTED")
    void createRefund_onExperienceDay_throwsTourAlreadyStarted() {
        Payment payment = paidPayment(BookingStatus.CONFIRMED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")), false);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.createRefund(requestWithImages(List.of("https://cdn.test/receipt.jpg")), TOURIST_ID));

        assertEquals(ErrorCode.REFUND_TOUR_ALREADY_STARTED, ex.getErrorCode());
    }

    @Test
    @DisplayName("Giao dịch thanh toán trùng (duplicatePayment=true) vẫn tạo hoàn thủ công được và gắn đúng refundSource=DUPLICATE_PAYMENT (hoàn 100%)")
    void createRefund_duplicatePayment_setsDuplicateSourceAndFullProposedAmount() {
        Payment payment = paidPayment(BookingStatus.CONFIRMED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")), true);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));

        RefundResponse res = refundService.createRefund(
                requestWithImages(List.of("https://cdn.test/receipt.jpg")), TOURIST_ID);

        assertEquals(RefundStatus.PENDING_REVIEW, res.status());
        ArgumentCaptor<RefundRequest> captor = ArgumentCaptor.forClass(RefundRequest.class);
        verify(refundRepository).save(captor.capture());
        assertEquals("DUPLICATE_PAYMENT", captor.getValue().getRefundSource());
        assertEquals(RefundReason.PLATFORM_FAULT, captor.getValue().getDeclaredReason());
        assertEquals(0, AMOUNT.compareTo(captor.getValue().getProposedAmount()));
    }

    @Test
    @DisplayName("Giao dịch thành công trên Booking EXPIRED ⇒ gắn refundSource=LATE_PAYMENT_NO_CAPACITY (hoàn 100%)")
    void createRefund_expiredLatePayment_setsLatePaymentSource() {
        Payment payment = paidPayment(BookingStatus.EXPIRED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).minusDays(1), false);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));

        refundService.createRefund(requestWithImages(List.of("https://cdn.test/receipt.jpg")), TOURIST_ID);

        ArgumentCaptor<RefundRequest> captor = ArgumentCaptor.forClass(RefundRequest.class);
        verify(refundRepository).save(captor.capture());
        assertEquals("LATE_PAYMENT_NO_CAPACITY", captor.getValue().getRefundSource());
        assertEquals(RefundReason.PLATFORM_FAULT, captor.getValue().getDeclaredReason());
        assertEquals(0, AMOUNT.compareTo(captor.getValue().getProposedAmount()));
    }

    @Test
    @DisplayName("Khi cấu hình chặn gửi lại sau REJECTED (hours <= 0) ⇒ từ chối gửi lại")
    void createRefund_afterRejectedWhenResubmitDisabled_throwsAlreadyExists() {
        Payment payment = paidPayment(BookingStatus.CONFIRMED,
                LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(10), false);
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(payment));
        RefundRequest rejected = RefundRequest.builder()
                .id(2L)
                .refundCode("RF-REJ")
                .status(RefundStatus.REJECTED)
                .build();
        when(refundRepository.findOpenOrCompletedByPayment(eq(PAYMENT_ID), anyList()))
                .thenReturn(List.of(rejected));
        when(financeProperties.effectiveRefundResubmitHoursBeforeStart()).thenReturn(0);

        AppException ex = assertThrows(AppException.class,
                () -> refundService.createRefund(requestWithImages(List.of("https://cdn.test/receipt.jpg")), TOURIST_ID));

        assertEquals(ErrorCode.REFUND_ALREADY_EXISTS, ex.getErrorCode());
    }
}
