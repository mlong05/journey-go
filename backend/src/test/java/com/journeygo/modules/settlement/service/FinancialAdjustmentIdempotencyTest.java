package com.journeygo.modules.settlement.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.providerprofile.entity.ProviderProfile;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.providerrevenue.entity.ProviderRevenue;
import com.journeygo.modules.providerrevenue.repository.ProviderRevenueRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.settlement.entity.FinancialAdjustment;
import com.journeygo.modules.settlement.repository.FinancialAdjustmentRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * BUG-FIN-04 — {@code createAdjustmentForRefund} phải IDEMPOTENT và đúng đối tác.
 *
 * <p>Trước khi sửa:
 * <ul>
 *   <li>Gọi lại hàm (retry / replay / admin bấm 2 lần) ⇒ tạo 2 phiếu trừ tiền TRÙNG
 *       NHAU ⇒ sai sổ sách doanh thu.</li>
 *   <li>Booking có N đối tác ⇒ code {@code break} ở dòng đầu tiên có {@code settlementId}
 *       nhưng lại lấy {@code revenues.get(0).getProviderProfile()} ⇒ NHẦM sang đối tác
 *       khác ⇒ trừ tiền sai người (nhiều đối tác mất tiền thật, ít đối tác bị trừ oan).</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
class FinancialAdjustmentIdempotencyTest {

    @Mock private FinancialAdjustmentRepository adjustmentRepository;
    @Mock private ProviderProfileRepository providerProfileRepository;
    @Mock private ProviderRevenueRepository revenueRepository;

    @InjectMocks private FinancialAdjustmentService service;

    private RefundRequest refundedRefund() {
        Booking booking = Booking.builder().id(500L).build();
        Payment payment = Payment.builder().id(900L).booking(booking)
                .amount(new BigDecimal("2000000")).build();
        return RefundRequest.builder()
                .id(300L)
                .refundCode("RF-300")
                .payment(payment)
                .status(RefundStatus.REFUNDED)
                .refundedAmount(new BigDecimal("1000000"))
                .currency("VND")
                .build();
    }

    private ProviderProfile profile(long id) {
        return ProviderProfile.builder().id(id).build();
    }

    private ProviderRevenue revenue(long id, long providerId, Long settlementId, String net) {
        return ProviderRevenue.builder()
                .id(id)
                .providerProfile(profile(providerId))
                .settlementId(settlementId)
                .providerNetAmount(new BigDecimal(net))
                .grossAmount(new BigDecimal("2000000"))
                .build();
    }

    @Test
    @DisplayName("BUG-FIN-04 - gọi LẠI lần 2 ⇒ KHÔNG tạo phiếu trừ tiền thứ 2")
    void createAdjustmentForRefund_secondCall_isIdempotent() {
        RefundRequest refund = refundedRefund();
        when(revenueRepository.findByBooking_Id(500L))
                .thenReturn(List.of(revenue(1L, 10L, 77L, "1600000")));
        // Đã có khoản điều chỉnh cho (refund 300, provider 10) từ lần gọi trước.
        when(adjustmentRepository.findByRefundRequest_IdAndProviderProfile_Id(300L, 10L))
                .thenReturn(Optional.of(FinancialAdjustment.builder().id(555L).build()));

        FinancialAdjustment result = service.createAdjustmentForRefund(refund, 1L);

        assertNotNull(result);
        assertEquals(555L, result.getId());
        // ⚠️ KHÔNG được tạo phiếu mới.
        verify(adjustmentRepository, never()).save(any(FinancialAdjustment.class));
    }

    @Test
    @DisplayName("BUG-FIN-04 - lần đầu ⇒ tạo ĐÚNG 1 phiếu trừ tiền")
    void createAdjustmentForRefund_firstCall_createsOneAdjustment() {
        RefundRequest refund = refundedRefund();
        when(revenueRepository.findByBooking_Id(500L))
                .thenReturn(List.of(revenue(1L, 10L, 77L, "1600000")));
        when(adjustmentRepository.findByRefundRequest_IdAndProviderProfile_Id(300L, 10L))
                .thenReturn(Optional.empty());
        when(providerProfileRepository.findById(10L)).thenReturn(Optional.of(profile(10L)));
        when(adjustmentRepository.save(any(FinancialAdjustment.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        FinancialAdjustment result = service.createAdjustmentForRefund(refund, 1L);

        assertNotNull(result);
        ArgumentCaptor<FinancialAdjustment> captor = ArgumentCaptor.forClass(FinancialAdjustment.class);
        verify(adjustmentRepository, times(1)).save(captor.capture());
        assertEquals(10L, captor.getValue().getProviderProfile().getId());
        assertEquals(77L, captor.getValue().getSourceSettlementId());
        // 1.000.000 × (1.600.000 / 2.000.000) = 800.000 ⇒ điều chỉnh -800.000
        assertEquals(new BigDecimal("-800000.00"), captor.getValue().getAmount());
    }

    @Test
    @DisplayName("BUG-FIN-04 - booking có NHIỀU đối tác ⇒ mỗi đối tác 1 phiếu, KHÔNG lẫn nhau")
    void createAdjustmentForRefund_multipleProviders_eachGetsItsOwnAdjustment() {
        RefundRequest refund = refundedRefund();
        when(revenueRepository.findByBooking_Id(500L)).thenReturn(List.of(
                revenue(1L, 10L, 77L, "1200000"),
                revenue(2L, 20L, 88L, "400000")));
        when(adjustmentRepository.findByRefundRequest_IdAndProviderProfile_Id(300L, 10L))
                .thenReturn(Optional.empty());
        when(adjustmentRepository.findByRefundRequest_IdAndProviderProfile_Id(300L, 20L))
                .thenReturn(Optional.empty());
        when(providerProfileRepository.findById(10L)).thenReturn(Optional.of(profile(10L)));
        when(providerProfileRepository.findById(20L)).thenReturn(Optional.of(profile(20L)));
        when(adjustmentRepository.save(any(FinancialAdjustment.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        service.createAdjustmentForRefund(refund, 1L);

        ArgumentCaptor<FinancialAdjustment> captor = ArgumentCaptor.forClass(FinancialAdjustment.class);
        verify(adjustmentRepository, times(2)).save(captor.capture());

        List<FinancialAdjustment> saved = captor.getAllValues();
        FinancialAdjustment forProvider10 = saved.stream()
                .filter(a -> a.getProviderProfile().getId().equals(10L)).findFirst().orElseThrow();
        FinancialAdjustment forProvider20 = saved.stream()
                .filter(a -> a.getProviderProfile().getId().equals(20L)).findFirst().orElseThrow();

        // Mỗi phiếu gắn với settlement + số tiền CỦA RIÊNG đối tác đó.
        assertEquals(77L, forProvider10.getSourceSettlementId());
        assertEquals(88L, forProvider20.getSourceSettlementId());
        // 1.000.000 × (1.200.000 / 2.000.000) = 600.000
        assertEquals(new BigDecimal("-600000.00"), forProvider10.getAmount());
        // 1.000.000 × (400.000 / 2.000.000) = 200.000
        assertEquals(new BigDecimal("-200000.00"), forProvider20.getAmount());
    }

    @Test
    @DisplayName("BUG-FIN-04 - chưa tất toán ⇒ KHÔNG tạo khoản điều chỉnh")
    void createAdjustmentForRefund_notSettled_returnsNull() {
        RefundRequest refund = refundedRefund();
        when(revenueRepository.findByBooking_Id(500L))
                .thenReturn(List.of(revenue(1L, 10L, null, "1600000")));

        assertNull(service.createAdjustmentForRefund(refund, 1L));
        verify(adjustmentRepository, never()).save(any(FinancialAdjustment.class));
    }

    @Test
    @DisplayName("BUG-FIN-04 - refund chưa REFUNDED ⇒ KHÔNG tạo khoản điều chỉnh")
    void createAdjustmentForRefund_notRefunded_returnsNull() {
        RefundRequest refund = refundedRefund();
        refund.setStatus(RefundStatus.PENDING_REVIEW);

        assertNull(service.createAdjustmentForRefund(refund, 1L));
        verify(revenueRepository, never()).findByBooking_Id(any());
    }

    @Test
    @DisplayName("Hoàn tiền DUPLICATE_PAYMENT hoặc LATE_PAYMENT_NO_CAPACITY ⇒ KHÔNG trừ doanh thu đối tác")
    void createAdjustmentForRefund_systemRefund_returnsNull() {
        RefundRequest dupRefund = refundedRefund();
        dupRefund.setRefundSource("DUPLICATE_PAYMENT");
        dupRefund.getPayment().setDuplicatePayment(true);
        assertNull(service.createAdjustmentForRefund(dupRefund, 1L));

        RefundRequest lateRefund = refundedRefund();
        lateRefund.setRefundSource("LATE_PAYMENT_NO_CAPACITY");
        assertNull(service.createAdjustmentForRefund(lateRefund, 1L));

        verify(revenueRepository, never()).findByBooking_Id(any());
        verify(adjustmentRepository, never()).save(any(FinancialAdjustment.class));
    }

    @Test
    @DisplayName("Hoàn tiền 0đ (bất khả kháng / hủy muộn <72h) ⇒ KHÔNG tạo khoản điều chỉnh 0đ")
    void createAdjustmentForRefund_zeroRefundAmount_returnsNull() {
        RefundRequest zeroRefund = refundedRefund();
        zeroRefund.setRefundedAmount(BigDecimal.ZERO);

        assertNull(service.createAdjustmentForRefund(zeroRefund, 1L));
        verify(revenueRepository, never()).findByBooking_Id(any());
    }

    @Test
    @DisplayName("Doanh thu đã tất toán gắn với payment khác ⇒ KHÔNG tạo khoản điều chỉnh nhầm payment")
    void createAdjustmentForRefund_differentPaymentId_skipsRevenue() {
        RefundRequest refund = refundedRefund();
        ProviderRevenue revOtherPayment = revenue(1L, 10L, 77L, "1600000");
        revOtherPayment.setPayment(Payment.builder().id(9999L).build());
        when(revenueRepository.findByBooking_Id(500L)).thenReturn(List.of(revOtherPayment));

        assertNull(service.createAdjustmentForRefund(refund, 1L));
        verify(adjustmentRepository, never()).save(any(FinancialAdjustment.class));
    }
}
