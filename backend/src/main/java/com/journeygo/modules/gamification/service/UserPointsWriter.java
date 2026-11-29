package com.journeygo.modules.gamification.service;

import com.journeygo.modules.achievement.event.PointsEarnedEvent;
import com.journeygo.modules.gamification.entity.PointTransaction;
import com.journeygo.modules.gamification.entity.UserPoint;
import com.journeygo.modules.gamification.entity.enums.PointTransactionType;
import com.journeygo.modules.gamification.repository.PointTransactionRepository;
import com.journeygo.modules.gamification.repository.UserPointRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * ⚠️ BUG-CON-01 — bean RIÊNG ghi số dư điểm của người dùng.
 *
 * <p><b>Vì sao phải tách bean?</b> {@code REQUIRES_NEW} chỉ có hiệu lực khi gọi qua
 * <b>proxy</b> của Spring. Nếu {@code GamificationService} tự gọi
 * {@code this.awardPointsInNewTransaction(...)} (self-invocation) thì proxy bị bỏ qua
 * ⇒ vẫn dùng chung transaction của caller ⇒ khi caller rollback (VD: transaction cha
 * ném lỗi) thì việc cộng điểm cũng mất.
 *
 * <p>⇒ Tách sang bean này để {@code GamificationService} gọi qua proxy đã inject.
 *
 * <p><b>Cơ chế chống race:</b> đọc {@link UserPoint} bằng
 * {@code SELECT ... FOR UPDATE} ({@code UserPointRepository#findByUserIdForUpdate})
 * ⇒ các luồng cộng/trừ điểm cho CÙNG một user serialize trên DB ⇒ không còn
 * {@code ObjectOptimisticLockingFailureException} (HTTP 500) và không mất điểm.
 *
 * <p>Bản ghi {@code user_points} chưa tồn tại ⇒ tạo mới; nếu 2 luồng cùng tạo thì
 * một luồng đụng unique{@code (user_id)} ⇒ bắt lỗi rồi đọc lại dưới khoá.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class UserPointsWriter {

    private final UserPointRepository userPointRepository;
    private final PointTransactionRepository pointTransactionRepository;
    private final ApplicationEventPublisher eventPublisher;

    /**
     * Cộng điểm — chạy trong giao dịch RIÊNG, đọc dưới khoá pessimistic.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public UserPoint awardPointsInNewTransaction(Long userId, int amount, PointTransactionType type,
                                                 String referenceId, String description) {
        UserPoint point = getOrCreateUserPointForUpdate(userId);
        point.setCurrentBalance(point.getCurrentBalance() + amount);
        point.setLifetimeEarned(point.getLifetimeEarned() + amount);
        point = userPointRepository.save(point);

        pointTransactionRepository.save(PointTransaction.builder()
                .userId(userId)
                .amount(amount)
                .transactionType(type)
                .referenceId(referenceId)
                .description(description)
                .balanceAfter(point.getCurrentBalance())
                .build());

        log.info("Cộng {} điểm cho user {}, số dư mới: {}", amount, userId, point.getCurrentBalance());
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new PointsEarnedEvent(userId, point.getLifetimeEarned()));
        }
        return point;
    }

    /**
     * Trừ điểm — chạy trong giao dịch RIÊNG, đọc dưới khoá pessimistic.
     *
     * @throws com.journeygo.modules.experience.exception.BusinessException nếu số dư không đủ
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public UserPoint deductPointsInNewTransaction(Long userId, int amount, PointTransactionType type,
                                                   String referenceId, String description) {
        UserPoint point = getOrCreateUserPointForUpdate(userId);
        if (point.getCurrentBalance() < amount) {
            throw new com.journeygo.modules.experience.exception.BusinessException(
                    "INSUFFICIENT-POINTS", "Số dư điểm không đủ để thực hiện thao tác này");
        }

        point.setCurrentBalance(point.getCurrentBalance() - amount);
        point.setLifetimeSpent(point.getLifetimeSpent() + amount);
        point = userPointRepository.save(point);

        pointTransactionRepository.save(PointTransaction.builder()
                .userId(userId)
                .amount(-amount)
                .transactionType(type)
                .referenceId(referenceId)
                .description(description)
                .balanceAfter(point.getCurrentBalance())
                .build());

        log.info("Trừ {} điểm của user {}, số dư còn: {}", amount, userId, point.getCurrentBalance());
        return point;
    }

    /**
     * Lấy {@link UserPoint} dưới khoá pessimistic ghi (SELECT ... FOR UPDATE).
     */
    private UserPoint getOrCreateUserPointForUpdate(Long userId) {
        return userPointRepository.findByUserIdForUpdate(userId)
                .orElseGet(() -> {
                    UserPoint up = UserPoint.builder()
                            .userId(userId)
                            .currentBalance(0)
                            .lifetimeEarned(0)
                            .lifetimeSpent(0)
                            .build();
                    try {
                        return userPointRepository.saveAndFlush(up);
                    } catch (DataIntegrityViolationException conflict) {
                        // Luồng khác vừa tạo cùng bản ghi ⇒ đọc lại dưới khoá.
                        log.debug("User {} chưa có bản ghi điểm, có luồng khác tạo cùng lúc", userId);
                        return userPointRepository.findByUserIdForUpdate(userId)
                                .orElseThrow(() -> conflict);
                    }
                });
    }
}
