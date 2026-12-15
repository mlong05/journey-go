package com.journeygo.modules.voucher.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.finance.service.CommissionPolicyService;
import com.journeygo.modules.providerprofile.entity.ProviderProfile;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.gamification.entity.UserVoucher;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.voucher.dto.request.CreateVoucherRequest;
import com.journeygo.modules.voucher.dto.request.UpdateVoucherRequest;
import com.journeygo.modules.voucher.dto.request.ValidateUserVoucherRequest;
import com.journeygo.modules.voucher.dto.request.ValidateVoucherRequest;
import com.journeygo.modules.voucher.dto.response.VoucherCalculationResult;
import com.journeygo.modules.voucher.dto.response.VoucherResponse;
import com.journeygo.modules.voucher.entity.Voucher;
import com.journeygo.modules.voucher.entity.enums.DiscountType;
import com.journeygo.modules.voucher.entity.enums.VoucherScope;
import com.journeygo.modules.voucher.repository.VoucherRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class VoucherService {

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final VoucherRepository voucherRepository;
    private final UserVoucherRepository userVoucherRepository;
    private final ProviderProfileRepository providerProfileRepository;
    private final CommissionPolicyService commissionPolicyService;
    private final FinanceProperties financeProperties;

    @Transactional
    public VoucherResponse createVoucher(CreateVoucherRequest request) {
        if (voucherRepository.existsByCode(request.code())) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Mã voucher đã tồn tại: " + request.code());
        }

        ProviderProfile partner = null;
        if (request.voucherScope() == VoucherScope.PARTNER) {
            if (request.partnerId() == null) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Voucher đối tác bắt buộc phải chọn Đối tác");
            }
            partner = providerProfileRepository.findById(request.partnerId())
                    .orElseThrow(() -> new AppException(ErrorCode.INVALID_KEY, "Không tìm thấy thông tin đối tác"));
        }

        if (request.discountType() == DiscountType.PERCENTAGE) {
            if (request.discountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Tỷ lệ giảm giá phần trăm không được vượt quá 100%");
            }
            if (request.maxDiscountAmount() == null || request.maxDiscountAmount().compareTo(BigDecimal.ZERO) <= 0) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Voucher giảm theo % bắt buộc phải có mức giảm tối đa (maxDiscountAmount)");
            }
        }

        Voucher voucher = Voucher.builder()
                .code(request.code().trim().toUpperCase())
                .title(request.title())
                .description(request.description())
                .voucherScope(request.voucherScope())
                .partner(partner)
                .discountType(request.discountType())
                .discountValue(request.discountValue())
                .minOrderAmount(request.minOrderAmount())
                .maxDiscountAmount(request.maxDiscountAmount())
                .pointsRequired(request.pointsRequired() != null ? request.pointsRequired() : 0)
                .totalQuantity(request.totalQuantity())
                .remainingQuantity(request.totalQuantity())
                .validDays(request.validDays() != null ? request.validDays() : 30)
                .startDate(request.startDate())
                .endDate(request.endDate())
                .active(request.active() != null ? request.active() : true)
                .build();

        Voucher saved = voucherRepository.save(voucher);
        log.info("Admin đã tạo voucher mới: {} (Scope: {})", saved.getCode(), saved.getVoucherScope());
        return VoucherResponse.fromEntity(saved);
    }

    @Transactional
    public VoucherResponse updateVoucher(Long id, UpdateVoucherRequest request) {
        // Dùng cùng khóa với luồng đổi voucher để số lượt phát hành không đổi
        // giữa lúc kiểm tra và cập nhật tổng số lượng.
        Voucher voucher = voucherRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new AppException(ErrorCode.INVALID_KEY, "Không tìm thấy voucher"));

        if (request.title() != null) voucher.setTitle(request.title());
        if (request.description() != null) voucher.setDescription(request.description());

        if (request.voucherScope() != null) {
            voucher.setVoucherScope(request.voucherScope());
            if (request.voucherScope() == VoucherScope.PARTNER) {
                if (request.partnerId() != null) {
                    ProviderProfile partner = providerProfileRepository.findById(request.partnerId())
                            .orElseThrow(() -> new AppException(ErrorCode.INVALID_KEY, "Không tìm thấy thông tin đối tác"));
                    voucher.setPartner(partner);
                } else if (voucher.getPartner() == null) {
                    throw new AppException(ErrorCode.VALIDATION_ERROR, "Voucher đối tác bắt buộc phải có đối tác sở hữu");
                }
            } else {
                voucher.setPartner(null);
            }
        }

        if (request.discountType() != null) voucher.setDiscountType(request.discountType());
        if (request.discountValue() != null) voucher.setDiscountValue(request.discountValue());
        if (request.minOrderAmount() != null) voucher.setMinOrderAmount(request.minOrderAmount());
        if (request.maxDiscountAmount() != null) voucher.setMaxDiscountAmount(request.maxDiscountAmount());

        if (voucher.getDiscountType() == DiscountType.PERCENTAGE) {
            if (voucher.getDiscountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Tỷ lệ giảm giá phần trăm không được vượt quá 100%");
            }
            if (voucher.getMaxDiscountAmount() == null || voucher.getMaxDiscountAmount().compareTo(BigDecimal.ZERO) <= 0) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Voucher giảm theo % bắt buộc phải có mức giảm tối đa (maxDiscountAmount)");
            }
        }

        if (request.totalQuantity() != null) {
            long issuedQuantity = userVoucherRepository.countByVoucher_Id(id);
            if (request.totalQuantity() < issuedQuantity) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Tổng số lượng không được nhỏ hơn số voucher đã phát hành (" + issuedQuantity + ")");
            }
            voucher.setTotalQuantity(request.totalQuantity());
            voucher.setRemainingQuantity((int) (request.totalQuantity() - issuedQuantity));
        }

        if (request.pointsRequired() != null) voucher.setPointsRequired(request.pointsRequired());
        if (request.validDays() != null) voucher.setValidDays(request.validDays());
        // PUT cập nhật cả hai trường ngày: null nghĩa là Admin đã để trống ngày,
        // tức bỏ giới hạn tương ứng (đặc biệt ngày kết thúc = không hết hạn).
        voucher.setStartDate(request.startDate());
        voucher.setEndDate(request.endDate());
        if (request.active() != null) voucher.setActive(request.active());

        Voucher saved = voucherRepository.save(voucher);
        return VoucherResponse.fromEntity(saved);
    }

    @Transactional(readOnly = true)
    public VoucherResponse getVoucherById(Long id) {
        return voucherRepository.findById(id)
                .map(VoucherResponse::fromEntity)
                .orElseThrow(() -> new AppException(ErrorCode.INVALID_KEY, "Không tìm thấy voucher"));
    }

    @Transactional(readOnly = true)
    public Page<VoucherResponse> getVouchers(VoucherScope scope, Long partnerId, Boolean active, String search, Pageable pageable) {
        String searchPattern = (search != null && !search.isBlank())
                ? "%" + search.trim().toLowerCase() + "%"
                : null;

        return voucherRepository.findVouchersWithFilter(scope, partnerId, active, searchPattern, pageable)
                .map(VoucherResponse::fromEntity);
    }

    @Transactional(readOnly = true)
    public List<VoucherResponse> getApplicableVouchers(Long partnerId) {
        // ⚠️ API-01 (1.3.2): normalize về provider_profiles.id trước khi query
        // (client có thể gửi users.id).
        Long resolved = resolveProviderProfileId(partnerId);
        if (resolved == null) {
            return List.of();
        }
        return voucherRepository.findApplicableVouchersForTour(resolved, LocalDate.now(VIETNAM_ZONE))
                .stream()
                .map(VoucherResponse::fromEntity)
                .toList();
    }
  
    /**
     * Tính toán và thẩm định áp dụng Voucher cho Tour (mã chiến dịch chung):
     * - Voucher Nền tảng: Trừ vào doanh thu nền tảng. Số tiền giảm không được vượt quá doanh thu nền tảng.
     * - Voucher Đối tác: Trừ vào doanh thu đối tác. Số tiền giảm không được vượt quá doanh thu đối tác.
     */
    @Transactional(readOnly = true)
    public VoucherCalculationResult calculateAndValidateVoucher(ValidateVoucherRequest request) {
        return calculateAndValidateVoucherInternal(request, false);
    }

    /**
     * Tính toán và thẩm định cho {@code UserVoucher} mà du khách ĐÃ đổi bằng điểm.
     *
     * <p>Người dùng đã bỏ điểm quy đổi và sở hữu hạn sử dụng riêng ({@code UserVoucher.expiryDate})
     * nên KHÔNG bị chặn bởi {@code voucher.remainingQuantity <= 0} (lượt phát hành của chiến dịch)
     * hay cửa sổ phát hành ({@code startDate / endDate}) của chiến dịch gốc.
     */
    @Transactional(readOnly = true)
    public VoucherCalculationResult calculateAndValidateOwnedVoucher(ValidateVoucherRequest request) {
        return calculateAndValidateVoucherInternal(request, true);
    }

    private VoucherCalculationResult calculateAndValidateVoucherInternal(
            ValidateVoucherRequest request,
            boolean ownedUserVoucher
    ) {
        Voucher voucher = voucherRepository.findByCode(request.voucherCode().trim().toUpperCase())
                .orElseThrow(() -> new AppException(ErrorCode.INVALID_KEY, "Mã voucher không tồn tại"));

        LocalDate now = LocalDate.now(VIETNAM_ZONE);
        if (!ownedUserVoucher) {
            if (!voucher.isActive()) {
                return buildInvalidResult(voucher, request.tourPrice(), "Voucher hiện đang bị khóa");
            }
            if (voucher.getRemainingQuantity() <= 0) {
                return buildInvalidResult(voucher, request.tourPrice(), "Voucher đã hết số lượng sử dụng");
            }
            if (voucher.getStartDate() != null && voucher.getStartDate().isAfter(now)) {
                return buildInvalidResult(voucher, request.tourPrice(), "Chương trình ưu đãi của voucher chưa bắt đầu");
            }
            if (voucher.getEndDate() != null && voucher.getEndDate().isBefore(now)) {
                return buildInvalidResult(voucher, request.tourPrice(), "Voucher đã hết hạn sử dụng");
            }
        }

        if (voucher.getMinOrderAmount() != null && request.tourPrice().compareTo(voucher.getMinOrderAmount()) < 0) {
            return buildInvalidResult(voucher, request.tourPrice(),
                    "Đơn hàng chưa đạt giá trị tối thiểu " + voucher.getMinOrderAmount() + "đ để áp dụng voucher này");
        }

        // Kiểm tra phạm vi đối tác
        //
        // ⚠️ API-01 (1.3.2): `request.partnerId()` từ client có thể là BẤT KỲ id nào.
        // Voucher PARTNER gắn với `provider_profiles.id`, còn client thường gửi
        // `users.id` (providerId của tour) ⇒ so sánh sai kiểu dữ liệu ⇒ voucher
        // đối tác KHÔNG áp dụng được cho đúng tour của đối tác đó.
        //
        // ⇒ Chấp nhận EITHER id và tự resolve về `provider_profiles.id`:
        //    - nếu id khớp `provider_profiles.id` → dùng luôn;
        //    - nếu id khớp `users.id` → tra `provider_profiles` theo user.
        if (voucher.getVoucherScope() == VoucherScope.PARTNER) {
            Long voucherPartnerId = voucher.getPartner() != null ? voucher.getPartner().getId() : null;
            Long resolvedPartnerId = resolveProviderProfileId(request.partnerId());
            if (voucherPartnerId == null || !voucherPartnerId.equals(resolvedPartnerId)) {
                return buildInvalidResult(voucher, request.tourPrice(), "Voucher này chỉ áp dụng cho các tour của đối tác phát hành");
            }
        }

        // Tính discount thô
        BigDecimal discount;
        if (voucher.getDiscountType() == DiscountType.FIXED_AMOUNT) {
            discount = voucher.getDiscountValue();
        } else {
            BigDecimal rawPercentDiscount = request.tourPrice()
                    .multiply(voucher.getDiscountValue())
                    .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            if (voucher.getMaxDiscountAmount() != null && rawPercentDiscount.compareTo(voucher.getMaxDiscountAmount()) > 0) {
                discount = voucher.getMaxDiscountAmount();
            } else {
                discount = rawPercentDiscount;
            }
        }

        // Tính doanh thu lý thuyết ban đầu
        // Resolve commissionRate theo thứ tự ưu tiên:
        //   1. CommissionRate riêng của đối tác (ProviderProfile.commissionRate)
        //   2. Chính sách hoa hồng hiện hành (CommissionPolicyService.getEffectiveRate)
        //   3. Fallback cấu hình mặc định (FinanceProperties.defaultCommissionRate)
        BigDecimal commissionRate = null;
        Long resolvedPartnerId = resolveProviderProfileId(request.partnerId());
        if (resolvedPartnerId != null) {
            ProviderProfile partner = providerProfileRepository.findById(resolvedPartnerId).orElse(null);
            if (partner != null) {
                commissionRate = partner.getEffectiveCommissionRate();
            }
        }
        if (commissionRate == null || commissionRate.compareTo(BigDecimal.ZERO) == 0) {
            BigDecimal policyRate = commissionPolicyService.getEffectiveRate();
            commissionRate = (policyRate != null && policyRate.compareTo(BigDecimal.ZERO) > 0)
                    ? policyRate
                    : financeProperties.getDefaultCommissionRate();
        }

        BigDecimal initialPlatformRevenue = request.tourPrice()
                .multiply(commissionRate)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal initialPartnerRevenue = request.tourPrice().subtract(initialPlatformRevenue);

        BigDecimal finalPlatformRevenue;
        BigDecimal finalPartnerRevenue;

        // BẢO VỆ DOANH THU CỦA BÊN SỞ HỮU VOUCHER:
        // Số tiền giảm giá không được vượt quá doanh thu của người sở hữu voucher đó!
        if (voucher.getVoucherScope() == VoucherScope.PLATFORM) {
            if (discount.compareTo(initialPlatformRevenue) > 0) {
                return buildInvalidResult(voucher, request.tourPrice(),
                        "Số tiền giảm giá (" + discount + "đ) vượt quá doanh thu nền tảng tối đa có thể khấu trừ (" + initialPlatformRevenue + "đ)");
            }
            finalPlatformRevenue = initialPlatformRevenue.subtract(discount);
            finalPartnerRevenue = initialPartnerRevenue; // Đối tác nhận trọn vẹn phần của mình
        } else { // PARTNER
            if (discount.compareTo(initialPartnerRevenue) > 0) {
                return buildInvalidResult(voucher, request.tourPrice(),
                        "Số tiền giảm giá (" + discount + "đ) vượt quá doanh thu thực nhận của đối tác (" + initialPartnerRevenue + "đ)");
            }
            finalPartnerRevenue = initialPartnerRevenue.subtract(discount);
            finalPlatformRevenue = initialPlatformRevenue; // Sàn giữ trọn vẹn hoa hồng
        }

        BigDecimal finalPrice = request.tourPrice().subtract(discount);

        return VoucherCalculationResult.builder()
                .voucherId(voucher.getId())
                .voucherCode(voucher.getCode())
                .title(voucher.getTitle())
                .voucherScope(voucher.getVoucherScope())
                .originalPrice(request.tourPrice())
                .discountAmount(discount)
                .finalPrice(finalPrice)
                .platformRevenue(finalPlatformRevenue)
                .partnerRevenue(finalPartnerRevenue)
                .valid(true)
                .errorMessage(null)
                .build();
    }

    /**
     * Thẩm định mã voucher người dùng đã quy đổi (UserVoucher).
     */
    @Transactional(readOnly = true)
    public VoucherCalculationResult validateUserVoucher(ValidateUserVoucherRequest request, Long userId) {
        if (request.userVoucherCode() == null || request.userVoucherCode().isBlank()) {
            return buildInvalidResult(null, request.tourPrice(), "Mã voucher không được để trống");
        }

        String code = request.userVoucherCode().trim();
        UserVoucher userVoucher = (userId != null)
                ? userVoucherRepository.findByUserVoucherCodeAndUserId(code, userId)
                        .orElse(null)
                : userVoucherRepository.findByUserVoucherCode(code).orElse(null);

        if (userVoucher == null) {
            return buildInvalidResult(null, request.tourPrice(), "Mã voucher không tồn tại hoặc không thuộc về bạn");
        }

        if (userVoucher.getStatus() != UserVoucherStatus.AVAILABLE) {
            return buildInvalidResult(userVoucher.getVoucher(), request.tourPrice(), "Voucher này đã được sử dụng hoặc không còn hiệu lực");
        }

        LocalDate now = LocalDate.now(VIETNAM_ZONE);
        if (userVoucher.getExpiryDate() != null && userVoucher.getExpiryDate().isBefore(now)) {
            return buildInvalidResult(userVoucher.getVoucher(), request.tourPrice(), "Voucher của bạn đã hết hạn sử dụng");
        }

        Voucher voucher = userVoucher.getVoucher();
        // Tour detail responses expose providerId as the owning user ID, while
        // Voucher.partnerId stores ProviderProfile.id. Resolve that public
        // providerId before validating the partner-scoped voucher.
        Long partnerProfileId = request.partnerId();
        if (partnerProfileId != null) {
            partnerProfileId = providerProfileRepository.findByUserId(partnerProfileId)
                    .map(ProviderProfile::getId)
                    .orElse(partnerProfileId);
        }
        VoucherCalculationResult result = calculateAndValidateOwnedVoucher(ValidateVoucherRequest.builder()
                .voucherCode(voucher.getCode())
                .tourPrice(request.tourPrice())
                .partnerId(partnerProfileId)
                .build());

        // Ghi đè voucherCode trả về là userVoucherCode để UI hiển thị chuẩn mã người dùng đã nhập/chọn
        return VoucherCalculationResult.builder()
                .voucherId(result.voucherId())
                .voucherCode(userVoucher.getUserVoucherCode())
                .title(result.title())
                .voucherScope(result.voucherScope())
                .originalPrice(result.originalPrice())
                .discountAmount(result.discountAmount())
                .finalPrice(result.finalPrice())
                .platformRevenue(result.platformRevenue())
                .partnerRevenue(result.partnerRevenue())
                .valid(result.valid())
                .errorMessage(result.errorMessage())
                .build();
    }

    /**
     * ⚠️ API-01 (1.3.2): resolve id đối tác từ client về {@code provider_profiles.id}.
     *
     * <p>Client có thể gửi:
     * <ul>
     *   <li>{@code provider_profiles.id} (đúng) — trả về luôn;</li>
     *   <li>{@code users.id} (sai kiểu) — tra {@code provider_profiles} theo user.</li>
     * </ul>
     *
     * @return {@code provider_profiles.id} hoặc null nếu không resolve được
     */
    private Long resolveProviderProfileId(Long rawPartnerId) {
        if (rawPartnerId == null) {
            return null;
        }
        // Trường hợp đúng: đã là provider_profiles.id
        if (providerProfileRepository.findById(rawPartnerId).isPresent()) {
            return rawPartnerId;
        }
        // Trường hợp client gửi users.id
        return providerProfileRepository.findByUser_Id(rawPartnerId)
                .map(ProviderProfile::getId)
                .orElse(null);
    }

    private VoucherCalculationResult buildInvalidResult(Voucher voucher, BigDecimal originalPrice, String error) {        return VoucherCalculationResult.builder()
                .voucherId(voucher != null ? voucher.getId() : null)
                .voucherCode(voucher != null ? voucher.getCode() : null)
                .title(voucher != null ? voucher.getTitle() : null)
                .voucherScope(voucher != null ? voucher.getVoucherScope() : null)
                .originalPrice(originalPrice)
                .discountAmount(BigDecimal.ZERO)
                .finalPrice(originalPrice)
                .platformRevenue(BigDecimal.ZERO)
                .partnerRevenue(BigDecimal.ZERO)
                .valid(false)
                .errorMessage(error)
                .build();
    }
}
