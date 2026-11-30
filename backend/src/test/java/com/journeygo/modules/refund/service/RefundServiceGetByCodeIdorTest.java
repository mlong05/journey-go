package com.journeygo.modules.refund.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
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
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;

/**
 * Batch 0.5.1 (IDOR) — {@code GET /refunds/code/{refundCode}} phai yeu cau
 * chu so huu hoac Admin.
 *
 * <p>Trước Batch 0.5: endpoint nay chi yeu cau dang nhap (SecurityConfig khong
 * danh sach trong PUBLIC_GET_ENDPOINTS) nhung KHONG kiem tra owner ⇒ BAT KY tai
 * khoan da dang nhap (ke ca TOURIST) doc duoc yeu cau hoan tien cua nguoi khac
 * chi bang cach doan ma {@code refundCode}.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RefundServiceGetByCodeIdorTest {

    private static final Long OWNER_ID = 100L;
    private static final Long OTHER_ID = 200L;
    private static final Long REFUND_ID = 5L;
    private static final String REFUND_CODE = "RF-2026-0001";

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

    @BeforeEach
    void setUp() {
        NotificationPublisher notifications = new NotificationPublisher(eventPublisher);
        refundService = new RefundService(
                refundRepository, auditLogRepository, paymentRepository, bookingRepository,
                passengerRepository, userRepository, vnPayClient, financeProperties,
                eventPublisher, notifications, reasonConfig, new ObjectMapper());
    }

    private RefundRequest refundOwnedBy(Long touristId) {
        User tourist = User.builder().id(touristId).email("t" + touristId + "@test.com").build();
        Payment payment = Payment.builder()
                .amount(new BigDecimal("1000000"))
                .txnRef("TXN-1")
                .build();
        payment.setId(10L);
        RefundRequest r = RefundRequest.builder()
                .refundCode(REFUND_CODE)
                .payment(payment)
                .tourist(tourist)
                .status(RefundStatus.PENDING_REVIEW)
                .method(RefundMethod.VNPAY_API)
                .proposedAmount(new BigDecimal("1000000"))
                .build();
        r.setId(REFUND_ID);
        r.setCreatedAt(Instant.now());
        return r;
    }

    @Test
    @DisplayName("0.5.1 - chu so huu duoc tra cuu yeu cau hoan tien cua minh theo ma")
    void ownerCanLookupByCode() {
        when(refundRepository.findByRefundCode(REFUND_CODE))
                .thenReturn(Optional.of(refundOwnedBy(OWNER_ID)));
        when(auditLogRepository.findByRefundRequest_IdInOrderByCreatedAtAsc(anyList())).thenReturn(List.of());

        var response = refundService.getByCode(REFUND_CODE, OWNER_ID, false);

        assertNotNull(response);
        assertEquals(REFUND_CODE, response.refundCode());
    }

    @Test
    @DisplayName("0.5.1 - tai khoan KHAC doc ma yeu cau hoan tien ⇒ bi chan (IDOR)")
    void otherUserIsBlocked() {
        when(refundRepository.findByRefundCode(REFUND_CODE))
                .thenReturn(Optional.of(refundOwnedBy(OWNER_ID)));

        AppException ex = assertThrows(AppException.class,
                () -> refundService.getByCode(REFUND_CODE, OTHER_ID, false));

        assertEquals(ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }

    @Test
    @DisplayName("0.5.1 - Admin duoc tra cuu moi yeu cau hoan tien")
    void adminCanLookupAnyCode() {
        when(refundRepository.findByRefundCode(REFUND_CODE))
                .thenReturn(Optional.of(refundOwnedBy(OWNER_ID)));
        when(auditLogRepository.findByRefundRequest_IdInOrderByCreatedAtAsc(anyList())).thenReturn(List.of());

        var response = refundService.getByCode(REFUND_CODE, OTHER_ID, true);

        assertNotNull(response);
        assertEquals(REFUND_CODE, response.refundCode());
    }

    @Test
    @DisplayName("0.5.1 - ma khong ton tai ⇒ REFUND_NOT_FOUND (khong loi thong tin)")
    void unknownCodeReturnsNotFound() {
        when(refundRepository.findByRefundCode("RF-KHONG-CO"))
                .thenReturn(Optional.empty());

        AppException ex = assertThrows(AppException.class,
                () -> refundService.getByCode("RF-KHONG-CO", OWNER_ID, false));

        assertEquals(ErrorCode.REFUND_NOT_FOUND, ex.getErrorCode());
    }
}
