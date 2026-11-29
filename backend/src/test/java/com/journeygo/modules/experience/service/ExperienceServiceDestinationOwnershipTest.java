package com.journeygo.modules.experience.service;

import com.journeygo.modules.destination.entity.Destination;
import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.experience.dto.request.CreateExperienceRequest;
import com.journeygo.modules.experience.dto.response.ExperienceResponse;
import com.journeygo.modules.experience.entity.Experience;
import com.journeygo.modules.experience.entity.enums.ExperienceStatus;
import com.journeygo.modules.experience.exception.BusinessException;
import com.journeygo.modules.experience.repository.CheckInPointRepository;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.TaskRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * Batch 1.1.4 (IDOR) — {@code POST /experiences} phải khoá theo quyền sở hữu ĐIỂM ĐẾN.
 *
 * <p>Trước Batch 1.1: controller chỉ có {@code @PreAuthorize("hasRole('CONTENT_PROVIDER)")}
 * nên bất kỳ provider nào cũng tạo được trải nghiệm gắn với điểm đến của đối tác KHÁC
 * chỉ bằng cách đổi {@code destinationId} trong body.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ExperienceServiceDestinationOwnershipTest {

    private static final Long PROVIDER_ID = 100L;
    private static final Long OTHER_PROVIDER_ID = 200L;
    private static final Long DESTINATION_ID = 50L;

    @Mock private ExperienceRepository experienceRepository;
    @Mock private DestinationRepository destinationRepository;
    @Mock private UserRepository userRepository;
    @Mock private TaskRepository taskRepository;
    @Mock private CheckInPointRepository checkInPointRepository;

    private ExperienceService experienceService;

    @BeforeEach
    void setUp() {
        com.journeygo.modules.notification.service.NotificationPublisher notifications =
                new com.journeygo.modules.notification.service.NotificationPublisher(
                        org.mockito.Mockito.mock(ApplicationEventPublisher.class));
        experienceService = new ExperienceService(
                experienceRepository, destinationRepository, userRepository,
                taskRepository, checkInPointRepository, notifications);
    }

    private User provider(Long id) {
        return User.builder()
                .id(id)
                .email("p" + id + "@test.com")
                .role(Role.builder().name(Role.CONTENT_PROVIDER).build())
                .build();
    }

    private Destination destinationOwnedBy(Long ownerId) {
        Destination d = Destination.builder().name("Điểm đến").build();
        d.setId(DESTINATION_ID);
        d.setCreatedBy(provider(ownerId));
        return d;
    }

    private CreateExperienceRequest request() {
        return new CreateExperienceRequest(
                DESTINATION_ID,
                "Trải nghiệm mới",
                "Mô tả",
                new BigDecimal("100000"),
                "VND",
                60);
    }

    @Test
    @DisplayName("1.1.4 - provider tạo trải nghiệm cho điểm đến CỦA MÌNH ⇒ OK")
    void providerCanCreateExperienceForOwnDestination() {
        when(destinationRepository.findByIdAndDeletedFalse(DESTINATION_ID))
                .thenReturn(Optional.of(destinationOwnedBy(PROVIDER_ID)));
        when(userRepository.findById(PROVIDER_ID)).thenReturn(Optional.of(provider(PROVIDER_ID)));
        when(experienceRepository.saveAndFlush(any(Experience.class))).thenAnswer(inv -> {
            Experience e = inv.getArgument(0);
            e.setId(1L);
            return e;
        });

        ExperienceResponse res = experienceService.create(request(), PROVIDER_ID);

        assertNotNull(res);
        assertEquals("Trải nghiệm mới", res.title());
    }

    @Test
    @DisplayName("1.1.4 - provider tạo trải nghiệm cho điểm đến của đối tác KHÁC ⇒ bị chặn")
    void providerCannotCreateExperienceForOtherDestination() {
        when(destinationRepository.findByIdAndDeletedFalse(DESTINATION_ID))
                .thenReturn(Optional.of(destinationOwnedBy(OTHER_PROVIDER_ID)));
        when(userRepository.findById(PROVIDER_ID)).thenReturn(Optional.of(provider(PROVIDER_ID)));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> experienceService.create(request(), PROVIDER_ID));

        assertEquals("FORBIDDEN-OWNER", ex.getCode());
    }

    @Test
    @DisplayName("1.1.4 - ADMIN được tạo trải nghiệm cho mọi điểm đến")
    void adminCanCreateExperienceForAnyDestination() {
        User admin = User.builder()
                .id(1L)
                .email("admin@test.com")
                .role(Role.builder().name(Role.ADMIN).build())
                .build();
        when(destinationRepository.findByIdAndDeletedFalse(DESTINATION_ID))
                .thenReturn(Optional.of(destinationOwnedBy(OTHER_PROVIDER_ID)));
        when(userRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(experienceRepository.saveAndFlush(any(Experience.class))).thenAnswer(inv -> {
            Experience e = inv.getArgument(0);
            e.setId(1L);
            return e;
        });

        ExperienceResponse res = experienceService.create(request(), 1L);

        assertNotNull(res);
        assertEquals(ExperienceStatus.DRAFT, res.status());
    }
}
