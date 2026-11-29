package com.journeygo.modules.content.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.content.dto.CulturalContentRequest;
import com.journeygo.modules.content.dto.CulturalContentResponse;
import com.journeygo.modules.content.entity.CulturalContent;
import com.journeygo.modules.content.repository.CulturalContentRepository;
import com.journeygo.modules.destination.entity.Destination;
import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CulturalContentServiceTest {

    @Mock
    private CulturalContentRepository culturalContentRepository;

    @Mock
    private DestinationRepository destinationRepository;

    @Mock
    private com.journeygo.modules.moderation.service.ContentModerationService contentModerationService;

    @Mock
    private com.journeygo.modules.media.service.CloudinaryImageService cloudinaryImageService;

    @Mock
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    /**
     * ⚠️ SECURITY (BUG-SEC-02): service quyết định người gọi đã check-in chưa
     * để mở khoá toàn văn / media hay chưa.
     */
    @Mock
    private CulturalContentAccessService accessService;

    @InjectMocks
    private CulturalContentService culturalContentService;

    private User owner;
    private Destination destination;
    private CulturalContent content;

    @BeforeEach
    void setUp() {
        owner = User.builder()
                .id(99L)
                .fullName("Owner Provider")
                .role(Role.valueOf(Role.CONTENT_PROVIDER))
                .build();

        destination = Destination.builder()
                .id(50L)
                .name("Chùa Một Cột")
                .deleted(false)
                .createdBy(owner)
                .build();

        content = CulturalContent.builder()
                .id(1L)
                .title("Kiến trúc Chùa Một Cột")
                .contentType("AUDIO")
                .sequenceOrder(1)
                .description("Thuyết minh kiến trúc bông sen nghìn năm")
                .contentText("Nội dung chi tiết...")
                .mediaUrl("https://example.com/audio.mp3")
                .duration(240)
                .playCount(5L)
                .deleted(false)
                .destination(destination)
                .build();

        // ⚠️ SECURITY (BUG-SEC-02): người gọi là du khách id=1 (không phải chủ nội dung id=99)
        // ⇒ quyền xem toàn văn phụ thuộc vào việc đã check-in hay chưa.
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                new com.journeygo.security.UserPrincipal(
                        1L, "tourist@example.com", null, "Du khách", true,
                        List.of(new SimpleGrantedAuthority("ROLE_TOURIST"))),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_TOURIST"))));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Get contents by destination id")
    void testGetByDestinationId() {
        when(destinationRepository.findByIdAndDeletedFalse(50L)).thenReturn(Optional.of(destination));
        when(contentModerationService.getApprovedByDestination(50L))
                .thenReturn(List.of(CulturalContentResponse.fromEntity(content)));

        List<CulturalContentResponse> responses = culturalContentService.getByDestinationId(50L);

        assertEquals(1, responses.size());
        assertEquals("Kiến trúc Chùa Một Cột", responses.get(0).title());
        assertEquals("AUDIO", responses.get(0).contentType());
        assertEquals(5L, responses.get(0).playCount());
    }

    @Test
    @DisplayName("Create cultural content succeeds for owner PROVIDER")
    void testCreateCulturalContentSuccess() {
        CulturalContentRequest request = new CulturalContentRequest(
                "Kiến trúc Chùa Một Cột", "AUDIO", 1,
                "Thuyết minh", "Nội dung", "https://example.com/audio.mp3", 240
        );

        when(destinationRepository.findByIdAndDeletedFalse(50L)).thenReturn(Optional.of(destination));
        when(culturalContentRepository.save(any(CulturalContent.class))).thenAnswer(i -> {
            CulturalContent c = i.getArgument(0);
            c.setId(10L);
            return c;
        });

        CulturalContentResponse response = culturalContentService.create(50L, request, 99L, Role.valueOf(Role.CONTENT_PROVIDER));

        assertNotNull(response);
        assertEquals("Kiến trúc Chùa Một Cột", response.title());
        assertEquals("AUDIO", response.contentType());
    }

    @Test
    @DisplayName("Create cultural content throws UNAUTHORIZED when PROVIDER is not owner")
    void testCreateCulturalContentUnauthorized() {
        CulturalContentRequest request = new CulturalContentRequest(
                "Title", "AUDIO", 1, null, null, null, null
        );

        when(destinationRepository.findByIdAndDeletedFalse(50L)).thenReturn(Optional.of(destination));

        AppException ex = assertThrows(AppException.class, () ->
                culturalContentService.create(50L, request, 999L, Role.valueOf(Role.CONTENT_PROVIDER)));
        assertEquals(ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }

    @Test
    @DisplayName("Play cultural content increments playCount")
    void testPlayCulturalContent() {
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L)).thenReturn(Optional.of(content));
        when(culturalContentRepository.save(any(CulturalContent.class))).thenAnswer(i -> i.getArgument(0));
        // Đã check-in tại điểm đến ⇒ được mở khoá toàn văn / media.
        when(accessService.hasCheckedIn(50L, 1L)).thenReturn(true);

        CulturalContentResponse response = culturalContentService.play(1L);

        assertNotNull(response);
        assertEquals(6L, response.playCount());
    }

    @Test
    @DisplayName("Play cultural content is blocked when not checked in yet")
    void testPlayCulturalContentRequiresCheckIn() {
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L)).thenReturn(Optional.of(content));
        when(accessService.hasCheckedIn(50L, 1L)).thenReturn(false);

        AppException ex = assertThrows(AppException.class, () -> culturalContentService.play(1L));
        assertEquals(ErrorCode.CONTENT_CHECK_IN_REQUIRED, ex.getErrorCode());
        verify(culturalContentRepository, never()).save(any());
    }
    @Test
    @DisplayName("Soft delete cultural content marks deleted = true")
    void testDeleteCulturalContentSoft() {
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L)).thenReturn(Optional.of(content));
        when(culturalContentRepository.save(any(CulturalContent.class))).thenAnswer(i -> i.getArgument(0));

        culturalContentService.delete(1L, 99L, Role.valueOf(Role.CONTENT_PROVIDER));

        assertTrue(content.isDeleted());
        verify(culturalContentRepository).save(content);
        verify(culturalContentRepository, never()).delete(any());
    }

    @Test
    @DisplayName("Restore cultural content marks deleted = false")
    void testRestoreCulturalContent() {
        content.setDeleted(true);
        when(culturalContentRepository.findByIdAndDeletedTrue(1L)).thenReturn(Optional.of(content));
        when(culturalContentRepository.save(any(CulturalContent.class))).thenAnswer(i -> i.getArgument(0));

        CulturalContentResponse response = culturalContentService.restore(1L, 99L, Role.valueOf(Role.CONTENT_PROVIDER));

        assertNotNull(response);
        assertFalse(response.deleted());
        verify(culturalContentRepository).save(content);
    }
}
