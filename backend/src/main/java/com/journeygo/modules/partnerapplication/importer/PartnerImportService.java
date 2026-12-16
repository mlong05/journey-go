package com.journeygo.modules.partnerapplication.importer;

import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportIssue;
import com.journeygo.modules.partnerapplication.importer.dto.PartnerImportResult;
import com.journeygo.modules.partnerapplication.service.PartnerApplicationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;

import static com.journeygo.modules.partnerapplication.importer.PartnerImportLayout.MAX_FILE_BYTES;

/**
 * Dịch vụ tải file mẫu và nhập hồ sơ đăng ký đối tác từ file Excel (.xlsx).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PartnerImportService {

    private final PartnerApplicationService partnerApplicationService;

    public byte[] template(boolean sample) {
        return new PartnerImportTemplateBuilder(sample).build();
    }

    /**
     * Kiểm tra file Excel (không lưu vào DB). Yêu cầu email đã xác minh OTP nếu chưa đăng nhập.
     */
    public PartnerImportResult preview(MultipartFile file, String email, String verificationToken, Long applicantUserId) {
        if (applicantUserId == null) {
            partnerApplicationService.requireEmailVerified(email, verificationToken);
        }
        return parseFile(file);
    }

    /**
     * Kiểm tra file Excel và lưu các trường hợp lệ vào bản nháp của người đăng ký.
     */
    public PartnerImportResult importDraft(MultipartFile file, String email, String verificationToken, Long applicantUserId) {
        if (applicantUserId == null) {
            partnerApplicationService.requireEmailVerified(email, verificationToken);
        }
        PartnerImportResult result = parseFile(file);
        if (!result.valid()) {
            return result;
        }
        partnerApplicationService.applyImportedDraft(email, verificationToken, applicantUserId, result.data());
        return result;
    }

    private PartnerImportResult parseFile(MultipartFile file) {
        String fileError = checkFile(file);
        if (fileError != null) {
            return new PartnerImportResult(false, null, List.of(PartnerImportIssue.general(fileError)), List.of());
        }
        try (InputStream in = file.getInputStream(); XSSFWorkbook workbook = new XSSFWorkbook(in)) {
            return new PartnerExcelParser().parse(workbook);
        } catch (IOException | RuntimeException e) {
            log.warn("[PartnerImport] Không đọc được file {}: {}", file.getOriginalFilename(), e.toString());
            return new PartnerImportResult(
                    false,
                    null,
                    List.of(PartnerImportIssue.general(
                            "Không đọc được file Excel. Vui lòng dùng file .xlsx tải từ nút \"Tải file mẫu\" (không đặt mật khẩu).")),
                    List.of()
            );
        }
    }

    private static String checkFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            return "Vui lòng chọn file Excel (.xlsx) để nhập.";
        }
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
        if (!name.endsWith(".xlsx")) {
            return "Chỉ nhận file Excel định dạng .xlsx — hãy dùng file tải từ nút \"Tải file mẫu\".";
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            return "File quá lớn (tối đa 5MB).";
        }
        return null;
    }
}
