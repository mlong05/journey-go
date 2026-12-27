package com.journeygo.modules.partnerapplication.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.common.service.CloudinaryService;
import com.journeygo.modules.notification.entity.enums.NotificationType;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.partnerapplication.dto.request.ApprovePartnerApplicationRequest;
import com.journeygo.modules.partnerapplication.dto.request.LegalReviewPartnerApplicationRequest;
import com.journeygo.modules.partnerapplication.dto.response.PartnerLegalReviewResponse;
import com.journeygo.modules.partnerapplication.dto.response.PartnerApplicationDecisionResponse;
import com.journeygo.modules.partnerapplication.entity.PartnerApplication;
import com.journeygo.modules.partnerapplication.entity.PartnerApplicationHistory;
import com.journeygo.modules.partnerapplication.entity.enums.LegalReviewStatus;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerApplicationAction;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerApplicationStatus;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerType;
import com.journeygo.modules.partnerapplication.entity.enums.RepresentativePosition;
import com.journeygo.modules.partnerapplication.repository.PartnerActivationTokenRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationHistoryRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationOtpRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerVerificationTokenRepository;
import com.journeygo.modules.providerprofile.service.ProviderProfileService;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PartnerApplicationLegalReviewTest {

    @Mock PartnerApplicationRepository applicationRepository;
    @Mock PartnerApplicationHistoryRepository historyRepository;
    @Mock PartnerApplicationOtpRepository otpRepository;
    @Mock PartnerActivationTokenRepository activationTokenRepository;
    @Mock PartnerVerificationTokenRepository verificationTokenRepository;
    @Mock UserRepository userRepository;
    @Mock RoleRepository roleRepository;
    @Mock ProviderProfileService providerProfileService;
    @Mock PasswordEncoder passwordEncoder;
    @Mock PartnerApplicationEmailService emailService;
    @Mock CloudinaryService cloudinaryService;
    @Mock NotificationPublisher notificationPublisher;

    @InjectMocks
    PartnerApplicationService service;

    private PartnerApplication pendingApp;

    @BeforeEach
    void setUp() {
        pendingApp = PartnerApplication.builder()
                .id(101L)
                .email("partner@example.com")
                .emailVerified(true)
                .phone("0901234567")
                .representativeName("Nguyễn Văn A")
                .representativePosition(RepresentativePosition.DIRECTOR)
                .businessName("Công ty Du lịch Di Sản")
                .partnerType(PartnerType.EXPERIENCE_PROVIDER)
                .taxCode("0101234567")
                .businessRegistrationInfo("GPKD 0101234567")
                .operationLicenseUrl("https://cdn.example.com/op.pdf")
                .businessRegistrationUrl("https://cdn.example.com/biz.pdf")
                .province("Thành phố Hà Nội")
                .ward("Phường Hoàn Kiếm")
                .addressDetail("Số 1 Tràng Tiền")
                .businessScope("Tour di sản")
                .bankName("Vietcombank")
                .bankAccountNumber("0123456789")
                .bankAccountHolder("CONG TY DI SAN")
                .confirmedAuthority(true)
                .agreedPartnerTerms(true)
                .agreedPrivacyPolicy(true)
                .status(PartnerApplicationStatus.PENDING)
                .legalReviewStatus(LegalReviewStatus.PENDING)
                .build();
    }

    @Test
    @DisplayName("Admin không thể phê duyệt khi kiểm duyệt viên chưa xác minh giấy tờ hợp lệ")
    void approveBlockedWhenLegalReviewPendingOrInvalid() {
        when(applicationRepository.findById(101L)).thenReturn(Optional.of(pendingApp));

        AppException pendingEx = assertThrows(AppException.class,
                () -> service.approve(101L, new ApprovePartnerApplicationRequest(null), 1L));
        assertEquals(ErrorCode.PARTNER_APPLICATION_LEGAL_REVIEW_PENDING, pendingEx.getErrorCode());

        pendingApp.setLegalReviewStatus(LegalReviewStatus.INVALID);
        AppException invalidEx = assertThrows(AppException.class,
                () -> service.approve(101L, new ApprovePartnerApplicationRequest(null), 1L));
        assertEquals(ErrorCode.PARTNER_APPLICATION_LEGAL_REVIEW_INVALID, invalidEx.getErrorCode());
    }

    @Test
    @DisplayName("Kiểm duyệt viên báo không hợp lệ bắt buộc phải nhập lý do")
    void flagInvalidRequiresReasonNote() {
        when(applicationRepository.findById(101L)).thenReturn(Optional.of(pendingApp));

        AppException ex = assertThrows(AppException.class,
                () -> service.submitLegalReview(101L, new LegalReviewPartnerApplicationRequest(false, "   "), 50L));
        assertEquals(ErrorCode.PARTNER_LEGAL_REVIEW_REASON_REQUIRED, ex.getErrorCode());
    }

    @Test
    @DisplayName("Kiểm duyệt viên báo không hợp lệ giữ nguyên trạng thái PENDING, lưu lý do và gửi thông báo cho Admin")
    void flagInvalidKeepsPendingAndNotifiesAdmin() {
        User moderator = User.builder().id(50L).fullName("Kiểm duyệt viên Trần B").build();
        NotificationPublisher.Builder builder = mock(NotificationPublisher.Builder.class, RETURNS_SELF);
        when(notificationPublisher.send(NotificationType.PARTNER_LEGAL_REVIEW_INVALID)).thenReturn(builder);
        when(applicationRepository.findById(101L)).thenReturn(Optional.of(pendingApp));
        when(userRepository.getReferenceById(50L)).thenReturn(moderator);
        when(applicationRepository.save(any(PartnerApplication.class))).thenAnswer(inv -> inv.getArgument(0));

        PartnerLegalReviewResponse res = service.submitLegalReview(
                101L,
                new LegalReviewPartnerApplicationRequest(false, "Thiếu con dấu trên GPKD"),
                50L
        );

        assertEquals(PartnerApplicationStatus.PENDING, res.status());
        assertEquals(LegalReviewStatus.INVALID, res.legalReviewStatus());
        assertEquals("Thiếu con dấu trên GPKD", res.legalReviewNote());

        ArgumentCaptor<PartnerApplicationHistory> histCap = ArgumentCaptor.forClass(PartnerApplicationHistory.class);
        verify(historyRepository).save(histCap.capture());
        assertEquals(PartnerApplicationAction.LEGAL_FLAGGED_INVALID, histCap.getValue().getAction());
        assertEquals(PartnerApplicationStatus.PENDING, histCap.getValue().getStatusAfter());

        verify(builder).toRole(Role.ADMIN);
        verify(builder).publish();
    }

    @Test
    @DisplayName("Kiểm duyệt viên xác nhận hợp lệ mở khóa cho Admin phê duyệt thành công")
    void verifyValidAllowsAdminApprove() {
        User moderator = User.builder().id(50L).fullName("Kiểm duyệt viên Trần B").build();
        User admin = User.builder().id(1L).fullName("Admin").build();
        NotificationPublisher.Builder builder = mock(NotificationPublisher.Builder.class, RETURNS_SELF);
        when(notificationPublisher.send(NotificationType.PARTNER_LEGAL_REVIEW_VALID)).thenReturn(builder);
        when(applicationRepository.findById(101L)).thenReturn(Optional.of(pendingApp));
        when(userRepository.getReferenceById(50L)).thenReturn(moderator);
        when(userRepository.getReferenceById(1L)).thenReturn(admin);
        when(applicationRepository.save(any(PartnerApplication.class))).thenAnswer(inv -> inv.getArgument(0));
        when(historyRepository.findByApplication_IdOrderByCreatedAtDesc(101L)).thenReturn(List.of());
        when(roleRepository.findByName(Role.CONTENT_PROVIDER))
                .thenReturn(Optional.of(new Role(Role.CONTENT_PROVIDER, "Đối tác")));
        when(passwordEncoder.encode(anyString())).thenReturn("encoded-pw");
        when(userRepository.findByEmail("partner@example.com")).thenReturn(Optional.empty());
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(200L);
            return u;
        });
        when(emailService.getActivationUrl()).thenReturn("http://localhost:3000/activate");

        PartnerLegalReviewResponse legalRes = service.submitLegalReview(
                101L,
                new LegalReviewPartnerApplicationRequest(true, "Giấy tờ đầy đủ"),
                50L
        );

        assertEquals(PartnerApplicationStatus.PENDING, legalRes.status());
        assertEquals(LegalReviewStatus.VALID, legalRes.legalReviewStatus());
        verify(builder).toRole(Role.ADMIN);

        PartnerApplicationDecisionResponse decision = service.approve(
                101L, new ApprovePartnerApplicationRequest("OK"), 1L);
        assertEquals(PartnerApplicationStatus.APPROVED, decision.application().status());
    }

    @Test
    @DisplayName("Không cho kiểm duyệt viên sửa lại kết quả sau khi đã thẩm định (VALID hoặc INVALID)")
    void submitLegalReviewBlockedWhenAlreadyProcessed() {
        when(applicationRepository.findById(101L)).thenReturn(Optional.of(pendingApp));

        pendingApp.setLegalReviewStatus(LegalReviewStatus.VALID);
        AppException validEx = assertThrows(AppException.class,
                () -> service.submitLegalReview(101L, new LegalReviewPartnerApplicationRequest(false, "Đổi ý"), 50L));
        assertEquals(ErrorCode.PARTNER_APPLICATION_LEGAL_REVIEW_ALREADY_PROCESSED, validEx.getErrorCode());

        pendingApp.setLegalReviewStatus(LegalReviewStatus.INVALID);
        AppException invalidEx = assertThrows(AppException.class,
                () -> service.submitLegalReview(101L, new LegalReviewPartnerApplicationRequest(true, "Duyệt lại"), 50L));
        assertEquals(ErrorCode.PARTNER_APPLICATION_LEGAL_REVIEW_ALREADY_PROCESSED, invalidEx.getErrorCode());

        verify(applicationRepository, never()).save(any());
        verify(historyRepository, never()).save(any());
    }
}
