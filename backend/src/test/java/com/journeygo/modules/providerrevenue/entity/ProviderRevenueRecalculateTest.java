package com.journeygo.modules.providerrevenue.entity;

import com.journeygo.modules.voucher.entity.enums.VoucherScope;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Kiểm thử {@link ProviderRevenue#recalculate()} — Batch 0.3.4 (FIN-02).
 *
 * <p>FIN-02: hoàn 100% số tiền khách THỰC SỰ TRẢ ⇒ hoa hồng = 0 và tiền đối tác = 0.
 */
class ProviderRevenueRecalculateTest {

    private static final BigDecimal RATE = new BigDecimal("0.1500");

    private ProviderRevenue revenue(BigDecimal gross, BigDecimal voucher, BigDecimal refund,
                                    VoucherScope scope) {
        ProviderRevenue r = ProviderRevenue.builder()
                .grossAmount(gross)
                .voucherDiscount(voucher)
                .refundAmount(refund)
                .commissionRate(RATE)
                .voucherScope(scope)
                .build();
        r.recalculate();
        return r;
    }

    // ── FIN-02 — hoàn 100% ───────────────────────────────────────────────────

    @Test
    @DisplayName("FIN-02: hoàn đúng số tiền đã trả (có voucher PLATFORM) ⇒ hoa hồng = 0, tiền đối tác = 0")
    void fullRefundWithPlatformVoucher_yieldsZero() {
        // Giá gốc 1.000.000, voucher 100.000 ⇒ khách thực trả 900.000, hoàn hết 900.000.
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("900000"), VoucherScope.PLATFORM);

        assertEquals(0, r.getCommissionAmount().compareTo(BigDecimal.ZERO));
        assertEquals(0, r.getProviderNetAmount().compareTo(BigDecimal.ZERO));
    }

    @Test
    @DisplayName("FIN-02: hoàn 100% (voucher PARTNER) ⇒ hoa hồng = 0, tiền đối tác = 0")
    void fullRefundWithPartnerVoucher_yieldsZero() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("900000"), VoucherScope.PARTNER);

        assertEquals(0, r.getCommissionAmount().compareTo(BigDecimal.ZERO));
        assertEquals(0, r.getProviderNetAmount().compareTo(BigDecimal.ZERO));
    }

    @Test
    @DisplayName("FIN-02: hoàn 100% (không voucher) ⇒ hoa hồng = 0, tiền đối tác = 0")
    void fullRefundWithoutVoucher_yieldsZero() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), BigDecimal.ZERO,
                new BigDecimal("1000000"), null);

        assertEquals(0, r.getCommissionAmount().compareTo(BigDecimal.ZERO));
        assertEquals(0, r.getProviderNetAmount().compareTo(BigDecimal.ZERO));
    }

    @Test
    @DisplayName("FIN-02: hoàn vượt số tiền đã trả ⇒ vẫn là 0 (không âm)")
    void overRefund_yieldsZeroNotNegative() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), BigDecimal.ZERO,
                new BigDecimal("1200000"), null);

        assertEquals(0, r.getCommissionAmount().compareTo(BigDecimal.ZERO));
        assertEquals(0, r.getProviderNetAmount().compareTo(BigDecimal.ZERO));
    }

    // ── Hoàn một phần ────────────────────────────────────────────────────────

    @Test
    @DisplayName("Hoàn một phần 50% (không voucher) ⇒ hoa hồng 15% của phần giữ lại")
    void partialRefundWithoutVoucher() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), BigDecimal.ZERO,
                new BigDecimal("500000"), null);

        // Giữ lại 500.000 ⇒ hoa hồng = 75.000, đối tác = 425.000
        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("75000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("425000")));
    }

    @Test
    @DisplayName("Hoàn một phần — voucher PARTNER bị trừ tương ứng theo tỷ lệ giữ lại")
    void partialRefundWithPartnerVoucher() {
        // Giá gốc 1.000.000, voucher 100.000 (PARTNER) ⇒ trả 900.000; hoàn 450.000
        // ⇒ giữ lại 450.000 ⇒ tỷ lệ giữ lại = 450.000/900.000 = 0.5
        // ⇒ grossRetained = 500.000, effectiveVoucher = 50.000
        // ⇒ hoa hồng = 500.000 × 15% = 75.000
        // ⇒ đối tác = 450.000 − 75.000 = 375.000 (đã trừ voucher do đối tác chịu)
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("450000"), VoucherScope.PARTNER);

        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("75000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("375000")));
    }

    @Test
    @DisplayName("Hoàn một phần — voucher PLATFORM do nền tảng chịu ⇒ đối tác không bị trừ")
    void partialRefundWithPlatformVoucher() {
        // Giữ lại 450.000 ⇒ grossRetained = 500.000, effectiveVoucher = 50.000
        // ⇒ hoa hồng = 500.000 × 15% − 50.000 = 25.000
        // ⇒ đối tác = 450.000 − 25.000 = 425.000 (KHÔNG bị trừ voucher)
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("450000"), VoucherScope.PLATFORM);

        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("25000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("425000")));
    }

    @Test
    @DisplayName("Bảo toàn tiền thật: hoa hồng + tiền đối tác = số tiền khách giữ lại (không voucher)")
    void cashIsConservedWithoutVoucher() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), BigDecimal.ZERO,
                new BigDecimal("300000"), null);

        BigDecimal kept = r.getCommissionAmount().add(r.getProviderNetAmount());
        assertEquals(0, kept.compareTo(new BigDecimal("700000")));
    }

    @Test
    @DisplayName("Bảo toàn tiền thật khi voucher PARTNER: hoa hồng + tiền đối tác = tiền giữ lại")
    void cashIsConservedWithPartnerVoucher() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("300000"), VoucherScope.PARTNER);

        // Giữ lại = 900.000 − 300.000 = 600.000
        // ⇒ hoa hồng + đối tác = 600.000 (tiền thật khách giữ)
        BigDecimal kept = r.getCommissionAmount().add(r.getProviderNetAmount());
        assertEquals(0, kept.compareTo(new BigDecimal("600000")));
    }

    @Test
    @DisplayName("Bảo toàn tiền thật khi voucher PLATFORM: hoa hồng + tiền đối tác = tiền giữ lại")
    void cashIsConservedWithPlatformVoucher() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                new BigDecimal("300000"), VoucherScope.PLATFORM);

        BigDecimal kept = r.getCommissionAmount().add(r.getProviderNetAmount());
        assertEquals(0, kept.compareTo(new BigDecimal("600000")));
    }

    @Test
    @DisplayName("Voucher PLATFORM: nền tảng gánh phần voucher còn lại, đối tác không bị trừ")
    void platformVoucherIsBorneByPlatform() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), new BigDecimal("100000"),
                BigDecimal.ZERO, VoucherScope.PLATFORM);

        // Giữ lại 900.000 ⇒ grossRetained = 1.000.000, effectiveVoucher = 100.000
        // ⇒ hoa hồng = 150.000 − 100.000 = 50.000
        // ⇒ đối tác = 900.000 − 50.000 = 850.000 (KHÔNG bị trừ voucher nền tảng)
        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("50000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("850000")));
    }

    @Test
    @DisplayName("Không có refund ⇒ kết quả giống hành vi gốc (gross × rate)")
    void noRefund_matchesLegacyBehaviour() {
        ProviderRevenue r = revenue(new BigDecimal("1000000"), BigDecimal.ZERO,
                BigDecimal.ZERO, null);

        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("150000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("850000")));
    }

    @Test
    @DisplayName("Giữ nguyên khoản điều chỉnh (adjustment) khi còn doanh thu")
    void adjustmentIsApplied() {
        ProviderRevenue r = ProviderRevenue.builder()
                .grossAmount(new BigDecimal("1000000"))
                .voucherDiscount(BigDecimal.ZERO)
                .refundAmount(BigDecimal.ZERO)
                .commissionRate(RATE)
                .adjustmentAmount(new BigDecimal("20000"))
                .build();
        r.recalculate();

        assertEquals(0, r.getCommissionAmount().compareTo(new BigDecimal("150000")));
        assertEquals(0, r.getProviderNetAmount().compareTo(new BigDecimal("870000")));
    }

    @Test
    @DisplayName("Giá trị null không gây lỗi ⇒ hoa hồng 0, tiền đối tác 0")
    void nullValuesAreSafe() {
        ProviderRevenue r = ProviderRevenue.builder().build();
        r.recalculate();

        assertEquals(0, r.getCommissionAmount().compareTo(BigDecimal.ZERO));
        assertEquals(0, r.getProviderNetAmount().compareTo(BigDecimal.ZERO));
    }
}
