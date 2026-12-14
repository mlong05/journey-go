package com.journeygo.modules.providerrevenue.service;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.common.security.AuthorizationGuard;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.event.BookingCompletedEvent;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.experience.entity.Experience;
import com.journeygo.modules.experience.exception.BusinessException;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.finance.service.CommissionPolicyService;
import com.journeygo.modules.providerprofile.entity.ProviderProfile;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.providerrevenue.dto.response.EligibilityEvaluationResponse;
import com.journeygo.modules.providerrevenue.dto.response.ProviderRevenueResponse;
import com.journeygo.modules.providerrevenue.entity.ProviderRevenue;
import com.journeygo.modules.providerrevenue.entity.enums.DeferredReason;
import com.journeygo.modules.providerrevenue.entity.enums.ProviderRevenueStatus;
import com.journeygo.modules.providerrevenue.repository.ProviderRevenueRepository;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.entity.enums.PaymentStatus;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.event.RefundCompletedEvent;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.settlement.entity.SettlementPeriod;
import com.journeygo.modules.settlement.entity.enums.FinancialAdjustmentStatus;
import com.journeygo.modules.settlement.repository.FinancialAdjustmentRepository;
import com.journeygo.modules.user.entity.User;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * ProviderProfile Revenue — ghi nhận và theo dõi doanh thu ProviderProfile.
 *
 * <p>Quy tắc nghiệp vụ (Mục 4 & 5 tài liệu):
 * <ul>
 *   <li><b>4.1</b> — Doanh thu gắn với Payment <b>thực sự</b> dùng để thanh toán Booking.
 *       Booking chỉ phát sinh doanh thu có thể tất toán <b>sau khi trải nghiệm hoàn thành</b>;
 *       ngày hoàn thành trải nghiệm là căn cứ xác định kỳ doanh thu.</li>
 *   <li><b>4.3</b> — Không chuyển {@code SETTLED} về {@code PENDING} để xử lý Refund —
 *       dùng giao dịch điều chỉnh riêng.</li>
 *   <li><b>5</b> — 9 điều kiện lọc đủ tư cách tất toán, đánh giá lại mỗi khi có sự kiện quan
 *       trọng (Booking hoàn thành, Payment xác minh, Refund có kết quả cuối cùng,
 *       Settlement bị từ chối/hủy).</li>
 *   <li><b>6</b> — Công thức: {@code NetCollected = Gross − Refund},
 *       {@code Commission = NetCollected × Rate},
 *       {@code ProviderProfileNet = NetCollected − Commission + Adjustments}.</li>
 * </ul>
 *
 * <p><b>Quy tắc "ghi nhận đúng một lần"</b>: mỗi cặp (Booking, ProviderProfile) chỉ có tối đa một bản
 * ghi doanh thu — ràng buộc duy nhất ở tầng database ({@code uk_provider_revenue_booking_provider}).
 * Bản ghi được tạo khi Payment được xác minh thành công và được <b>cập nhật</b> (không tạo mới)
 * khi có thêm thông tin (hoàn thành trải nghiệm, Refund có kết quả).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ProviderRevenueService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    /** Số lần thử lại tối đa khi tính lại doanh thu sau refund thất bại (mục 0.3.3). */
    private static final int REVENUE_RECALC_MAX_ATTEMPTS = 3;

    /** Thời gian chờ giữa hai lần thử lại (mục 0.3.3). */
    private static final long REVENUE_RECALC_RETRY_DELAY_MS = 500L;

    private final ProviderRevenueRepository revenueRepository;
    private final ProviderProfileRepository providerProfileRepository;
    private final BookingRepository bookingRepository;
    private final PaymentRepository paymentRepository;
    private final ExperienceRepository experienceRepository;
    private final RefundRequestRepository refundRepository;
    private final FinancialAdjustmentRepository financialAdjustmentRepository;
    private final FinanceProperties financeProperties;
    private final CommissionPolicyService commissionPolicyService;

    /**
     * Transaction manager — dùng để mở giao dịch RIÊNG ({@code REQUIRES_NEW}) cho
     * listener {@code RefundCompletedEvent} (mục 0.3.3).
     */
    private final PlatformTransactionManager transactionManager;

    /**
     * Template chạy trong giao dịch độc lập — listener sự kiện dùng template này để
     * việc tính lại doanh thu KHÔNG giao dịch với giao dịch gốc đã commit.
     */
    private TransactionTemplate revenueTransactionTemplate;

    @PostConstruct
    void initTransactionTemplate() {
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.revenueTransactionTemplate = template;
    }

    // ── Ghi nhận doanh thu ────────────────────────────────────────────────────

    /**
     * Ghi nhận doanh thu cho một Booking sau khi Payment được xác minh thành công.
     *
     * <p>Idempotent: nếu đã có bản ghi cho (Booking, ProviderProfile) thì chỉ cập nhật, KHÔNG tạo mới.
     * Điều này bảo đảm "một Booking — một nguồn doanh thu hợp lệ" và "không ghi nhận doanh thu
     * lần thứ hai" khi callback trùng (UC-04).
     *
     * @param booking Booking có Payment thành công
     * @param payment Payment đã được xác minh thành công
     */
    @Transactional
    public List<ProviderRevenueResponse> recordRevenueForBooking(Booking booking, Payment payment) {
        if (payment.getStatus() != PaymentStatus.SUCCESS) {
            log.warn("[ProviderRevenue] Payment {} chưa SUCCESS — không ghi nhận doanh thu", payment.getId());
            return List.of();
        }
        if (payment.isDuplicatePayment()) {
            // Khoản tiền dư (UC-04) — không tạo doanh thu ProviderProfile lần thứ hai.
            log.warn("[ProviderRevenue] Payment {} là khoản tiền DƯ — không ghi nhận doanh thu", payment.getId());
            return List.of();
        }

        Map<Long, BigDecimal> grossPerProviderProfile = resolveGrossPerProviderProfile(booking);
        if (grossPerProviderProfile.isEmpty()) {
            log.info("[ProviderRevenue] Booking {} không có ProviderProfile nào được ánh xạ — bỏ qua ghi nhận doanh thu",
                    booking.getId());
            return List.of();
        }

        BigDecimal totalOriginalGross = grossPerProviderProfile.values().stream()
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        List<ProviderRevenue> saved = new ArrayList<>();
        for (Map.Entry<Long, BigDecimal> entry : grossPerProviderProfile.entrySet()) {
            ProviderProfile providerProfile = providerProfileRepository.findById(entry.getKey()).orElse(null);
            if (providerProfile == null) {
                continue;
            }
            ProviderRevenue revenue = revenueRepository.findByBooking_IdAndProviderProfile_Id(booking.getId(), providerProfile.getId())
                    .orElseGet(() -> ProviderRevenue.builder()
                            .providerProfile(providerProfile)
                            .booking(booking)
                            .payment(payment)
                            .grossAmount(entry.getValue())
                            .status(ProviderRevenueStatus.PENDING)
                            .build());

            // Cập nhật các trường có thể thay đổi (payment gốc, giá trị).
            revenue.setPayment(payment);
            revenue.setGrossAmount(entry.getValue());
            revenue.setCommissionRate(resolveCommissionRate(providerProfile));

            // Phân bổ voucher giảm giá cho khoản doanh thu này
            BigDecimal voucherShare = BigDecimal.ZERO;
            com.journeygo.modules.voucher.entity.enums.VoucherScope scope = booking.getVoucherScope();
            if (booking.getDiscountAmount() != null && booking.getDiscountAmount().compareTo(BigDecimal.ZERO) > 0 && scope != null) {
                if (totalOriginalGross.compareTo(BigDecimal.ZERO) > 0) {
                    voucherShare = booking.getDiscountAmount()
                            .multiply(entry.getValue())
                            .divide(totalOriginalGross, 2, RoundingMode.HALF_UP);
                } else {
                    voucherShare = booking.getDiscountAmount();
                }
            }
            revenue.setVoucherDiscount(voucherShare);
            revenue.setVoucherScope(scope);

            // Kỳ doanh thu: ưu tiên tháng hoàn thành trải nghiệm; nếu chưa hoàn thành thì
            // tạm dùng tháng ngày trải nghiệm — sẽ cập nhật lại khi Booking hoàn thành.
            revenue.setCompletedDate(resolveCompletedDate(booking));
            revenue.setRevenuePeriod(ProviderRevenue.periodOf(resolveCompletedDate(booking)));

            refreshFinancials(revenue);
            revenueRepository.save(revenue);
            saved.add(revenue);
        }

        log.info("[ProviderRevenue] Đã ghi nhận doanh thu cho booking {} — {} providerProfile, gross={}",
                booking.getId(), saved.size(), payment.getAmount());
        return saved.stream().map(ProviderRevenueResponse::fromEntity).toList();
    }

    /**
     * Tính lại doanh thu và đánh giá lại điều kiện tất toán cho một Booking.
     *
     * <p>Được gọi khi: Booking hoàn thành, Refund có kết quả cuối cùng, Settlement bị từ chối.
     */
    @Transactional
    public void reevaluateForBooking(Long bookingId) {
        List<ProviderRevenue> revenues = revenueRepository.findByBooking_Id(bookingId);
        if (revenues.isEmpty()) {
            return;
        }
        for (ProviderRevenue revenue : revenues) {
            refreshFinancials(revenue);
            applyEligibility(revenue);
            revenueRepository.save(revenue);
        }
    }

    // ── Event listeners ───────────────────────────────────────────────────────

    /**
     * Booking hoàn thành trải nghiệm → cập nhật kỳ doanh thu và đánh giá lại điều kiện.
     */
    @EventListener
    @Transactional
    public void onBookingCompleted(BookingCompletedEvent event) {
        log.info("[ProviderRevenue] Nhận sự kiện Booking hoàn thành id={}", event.bookingId());
        reevaluateForBooking(event.bookingId());
    }

    /**
     * Refund hoàn tất thành công → cập nhật số tiền hoàn và tính lại doanh thu ProviderProfile.
     *
     * <p>⚠️ <b>AFTER_COMMIT + REQUIRES_NEW + cô lập lỗi + thử lại</b> (mục 0.3.3):
     * <ul>
     *   <li>Sự kiện được xử lý <b>SAU</b> khi giao dịch ghi nhận {@code REFUNDED} đã
     *       commit — nếu tính lại doanh thu lỗi thì KHÔNG được kéo ngược trạng thái
     *       {@code REFUNDED} về {@code rollback} (tiền đã về tài khoản khách rồi).</li>
     *   <li>Chạy trong giao dịch <b>RIÊNG</b> ({@code REQUIRES_NEW}) ⇒ lỗi ở đây
     *       không ảnh hưởng giao dịch gốc.</li>
     *   <li>Lỗi được bắt lại và <b>thử lại</b> (tối đa {@value #REVENUE_RECALC_MAX_ATTEMPTS} lần);
     *       nếu vẫn fail thì chỉ ghi log ⇒ không làm hỏng cả chuỗi sự kiện. Tác vụ nền
     *       đối soát sẽ tính lại doanh thu ở lần chạy kế tiếp.</li>
     * </ul>
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onRefundCompleted(RefundCompletedEvent event) {
        log.info("[ProviderRevenue] Nhận sự kiện Refund hoàn thành id={} booking={}",
                event.refundId(), event.bookingId());
        if (event.bookingId() == null) {
            return;
        }
        Long bookingId = event.bookingId();
        for (int attempt = 1; attempt <= REVENUE_RECALC_MAX_ATTEMPTS; attempt++) {
            try {
                revenueTransactionTemplate.executeWithoutResult(status ->
                        reevaluateForBooking(bookingId));
                return;
            } catch (Exception e) {
                // ⚠️ CÔ LẬP LỖI — không được làm hỏng giao dịch đã commit (tiền đã hoàn).
                log.error("[ProviderRevenue] Không tính lại được doanh thu cho booking {} sau refund {} "
                                + "(lần {}/{}): {}",
                        bookingId, event.refundId(), attempt, REVENUE_RECALC_MAX_ATTEMPTS,
                        e.getMessage(), e);
                if (attempt < REVENUE_RECALC_MAX_ATTEMPTS) {
                    try {
                        Thread.sleep(REVENUE_RECALC_RETRY_DELAY_MS);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
            }
        }
        log.error("[ProviderRevenue] BỎ QUA tính lại doanh thu cho booking {} sau refund {} — "
                        + "sẽ được tác vụ nền đối soát xử lý lại",
                bookingId, event.refundId());
    }

    // ── Đánh giá điều kiện (Mục 5 — 9 điều kiện) ─────────────────────────────

    /**
     * Đánh giá 9 điều kiện đủ tư cách tất toán và cập nhật trạng thái.
     *
     * <p>Điều kiện (theo bảng Mục 5):
     * <ol>
     *   <li>Payment thành công (đã xác minh).</li>
     *   <li>Booking hoàn thành trải nghiệm.</li>
     *   <li>Không có Refund chưa có kết quả cuối cùng (chờ duyệt / đang xử lý / chưa rõ).</li>
     *   <li>Đã cập nhật Refund thành công vào số tiền hoàn.</li>
     *   <li>Không có vấn đề đối soát (chưa có khoản điều chỉnh tài chính chờ xử lý).</li>
     *   <li>Chưa được tất toán (chấm theo ngữ cảnh — ứng viên hoặc duyệt).</li>
     *   <li>Đã tính được doanh thu ProviderProfile (hoa hồng + điều chỉnh đã tính).</li>
     *   <li>Doanh thu còn lại &gt; 0.</li>
     *   <li>Kỳ doanh thu đã kết thúc.</li>
     * </ol>
     */
    @Transactional(readOnly = true)
    public EligibilityEvaluationResponse evaluateEligibility(Long revenueId) {
        ProviderRevenue revenue = revenueRepository.findById(revenueId)
                .orElseThrow(() -> new AppException(ErrorCode.PROVIDER_REVENUE_NOT_FOUND));
        requireFinanceAccess(revenue);
        return evaluate(revenue, EvaluationMode.CANDIDATE, null);
    }

    /**
     * Đánh giá điều kiện ứng viên mà KHÔNG kiểm tra quyền sở hữu.
     *
     * <p>Dành cho luồng nội bộ (tác vụ nền tự động tạo đợt tất toán) — chạy ngoài phạm vi
     * HTTP ⇒ không có {@code SecurityContext} ⇒ {@link #requireFinanceAccess} sẽ ném lỗi
     * "không có quyền xem dữ liệu tài chính". Ở đây ta bỏ qua guard vì dữ liệu đang được
     * xử lý ở tầng hệ thống (không phải hành động của một user cụ thể), và kết quả vẫn
     * được Admin kiểm tra lại khi duyệt đợt.
     *
     * @param revenueId khoản doanh thu cần đánh giá
     */
    @Transactional(readOnly = true)
    public EligibilityEvaluationResponse evaluateEligibilityInternal(Long revenueId) {
        ProviderRevenue revenue = revenueRepository.findById(revenueId)
                .orElseThrow(() -> new AppException(ErrorCode.PROVIDER_REVENUE_NOT_FOUND));
        return evaluate(revenue, EvaluationMode.CANDIDATE, null);
    }

    /**
     * Đánh giá điều kiện khi DUYỆT một đợt tất toán.
     *
     * <p>Khác với {@link #evaluateEligibility(Long)} (chế độ ứng viên), ở chế độ này khoản
     * doanh thu ĐÃ được gắn vào đợt tất toán đang duyệt — nên điều kiện 6 được chấm theo
     * nghĩa "đúng thuộc đợt này và chưa bị tất toán", thay vì "chưa thuộc đợt nào".
     *
     * <p>Trước đây điều kiện 6 luôn yêu cầu {@code settlementId == null}, khiến mọi đợt
     * tất toán bị từ chối với lý do {@code FINANCIAL_REVIEW_REQUIRED} dù dữ liệu hoàn toàn hợp lệ.
     *
     * @param revenueId   khoản doanh thu
     * @param settlementId đợt tất toán đang duyệt
     */
    @Transactional(readOnly = true)
    public EligibilityEvaluationResponse evaluateForApproval(Long revenueId, Long settlementId) {
        ProviderRevenue revenue = revenueRepository.findById(revenueId)
                .orElseThrow(() -> new AppException(ErrorCode.PROVIDER_REVENUE_NOT_FOUND));
        requireFinanceAccess(revenue);
        return evaluate(revenue, EvaluationMode.APPROVAL, settlementId);
    }

    private EligibilityEvaluationResponse evaluate(ProviderRevenue revenue,
                                                   EvaluationMode mode,
                                                   Long settlementId) {
        List<EligibilityEvaluationResponse.CheckItem> checks = new ArrayList<>();
        DeferredReason deferred = null;

        // 1. Payment thành công — đã xác minh
        Payment payment = revenue.getPayment();
        boolean paymentOk = payment != null
                && payment.getStatus() == PaymentStatus.SUCCESS
                && !payment.isDuplicatePayment()
                && payment.getPaidAt() != null;
        checks.add(check("1_PAYMENT_VERIFIED", "Payment thành công đã được xác minh", paymentOk,
                paymentOk ? "OK" : "Payment chưa được xác minh thành công"));
        if (!paymentOk) deferred = DeferredReason.PAYMENT_NOT_VERIFIED;

        List<RefundRequest> refunds = refundRepository.findByPayment_IdOrderByCreatedAtDesc(
                payment != null ? payment.getId() : -1L);

        // 2. Booking hoàn thành trải nghiệm (hoặc đã hủy tour có hoàn tiền một phần/0% giữ lại phí hủy)
        Booking booking = revenue.getBooking();
        boolean hasFinalizedTourCancellationRefund = refunds.stream()
                .anyMatch(r -> r.getStatus() == RefundStatus.REFUNDED
                        && (r.getRefundSource() == null || r.getRefundSource().isBlank()));
        boolean bookingCompleted = booking != null && (
                booking.getStatus() == BookingStatus.COMPLETED
                        || (booking.getStatus() == BookingStatus.CANCELLED
                        && booking.getPaidAt() != null
                        && hasFinalizedTourCancellationRefund));
        checks.add(check("2_BOOKING_COMPLETED", "Booking đã hoàn thành trải nghiệm", bookingCompleted,
                bookingCompleted ? "OK" : "Booking chưa hoàn thành trải nghiệm"));
        if (!bookingCompleted && deferred == null) deferred = DeferredReason.BOOKING_NOT_COMPLETED;

        // 3. Không có Refund chưa có kết quả cuối cùng
        List<RefundRequest> unresolved = refunds.stream()
                .filter(r -> r.getStatus() == RefundStatus.PENDING_REVIEW
                        || r.getStatus() == RefundStatus.APPROVED
                        || r.getStatus().isPendingResult())
                .toList();
        checks.add(check("3_NO_PENDING_REFUND", "Không có Refund chưa có kết quả cuối cùng",
                unresolved.isEmpty(),
                unresolved.isEmpty() ? "OK"
                        : unresolved.size() + " yêu cầu refund đang chờ/processing"));
        if (!unresolved.isEmpty() && deferred == null) deferred = DeferredReason.REFUND_PENDING;

        // 4. Đã cập nhật Refund thành công — số tiền hoàn trên khoản doanh thu này
        //    phải KHỚP với số tiền hoàn đã hoàn thành (đã phân bổ theo tỷ lệ gross).
        //
        //    ⚠️ Điều kiện cũ dùng `refundAmount <= refundedTotal` ⇒ bị ĐẢO:
        //    khi khoản doanh thu CHƯA cập nhật refund (refundAmount = 0) thì 0 <= tổng
        //    ⇒ điều kiện lại TRUE ⇒ hệ thống tưởng đã áp refund và cho qua bước 4.
        //    Điều kiện đúng là so sánh với SỐ TIỀN HOÀN ĐÃ PHÂN BỔ cho khoản doanh thu này.
        BigDecimal refundedTotal = refunds.stream()
                .filter(r -> r.getStatus() == RefundStatus.REFUNDED)
                .map(RefundRequest::getRefundedAmount)
                .filter(a -> a != null)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal expectedRefundShare = resolveRefundShare(revenue, refundedTotal);
        boolean refundApplied = revenue.getRefundAmount() != null
                && revenue.getRefundAmount().compareTo(expectedRefundShare) == 0;
        checks.add(check("4_REFUND_APPLIED", "Số tiền Refund thành công đã được cập nhật", refundApplied,
                "refundAmount=" + revenue.getRefundAmount() + " / đã hoàn thành=" + refundedTotal
                        + " / kỳ vọng=" + expectedRefundShare));

        // 5. Không có vấn đề đối soát — chưa có khoản điều chỉnh tài chính chờ xử lý
        boolean hasPendingAdjustment = financialAdjustmentRepository
                .findByProviderProfile_IdAndStatus(revenue.getProviderProfile().getId(), FinancialAdjustmentStatus.PENDING)
                .stream()
                .anyMatch(a -> a.getRefundRequest() == null
                        || (a.getRefundRequest().getPayment() != null
                        && a.getRefundRequest().getPayment().getId().equals(payment != null ? payment.getId() : -1L)));
        checks.add(check("5_NO_RECONCILIATION_ISSUE", "Không có vấn đề đối soát tài chính",
                !hasPendingAdjustment,
                hasPendingAdjustment ? "Có khoản điều chỉnh tài chính chờ xử lý" : "OK"));
        if (hasPendingAdjustment && deferred == null) deferred = DeferredReason.FINANCIAL_REVIEW_REQUIRED;

        // 6. Chưa được tất toán
        //
        // QUAN TRỌNG: điều kiện này phụ thuộc ngữ cảnh.
        //  • Chế độ CANDIDATE (lúc xem ứng viên / tạo bản nháp): khoản doanh thu phải
        //    CHƯA thuộc đợt nào → status == ELIGIBLE và settlementId == null.
        //  • Chế độ APPROVAL (lúc duyệt): khoản doanh thu BẮT BUỘC đã ở IN_SETTLEMENT và
        //    trỏ đúng settlementId của đợt đang duyệt. Nếu chấm theo nghĩa "chưa thuộc
        //    đợt nào" thì mọi đợt tất toán sẽ luôn fail ở bước duyệt.
        boolean notSettled;
        String settledDetail;
        if (mode == EvaluationMode.APPROVAL) {
            boolean belongsToThisSettlement = revenue.getSettlementId() != null
                    && revenue.getSettlementId().equals(settlementId);
            boolean notSettledYet = revenue.getStatus() != ProviderRevenueStatus.SETTLED;
            notSettled = belongsToThisSettlement && notSettledYet;
            settledDetail = "status=" + revenue.getStatus()
                    + ", settlementId=" + revenue.getSettlementId()
                    + " (đợt đang duyệt=" + settlementId + ")";
        } else {
            notSettled = revenue.getStatus() != ProviderRevenueStatus.IN_SETTLEMENT
                    && revenue.getStatus() != ProviderRevenueStatus.SETTLED
                    && revenue.getSettlementId() == null;
            settledDetail = "status=" + revenue.getStatus()
                    + ", settlementId=" + revenue.getSettlementId();
        }
        checks.add(check("6_NOT_SETTLED",
                mode == EvaluationMode.APPROVAL
                        ? "Thuộc đúng đợt tất toán đang duyệt và chưa bị tất toán"
                        : "Chưa thuộc Settlement đang xử lý hoặc đã duyệt",
                notSettled, settledDetail));
        if (!notSettled && deferred == null) deferred = DeferredReason.FINANCIAL_REVIEW_REQUIRED;

        // 7. Đã tính được doanh thu ProviderProfile
        boolean calculated = revenue.getCommissionAmount() != null
                && revenue.getProviderNetAmount() != null
                && revenue.getCommissionRate() != null;
        checks.add(check("7_CALCULATED", "Hoa hồng và doanh thu ProviderProfile đã được tính", calculated,
                "commission=" + revenue.getCommissionAmount() + ", net=" + revenue.getProviderNetAmount()));
        if (!calculated && deferred == null) deferred = DeferredReason.FINANCIAL_REVIEW_REQUIRED;

        // 8. Doanh thu còn lại > 0
        BigDecimal net = revenue.getProviderNetAmount() != null ? revenue.getProviderNetAmount() : BigDecimal.ZERO;
        boolean positive = net.compareTo(BigDecimal.ZERO) > 0;
        checks.add(check("8_POSITIVE_NET", "Doanh thu còn lại sau Refund và điều chỉnh lớn hơn 0", positive,
                "providerNet=" + net));

        // 9. Kỳ doanh thu đã kết thúc — không tất toán doanh thu của kỳ chưa đóng.
        //
        // Điều kiện này chặn việc doanh thu kỳ TƯƠNG LAI (ví dụ 11/2026 khi hiện tại là
        // 10/2026) bị kéo vào đợt tất toán của kỳ đã đóng (ví dụ 09/2026) nhờ cơ chế
        // "doanh thu chuyển tiếp". Không có điều kiện này thì hệ thống có thể trả tiền
        // cho đối tác trước khi kỳ doanh thu thực sự kết thúc.
        boolean periodClosed = isPeriodClosed(revenue.getRevenuePeriod());
        checks.add(check("9_PERIOD_CLOSED", "Kỳ doanh thu đã kết thúc",
                periodClosed,
                periodClosed
                        ? "Kỳ " + revenue.getRevenuePeriod() + " đã đóng"
                        : "Kỳ " + revenue.getRevenuePeriod() + " chưa kết thúc — không được tất toán"));
        if (!periodClosed && deferred == null) deferred = DeferredReason.PERIOD_NOT_CLOSED;

        boolean eligible = checks.stream().allMatch(EligibilityEvaluationResponse.CheckItem::passed);
        if (!eligible && deferred == null) {
            deferred = DeferredReason.FINANCIAL_REVIEW_REQUIRED;
        }

        return EligibilityEvaluationResponse.builder()
                .eligible(eligible)
                .deferredReason(eligible ? null : deferred)
                .checks(checks)
                .build();
    }

    /**
     * Áp dụng kết quả đánh giá lên bản ghi doanh thu.
     *
     * <p>Không bao giờ hồi sinh khoản đã {@code SETTLED} (Mục 4.3) — trường hợp Refund phát
     * sinh sau tất toán được xử lý bằng khoản điều chỉnh tài chính riêng.
     */
    private void applyEligibility(ProviderRevenue revenue) {
        if (revenue.getStatus() == ProviderRevenueStatus.SETTLED
                || revenue.getStatus() == ProviderRevenueStatus.IN_SETTLEMENT) {
            return;
        }
        EligibilityEvaluationResponse evaluation = evaluate(revenue, EvaluationMode.CANDIDATE, null);
        if (evaluation.eligible()) {
            revenue.markEligible();
        } else {
            revenue.markPending(evaluation.deferredReason());
        }
    }

    // ── Tính toán tài chính ───────────────────────────────────────────────────

    /**
     * Cập nhật số tiền hoàn, hoa hồng và số tiền ProviderProfile được nhận.
     *
     * <p>Công thức (Mục 6):
     * <pre>
     * NetCollected     = GrossAmount − RefundAmount
     * Commission       = NetCollected × CommissionRate
     * ProviderNetAmount = NetCollected − Commission + AdjustmentAmount
     * </pre>
     */
    private void refreshFinancials(ProviderRevenue revenue) {
        // Tổng refund đã hoàn thành thành công của Payment gốc.
        BigDecimal refundedTotal = refundRepository
                .sumRefundedAmountByPayment(revenue.getPayment().getId());

        revenue.setRefundAmount(resolveRefundShare(revenue, refundedTotal));
        revenue.recalculate();
    }

    /**
     * Phân bổ số tiền hoàn cho một khoản doanh thu.
     *
     * <p>Nếu Booking có nhiều ProviderProfile, mỗi ProviderProfile gánh một phần refund
     * tương ứng với tỷ lệ doanh thu của họ trong tổng giá trị Booking.
     */
    private BigDecimal resolveRefundShare(ProviderRevenue revenue, BigDecimal refundedTotal) {
        if (refundedTotal == null || refundedTotal.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO;
        }
        BigDecimal bookingGross = totalGrossOfBooking(revenue.getBooking());
        if (bookingGross != null && bookingGross.compareTo(BigDecimal.ZERO) > 0
                && revenue.getGrossAmount() != null) {
            return refundedTotal.multiply(revenue.getGrossAmount())
                    .divide(bookingGross, 2, RoundingMode.HALF_UP);
        }
        return refundedTotal;
    }

    /**
     * Tổng doanh thu (gross) của tất cả các ProviderProfile trong một Booking — dùng để phân bổ refund.
     */
    private BigDecimal totalGrossOfBooking(Booking booking) {
        return revenueRepository.findByBooking_Id(booking.getId()).stream()
                .map(ProviderRevenue::getGrossAmount)
                .filter(a -> a != null)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Xác định ProviderProfile và giá trị doanh thu (gross) của họ trong một Booking.
     *
     * <p>Ánh xạ: Booking → Tour → TourDestination → Destination → Experience → người tạo
     * (ProviderProfile). Giá trị gross của mỗi ProviderProfile = tổng giá các Experience do ProviderProfile đó tạo.
     */
    private Map<Long, BigDecimal> resolveGrossPerProviderProfile(Booking booking) {
        Map<Long, BigDecimal> result = new LinkedHashMap<>();
        if (booking.getTour() == null) {
            return result;
        }
        // Tour tạo theo wizard 5 bước không có TourDestination/Experience riêng:
        // toàn bộ doanh thu thuộc về đối tác đã tạo tour (chủ tour).
        if (booking.getTour().isWizardTour()) {
            User owner = booking.getTour().getCreatedBy();
            if (owner == null) {
                return result;
            }
            providerProfileRepository.findByUser_Id(owner.getId()).ifPresent(profile ->
                    result.put(profile.getId(), resolveWizardGrossAmount(booking)));
            return result;
        }
        List<Long> destinationIds = booking.getTour().getTourDestinations() == null
                ? List.of()
                : booking.getTour().getTourDestinations().stream()
                        .map(td -> td.getDestination() != null ? td.getDestination().getId() : null)
                        .filter(java.util.Objects::nonNull)
                        .toList();
        if (destinationIds.isEmpty()) {
            return result;
        }

        List<Experience> experiences = experienceRepository
                .findByDestination_IdInOrderById(destinationIds);

        // Experience → userId (người tạo / ProviderProfile)
        List<Long> userIds = experiences.stream()
                .map(e -> e.getCreatedBy() != null ? e.getCreatedBy().getId() : null)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();
        if (userIds.isEmpty()) {
            return result;
        }

        Map<Long, Long> userIdToProviderProfileId = new LinkedHashMap<>();
        for (ProviderProfile providerProfile : providerProfileRepository.findByUserIds(userIds)) {
            userIdToProviderProfileId.put(providerProfile.getUser().getId(), providerProfile.getId());
        }

        for (Experience experience : experiences) {
            if (experience.getCreatedBy() == null) {
                continue;
            }
            Long providerProfileId = userIdToProviderProfileId.get(experience.getCreatedBy().getId());
            if (providerProfileId == null) {
                continue;
            }
            BigDecimal price = experience.getPrice() != null ? experience.getPrice() : BigDecimal.ZERO;
            result.merge(providerProfileId, price, BigDecimal::add);
        }
        return result;
    }

    /**
     * Doanh thu gốc (trước voucher) của tour tạo theo wizard.
     *
     * <p>⚠️ {@code booking.totalAmount} là số tiền ĐÃ TRỪ voucher ⇒ dùng nó làm
     * {@code grossAmount} sẽ khiến {@link ProviderRevenue#recalculate()} trừ voucher
     * MỘT LẦN NỮA (gross đã ròng + voucherDiscount lại bị trừ) ⇒ đối tác mất tiền
     * oan. Vì vậy gross phải là giá GỐC (chưa trừ voucher), giống hệt cách tính
     * gross của tour thường (tổng giá các Experience).
     *
     * <p>Giá gốc = {@code totalAmount + discountAmount}.
     */
    private BigDecimal resolveWizardGrossAmount(Booking booking) {
        BigDecimal total = booking.getTotalAmount() != null ? booking.getTotalAmount() : BigDecimal.ZERO;
        BigDecimal discount = booking.getDiscountAmount() != null
                ? booking.getDiscountAmount()
                : BigDecimal.ZERO;
        return total.add(discount);
    }

    /**
     * Tỷ lệ hoa hồng áp dụng — ưu tiên cấu hình riêng của ProviderProfile, sau đó mới tới mặc định.
     */
    private BigDecimal resolveCommissionRate(ProviderProfile providerProfile) {
        BigDecimal rate = providerProfile.getEffectiveCommissionRate();
        if (rate == null || rate.compareTo(BigDecimal.ZERO) == 0) {
            // Ưu tiên chính sách hoa hồng đang hiệu lực do Admin quản lý (BR-05);
            // chỉ fallback sang cấu hình tài chính mặc định khi chưa có chính sách nào.
            BigDecimal policyRate = commissionPolicyService.getEffectiveRate();
            if (policyRate != null && policyRate.compareTo(BigDecimal.ZERO) > 0) {
                return policyRate;
            }
            return financeProperties.getDefaultCommissionRate();
        }
        return rate;
    }

    /**
     * Ngày hoàn thành trải nghiệm — căn cứ xác định kỳ doanh thu.
     *
     * <p>Nếu Booking chưa hoàn thành, dùng tạm ngày trải nghiệm; khi Booking hoàn thành,
     * giá trị này được cập nhật lại theo {@code completedAt}.
     */
    private LocalDate resolveCompletedDate(Booking booking) {
        if (booking.getCompletedAt() != null) {
            return LocalDate.ofInstant(booking.getCompletedAt(), VIETNAM_ZONE);
        }
        return booking.getExperienceDate();
    }

    /**
     * Kỳ doanh thu đã kết thúc hay chưa.
     *
     * <p>Kỳ tất toán chia tháng thành các CHU KỲ 10 NGÀY (1-10, 11-20, 21-cuối tháng).
     * Một kỳ chỉ coi là đã đóng khi đã qua NGÀY CUỐI của kỳ.
     *
     * <p>Ví dụ: hôm nay 12/10/2026 ⇒ kỳ {@code 2026-10-1} (01→10/10) đã đóng;
     * kỳ {@code 2026-10-2} (11→20/10) chưa đóng.
     *
     * <p>Nếu cấu hình {@code app.finance.allow-open-period-settlement = true} thì kỳ hiện tại
     * cũng được coi là đã đóng (cho phép tất toán sớm). Kỳ TƯƠNG LAI (sau kỳ hiện tại)
     * <b>luôn</b> chưa đóng — không bao giờ tất toán trước khi kỳ đó thực sự kết thúc.
     *
     * <p>Kỳ chưa đóng ⇒ không được tất toán. Điều này ngăn việc doanh thu kỳ tương lai bị
     * kéo vào đợt tất toán của kỳ đã đóng qua cơ chế "doanh thu chuyển tiếp".
     */
    private boolean isPeriodClosed(String revenuePeriod) {
        if (revenuePeriod == null || revenuePeriod.isBlank()) {
            return false;
        }
        SettlementPeriod period = SettlementPeriod.parseOrNull(revenuePeriod);
        if (period == null) {
            log.warn("[ProviderRevenue] Không đọc được kỳ doanh thu '{}' — coi như chưa đóng", revenuePeriod);
            return false;
        }
        LocalDate today = LocalDate.now(VIETNAM_ZONE);

        // Kỳ đã qua hoàn toàn ⇒ luôn đóng.
        if (period.getEnd().isBefore(today)) {
            return true;
        }
        // Kỳ hiện tại — chỉ đóng khi Admin cho phép tất toán kỳ chưa kết thúc.
        return period.getEnd().equals(today) && financeProperties.isAllowOpenPeriodSettlement();
    }

    /**
     * Ngữ cảnh đánh giá điều kiện tất toán.
     */
    private enum EvaluationMode {
        /** Xem ứng viên / tạo bản nháp — khoản doanh thu chưa thuộc đợt nào. */
        CANDIDATE,
        /** Duyệt đợt tất toán — khoản doanh thu đã gắn vào đợt đang duyệt. */
        APPROVAL
    }

    private EligibilityEvaluationResponse.CheckItem check(String code, String description, boolean passed, String detail) {
        return EligibilityEvaluationResponse.CheckItem.builder()
                .code(code)
                .description(description)
                .passed(passed)
                .detail(detail)
                .build();
    }

    // ── Read ──────────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public ProviderRevenueResponse getById(Long id) {
        ProviderRevenue revenue = revenueRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.PROVIDER_REVENUE_NOT_FOUND));
        requireFinanceAccess(revenue);
        return ProviderRevenueResponse.fromEntity(revenue);
    }

    @Transactional(readOnly = true)
    public PageResponse<ProviderRevenueResponse> getByProviderProfile(Long providerProfileId, Pageable pageable) {
        requireFinanceAccessByProfileId(providerProfileId);
        Page<ProviderRevenue> page = revenueRepository.findByProviderProfile_IdOrderByCreatedAtDesc(providerProfileId, pageable);
        return PageResponse.from(page, ProviderRevenueResponse::fromEntity);
    }

    @Transactional(readOnly = true)
    public PageResponse<ProviderRevenueResponse> getByStatus(ProviderRevenueStatus status, Pageable pageable) {
        Page<ProviderRevenue> page = revenueRepository.findByStatus(status, pageable);
        return PageResponse.from(page, ProviderRevenueResponse::fromEntity);
    }

    @Transactional(readOnly = true)
    public List<ProviderRevenue> findEligibleByProviderProfile(Long providerProfileId) {
        return revenueRepository.findEligibleByProviderProfile(providerProfileId);
    }

    @Transactional(readOnly = true)
    public List<ProviderRevenue> findByBooking(Long bookingId) {
        List<ProviderRevenue> revenues = revenueRepository.findByBooking_Id(bookingId);
        // Một Booking có thể chứa Experience của nhiều đối tác — chỉ trả về các khoản
        // mà caller (Content Provider) sở hữu. ADMIN thì thấy tất cả.
        return revenues.stream()
                .filter(r -> AuthorizationGuard.isAdmin() || isOwnedByCurrentUser(r))
                .toList();
    }

    // ── Cô lập dữ liệu tài chính ─────────────────────────────────────────────

    /**
     * Chặn Content Provider đọc doanh thu của đối tác khác. ADMIN thì qua tất cả.
     */
    private void requireFinanceAccess(ProviderRevenue revenue) {
        ProviderProfile profile = revenue.getProviderProfile();
        User owner = profile == null ? null : profile.getUser();
        AuthorizationGuard.requireFinanceOwnerOrAdmin(owner == null ? null : owner.getId());
    }

    private void requireFinanceAccessByProfileId(Long providerProfileId) {
        ProviderProfile profile = providerProfileRepository.findById(providerProfileId)
                .orElseThrow(() -> new AppException(ErrorCode.PROVIDER_PROFILE_NOT_FOUND));
        User owner = profile.getUser();
        AuthorizationGuard.requireFinanceOwnerOrAdmin(owner == null ? null : owner.getId());
    }

    private boolean isOwnedByCurrentUser(ProviderRevenue revenue) {
        ProviderProfile profile = revenue.getProviderProfile();
        if (profile == null || profile.getUser() == null) {
            return false;
        }
        try {
            return profile.getUser().getId().equals(AuthorizationGuard.currentUserId());
        } catch (BusinessException e) {
            // Chưa xác thực → không ai sở hữu.
            return false;
        }
    }
}
