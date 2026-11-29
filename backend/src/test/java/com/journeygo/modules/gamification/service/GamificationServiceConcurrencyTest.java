package com.journeygo.modules.gamification.service;

import com.journeygo.modules.gamification.entity.UserPoint;
import com.journeygo.modules.gamification.entity.enums.PointTransactionType;
import com.journeygo.modules.gamification.repository.PointTransactionRepository;
import com.journeygo.modules.gamification.repository.UserPointRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * BUG-CON-01 — cộng/trừ điểm phải an toàn với các luồng SONG SONG.
 *
 * <p>Hồ sơ bug: {@code UserPoint} có {@code @Version}. Trước đây
 * {@code awardPoints} / {@code deductPoints} đọc bằng
 * {@code userPointRepository.findByUserId(...)} (KHÔNG khoá) rồi ghi ⇒ hai luồng
 * cùng cộng điểm cho một user sẽ đụng phiên bản ⇒
 * {@code ObjectOptimisticLockingFailureException} (HTTP 500) hoặc mất điểm.
 *
 * <p>Sau khi sửa: đọc dưới khoá pessimistic
 * ({@code UserPointRepository#findByUserIdForUpdate}) trong bean RIÊNG
 * {@link UserPointsWriter} (để {@code REQUIRES_NEW} có hiệu lực qua proxy).
 */
@ExtendWith(MockitoExtension.class)
class GamificationServiceConcurrencyTest {

    @Mock
    private UserPointRepository userPointRepository;

    @Mock
    private PointTransactionRepository pointTransactionRepository;

    @Mock
    private UserPointsWriter pointsWriter;

    @InjectMocks
    private GamificationService gamificationService;

    private UserPoint existingPoint(int balance) {
        return UserPoint.builder()
                .id(1L)
                .userId(42L)
                .currentBalance(balance)
                .lifetimeEarned(balance)
                .lifetimeSpent(0)
                .build();
    }

    @Test
    @DisplayName("BUG-CON-01 - awardPoints đi qua writer dùng khoá pessimistic")
    void awardPoints_usesLockedWriter() {
        when(pointTransactionRepository.existsByUserIdAndReferenceId(42L, "REF_1")).thenReturn(false);
        when(pointsWriter.awardPointsInNewTransaction(eq(42L), eq(10), any(), eq("REF_1"), any()))
                .thenReturn(existingPoint(110));

        UserPoint result = gamificationService.awardPoints(
                42L, 10, PointTransactionType.EARNED_TASK, "REF_1", "Hoàn thành task");

        assertEquals(110, result.getCurrentBalance());
        verify(pointsWriter).awardPointsInNewTransaction(eq(42L), eq(10),
                eq(PointTransactionType.EARNED_TASK), eq("REF_1"), any());
    }

    @Test
    @DisplayName("BUG-CON-01 - deductPoints đi qua writer dùng khoá pessimistic")
    void deductPoints_usesLockedWriter() {
        when(pointsWriter.deductPointsInNewTransaction(eq(42L), eq(30), any(), eq("REF_2"), any()))
                .thenReturn(existingPoint(70));

        UserPoint result = gamificationService.deductPoints(
                42L, 30, PointTransactionType.REDEEM_VOUCHER, "REF_2", "Đổi voucher");

        assertEquals(70, result.getCurrentBalance());
        verify(pointsWriter).deductPointsInNewTransaction(eq(42L), eq(30),
                eq(PointTransactionType.REDEEM_VOUCHER), eq("REF_2"), any());
    }

    @Test
    @DisplayName("BUG-CON-01 - awardPoints idempotent: đã cấp ref thì KHÔNG ghi lại")
    void awardPoints_idempotentByReference() {
        when(pointTransactionRepository.existsByUserIdAndReferenceId(42L, "REF_1")).thenReturn(true);
        when(userPointRepository.findByUserId(42L)).thenReturn(Optional.of(existingPoint(55)));

        UserPoint result = gamificationService.awardPoints(
                42L, 10, PointTransactionType.EARNED_TASK, "REF_1", "Hoàn thành task");

        assertEquals(55, result.getCurrentBalance());
        verify(pointsWriter, never()).awardPointsInNewTransaction(anyLong(), anyInt(), any(), any(), any());
    }

    @Test
    @DisplayName("BUG-CON-01 - số dư không đủ ⇒ ném lỗi, KHÔNG ghi giao dịch")
    void deductPoints_insufficientBalance() {
        when(pointsWriter.deductPointsInNewTransaction(eq(42L), eq(500), any(), any(), any()))
                .thenThrow(new com.journeygo.modules.experience.exception.BusinessException(
                        "INSUFFICIENT-POINTS", "Số dư điểm không đủ để thực hiện thao tác này"));

        assertThrows(com.journeygo.modules.experience.exception.BusinessException.class,
                () -> gamificationService.deductPoints(
                        42L, 500, PointTransactionType.REDEEM_VOUCHER, "REF_3", "Đổi voucher"));
    }

    @Test
    @DisplayName("BUG-CON-01 - xung đột phiên bản ⇒ thử lại thay vì lỗi 500")
    void awardPoints_retriesOnOptimisticLockConflict() {
        when(pointTransactionRepository.existsByUserIdAndReferenceId(42L, "REF_1")).thenReturn(false);
        when(pointsWriter.awardPointsInNewTransaction(eq(42L), eq(10), any(), eq("REF_1"), any()))
                .thenThrow(new org.springframework.orm.ObjectOptimisticLockingFailureException(
                        UserPoint.class, 1L))
                .thenReturn(existingPoint(120));

        UserPoint result = gamificationService.awardPoints(
                42L, 10, PointTransactionType.EARNED_TASK, "REF_1", "Hoàn thành task");

        assertEquals(120, result.getCurrentBalance());
        verify(pointsWriter, times(2))
                .awardPointsInNewTransaction(eq(42L), eq(10), any(), eq("REF_1"), any());
    }

    @Test
    @DisplayName("BUG-CON-01 - xung đột hết số lần thử ⇒ vẫn ném lỗi (không nuốt)")
    void awardPoints_throwsAfterMaxAttempts() {
        when(pointTransactionRepository.existsByUserIdAndReferenceId(42L, "REF_1")).thenReturn(false);
        when(pointsWriter.awardPointsInNewTransaction(eq(42L), eq(10), any(), eq("REF_1"), any()))
                .thenThrow(new org.springframework.orm.ObjectOptimisticLockingFailureException(
                        UserPoint.class, 1L));

        assertThrows(org.springframework.dao.OptimisticLockingFailureException.class,
                () -> gamificationService.awardPoints(
                        42L, 10, PointTransactionType.EARNED_TASK, "REF_1", "Hoàn thành task"));

        verify(pointsWriter, times(GamificationService.POINT_OPERATION_MAX_ATTEMPTS))
                .awardPointsInNewTransaction(eq(42L), eq(10), any(), eq("REF_1"), any());
    }
}
