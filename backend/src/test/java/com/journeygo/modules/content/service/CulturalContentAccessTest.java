package com.journeygo.modules.content.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.content.dto.CulturalContentResponse;
import com.journeygo.modules.content.entity.CulturalContent;
import com.journeygo.modules.content.repository.CulturalContentRepository;
import com.journeygo.modules.destination.entity.Destination;
import com.journeygo.modules.destination.repository.DestinationRepository;
import com.journeygo.modules.journey.repository.JourneyDestinationProgressRepository;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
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
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * ⚠️ SECURITY (BUG-SEC-02): nội dung văn hóa đầy đủ chỉ mở sau khi du khách check-in.
 *
 * <p>Trước đây {@code GET /cultural-contents/{id}/play} công khai ⇒ bất kỳ ai (kể cả
 * khách vãng lai) cũng xem được toàn văn + media của mọi nội dung văn hóa, và mọi
 * nội dung đều trả về đầy đủ trong danh sách công khai.
 */
@ExtendWith(MockitoExtension.class)
class CulturalContentAccessTest {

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
    @Mock
    private JourneyDestinationProgressRepository journeyDestinationProgressRepository;

    @InjectMocks
    private CulturalContentAccessService accessService;

    private CulturalContentService culturalContentService;
    private CulturalContent content;
    private Destination destination;

    @BeforeEach
    void setUp() {
        User owner = User.builder()
                .id(1L)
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
                .description("Thuyết minh kiến trúc")
                .contentText("Nội dung chi tiết...")
                .mediaUrl("https://example.com/audio.mp3")
                .duration(240)
                .playCount(5L)
                .deleted(false)
                .destination(destination)
                .build();

        culturalContentService = new CulturalContentService(
                culturalContentRepository,
                destinationRepository,
                contentModerationService,
                cloudinaryImageService,
                eventPublisher,
                accessService);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    /** Đăng nhập với tư cách du khách (TOURIST). */
    private void authenticateAsTourist(Long userId) {
        UserPrincipal principal = new UserPrincipal(userId, "khach@gmail.com", "pwd", "Khách", true,
                java.util.List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_TOURIST")));
        Authentication auth = new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    @Test
    @DisplayName("BUG-SEC-02: khách CHƯA check-in ⇒ /play bị từ chối (403 CONTENT_CHECK_IN_REQUIRED)")
    void playWithoutCheckIn_IsRejected() {
        authenticateAsTourist(7L);
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));
        when(journeyDestinationProgressRepository.countCheckedInByUserIdAndDestinationId(7L, 50L))
                .thenReturn(0L);

        AppException ex = assertThrows(AppException.class, () -> culturalContentService.play(1L));

        assertEquals(ErrorCode.CONTENT_CHECK_IN_REQUIRED, ex.getErrorCode());
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách ĐÃ check-in ⇒ /play trả nội dung đầy đủ")
    void playAfterCheckIn_ReturnsFullContent() {
        authenticateAsTourist(7L);
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));
        when(journeyDestinationProgressRepository.countCheckedInByUserIdAndDestinationId(7L, 50L))
                .thenReturn(1L);
        when(culturalContentRepository.save(any(CulturalContent.class))).thenAnswer(i -> i.getArgument(0));

        CulturalContentResponse response = culturalContentService.play(1L);

        assertEquals("Nội dung chi tiết...", response.contentText());
        assertEquals("https://example.com/audio.mp3", response.mediaUrl());
        assertFalse(response.locked());
        assertEquals(6L, response.playCount());
    }

    @Test
    @DisplayName("BUG-SEC-02: khách VÃNG LAI (chưa đăng nhập) ⇒ /play bị từ chối")
    void playAnonymous_IsRejected() {
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));

        AppException ex = assertThrows(AppException.class, () -> culturalContentService.play(1L));

        assertEquals(ErrorCode.CONTENT_CHECK_IN_REQUIRED, ex.getErrorCode());
    }

    @Test
    @DisplayName("BUG-SEC-02: bản xem trước công khai KHÔNG lộ toàn văn / media")
    void preview_HidesFullContentAndMedia() {
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));

        CulturalContentResponse preview = culturalContentService.getPreview(1L);

        assertNull(preview.contentText());
        assertNull(preview.mediaUrl());
        assertTrue(preview.locked());
        assertEquals("Kiến trúc Chùa Một Cột", preview.title());
        assertEquals("Thuyết minh kiến trúc", preview.description());
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách chưa check-in ⇒ chi tiết chỉ trả phần giới thiệu")
    void getByIdWithoutCheckIn_ReturnsPreview() {
        authenticateAsTourist(7L);
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));
        when(journeyDestinationProgressRepository.countCheckedInByUserIdAndDestinationId(7L, 50L))
                .thenReturn(0L);

        CulturalContentResponse response = culturalContentService.getById(1L);

        assertNull(response.contentText());
        assertNull(response.mediaUrl());
        assertTrue(response.locked());
    }

    @Test
    @DisplayName("BUG-SEC-02: du khách đã check-in ⇒ chi tiết trả đầy đủ")
    void getByIdAfterCheckIn_ReturnsFullContent() {
        authenticateAsTourist(7L);
        when(culturalContentRepository.findByIdAndDeletedFalseAndDestinationDeletedFalse(1L))
                .thenReturn(Optional.of(content));
        when(journeyDestinationProgressRepository.countCheckedInByUserIdAndDestinationId(7L, 50L))
                .thenReturn(1L);

        CulturalContentResponse response = culturalContentService.getById(1L);

        assertEquals("Nội dung chi tiết...", response.contentText());
        assertFalse(response.locked());
    }

    @Test
    @DisplayName("BUG-SEC-02: danh sách công khai ⇒ nội dung chưa check-in bị khoá (ẩn toàn văn)")
    void listByDestination_LocksUncheckedInContent() {
        authenticateAsTourist(7L);
        when(destinationRepository.findByIdAndDeletedFalse(50L)).thenReturn(Optional.of(destination));
        when(contentModerationService.getApprovedByDestination(50L))
                .thenReturn(List.of(CulturalContentResponse.fromEntity(content)));
        when(journeyDestinationProgressRepository.countCheckedInByUserIdAndDestinationId(7L, 50L))
                .thenReturn(0L);

        List<CulturalContentResponse> responses = culturalContentService.getByDestinationId(50L);

        assertEquals(1, responses.size());
        CulturalContentResponse first = responses.get(0);
        assertTrue(first.locked());
        assertNull(first.contentText());
        assertNull(first.mediaUrl());
        assertEquals("Thuyết minh kiến trúc", first.description());
    }

    @Test
    @DisplayName("BUG-SEC-02: khách VÃNG LAI ⇒ danh sách công khai chỉ còn phần giới thiệu")
    void listByDestination_ForAnonymousLocksEverything() {
        when(destinationRepository.findByIdAndDeletedFalse(50L)).thenReturn(Optional.of(destination));
        when(contentModerationService.getApprovedByDestination(50L))
                .thenReturn(List.of(CulturalContentResponse.fromEntity(content)));

        List<CulturalContentResponse> responses = culturalContentService.getByDestinationId(50L);

        assertEquals(1, responses.size());
        assertTrue(responses.get(0).locked());
        assertNull(responses.get(0).contentText());
    }
}
