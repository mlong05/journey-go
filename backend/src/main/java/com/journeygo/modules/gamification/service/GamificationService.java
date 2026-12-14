package com.journeygo.modules.gamification.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.experience.exception.BusinessException;
import com.journeygo.modules.gamification.dto.*;
import com.journeygo.modules.voucher.dto.response.VoucherResponse;
import com.journeygo.modules.voucher.repository.VoucherRepository;
import com.journeygo.modules.voucher.entity.Voucher;
import com.journeygo.modules.gamification.entity.*;
import com.journeygo.modules.gamification.entity.enums.BadgeType;
import com.journeygo.modules.gamification.entity.enums.PointTransactionType;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import com.journeygo.modules.gamification.repository.*;
import com.journeygo.modules.notification.entity.enums.NotificationType;
import com.journeygo.modules.notification.service.NotificationPublisher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import com.journeygo.modules.achievement.event.PointsEarnedEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

@Slf4j
@Service
@RequiredArgsConstructor
public class GamificationService {

    private static final String PLACEHOLDER_ICON_HOST = "https://assets.journeygo.com/";
    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    /** ⚠️ BUG-CON-01 — số lần thử lại khi gặp xung đột phiên bản trên `user_points`. */
    static final int POINT_OPERATION_MAX_ATTEMPTS = 3;

    /** ⚠️ BUG-CON-01 — thời gian chờ giữa 2 lần thử (ms). */
    static final long POINT_OPERATION_RETRY_DELAY_MS = 50L;

    private final BadgeRepository badgeRepository;
    private final NotificationPublisher notifications;
    private final UserBadgeRepository userBadgeRepository;
    private final UserPointRepository userPointRepository;
    private final PointTransactionRepository pointTransactionRepository;
    private final VoucherRepository voucherRepository;
    private final UserVoucherRepository userVoucherRepository;
    private final ApplicationEventPublisher eventPublisher;

    /**
     * ⚠️ BUG-CON-01 — bean RIÊNG ghi số dư điểm (khoá pessimistic + {@code REQUIRES_NEW}).
     * Xem {@link UserPointsWriter}.
     */
    private final UserPointsWriter pointsWriter;

    // ── BADGE OPERATIONS ────────────────────────────────────────────────────────

    /** Trả về null khi quản trị viên đã tắt huy hiệu của điểm đến này (check-in vẫn hợp lệ, chỉ không cấp huy hiệu). */
    @Transactional
    public UserBadge awardCheckInBadge(Long userId, Long destinationId, String destinationName, Long journeyId) {
        var disabled = badgeRepository.findByCode("BADGE_DEST_" + destinationId).filter(b -> !b.isActive());
        if (disabled.isPresent()) {
            log.info("Huy hiệu {} đang tắt, bỏ qua cấp cho user {}", disabled.get().getCode(), userId);
            return null;
        }
        Badge badge = badgeRepository.findByDestinationIdAndActiveTrue(destinationId)
                .orElseGet(() -> {
                    String cleanName = (destinationName != null && !destinationName.isBlank())
                            ? destinationName : "Điểm di sản #" + destinationId;
                    Badge newBadge = Badge.builder()
                            .code("BADGE_DEST_" + destinationId)
                            .name("Dấu chân " + cleanName)
                            .description("Đã đặt chân và khám phá thành công " + cleanName)
                            // Chưa có ảnh riêng: để trống, quản trị viên tải ảnh lên sau ở trang Huy hiệu
                            .destinationId(destinationId)
                            .badgeType(BadgeType.DESTINATION_CHECKIN)
                            .bonusPoints(10)
                            .active(true)
                            .build();
                    return badgeRepository.save(newBadge);
                });

        var existing = userBadgeRepository.findByUserIdAndBadgeId(userId, badge.getId());
        if (existing.isPresent()) {
            log.info("User {} đã sở hữu Badge {} trước đó (idempotent)", userId, badge.getCode());
            return existing.get();
        }

        UserBadge userBadge = UserBadge.builder()
                .userId(userId)
                .badge(badge)
                .journeyId(journeyId)
                .destinationId(destinationId)
                .build();

        UserBadge saved = userBadgeRepository.save(userBadge);
        log.info("Cấp Badge {} thành công cho user {}", badge.getCode(), userId);

        boolean hasBonus = badge.getBonusPoints() != null && badge.getBonusPoints() > 0;
        notifications.send(NotificationType.BADGE_AWARDED)
                .to(userId)
                .title("Bạn nhận được huy hiệu mới!")
                .body("Huy hiệu " + NotificationPublisher.quote(badge.getName()) + " đã vào bộ sưu tập di sản của bạn"
                        + (hasBonus ? ", kèm " + badge.getBonusPoints() + " điểm thưởng." : "."))
                .ref("BADGE", badge.getId())
                .publish();

        if (badge.getBonusPoints() != null && badge.getBonusPoints() > 0) {
            awardPoints(
                    userId,
                    badge.getBonusPoints(),
                    PointTransactionType.EARNED_CHECKIN,
                    "BADGE_" + badge.getId() + "_U_" + userId,
                    "Thưởng mở khóa huy hiệu " + badge.getName()
            );
        }

        return saved;
    }

    @Transactional(readOnly = true)
    public List<UserBadgeResponse> getUserBadges(Long userId) {
        return userBadgeRepository.findByUserIdWithBadge(userId)
                .stream().map(UserBadgeResponse::fromEntity).toList();
    }

    @Transactional(readOnly = true)
    public List<BadgeResponse> getAllBadges() {
        return badgeRepository.findByActiveTrue()
                .stream().map(BadgeResponse::fromEntity).toList();
    }

    /** Mọi huy hiệu (kể cả đã tắt) kèm số du khách đã đạt, dành cho trang quản trị. */
    @Transactional(readOnly = true)
    public List<AdminBadgeResponse> getAllBadgesForAdmin() {
        Map<Long, Long> earned = new HashMap<>();
        for (Object[] row : userBadgeRepository.countEarnedByBadge()) {
            earned.put((Long) row[0], (Long) row[1]);
        }
        return badgeRepository.findAll(Sort.by(Sort.Direction.DESC, "createdAt")).stream()
                .map(b -> AdminBadgeResponse.fromEntity(b, earned.getOrDefault(b.getId(), 0L)))
                .toList();
    }

    @Transactional
    public AdminBadgeResponse updateBadge(Long badgeId, BadgeUpdateRequest request) {
        Badge badge = badgeRepository.findById(badgeId)
                .orElseThrow(() -> new AppException(ErrorCode.VALIDATION_ERROR, "Không tìm thấy huy hiệu #" + badgeId));
        badge.setName(request.name().trim());
        badge.setDescription(StringUtils.hasText(request.description()) ? request.description().trim() : null);
        badge.setIconUrl(StringUtils.hasText(request.iconUrl()) ? request.iconUrl().trim() : null);
        if (request.bonusPoints() != null) badge.setBonusPoints(request.bonusPoints());
        if (request.active() != null) badge.setActive(request.active());
        Badge saved = badgeRepository.save(badge);
        long earnedCount = userBadgeRepository.countEarnedByBadge().stream()
                .filter(row -> badgeId.equals(row[0])).mapToLong(row -> (Long) row[1]).findFirst().orElse(0L);
        log.info("Cập nhật huy hiệu {} (ảnh: {})", saved.getCode(), saved.getIconUrl());
        return AdminBadgeResponse.fromEntity(saved, earnedCount);
    }

    /** Dọn đường dẫn ảnh giả do bản cũ gán khi tự tạo huy hiệu check-in; chạy mỗi lần khởi động, không làm gì nếu đã sạch. */
    @EventListener(ApplicationReadyEvent.class)
    public void clearPlaceholderBadgeIcons() {
        int cleared = badgeRepository.clearIconUrlsStartingWith(PLACEHOLDER_ICON_HOST + "%");
        if (cleared > 0) log.info("Đã gỡ ảnh giả khỏi {} huy hiệu", cleared);
    }

    // ── POINT OPERATIONS ────────────────────────────────────────────────────────

    /**
     * Cộng điểm cho người dùng — an toàn với các luồng SONG SONG.
     *
     * <p>⚠️ BUG-CON-01: trước đây đọc `user_points` KHÔNG khoá ⇒ 2 luồng cùng
     * cộng điểm cho cùng một user sẽ đụng {@code @Version} và ném
     * {@code ObjectOptimisticLockingFailureException} (HTTP 500) hoặc ghi đè số dư.
     * Kịch bản thật: du khách hoàn thành task cuối + hoàn thành tour + cập nhật
     * streak chạy SONG SONG qua các event.
     *
     * <p>⇒ Thân hàm được tách sang bean RIÊNG ({@link UserPointsWriter}) để
     * {@code REQUIRES_NEW} có hiệu lực (self-invocation sẽ bỏ qua proxy).
     * Mỗi lần thử dùng khoá pessimistic {@code SELECT ... FOR UPDATE} ⇒ serialize
     * trên DB. Nếu vẫn đụng phiên bản (luồng khác ghi cùng bản ghi), thử lại tối đa
     * {@value #POINT_OPERATION_MAX_ATTEMPTS} lần.
     */
    public UserPoint awardPoints(Long userId, int amount, PointTransactionType type, String referenceId, String description) {
        if (amount <= 0) {
            return getOrCreateUserPoint(userId);
        }
        if (referenceId != null && pointTransactionRepository.existsByUserIdAndReferenceId(userId, referenceId)) {
            log.info("Điểm đã được cấp cho ref {} (idempotent)", referenceId);
            return getOrCreateUserPoint(userId);
        }
        return withPointRetry("awardPoints", userId, () ->
                pointsWriter.awardPointsInNewTransaction(userId, amount, type, referenceId, description));
    }

    /**
     * Trừ điểm cho người dùng — an toàn với các luồng SONG SONG.
     *
     * @see #awardPoints(Long, int, PointTransactionType, String, String)
     */
    public UserPoint deductPoints(Long userId, int amount, PointTransactionType type, String referenceId, String description) {
        if (amount <= 0) {
            return getOrCreateUserPoint(userId);
        }
        return withPointRetry("deductPoints", userId, () ->
                pointsWriter.deductPointsInNewTransaction(userId, amount, type, referenceId, description));
    }

    /**
     * Chạy thao tác điểm và thử lại khi gặp xung đột phiên bản.
     *
     * <p>⚠️ BUG-CON-01: khoá pessimistic chỉ bảo vệ khi MỌI luồng đều đi qua
     * {@code findByUserIdForUpdate}. Một luồng khác ghi cùng bản ghi vẫn có thể gây
     * {@code ObjectOptimisticLockingFailureException} ⇒ thử lại với backoff ngắn.
     */
    private UserPoint withPointRetry(String operation, Long userId, Supplier<UserPoint> action) {
        RuntimeException lastError = null;
        for (int attempt = 1; attempt <= POINT_OPERATION_MAX_ATTEMPTS; attempt++) {
            try {
                return action.get();
            } catch (OptimisticLockingFailureException conflict) {
                // ⚠️ BUG-CON-01: `ObjectOptimisticLockingFailureException` là lớp con của
                // `OptimisticLockingFailureException` ⇒ bắt lớp cha là đủ.
                lastError = conflict;
                log.warn("[Gamification] {} xung đột phiên bản cho user {} (lần {}/{}) — thử lại",
                        operation, userId, attempt, POINT_OPERATION_MAX_ATTEMPTS);
                sleepQuietly(POINT_OPERATION_RETRY_DELAY_MS);
            } catch (DataIntegrityViolationException conflict) {
                // Đụng unique(user_id) khi 2 luồng cùng tạo bản ghi điểm đầu tiên.
                lastError = conflict;
                log.warn("[Gamification] {} đụng ràng buộc dữ liệu cho user {} (lần {}/{}) — thử lại",
                        operation, userId, attempt, POINT_OPERATION_MAX_ATTEMPTS);
                sleepQuietly(POINT_OPERATION_RETRY_DELAY_MS);
            }
        }
        throw lastError;
    }

    private void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    @Transactional(readOnly = true)
    public UserPointResponse getUserPoint(Long userId) {
        UserPoint point = getOrCreateUserPoint(userId);
        return UserPointResponse.fromEntity(point);
    }

    @Transactional(readOnly = true)
    public List<PointTransactionResponse> getPointHistory(Long userId) {
        return pointTransactionRepository.findByUserIdOrderByCreatedAtDesc(userId)
                .stream().map(PointTransactionResponse::fromEntity).toList();
    }

    @Transactional(readOnly = true)
    public Page<PointTransactionResponse> getPointHistoryPaged(Long userId, Pageable pageable) {
        return pointTransactionRepository.findByUserIdOrderByCreatedAtDesc(userId, pageable)
                .map(PointTransactionResponse::fromEntity);
    }

    // ── VOUCHER OPERATIONS ──────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public List<VoucherResponse> getAvailableVouchers() {
        return voucherRepository.findByActiveTrueOrderByPointsRequiredAsc()
                .stream().map(VoucherResponse::fromEntity).toList();
    }

    @Transactional
    public UserVoucherResponse redeemVoucher(Long userId, Long voucherId) {
        Voucher voucher = voucherRepository.findByIdForUpdate(voucherId)
                .orElseThrow(() -> new BusinessException("VOUCHER-NOT-FOUND", "Voucher không tồn tại"));

        if (!voucher.isActive()) {
            throw new BusinessException("VOUCHER-INACTIVE", "Voucher hiện không còn mở phát hành");
        }

        if (voucher.getRemainingQuantity() <= 0) {
            throw new BusinessException("VOUCHER-OUT-OF-STOCK", "Voucher này đã hết lượt quy đổi");
        }

        LocalDate now = LocalDate.now(VIETNAM_ZONE);
        if (voucher.getStartDate() != null && voucher.getStartDate().isAfter(now)) {
            throw new BusinessException("VOUCHER-NOT-STARTED", "Chương trình quy đổi voucher này chưa bắt đầu");
        }
        if (voucher.getEndDate() != null && voucher.getEndDate().isBefore(now)) {
            throw new BusinessException("VOUCHER-EXPIRED", "Chương trình quy đổi voucher này đã hết hạn");
        }

        int pointsRequired = voucher.getPointsRequired();
        deductPoints(
                userId,
                pointsRequired,
                PointTransactionType.REDEEM_VOUCHER,
                "VOUCHER_REDEEM_" + voucherId + "_" + System.currentTimeMillis(),
                "Quy đổi voucher: " + voucher.getTitle()
        );

        voucher.setRemainingQuantity(voucher.getRemainingQuantity() - 1);
        voucherRepository.save(voucher);

        String randomSuffix = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String generatedCode = voucher.getCode() + "-" + randomSuffix;

        LocalDate expiryDate = now.plusDays(voucher.getValidDays());

        UserVoucher userVoucher = UserVoucher.builder()
                .userId(userId)
                .voucher(voucher)
                .userVoucherCode(generatedCode)
                .pointsSpent(pointsRequired)
                .status(UserVoucherStatus.AVAILABLE)
                .expiryDate(expiryDate)
                .build();

        UserVoucher saved = userVoucherRepository.save(userVoucher);
        log.info("User {} đổi thành công voucher {} với mã {}", userId, voucher.getCode(), generatedCode);

        return UserVoucherResponse.fromEntity(saved);
    }

    @Transactional(readOnly = true)
    public List<UserVoucherResponse> getMyVouchers(Long userId, UserVoucherStatus status) {
        if (status != null) {
            return userVoucherRepository.findByUserIdAndStatusWithVoucher(userId, status)
                    .stream().map(UserVoucherResponse::fromEntity).toList();
        }
        return userVoucherRepository.findByUserIdWithVoucher(userId)
                .stream().map(UserVoucherResponse::fromEntity).toList();
    }

    private UserPoint getOrCreateUserPoint(Long userId) {
        return userPointRepository.findByUserId(userId)
                .orElseGet(() -> {
                    UserPoint up = UserPoint.builder()
                            .userId(userId)
                            .currentBalance(0)
                            .lifetimeEarned(0)
                            .lifetimeSpent(0)
                            .build();
                    return userPointRepository.save(up);
                });
    }
}
