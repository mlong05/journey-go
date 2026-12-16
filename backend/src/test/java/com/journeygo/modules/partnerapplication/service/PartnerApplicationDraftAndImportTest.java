package com.journeygo.modules.partnerapplication.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.common.service.CloudinaryService;
import com.journeygo.modules.partnerapplication.dto.response.PartnerApplicationResponse;
import com.journeygo.modules.partnerapplication.entity.PartnerApplication;
import com.journeygo.modules.partnerapplication.entity.PartnerVerificationToken;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerApplicationStatus;
import com.journeygo.modules.partnerapplication.entity.enums.PartnerType;
import com.journeygo.modules.partnerapplication.entity.enums.RepresentativePosition;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportData;
import com.journeygo.modules.partnerapplication.repository.PartnerActivationTokenRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationHistoryRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationOtpRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerApplicationRepository;
import com.journeygo.modules.partnerapplication.repository.PartnerVerificationTokenRepository;
import com.journeygo.modules.providerprofile.service.ProviderProfileService;
import com.journeygo.modules.user.repository.RoleRepository;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PartnerApplicationDraftAndImportTest {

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

    @InjectMocks
    PartnerApplicationService service;

    @Test
    @DisplayName("getDraft từ chối nếu chưa có verificationToken hợp lệ")
    void getDraftRejectsUnverifiedToken() {
        when(verificationTokenRepository.findByTokenAndUsedFalse("bad-token"))
                .thenReturn(Optional.empty());

        AppException ex = assertThrows(AppException.class,
                () -> service.getDraft("partner@example.com", "bad-token", null));
        assertEquals(ErrorCode.PARTNER_APPLICATION_EMAIL_NOT_VERIFIED, ex.getErrorCode());
    }

    @Test
    @DisplayName("getDraft từ chối verificationToken không hợp lệ kể cả khi đã đăng nhập")
    void getDraftRejectsInvalidVerificationTokenEvenWhenLoggedIn() {
        when(verificationTokenRepository.findByTokenAndUsedFalse("stale-token"))
                .thenReturn(Optional.empty());

        AppException ex = assertThrows(AppException.class,
                () -> service.getDraft("partner@example.com", "stale-token", 99L));
        assertEquals(ErrorCode.PARTNER_APPLICATION_EMAIL_NOT_VERIFIED, ex.getErrorCode());
    }

    @Test
    @DisplayName("getDraft trả về representativePositionCode và representativePositionOther đúng")
    void getDraftReturnsPositionCodeAndOther() {
        PartnerVerificationToken token = PartnerVerificationToken.builder()
                .token("valid-tok")
                .email("partner@example.com")
                .used(false)
                .expiryDate(Instant.now().plus(2, ChronoUnit.HOURS))
                .build();
        when(verificationTokenRepository.findByTokenAndUsedFalse("valid-tok"))
                .thenReturn(Optional.of(token));

        PartnerApplication app = PartnerApplication.builder()
                .id(10L)
                .email("partner@example.com")
                .emailVerified(true)
                .status(PartnerApplicationStatus.DRAFT)
                .representativeName("Nguyễn Văn A")
                .representativePosition(RepresentativePosition.OTHER)
                .representativePositionOther("Phó Giám Đốc")
                .build();
        when(applicationRepository.findFirstByEmailIgnoreCaseOrderByCreatedAtDesc("partner@example.com"))
                .thenReturn(Optional.of(app));

        Optional<PartnerApplicationResponse> res = service.getDraft("partner@example.com", "valid-tok", null);
        assertTrue(res.isPresent());
        assertEquals("Phó Giám Đốc", res.get().representativePosition());
        assertEquals("OTHER", res.get().representativePositionCode());
        assertEquals("Phó Giám Đốc", res.get().representativePositionOther());
    }

    @Test
    @DisplayName("applyImportedDraft giữ nguyên lựa chọn dropdown, URL giấy tờ đã tải lên và checkbox cam kết hiện có")
    void applyImportedDraftPreservesUploadedDocsAndConsents() {
        PartnerVerificationToken token = PartnerVerificationToken.builder()
                .token("valid-tok")
                .email("partner@example.com")
                .used(false)
                .expiryDate(Instant.now().plus(2, ChronoUnit.HOURS))
                .build();
        when(verificationTokenRepository.findByTokenAndUsedFalse("valid-tok"))
                .thenReturn(Optional.of(token));

        PartnerApplication existing = PartnerApplication.builder()
                .id(20L)
                .email("partner@example.com")
                .emailVerified(true)
                .status(PartnerApplicationStatus.DRAFT)
                .representativePosition(RepresentativePosition.DIRECTOR)
                .partnerType(PartnerType.TRAVEL_AGENCY)
                .bankName("Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)")
                .operationLicenseUrl("https://cdn.example.com/op-license.pdf")
                .businessRegistrationUrl("https://cdn.example.com/biz-reg.pdf")
                .confirmedAuthority(true)
                .build();
        when(applicationRepository.findByEmailIgnoreCase("partner@example.com"))
                .thenReturn(Optional.of(existing));
        when(applicationRepository.save(any(PartnerApplication.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        PartnerImportData imported = new PartnerImportData(
                "Trần Thị B",
                "0912345678",
                "Công ty Lữ hành B",
                "0109876543",
                "GPKD số 123",
                "Số 1 Đường Hùng Vương",
                "Tour di sản",
                "0987654321",
                "CONG TY B"
        );

        PartnerApplicationResponse updated = service.applyImportedDraft("partner@example.com", "valid-tok", null, imported);
        assertEquals("Trần Thị B", updated.representativeName());
        assertEquals("0912345678", updated.phone());
        assertEquals("DIRECTOR", updated.representativePositionCode());
        assertEquals("TRAVEL_AGENCY", updated.partnerType());
        assertEquals("Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)", updated.bankName());
        assertEquals("https://cdn.example.com/op-license.pdf", updated.operationLicenseUrl());
        assertEquals("https://cdn.example.com/biz-reg.pdf", updated.businessRegistrationUrl());
        assertTrue(updated.confirmedAuthority());
    }
}
