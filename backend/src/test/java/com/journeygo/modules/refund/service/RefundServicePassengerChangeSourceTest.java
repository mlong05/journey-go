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
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.when;

/**
 * ⚠️ (BUG-REF-01) — TÁCH BIỆT 2 LOẠI HOÀN TIỀN.
 *
 * <p><b>Loại 1 — khách TỰ HỦY tour:</b> hoàn tiền ⇒ sau khi hoàn xong khách
 * KHÔNG còn truy cập tour. Áp chính sách theo nhóm lý do (PERSONAL 3 bậc,
 * PLATFORM/PROVIDER 100%, FORCE_MAJEURE 0%).
 *
 * <p><b>Loại 2 — hoàn do YÊU CẦU THAY ĐỔI HÀNH KHÁCH</b>
 * ({@code refund_source = "PASSENGER_CHANGE"}): chỉ hoàn phần CHÊNH LỆCH GIÁ,
 * khách VẪN ĐI TOUR với danh sách hành khách mới ⇒
 * <ul>
 *   <li>Đơn phải giữ {@code CONFIRMED} (không chuyển sang CANCELLED).</li>
 *   <li>Khách vẫn truy cập tour, đối tác vẫn thấy khách trong danh sách tham gia.</li>
 *   <li>Tiền phải hoàn 100% phần chênh lệch — KHÔNG áp bậc thời gian
 *       80%/50%/0% của nhóm PERSONAL (khách không sai, họ không hủy tour).</li>
 * </ul>
 *
 * <p>Kịch bản lỗi trước khi sửa: Admin duyệt nhóm PERSONAL cho yêu cầu đổi
 * hành khách gửi từ 8 ngày trước ⇒ hệ thống ép bậc 80% × 400.000đ = 320.000đ
 * ⇒ khách MẤT 80.000đ so với giá thực tế. Nếu gửi từ 3 ngày trước ⇒ bậc 50%,
 * sớm hơn ⇒ bậc 0% ⇒ KHÁCH MẤT TRỌN 400.000đ dù vẫn đi tour bình thường.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServicePassengerChangeSourceTest {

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
        when(reasonConfig.refundRateOf(RefundReason.PROVIDER_FAULT)).thenReturn(BigDecimal.ONE);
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
     * Yêu cầu hoàn sinh ra từ đổi hành khách — CÓ {@code refundSource} (khác với
     * {@code RefundServicePassengerChangePolicyTest} chỉ set {@code reasonSummary}).
     */
    private RefundRequest passengerChangeRefund(LocalDate experienceDate,
                                                Instant customerRequestTime,
                                                Instant refundCreatedAt) {
        RefundRequest r = RefundRequest.builder()
                .refundCode("RF-PC-SRC")
                .payment(payment(experienceDate))
                .status(RefundStatus.PENDING_REVIEW)
                .declaredReason(RefundReason.PERSONAL)
                .refundSource(RefundService.REFUND_SOURCE_PASSENGER_CHANGE)
                .reasonSummary("Yêu cầu đổi hành khách tour Đà Lạt.")
                .reasonDetail("Khách thay đổi Nguyễn Văn A thành Trần Thị B.")
                .proposedAmount(DELTA)
                .policyBaseAmount(DELTA)
                .policyRequestTime(customerRequestTime)
                .build();
        r.setId(2L);
        r.setCreatedAt(refundCreatedAt);
        return r;
    }

    /** Yêu cầu hoàn do KHÁCH TỰ HỦY (không có {@code refundSource}). */
    private RefundRequest selfCancelledRefund(LocalDate experienceDate, Instant customerRequestTime) {
        RefundRequest r = RefundRequest.builder()
                .refundCode("RF-SELF")
                .payment(payment(experienceDate))
                .status(RefundStatus.PENDING_REVIEW)
                .declaredReason(RefundReason.PERSONAL)
                .reasonSummary("Bị ốm, không tham gia được.")
                .proposedAmount(PAYMENT_AMOUNT)
                .build();
        r.setId(3L);
        r.setCreatedAt(customerRequestTime);
        return r;
    }

    private void stubCommon(RefundRequest current) {
        when(refundRepository.findByIdForUpdate(current.getId())).thenReturn(Optional.of(current));
        when(paymentRepository.findByIdForUpdate(PAYMENT_ID)).thenReturn(Optional.of(current.getPayment()));

        User admin = User.builder().build();
        admin.setId(ADMIN_ID);
        when(userRepository.findById(ADMIN_ID)).thenReturn(Optional.of(admin));

        when(refundRepository.sumRefundedAmountByPayment(PAYMENT_ID)).thenReturn(BigDecimal.ZERO);
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(PAYMENT_ID)).thenReturn(List.of(current));
    }

    private ReviewRefundRequest approvalRequest(RefundReason reason, BigDecimal amount) {
        return new ReviewRefundRequest(
                true, reason, null, amount,
                RefundMethod.MANUAL_BANK_TRANSFER, null, null);
    }

    // ── Nhóm 2: hoàn do đổi hành khách ───────────────────────────────────────

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ Admin KHÔNG cần chọn nhóm lý do (gửi null)")
    void passengerChange_adminSendsNoReason_stillRefundsFullDelta() {
        // Khách gửi yêu cầu đổi hành khách 8 ngày trước ngày đi tour.
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        // Admin KHÔNG chọn nhóm lý do / mã lý do (reason = null, reasonCode = null)
        // ⇒ hệ thống tự xác định nhóm 100% và hoàn đúng phần chênh lệch.
        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(null, DELTA), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(DELTA));
        assertEquals(RefundReason.PROVIDER_FAULT, response.approvedReason());
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ Admin duyệt nhóm PERSONAL vẫn hoàn 100% chênh lệch")
    void passengerChange_adminChoosesPersonal_stillRefundsFullDelta() {
        // Khách gửi yêu cầu đổi hành khách 8 ngày trước ngày đi tour.
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        // Admin vẫn chọn nhóm PERSONAL (như bình thường) ⇒ hệ thống phải ép 100%.
        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, DELTA), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(DELTA));
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách gửi MUỘN vẫn hoàn 100% (không bị áp bậc 0% no-show)")
    void passengerChange_sentCloseToStart_stillRefundsFullDelta() {
        // Ngày trải nghiệm 2 ngày nữa ⇒ nếu áp nhầm nhóm PERSONAL thì rơi vào
        // bậc 0% (no-show 72h) ⇒ khách mất trọn 400.000đ dù vẫn đi tour.
        LocalDate experienceDate = LocalDate.now().plusDays(2);
        Instant customerRequest = Instant.now();

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, DELTA), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(DELTA));
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ mã lý do cụ thể KHÔNG được dùng (null)")
    void passengerChange_reasonCodeIsIgnored() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        // Admin gửi kèm mã lý do (VD: do họ vẫn chọn từ UI cũ) ⇒ hệ thống BỎ QUA
        // vì đổi hành khách không có mã lý do chi tiết; mã này thuộc nhóm cũ nên
        // dùng vào sẽ bị chặn REFUND_REASON_CODE_MISMATCH.
        var response = refundService.reviewRefund(refund.getId(),
                new ReviewRefundRequest(true, RefundReason.PERSONAL, "PERSONAL_7", DELTA,
                        RefundMethod.MANUAL_BANK_TRANSFER, null, null), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(DELTA));
        assertEquals(RefundReason.PROVIDER_FAULT, response.approvedReason());
        assertNull(response.approvedReasonCode());
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ nhóm lý do bị ép về PROVIDER_FAULT (100%)")
    void passengerChange_reasonIsForcedToProviderFault() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, DELTA), ADMIN_ID);

        assertEquals(RefundReason.PROVIDER_FAULT, response.approvedReason());
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ duyệt số tiền KHÔNG đúng chênh lệch vẫn bị chặn")
    void passengerChange_wrongAmount_stillRejected() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        // 320.000đ là bậc 80% cũ ⇒ KHÔNG được chấp nhận nữa (phải là 400.000đ).
        AppException ex = assertThrows(AppException.class, () -> refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, new BigDecimal("320000")), ADMIN_ID));
        assertEquals("REFUND_AMOUNT_MISMATCH", ex.getErrorCode().name());
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ không được hoàn vượt quá tổng tiền đã thanh toán")
    void passengerChange_cannotExceedPaymentAmount() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        // Gốc chính sách = 400.000đ (chênh lệch) ⇒ duyệt 2.000.000đ phải bị chặn.
        AppException ex = assertThrows(AppException.class, () -> refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, PAYMENT_AMOUNT), ADMIN_ID));
        assertEquals("REFUND_AMOUNT_MISMATCH", ex.getErrorCode().name());
    }

    @Test
    @DisplayName("BUG-REF-01: đổi hành khách ⇒ duyệt đúng chênh lệch KHÔNG bị chặn MISMATCH")
    void passengerChange_correctAmount_doesNotThrow() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = passengerChangeRefund(experienceDate, customerRequest, Instant.now());
        stubCommon(refund);

        assertDoesNotThrow(() -> refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, DELTA), ADMIN_ID));
    }

    // ── Nhóm 1: khách tự hủy — hành vi CŨ phải được giữ nguyên ──────────────

    @Test
    @DisplayName("BUG-REF-01: khách TỰ HỦY ⇒ vẫn áp bậc thời gian 80% (không bị ép 100%)")
    void selfCancelled_stillUsesPersonalTier() {
        LocalDate experienceDate = LocalDate.now().plusDays(10);
        Instant customerRequest = Instant.now().minus(8, ChronoUnit.DAYS);

        RefundRequest refund = selfCancelledRefund(experienceDate, customerRequest);
        stubCommon(refund);

        // 80% × 2.000.000đ = 1.600.000đ
        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, new BigDecimal("1600000")), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(new BigDecimal("1600000")));
        assertEquals(RefundReason.PERSONAL, response.approvedReason());
    }

    @Test
    @DisplayName("BUG-REF-01: khách TỰ HỦY gần ngày đi ⇒ hoàn 0% (no-show) như cũ")
    void selfCancelled_closeToStart_refundsZero() {
        // Ngày trải nghiệm 2 ngày nữa, khách gửi yêu cầu hôm nay ⇒ chỉ 48 giờ
        // trước ngày đi ⇒ rơi vào bậc 0% (cửa sổ no-show 72h).
        LocalDate experienceDate = LocalDate.now().plusDays(2);
        Instant customerRequest = Instant.now();

        RefundRequest refund = selfCancelledRefund(experienceDate, customerRequest);
        stubCommon(refund);

        var response = refundService.reviewRefund(refund.getId(),
                approvalRequest(RefundReason.PERSONAL, BigDecimal.ZERO), ADMIN_ID);

        assertEquals(0, response.approvedAmount().compareTo(BigDecimal.ZERO));
    }

    // ── Helper phân loại ────────────────────────────────────────────────────

    @Test
    @DisplayName("BUG-REF-01: isPassengerChangeRefund nhận diện đúng 2 loại yêu cầu")
    void isPassengerChangeRefund_detectsSource() {
        RefundRequest pc = RefundRequest.builder().build();
        pc.setRefundSource(RefundService.REFUND_SOURCE_PASSENGER_CHANGE);
        assertEquals(true, RefundService.isPassengerChangeRefund(pc));

        RefundRequest normal = RefundRequest.builder().build();
        assertEquals(false, RefundService.isPassengerChangeRefund(normal));

        RefundRequest nullSource = RefundRequest.builder().build();
        nullSource.setRefundSource(null);
        assertEquals(false, RefundService.isPassengerChangeRefund(nullSource));
    }
}
