package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.BookingPassengerInvitation;
import com.journeygo.modules.booking.entity.enums.InvitationStatus;
import com.journeygo.modules.booking.repository.BookingPassengerInvitationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * (Batch 1.5.4) Ghi trạng thái {@code EXPIRED} cho lời mời trong giao dịch RIÊNG.
 *
 * <p>Vì sao tách thành bean riêng? Luồng "xác nhận lời mời" ném {@code AppException}
 * khi lời mời đã hết hạn ⇒ transaction ngoài bị ROLLBACK ⇒ nếu việc đánh dấu
 * {@code EXPIRED} nằm chung transaction thì thay đổi bị mất ⇒ lời mời vẫn ở trạng
 * thái {@code PENDING} trong DB ⇒ UI hiện sai và có thể bị dùng lại.
 *
 * <p>{@code REQUIRES_NEW} chỉ có tác dụng khi gọi qua PROXY của Spring ⇒ gọi từ
 * service khác (qua dependency injection) như {@link BookingInvitationService} để
 * đảm bảo proxy được áp dụng.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BookingInvitationExpiryMarker {

    private final BookingPassengerInvitationRepository invitationRepository;

    /**
     * Đánh dấu lời mời hết hạn — idempotent, không ném lỗi ra ngoài.
     *
     * @param invitationId ID lời mời
     * @return true nếu lời mời được chuyển sang {@code EXPIRED}
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean markExpired(Long invitationId) {
        if (invitationId == null) {
            return false;
        }
        BookingPassengerInvitation current = invitationRepository.findById(invitationId).orElse(null);
        if (current == null) {
            return false;
        }
        // Đã dùng / bị thu hồi ⇒ không đụng vào.
        if (current.getStatus() == InvitationStatus.ACCEPTED
                || current.getStatus() == InvitationStatus.REVOKED) {
            return false;
        }
        if (current.getStatus() == InvitationStatus.EXPIRED) {
            return false;
        }
        current.markExpired();
        invitationRepository.save(current);
        log.info("[BookingInvitation] Đã đánh dấu EXPIRED lời mời {} (giao dịch riêng)", invitationId);
        return true;
    }
}
