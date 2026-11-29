package com.journeygo.modules.experience.service;

import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.experience.dto.response.ExperienceResponse;
import com.journeygo.modules.experience.dto.response.TaskResponse;
import com.journeygo.modules.experience.entity.Experience;
import com.journeygo.modules.experience.entity.Task;
import com.journeygo.modules.experience.entity.enums.ExperienceReviewStatus;
import com.journeygo.modules.experience.entity.enums.ExperienceStatus;
import com.journeygo.modules.experience.entity.enums.TaskStatus;
import com.journeygo.modules.experience.exception.ResourceNotFoundException;
import com.journeygo.modules.experience.repository.CheckInPointRepository;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.TaskRepository;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.UserPrincipal;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (BUG-SEC-02): du khách / khách vãng lai chỉ thấy trải nghiệm & nhiệm vụ
 * ĐÃ ĐƯỢC DUYỆT.
 *
 * <p>Trước đây {@code GET /experiences} mặc định trả về mọi trạng thái khác INACTIVE
 * (kể cả DRAFT / bị từ chối) và {@code GET /experiences/{id}/tasks} trả về cả Task DRAFT
 * ⇒ bản nháp của đối tác lộ ra công khai.
 */
@ExtendWith(MockitoExtension.class)
class ExperienceModerationVisibilityTest {

    @Mock private ExperienceRepository experienceRepository;
    @Mock private DestinationRepository destinationRepository;
    @Mock private UserRepository userRepository;
    @Mock private TaskRepository taskRepository;
    @Mock private CheckInPointRepository checkInPointRepository;
    @Mock private com.journeygo.modules.notification.service.NotificationPublisher notifications;

    @InjectMocks private ExperienceService experienceService;
    @InjectMocks private TaskService taskService;

    private Experience approvedExperience;
    private Experience pendingExperience;

    @BeforeEach
    void setUp() {
        approvedExperience = Experience.builder()
                .id(1L)
                .title("Trải nghiệm đã duyệt")
                .status(ExperienceStatus.PUBLISHED)
                .reviewStatus(ExperienceReviewStatus.APPROVED)
                .build();

        pendingExperience = Experience.builder()
                .id(2L)
                .title("Trải nghiệm chờ duyệt")
                .status(ExperienceStatus.PUBLISHED)
                .reviewStatus(ExperienceReviewStatus.PENDING)
                .build();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private void authenticateAsTourist() {
        UserPrincipal principal = new UserPrincipal(7L, "khach@gmail.com", "pwd", "Khách", true,
                List.of(new SimpleGrantedAuthority("ROLE_TOURIST")));
        Authentication auth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    private void authenticateAs(String role) {
        UserPrincipal principal = new UserPrincipal(7L, "khach@gmail.com", "pwd", "Khách", true,
                List.of(new SimpleGrantedAuthority("ROLE_" + role)));
        Authentication auth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách KHÔNG thấy trải nghiệm chờ duyệt (lọc theo điểm đến)")
    void touristDoesNotSeePendingExperience() {
        authenticateAsTourist();
        when(experienceRepository.findByDestinationIdWithOwner(50L))
                .thenReturn(List.of(approvedExperience, pendingExperience));

        List<ExperienceResponse> responses = experienceService.getByDestinationId(50L);

        assertEquals(1, responses.size());
        assertEquals("Trải nghiệm đã duyệt", responses.get(0).title());
    }

    @Test
    @DisplayName("BUG-SEC-02: kiểm duyệt viên THẤY trải nghiệm chờ duyệt")
    void moderatorSeesPendingExperience() {
        authenticateAs("CONTENT_MODERATOR");
        when(experienceRepository.findByDestinationIdWithOwner(50L))
                .thenReturn(List.of(approvedExperience, pendingExperience));

        List<ExperienceResponse> responses = experienceService.getByDestinationId(50L);

        assertEquals(2, responses.size());
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách KHÔNG thấy nhiệm vụ DRAFT của trải nghiệm đã duyệt")
    void touristOnlySeesPublishedTasks() {
        authenticateAsTourist();
        when(experienceRepository.findById(1L)).thenReturn(Optional.of(approvedExperience));

        Task draft = Task.builder().id(10L).title("Nhiệm vụ bản nháp")
                .status(TaskStatus.DRAFT).sequenceOrder(1).build();
        Task published = Task.builder().id(11L).title("Nhiệm vụ đang chạy")
                .status(TaskStatus.PUBLISHED).sequenceOrder(2).build();
        when(taskRepository.findByExperienceIdOrderBySequenceOrderAsc(1L))
                .thenReturn(List.of(draft, published));

        List<TaskResponse> responses = taskService.listByExperience(1L);

        assertEquals(1, responses.size());
        assertEquals("Nhiệm vụ đang chạy", responses.get(0).title());
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách KHÔNG thấy nhiệm vụ của trải nghiệm chờ duyệt (404)")
    void touristCannotListTasksOfPendingExperience() {
        authenticateAsTourist();
        when(experienceRepository.findById(2L)).thenReturn(Optional.of(pendingExperience));

        assertThrows(ResourceNotFoundException.class, () -> taskService.listByExperience(2L));

        verifyNoTaskLookup();
    }

    @Test
    @DisplayName("BUG-SEC-02: đối tác THẤY đủ nhiệm vụ (kể cả DRAFT) của trải nghiệm mình")
    void providerSeesAllTasks() {
        authenticateAs("CONTENT_PROVIDER");
        when(experienceRepository.findById(1L)).thenReturn(Optional.of(approvedExperience));

        Task draft = Task.builder().id(10L).title("Nhiệm vụ bản nháp")
                .status(TaskStatus.DRAFT).sequenceOrder(1).build();
        Task published = Task.builder().id(11L).title("Nhiệm vụ đang chạy")
                .status(TaskStatus.PUBLISHED).sequenceOrder(2).build();
        when(taskRepository.findByExperienceIdOrderBySequenceOrderAsc(1L))
                .thenReturn(List.of(draft, published));

        List<TaskResponse> responses = taskService.listByExperience(1L);

        assertEquals(2, responses.size());
    }

    @Test
    @DisplayName("BUG-SEC-02: /experiences với du khách chỉ trả trải nghiệm PUBLISHED")
    void touristExperienceListForcesPublishedStatus() {
        authenticateAsTourist();
        when(experienceRepository.findByStatusWithCreatedBy(any(), any()))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(approvedExperience)));

        var page = experienceService.list(null, true, null,
                org.springframework.data.domain.PageRequest.of(0, 20));

        assertTrue(page.getContent().stream()
                .allMatch(r -> r.status() == ExperienceStatus.PUBLISHED));
    }

    private void verifyNoTaskLookup() {
        org.mockito.Mockito.verify(taskRepository, org.mockito.Mockito.never())
                .findByExperienceIdOrderBySequenceOrderAsc(org.mockito.ArgumentMatchers.anyLong());
    }
}
