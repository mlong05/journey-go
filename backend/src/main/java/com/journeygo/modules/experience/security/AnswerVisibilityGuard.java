package com.journeygo.modules.experience.security;

import com.journeygo.common.security.AuthorizationGuard;
import com.journeygo.modules.experience.entity.Answer;
import com.journeygo.modules.experience.entity.Question;
import com.journeygo.modules.experience.entity.Task;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Quyết định xem response có được phép lộ đáp án (isCorrect / expectedText) hay không.
 *
 * <p>⚠️ SECURITY (P1-3): TRƯỚC đây quyền này do CLIENT quyết định qua query param
 * {@code ?forTourist=true}. Client có thể bỏ qua ⇒ du khách đọc được đáp án đúng.
 *
 * <p>⚠️ SECURITY (1.1.3): TRƯỚC Batch 1.1, mọi {@code CONTENT_PROVIDER} đều được lộ
 * đáp án — kể cả đáp án của trải nghiệm của đối tác KHÁC. Đó là rò rỉ dữ liệu nội bộ
 * (đáp án đúng + lời giải thích) vượt quá ranh giới đối tác.
 *
 * <p>⇒ Nay quyền được quyết định theo VAI TRÒ **VÀ** QUYỀN SỞ HỮU:
 * <ul>
 *   <li><b>ADMIN</b> — xem được mọi đáp án (quản trị / kiểm duyệt).</li>
 *   <li><b>CONTENT_MODERATOR</b> — xem được mọi đáp án (kiểm duyệt nội dung).</li>
 *   <li><b>CONTENT_PROVIDER</b> — CHỈ xem được đáp án của trải nghiệm MÌNH làm
 *       ({@code Experience.createdBy.id == callerId}).</li>
 *   <li><b>Mọi role khác (TOURIST, khách chưa đăng nhập)</b> — bị mask
 *       {@code isCorrect}, {@code explanation}, {@code expectedText}.</li>
 * </ul>
 */
@Component("answerVisibilityGuard")
@RequiredArgsConstructor
public class AnswerVisibilityGuard {

    /**
     * Người gọi có được xem đáp án đúng không? (không xét nội dung cụ thể)
     *
     * @return true = lộ đáp án; false = phải mask
     */
    @Transactional(readOnly = true)
    public boolean canSeeAnswers() {
        return AuthorizationGuard.isAdmin()
                || AuthorizationGuard.hasRole("CONTENT_MODERATOR")
                || AuthorizationGuard.hasRole("CONTENT_PROVIDER");
    }

    /**
     * Người gọi có được xem đáp án của CÂU HỎI NÀY không?
     *
     * <p>Đây là hàm quyết định thực sự — {@link #canSeeAnswers()} chỉ là điều kiện
     * cần (role). Hàm này bổ sung kiểm tra <b>ownership</b> cho {@code CONTENT_PROVIDER}:
     * provider chỉ được lộ đáp án của trải nghiệm mình sở hữu.
     *
     * @param question câu hỏi cần kiểm tra (có thể null ⇒ không lộ)
     */
    @Transactional(readOnly = true)
    public boolean canSeeAnswers(Question question) {
        if (!canSeeAnswers()) {
            return false;
        }
        // Admin / Moderator: xem được mọi đáp án.
        if (AuthorizationGuard.isAdmin() || AuthorizationGuard.hasRole("CONTENT_MODERATOR")) {
            return true;
        }
        // CONTENT_PROVIDER: chỉ xem được đáp án của trải nghiệm mình làm.
        Long callerId = AuthorizationGuard.currentUserId();
        return isOwnedByProvider(question, callerId);
    }

    /**
     * Người gọi có được xem đáp án của ANSWER này không?
     */
    @Transactional(readOnly = true)
    public boolean canSeeAnswers(Answer answer) {
        if (!canSeeAnswers()) {
            return false;
        }
        if (AuthorizationGuard.isAdmin() || AuthorizationGuard.hasRole("CONTENT_MODERATOR")) {
            return true;
        }
        Long callerId = AuthorizationGuard.currentUserId();
        return isOwnedByProvider(answer != null ? answer.getQuestion() : null, callerId);
    }

    /**
     * Provider có sở hữu trải nghiệm chứa câu hỏi này không?
     *
     * <p>Chuỗi sở hữu: {@code Question → Task → Experience → createdBy (User)}.
     */
    private boolean isOwnedByProvider(Question question, Long callerId) {
        if (question == null || callerId == null) {
            return false;
        }
        Task task = question.getTask();
        if (task == null || task.getExperience() == null) {
            return false;
        }
        var owner = task.getExperience().getCreatedBy();
        return owner != null && callerId.equals(owner.getId());
    }
}
