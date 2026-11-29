package com.journeygo.modules.content.service;

import com.journeygo.common.security.AuthorizationGuard;
import com.journeygo.modules.journey.repository.JourneyDestinationProgressRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.Set;
import java.util.stream.Collectors;

/**
 * ⚠️ SECURITY (BUG-SEC-02): quyết định du khách đã "mở khoá" được nội dung văn hóa
 * tại một điểm đến hay chưa.
 *
 * <p>Quy tắc:
 * <ul>
 *   <li><b>ADMIN / CONTENT_MODERATOR</b> — luôn được xem (quản trị / kiểm duyệt).</li>
 *   <li><b>CONTENT_PROVIDER</b> — được xem nội dung của điểm đến do mình sở hữu.</li>
 *   <li><b>TOURIST / khách vãng lai</b> — chỉ xem được nội dung đầy đủ sau khi
 *       <b>check-in</b> tại điểm đến đó ({@code journey_destination_progress.checked_in = true}).</li>
 * </ul>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class CulturalContentAccessService {

    private final JourneyDestinationProgressRepository destinationProgressRepository;

    /** Người gọi có quyền quản trị / kiểm duyệt nội dung hay không. */
    public boolean isStaff() {
        return AuthorizationGuard.hasRole("ADMIN") || AuthorizationGuard.hasRole("CONTENT_MODERATOR");
    }

    /**
     * Người gọi đã check-in tại điểm đến chưa.
     * Khách vãng lai (chưa đăng nhập) ⇒ luôn {@code false}.
     */
    @Transactional(readOnly = true)
    public boolean hasCheckedIn(Long destinationId, Long ownerUserId) {
        if (destinationId == null || ownerUserId == null) return false;
        try {
            return destinationProgressRepository
                    .countCheckedInByUserIdAndDestinationId(ownerUserId, destinationId) > 0;
        } catch (RuntimeException exception) {
            log.warn("Không kiểm tra được check-in cho user={} dest={}: {}",
                    ownerUserId, destinationId, exception.getMessage());
            return false;
        }
    }

    /**
     * Tập id điểm đến mà du khách đã check-in (dùng để lọc cả danh sách nội dung).
     */
    @Transactional(readOnly = true)
    public Set<Long> checkedInDestinationIds(Long userId) {
        if (userId == null) return Set.of();
        try {
            return destinationProgressRepository.findCheckedInDestinationIdsByUserId(userId)
                    .stream().collect(Collectors.toUnmodifiableSet());
        } catch (RuntimeException exception) {
            log.warn("Không lấy được danh sách điểm đến đã check-in cho user={}: {}",
                    userId, exception.getMessage());
            return Set.of();
        }
    }
}
