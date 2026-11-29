package com.journeygo.modules.experience.service;

import com.journeygo.common.security.AuthorizationGuard;
import com.journeygo.modules.experience.dto.request   .ChangeExperienceStatusRequest;
import com.journeygo.modules.experience.dto.request.CreateExperienceRequest;
import com.journeygo.modules.experience.dto.request.UpdateExperienceRequest;
import com.journeygo.modules.experience.dto.response.ExperienceResponse;
import com.journeygo.modules.experience.entity.Experience;
import com.journeygo.modules.experience.entity.enums.ExperienceStatus;
import com.journeygo.modules.experience.entity.enums.ExperienceReviewStatus;
import com.journeygo.modules.experience.entity.enums.TaskStatus;
import com.journeygo.modules.experience.exception.BusinessException;
import com.journeygo.modules.experience.exception.ResourceNotFoundException;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.destination.entity.Destination;
import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.experience.repository.TaskRepository;
import com.journeygo.modules.experience.repository.CheckInPointRepository;
import com.journeygo.modules.notification.entity.enums.NotificationType;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class ExperienceService {

    private final ExperienceRepository experienceRepository;
    private final DestinationRepository destinationRepository;
    private final UserRepository userRepository;
    private final TaskRepository taskRepository;
    private final CheckInPointRepository checkInPointRepository;
    private final NotificationPublisher notifications;

    @Transactional(readOnly = true)
    public ExperienceResponse getById(Long id) {

        Experience e = experienceRepository.findByIdWithOwner(id)
                .orElseThrow(() -> new ResourceNotFoundException("Experience", id));
        hideDraftFromNonOwner(e);
        int taskCount = (int) taskRepository.countByExperienceId(e.getId());
        int cipCount = (int) checkInPointRepository.countByExperienceId(e.getId());
        return ExperienceResponse.fromEntity(e, taskCount, cipCount);
    }

    @Transactional(readOnly = true)
    public List<ExperienceResponse> getByDestinationId(Long destinationId) {
        return experienceRepository.findByDestinationIdWithOwner(destinationId).stream()
                .filter(this::isAccessibleToCurrentUser)
                .map(this::toResponseWithCounts)
                .toList();
    }

    @Transactional(readOnly = true)
    public Page<ExperienceResponse> list(ExperienceStatus status, boolean includeInactive, Long destinationId, Pageable pageable) {
        // ⚠️ SECURITY (BUG-SEC-02): du khách / khách vãng lai chỉ được thấy trải nghiệm
        // ĐÃ DUYỆT & đang phát hành. Trước đây `/experiences` mặc định trả về mọi
        // trạng thái khác INACTIVE ⇒ bản nháp / bị từ chối lộ ra công khai.
        boolean publicCaller = !isStaffOrProvider();
        if (publicCaller) {
            status = ExperienceStatus.PUBLISHED;
            includeInactive = false;
        }
        Page<Experience> page;
        if (destinationId != null) {
            if (status != null) {
                page = experienceRepository.findByDestinationIdAndStatusWithCreatedBy(destinationId, status, pageable);
            } else if (includeInactive) {
                page = experienceRepository.findByDestinationIdWithCreatedBy(destinationId, pageable);
            } else {
                page = experienceRepository.findByDestinationIdAndStatusNotWithCreatedBy(
                        destinationId, ExperienceStatus.INACTIVE, pageable);
            }
        } else if (status != null) {
            page = experienceRepository.findByStatusWithCreatedBy(status, pageable);
        } else if (includeInactive) {
            page = experienceRepository.findAllWithCreatedBy(pageable);
        } else {
            page = experienceRepository.findByStatusNotWithCreatedBy(ExperienceStatus.INACTIVE, pageable);
        }
        return page.map(this::toResponseWithCounts);
    }

    @Transactional(readOnly = true)
    public List<ExperienceResponse> listByStatuses(List<ExperienceStatus> statuses) {

        return experienceRepository.findByStatusIn(statuses,
                        org.springframework.data.domain.PageRequest.of(0, 500))
                .map(this::toResponseWithCounts)
                .getContent();
    }

    /**
     * Danh sách Experience của một user (PROVIDER xem của mình).
     * Mặc định ẩn INACTIVE (soft-deleted).
     */
    @Transactional(readOnly = true)
    public Page<ExperienceResponse> listByOwner(Long ownerId, ExperienceStatus status, boolean includeInactive, Long destinationId, Pageable pageable) {
        Page<Experience> page;
        if (destinationId != null) {
            if (status != null) {
                page = experienceRepository.findByCreatedByIdAndDestinationIdAndStatus(
                        ownerId, destinationId, status, pageable);
            } else if (includeInactive) {
                page = experienceRepository.findByCreatedByIdAndDestinationId(
                        ownerId, destinationId, pageable);
            } else {
                page = experienceRepository.findByCreatedByIdAndDestinationIdAndStatusNot(
                        ownerId, destinationId, ExperienceStatus.INACTIVE, pageable);
            }
        } else if (status != null) {
            // ⚠️ SECURITY (1.1.4): TRƯỚC đây gọi findByStatusWithCreatedBy (KHÔNG lọc
            // theo chủ sở hữu) ⇒ /experiences/mine?status=PUBLISHED trả về trải
            // nghiệm của MỌI provider. Nay lọc theo createdBy.id.
            page = experienceRepository.findByCreatedByIdAndStatus(ownerId, status, pageable);
        } else if (includeInactive) {
            page = experienceRepository.findByCreatedById(ownerId, pageable);
        } else {
            page = experienceRepository.findByCreatedByIdAndStatusNot(ownerId, ExperienceStatus.INACTIVE, pageable);
        }
        return page.map(this::toResponseWithCounts);
    }


    /**
     * Báo Kiểm duyệt viên khi trải nghiệm của điểm đến ĐÃ phát hành vào hàng chờ duyệt.
     * Điểm đến chưa duyệt thì không báo ở đây: lúc gửi duyệt điểm đến, gói trải nghiệm vào hàng chờ cùng lúc.
     */
    private void notifyPendingReview(Experience e, boolean edited) {
        Destination destination = e.getDestination();
        if (destination == null || !destination.isApproved()) return;
        notifications.send(NotificationType.EXPERIENCE_PENDING)
                .toRole(Role.CONTENT_MODERATOR)
                .title(edited ? "Trải nghiệm được cập nhật, cần duyệt lại" : "Trải nghiệm mới chờ duyệt")
                .body(NotificationPublisher.quote(e.getTitle()) + " tại " + NotificationPublisher.quote(destination.getName())
                        + " đang chờ bạn thẩm định.")
                .link("/moderator/destinations/" + destination.getId())
                .ref("EXPERIENCE", e.getId())
                .queue(NotificationPublisher.Queue.EXPERIENCE_REVIEW)
                .publish();
    }

    private ExperienceResponse toResponseWithCounts(Experience e) {
        int taskCount = (int) taskRepository.countByExperienceId(e.getId());
        int cipCount = (int) checkInPointRepository.countByExperienceId(e.getId());
        return ExperienceResponse.fromEntity(e, taskCount, cipCount);
    }


    @Transactional
    public ExperienceResponse create(CreateExperienceRequest req, Long creatorId) {

        Destination destination = destinationRepository.findByIdAndDeletedFalse(req.destinationId())
                .orElseThrow(() -> new ResourceNotFoundException("Destination", req.destinationId()));

        User creator = userRepository.findById(creatorId)
                .orElseThrow(() -> new ResourceNotFoundException("User", creatorId));

        // ⚠️ SECURITY (1.1.4): CONTENT_PROVIDER chỉ được tạo trải nghiệm cho điểm đến
        // CỦA CHÍNH MÌNH. Trước đây chỉ có @PreAuthorize(CONTENT_PROVIDER) nên provider
        // có thể gắn trải nghiệm vào điểm đến của đối tác khác chỉ bằng cách đổi
        // destinationId trong body ⇒ ghi nội dung lên tài nguyên của người khác.
        assertDestinationOwnership(destination, creator);

        Experience e = Experience.builder()
                .destination(destination)
                .title(req.title())
                .description(req.description())
                .price(req.price() != null ? req.price() : BigDecimal.ZERO)
                .currency(req.currency() != null ? req.currency() : "VND")
                .durationMinutes(req.durationMinutes())
                .status(ExperienceStatus.DRAFT)   // mặc định DRAFT
                .reviewStatus(ExperienceReviewStatus.PENDING) // chờ Kiểm duyệt viên duyệt riêng
                .createdBy(creator)
                .build();

        Experience saved = experienceRepository.saveAndFlush(e);
        log.info("Created Experience id={} by user={}", saved.getId(), creatorId);
        notifyPendingReview(saved, false);

        return ExperienceResponse.fromEntity(saved, 0, 0);
    }

    @Transactional
    public ExperienceResponse update(Long id, UpdateExperienceRequest req) {
        Experience e = findOrThrow(id);

        if (e.getStatus() != ExperienceStatus.DRAFT) {
            throw new BusinessException("BR-EXP-2",
                    "Experience chỉ cập nhật được khi status = DRAFT. Hiện tại: " + e.getStatus());
        }

        if (req.title() != null) e.setTitle(req.title());
        if (req.description() != null) e.setDescription(req.description());
        if (req.price() != null) e.setPrice(req.price());
        if (req.currency() != null) e.setCurrency(req.currency());
        if (req.durationMinutes() != null) e.setDurationMinutes(req.durationMinutes());
        // Sửa nội dung thì phải được duyệt lại
        e.setReviewStatus(ExperienceReviewStatus.PENDING);
        e.setReviewNote(null);
        e.setReviewedAt(null);

        Experience saved = experienceRepository.save(e);
        log.info("Updated Experience id={}", saved.getId());
        notifyPendingReview(saved, true);

        int taskCount = (int) taskRepository.countByExperienceId(saved.getId());
        int cipCount = (int) checkInPointRepository.countByExperienceId(saved.getId());
        return ExperienceResponse.fromEntity(saved, taskCount, cipCount);
    }

    @Transactional
    public void softDelete(Long id) {
        Experience e = findOrThrow(id);

        // Idempotent: nếu đã INACTIVE thì không ghi đè log nữa, tránh tốn transaction thừa.
        if (e.getStatus() == ExperienceStatus.INACTIVE) {
            log.info("Experience id={} đã ở trạng thái INACTIVE, bỏ qua softDelete", id);
            return;
        }

        e.setStatus(ExperienceStatus.INACTIVE);
        experienceRepository.save(e);
        log.info("Experience id={} soft-deleted → INACTIVE", id);
    }

    /**
     * Đổi trạng thái Experience (chỉ DRAFT ↔ PUBLISHED — INACTIVE chỉ set bằng xoá mềm).
     * Chỉ owner (PROVIDER/ADMIN) được thực hiện; controller đã chặn ở @PreAuthorize.
     *
     * @throws BusinessException "BR-EXP-3" khi đổi INACTIVE → ? ; "BR-EXP-2" khi status mới không hợp lệ.
     */
    @Transactional
    public ExperienceResponse changeStatus(Long id, ChangeExperienceStatusRequest req) {
        Experience e = findOrThrow(id);
        ExperienceStatus newStatus = req.status();

        // Không cho đổi status của Experience đã ngừng hoạt động
        if (e.getStatus() == ExperienceStatus.INACTIVE) {
            throw new BusinessException("BR-EXP-3",
                    "Experience đã ở trạng thái INACTIVE. Cần tạo mới thay vì đổi trạng thái.");
        }

        // Chỉ chấp nhận DRAFT hoặc PUBLISHED làm status mới
        if (newStatus != ExperienceStatus.DRAFT && newStatus != ExperienceStatus.PUBLISHED) {
            throw new BusinessException("BR-EXP-3-CHG",
                    "Chỉ có thể chuyển sang DRAFT hoặc PUBLISHED. INACTIVE là xoá mềm.");
        }

        // Phát hành cần được Kiểm duyệt viên duyệt riêng (dữ liệu cũ chưa có kết quả kiểm duyệt thì vẫn cho)
        if (newStatus == ExperienceStatus.PUBLISHED
                && (e.getReviewStatus() == ExperienceReviewStatus.PENDING
                    || e.getReviewStatus() == ExperienceReviewStatus.REJECTED)) {
            throw new BusinessException("BR-EXP-REVIEW",
                    "Trải nghiệm cần được Kiểm duyệt viên duyệt trước khi phát hành.");
        }

        // Idempotent: nếu trùng status hiện tại thì trả về luôn
        if (e.getStatus() == newStatus) {
            log.info("Experience id={} đã ở trạng thái {}, bỏ qua changeStatus", id, newStatus);
        } else {
            ExperienceStatus old = e.getStatus();
            e.setStatus(newStatus);
            experienceRepository.save(e);
            log.info("Experience id={} status: {} → {}", id, old, newStatus);
        }

        // Nhiệm vụ đi theo trạng thái của Experience: hành trình của du khách chỉ dùng Task PUBLISHED,
        // còn sửa nhiệm vụ / câu hỏi / đáp án cần Task DRAFT. Chạy cả khi trùng status để sửa dữ liệu lệch.
        int synced = newStatus == ExperienceStatus.PUBLISHED
                ? taskRepository.updateStatusByExperience(e.getId(), TaskStatus.DRAFT, TaskStatus.PUBLISHED)
                : taskRepository.updateStatusByExperience(e.getId(), TaskStatus.PUBLISHED, TaskStatus.DRAFT);
        if (synced > 0) {
            log.info("Experience id={}: chuyển {} nhiệm vụ sang {}", id, synced,
                    newStatus == ExperienceStatus.PUBLISHED ? TaskStatus.PUBLISHED : TaskStatus.DRAFT);
        }

        int taskCount = (int) taskRepository.countByExperienceId(e.getId());
        int cipCount = (int) checkInPointRepository.countByExperienceId(e.getId());
        return ExperienceResponse.fromEntity(e, taskCount, cipCount);
    }

    private Experience findOrThrow(Long id) {
        return experienceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Experience", id));
    }

    /**
     * ⚠️ SECURITY (BUG-SEC-02): người gọi có quyền quản trị nội dung không
     * (ADMIN / CONTENT_MODERATOR / CONTENT_PROVIDER)?
     *
     * <p>Du khách (TOURIST) và khách vãng lai (chưa đăng nhập) ⇒ {@code false},
     * tức chỉ thấy trải nghiệm đã duyệt & đang phát hành.
     */
    private boolean isStaffOrProvider() {
        return AuthorizationGuard.hasRole("ADMIN")
                || AuthorizationGuard.hasRole("CONTENT_MODERATOR")
                || AuthorizationGuard.hasRole("CONTENT_PROVIDER");
    }


    private boolean isAccessibleToCurrentUser(Experience e) {
        if (e.getStatus() == ExperienceStatus.INACTIVE) {
            return false;
        }
        if (e.getStatus() == ExperienceStatus.PUBLISHED) {
            // ⚠️ SECURITY (BUG-SEC-02): trải nghiệm chưa được duyệt (PENDING / REJECTED)
            // không được lộ cho du khách / khách vãng lai.
            if (isStaffOrProvider()) {
                return true;
            }
            return e.getReviewStatus() == null
                    || e.getReviewStatus() == ExperienceReviewStatus.APPROVED;
        }
        if (e.getStatus() == ExperienceStatus.DRAFT) {
            try {
                // Bản nháp chỉ chủ sở hữu và Kiểm duyệt viên được xem (ADMIN không quản lý nội dung).
                if (AuthorizationGuard.hasRole("CONTENT_MODERATOR")) {
                    return true;
                }
                Long ownerId = e.getCreatedBy() != null ? e.getCreatedBy().getId() : null;
                return ownerId != null && ownerId.equals(AuthorizationGuard.currentUserId());
            } catch (Exception ignored) {
                return false;
            }
        }
        return false;
    }

    private void hideDraftFromNonOwner(Experience e) {
        if (!isAccessibleToCurrentUser(e)) {
            throw new ResourceNotFoundException("Experience", e.getId());
        }
    }

    /**
     * ⚠️ SECURITY (1.1.4): CONTENT_PROVIDER chỉ được tạo trải nghiệm cho điểm đến của mình.
     *
     * <p>ADMIN và CONTENT_MODERATOR được phép với mọi điểm đến (quản trị / kiểm duyệt).
     */
    private void assertDestinationOwnership(Destination destination, User creator) {
        if (creator == null || creator.getRole() == null) {
            return;
        }
        Role role = creator.getRole();
        if (role.isAdmin() || role.isContentModerator()) {
            return;
        }
        if (!role.isContentProvider()) {
            return;
        }
        User owner = destination.getCreatedBy();
        Long ownerId = owner != null ? owner.getId() : null;
        if (ownerId == null || !ownerId.equals(creator.getId())) {
            throw new BusinessException(AuthorizationGuard.FORBIDDEN_NOT_OWNER,
                    "Bạn chỉ được tạo trải nghiệm cho điểm đến của chính mình");
        }
    }
}
