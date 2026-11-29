package com.journeygo.modules.settlement.repository;

import com.journeygo.modules.settlement.entity.FinancialAdjustment;
import com.journeygo.modules.settlement.entity.enums.FinancialAdjustmentStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface FinancialAdjustmentRepository extends JpaRepository<FinancialAdjustment, Long> {

    Page<FinancialAdjustment> findByProviderProfile_IdOrderByCreatedAtDesc(Long providerProfileId, Pageable pageable);

    List<FinancialAdjustment> findByProviderProfile_IdAndStatus(Long providerProfileId, FinancialAdjustmentStatus status);

    Page<FinancialAdjustment> findByStatus(FinancialAdjustmentStatus status, Pageable pageable);

    boolean existsByRefundRequest_IdAndStatus(Long refundRequestId, FinancialAdjustmentStatus status);

    /**
     * Tìm khoản điều chỉnh đã tồn tại cho (refund, providerProfile).
     *
     * <p>⚠️ BUG-FIN-04: dùng cho IDEMPOTENCY — không được tạo TRÙNG khoản điều chỉnh
     * khi hàm được gọi lại (retry / replay / double-click).
     */
    Optional<FinancialAdjustment> findByRefundRequest_IdAndProviderProfile_Id(
            Long refundRequestId, Long providerProfileId);
}
