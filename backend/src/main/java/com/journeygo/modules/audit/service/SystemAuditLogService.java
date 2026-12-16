package com.journeygo.modules.audit.service;

import com.journeygo.modules.audit.dto.SystemAuditLogResponse;
import com.journeygo.modules.audit.entity.SystemAuditLog;
import com.journeygo.modules.audit.repository.SystemAuditLogRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.UserPrincipal;
import jakarta.persistence.criteria.Predicate;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Nhật ký kiểm toán hệ thống — ghi nhận & truy vết thao tác nhạy cảm toàn sàn.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SystemAuditLogService {

    private final SystemAuditLogRepository repository;
    private final UserRepository userRepository;

    // ── Helper IP ─────────────────────────────────────────────────────────────

    /** Lấy IP thật của client (ưu tiên {@code X-Forwarded-For} / {@code X-Real-IP}). */
    public static String resolveClientIp(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return truncate(forwarded.split(",")[0].trim(), 45);
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return truncate(realIp.trim(), 45);
        }
        return truncate(request.getRemoteAddr(), 45);
    }

    // ── Ghi ───────────────────────────────────────────────────────────────────

    /**
     * Ghi một dòng nhật ký.
     *
     * <p>Dùng {@code REQUIRES_NEW} trực tiếp trên mọi phương thức public (không self-invocation)
     * để việc ghi nhật ký KHÔNG bị rollback khi thao tác nghiệp vụ thất bại.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void log(SystemAuditLog.Category category,
                    String action,
                    UserPrincipal actor,
                    String entityType,
                    String entityId,
                    String ipAddress,
                    SystemAuditLog.Outcome outcome,
                    String detail) {
        persistFromPrincipal(category, action, actor, entityType, entityId, ipAddress, outcome, detail);
    }

    /** Ghi nhật ký thao tác thành công. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logSuccess(SystemAuditLog.Category category, String action, UserPrincipal actor,
                           String entityType, String entityId, String ipAddress, String detail) {
        persistFromPrincipal(category, action, actor, entityType, entityId, ipAddress,
                SystemAuditLog.Outcome.SUCCESS, detail);
    }

    /** Ghi nhật ký thao tác thất bại (VD: đăng nhập sai mật khẩu). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logFailure(SystemAuditLog.Category category, String action, UserPrincipal actor,
                           String entityType, String entityId, String ipAddress, String detail) {
        persistFromPrincipal(category, action, actor, entityType, entityId, ipAddress,
                SystemAuditLog.Outcome.FAILURE, detail);
    }

    /** Ghi nhật ký thao tác bị từ chối (không đủ quyền / vi phạm chính sách). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logDenied(SystemAuditLog.Category category, String action, UserPrincipal actor,
                          String entityType, String entityId, String ipAddress, String detail) {
        persistFromPrincipal(category, action, actor, entityType, entityId, ipAddress,
                SystemAuditLog.Outcome.DENIED, detail);
    }

    /**
     * Ghi nhật ký khi chưa có {@link UserPrincipal} trong SecurityContext
     * (VD: đăng nhập thành công / thất bại).
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void logForActor(SystemAuditLog.Category category,
                            String action,
                            Long actorId,
                            String actorEmail,
                            String actorRole,
                            String entityType,
                            String entityId,
                            String ipAddress,
                            SystemAuditLog.Outcome outcome,
                            String detail) {
        persist(category, action, actorId, actorEmail, actorRole,
                entityType, entityId, ipAddress, outcome, detail);
    }

    private void persistFromPrincipal(SystemAuditLog.Category category,
                                      String action,
                                      UserPrincipal actor,
                                      String entityType,
                                      String entityId,
                                      String ipAddress,
                                      SystemAuditLog.Outcome outcome,
                                      String detail) {
        Long actorId = actor != null ? actor.getId() : null;
        String actorEmail = actor != null ? actor.getEmail() : null;
        String actorRole = null;
        if (actor != null && actor.getAuthorities() != null && !actor.getAuthorities().isEmpty()) {
            actorRole = actor.getAuthorities().iterator().next().getAuthority().replace("ROLE_", "");
        }
        persist(category, action, actorId, actorEmail, actorRole,
                entityType, entityId, ipAddress, outcome, detail);
    }

    private void persist(SystemAuditLog.Category category,
                         String action,
                         Long actorId,
                         String actorEmail,
                         String actorRole,
                         String entityType,
                         String entityId,
                         String ipAddress,
                         SystemAuditLog.Outcome outcome,
                         String detail) {
        try {
            User actorEntity = actorId != null ? userRepository.findById(actorId).orElse(null) : null;
            String normalizedRole = actorRole == null ? null : actorRole.replaceFirst("^ROLE_", "");
            repository.save(SystemAuditLog.builder()
                    .actor(actorEntity)
                    .actorEmail(truncate(actorEmail, 100))
                    .actorRole(truncate(normalizedRole, 40))
                    .category(category == null ? SystemAuditLog.Category.SYSTEM : category)
                    .action(truncate(action, 60))
                    .entityType(truncate(entityType, 40))
                    .entityId(truncate(entityId, 64))
                    .ipAddress(truncate(ipAddress, 45))
                    .outcome(outcome == null ? SystemAuditLog.Outcome.SUCCESS : outcome)
                    .detail(detail)
                    .build());
        } catch (Exception ex) {
            // ⚠️ Ghi nhật ký thất bại KHÔNG được làm hỏng thao tác nghiệp vụ.
            log.warn("[AuditLog] Không ghi được nhật ký action={} : {}", action, ex.getMessage());
        }
    }

    private static String truncate(String value, int maxLen) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLen ? trimmed : trimmed.substring(0, maxLen);
    }

    // ── Đọc ───────────────────────────────────────────────────────────────────

    /**
     * Danh sách nhật ký có lọc.
     *
     * @param category nhóm thao tác (null = tất cả)
     * @param action   hành động cụ thể (null = tất cả)
     * @param actorId  người thực hiện (null = tất cả)
     * @param keyword  tìm trong email / action / entity / detail
     */
    @Transactional(readOnly = true)
    public Page<SystemAuditLogResponse> list(String category,
                                             String action,
                                             Long actorId,
                                             String keyword,
                                             Pageable pageable) {
        Specification<SystemAuditLog> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (category != null && !category.isBlank()) {
                predicates.add(cb.equal(
                        root.get("category"),
                        SystemAuditLog.Category.valueOf(category.trim().toUpperCase(Locale.ROOT))));
            }
            if (action != null && !action.isBlank()) {
                predicates.add(cb.equal(root.get("action"), action));
            }
            if (actorId != null) {
                predicates.add(cb.equal(root.get("actor").get("id"), actorId));
            }
            if (keyword != null && !keyword.isBlank()) {
                String like = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(cb.coalesce(root.get("actorEmail"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("action"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("entityType"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("entityId"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("detail"), "")), like)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return repository.findAll(spec, pageable).map(SystemAuditLogResponse::fromEntity);
    }

    /**
     * Danh sách hành động đã có trong nhật ký (dùng cho bộ lọc dropdown).
     *
     * <p>⚠️ Batch 2.2 — trước đây gọi {@code repository.findAll()} rồi
     * {@code .stream().map(...).distinct()} ⇒ nạp TOÀN BỘ bảng {@code system_audit_logs}
     * (append-only, chỉ ngày càng lớn) vào RAM chỉ để lấy vài chục tên hành động.
     * Nay DB trả về {@code SELECT DISTINCT action} dùng index {@code idx_system_audit_action}.
     */
    @Transactional(readOnly = true)
    public List<String> knownActions() {
        return repository.findDistinctActions();
    }
}
