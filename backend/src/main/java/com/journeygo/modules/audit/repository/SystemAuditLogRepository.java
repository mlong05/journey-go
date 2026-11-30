package com.journeygo.modules.audit.repository;

import com.journeygo.modules.audit.entity.SystemAuditLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;

public interface SystemAuditLogRepository extends JpaRepository<SystemAuditLog, Long>,
        JpaSpecificationExecutor<SystemAuditLog> {

    Page<SystemAuditLog> findByActor_IdOrderByCreatedAtDesc(Long actorId, Pageable pageable);

    /**
     * (Batch 2.2) Danh sách HÀNH ĐỘNG đã tồn tại — dùng cho dropdown "Hành động"
     * ở trang Nhật ký kiểm toán.
     *
     * <p>⚠️ Vì sao không gọi {@code findAll()} rồi {@code .stream().map().distinct()}?
     * Cách đó nạp TOÀN BỘ bảng {@code system_audit_logs} vào RAM chỉ để lấy vài
     * chục tên hành động duy nhất. Bảng này là append-only nên chỉ ngày càng lớn.
     * Nay DB trả về đúng danh sách DISTINCT (dùng index {@code idx_system_audit_action}).
     */
    @Query("SELECT DISTINCT a.action FROM SystemAuditLog a WHERE a.action IS NOT NULL ORDER BY a.action ASC")
    List<String> findDistinctActions();

    /**
     * (Batch 2.1) Xuất dữ liệu — đẩy bộ lọc xuống SQL.
     *
     * <p>⚠️ Vì sao cần method riêng? Trước đây {@code ExportDataService} gọi
     * {@code findAll(pageable)} (50 000 dòng) rồi lọc trong bộ nhớ ⇒ tải toàn bộ
     * bảng lên RAM dù có bộ lọc rất hẹp.
     */
    @EntityGraph(attributePaths = {"actor"})
    @Query("""
            SELECT l FROM SystemAuditLog l
            WHERE (:from IS NULL OR l.createdAt >= :from)
              AND (:to IS NULL OR l.createdAt < :to)
              AND (:category IS NULL OR l.category = :category)
              AND (:keyword IS NULL
                   OR LOWER(COALESCE(l.actorEmail, '')) LIKE :keyword
                   OR LOWER(l.action) LIKE :keyword
                   OR LOWER(COALESCE(l.entityType, '')) LIKE :keyword
                   OR LOWER(COALESCE(l.detail, '')) LIKE :keyword)
            """)
    List<SystemAuditLog> findForExport(@Param("from") Instant from,
                                        @Param("to") Instant to,
                                        @Param("category") SystemAuditLog.Category category,
                                        @Param("keyword") String keyword,
                                        Pageable pageable);
}
