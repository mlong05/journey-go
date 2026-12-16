package com.journeygo.modules.booking.service;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.CreateBookingRequest;
import com.journeygo.modules.booking.dto.response.BookingPassengerResponse;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerInvitation;
import com.journeygo.modules.booking.entity.BookingSlotHold;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingSlotType;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.InvitationStatus;
import com.journeygo.modules.booking.event.BookingCompletedEvent;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.booking.support.GuestAgeResolver;
import com.journeygo.modules.experience.entity.Experience;
import com.journeygo.modules.experience.entity.ExperienceSlot;
import com.journeygo.modules.experience.repository.ExperienceRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.finance.config.FinanceProperties;
import com.journeygo.modules.gamification.entity.UserVoucher;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.entity.enums.TourVisibility;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.tourmerge.entity.TourMerge;
import com.journeygo.modules.tourmerge.repository.TourMergeRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.modules.voucher.dto.request.ValidateVoucherRequest;
import com.journeygo.modules.voucher.entity.enums.VoucherScope;
import com.journeygo.modules.voucher.service.VoucherService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Nghiệp vụ Booking — đặt chỗ, giữ slot, timeout 10 phút, hủy và chống đặt vượt sức chứa.
 *
 * <p>Các quy tắc được cài đặt (theo tài liệu):
 * <ul>
 *   <li><b>UC-01 Timeout</b> — hạn thanh toán 10 phút kể từ lúc tạo Booking; hết hạn thì sang
 *       EXPIRED và giải phóng slot. Không cho tạo Payment attempt mới cho Booking đã hết hạn.</li>
 *   <li><b>UC-02 Giữ chỗ</b> — giữ chỗ ngay khi tạo Booking, tối đa 10 phút; giải phóng đúng
 *       một lần; không để xảy ra overselling (dùng cập nhật nguyên tử có điều kiện).</li>
 *   <li><b>Slot chỉ được giải phóng</b> khi Booking chuyển sang EXPIRED hoặc bị hủy hợp lệ.</li>
 * </ul>
 *
 * <p><b>Đặt tour nhóm</b> (theo tài liệu "Đặt - Thanh toán tour"):
 * <ul>
 *   <li>Mỗi hành khách chiếm 1 slot trải nghiệm; số slot giữ = số hành khách có
 *       {@code countsTowardSlot = TRUE} (em bé theo cấu hình đối tác thường không chiếm slot).</li>
 *   <li>Loại khách được xác định theo TUỔI TẠI NGÀY TRẢI NGHIỆM (không theo ngày đặt) —
 *       xem {@link GuestAgeResolver}.</li>
 *   <li>Giá = tổng giá vé của từng hành khách theo bảng giá {@code tour_prices} của tour.</li>
 *   <li>Người đặt (Booking Customer) là một trong các hành khách và giữ quyền quản lý Booking.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BookingService {

    /** Thời hạn thanh toán: 10 phút kể từ khi tạo Booking. */
    public static final Duration PAYMENT_DEADLINE = Duration.ofMinutes(10);

    /**
     * FIN-03: mỗi đơn đặt phải có ít nhất 1 hành khách từ 12 tuổi trở lên
     * (tính tại ngày trải nghiệm). Ngưỡng cứng theo quyết định nghiệp vụ.
     */
    public static final int MIN_ADULT_AGE = 12;
    private static final int MAX_PASSENGER_AGE = 120;
    private static final java.util.Set<String> VALID_GENDERS = java.util.Set.of("MALE", "FEMALE", "OTHER");

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final BookingRepository bookingRepository;
    private final BookingSlotHoldRepository slotHoldRepository;
    private final BookingPassengerRepository passengerRepository;
    private final ExperienceSlotRepository experienceSlotRepository;
    private final ExperienceRepository experienceRepository;
    private final FinanceProperties financeProperties;
    private final TourRepository tourRepository;
    private final TourSlotRepository tourSlotRepository;
    private final UserRepository userRepository;
    private final TourBookingCatalogService catalogService;
    private final ApplicationEventPublisher eventPublisher;
    private final BookingInvitationService invitationService;
    private final UserVoucherRepository userVoucherRepository;
    private final VoucherService voucherService;
    private final ProviderProfileRepository providerProfileRepository;
    private final RefundRequestRepository refundRequestRepository;
    private final TourMergeRepository tourMergeRepository;
    private final BookingExpiryService expiryService;

    // ── Create ────────────────────────────────────────────────────────────────

    /**
     * Tạo Booking mới cho một Tourist (có thể đặt cho bản thân hoặc cho cả nhóm).
     *
     * <p>Toàn bộ thao tác (kiểm tra điều kiện đặt + giữ slot + lưu Booking + lưu hành khách)
     * nằm trong một transaction — nếu một slot không còn chỗ thì rollback toàn bộ, không để
     * sót slot đã giữ một phần (UC-02).
     */
    @Transactional
    public BookingResponse createBooking(CreateBookingRequest request, Long touristId) {
        // Khoá dòng User của chính du khách để tuần tự hoá các request đặt tour gửi song song
        // từ cùng tài khoản (chống race condition tạo 2 đơn PENDING_PAYMENT giữ chỗ gấp đôi).
        User tourist = userRepository.findByIdForUpdate(touristId)
                .or(() -> userRepository.findById(touristId))
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        Tour tour = tourRepository.findByTourId(request.tourId())
                .orElseThrow(() -> new AppException(ErrorCode.TOUR_NOT_FOUND));

        validateTourBookable(tour);
        validateTourVisibility(tour, tourist);
        validateExperienceDate(tour, request.experienceDate());

        // ── Chống đặt lại tour đã mua ──────────────────────────────────────────
        // Du khách đã mua (đã thanh toán) tour nào đó và chưa đi xong thì KHÔNG được
        // đặt lại tour đó dưới bất kỳ hình thức nào (cùng ngày hay ngày khác).
        // ⚠️ Đơn `COMPLETED` (tour đã đi xong) KHÔNG chặn ⇒ muốn thì đặt tiếp lần sau.
        validateTourNotAlreadyPurchased(tour.getTourId(), touristId);

        // ── Chống giữ chỗ trùng ───────────────────────────────────────────────
        // Mỗi du khách chỉ có tối đa 1 đơn đang giữ chỗ cho một tour: thoát màn thanh toán rồi
        // bấm "Đặt tour" lại không được tạo đơn thứ hai (giữ chỗ gấp đôi, đồng hồ "reset").
        // App bắt mã này rồi mời tiếp tục đơn cũ hoặc hủy đơn cũ để đặt lại.
        validateNoActivePendingBooking(tour.getTourId(), touristId);

        // ── Chuẩn bị danh sách hành khách + chốt giá ─────────────────────────
        PriceSnapshot price = buildPriceSnapshot(tour, request, tourist);

        // ── Kiểm tra + giữ chỗ NGUYÊN TỬ ────────────────────────────────────
        TourSlot tourSlot = null;
        ExperienceSlot legacySlot = null;

        if (tour.isWizardTour()) {
            // Tour luồng 5 bước: giữ chỗ trên TourSlot (có kiểm tra đoàn ghép APPROVED nếu tồn tại).
            tourSlot = reserveWizardTourSlot(tour, request.experienceDate(), price.slotCount());
        } else {
            // Tour luồng cũ: giữ chỗ trên ExperienceSlot (mỗi booking 1 slot).
            ExperienceSlot slot = findLegacyExperienceSlot(tour, request.experienceDate());
            if (slot == null) {
                if (!financeProperties.isAutoOpenSlots()) {
                    throw new AppException(ErrorCode.BOOKING_SLOT_NOT_FOUND,
                            "Trải nghiệm chưa mở bán ngày " + request.experienceDate());
                }
                slot = openSlot(findFirstExperienceId(tour), request.experienceDate());
            }
            int updated = experienceSlotRepository.atomicReserveSlot(slot.getId());
            if (updated == 0) {
                throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                        "Trải nghiệm vừa hết chỗ, vui lòng thử lại");
            }
            legacySlot = slot;
        }

        // ── Xử lý áp dụng Voucher ───────────────────────────────────────────
        BigDecimal discountAmount = BigDecimal.ZERO;
        String appliedVoucherCode = null;
        VoucherScope appliedScope = null;
        UserVoucher appliedUserVoucher = null;

        if (request.voucherCode() != null && !request.voucherCode().isBlank()) {
            String code = request.voucherCode().trim();
            // (CON-04 / Batch 1.5.3) KHOÁ UserVoucher ⇒ 2 request đặt tour song song
            // không thể cùng dùng 1 mã voucher (voucher chỉ dùng được 1 lần).
            UserVoucher uv = userVoucherRepository.findByUserVoucherCodeAndUserIdForUpdate(code, touristId)
                    .orElseThrow(() -> new AppException(ErrorCode.VOUCHER_NOT_FOUND,
                            "Mã voucher không tồn tại hoặc không thuộc về bạn"));

            if (uv.getStatus() != UserVoucherStatus.AVAILABLE) {
                throw new AppException(ErrorCode.VOUCHER_ALREADY_USED, "Voucher này đã được sử dụng");
            }

            LocalDate today = LocalDate.now(VIETNAM_ZONE);
            if (uv.getExpiryDate() != null && uv.getExpiryDate().isBefore(today)) {
                throw new AppException(ErrorCode.VOUCHER_EXPIRED, "Voucher đã hết hạn sử dụng");
            }

            Long partnerId = resolvePartnerId(tour);
            var calc = voucherService.calculateAndValidateOwnedVoucher(
                    ValidateVoucherRequest.builder()
                            .voucherCode(uv.getVoucher().getCode())
                            .tourPrice(price.totalAmount())
                            .partnerId(partnerId)
                            .build()
            );

            if (!calc.valid()) {
                throw new AppException(ErrorCode.VOUCHER_INVALID, calc.errorMessage());
            }

            discountAmount = calc.discountAmount() != null ? calc.discountAmount() : BigDecimal.ZERO;
            appliedVoucherCode = uv.getUserVoucherCode();
            appliedScope = uv.getVoucher().getVoucherScope();
            appliedUserVoucher = uv;
        }

        BigDecimal originalTotal = price.totalAmount() != null ? price.totalAmount() : BigDecimal.ZERO;
        BigDecimal finalTotal = originalTotal.subtract(discountAmount);
        if (finalTotal.compareTo(BigDecimal.ZERO) < 0) {
            finalTotal = BigDecimal.ZERO;
        }

        // FIN-03: đơn 0đ không được tạo (rủi ro gian lận / lệch sổ sách doanh thu).
        if (finalTotal.compareTo(BigDecimal.ZERO) <= 0) {
            throw new AppException(ErrorCode.BOOKING_ZERO_TOTAL_AMOUNT,
                    "Tổng tiền đơn đặt phải lớn hơn 0");
        }

        // ── Lưu Booking ──────────────────────────────────────────────────────
        Instant now = Instant.now();
        String trimmedNote = (request.note() != null && !request.note().isBlank())
                ? request.note().trim() : null;
        Booking booking = Booking.builder()
                .bookingCode(generateBookingCode())
                .tourist(tourist)
                .tour(tour)
                .experienceDate(request.experienceDate())
                .totalAmount(finalTotal)
                .discountAmount(discountAmount)
                .appliedVoucherCode(appliedVoucherCode)
                .voucherScope(appliedScope)
                .currency("VND")
                .status(BookingStatus.PENDING_PAYMENT)
                .paymentDeadline(now.plus(PAYMENT_DEADLINE))
                .slotCount(price.slotCount())
                .note(trimmedNote)
                .build();

        Booking saved = bookingRepository.save(booking);

        if (appliedUserVoucher != null) {
            appliedUserVoucher.setStatus(UserVoucherStatus.USED);
            appliedUserVoucher.setUsedAt(now);
            appliedUserVoucher.setUsedOrderReference(saved.getBookingCode());
            userVoucherRepository.save(appliedUserVoucher);
        }

        // ── Lưu danh sách hành khách ─────────────────────────────────────────
        for (PassengerDraft draft : price.passengers()) {
            BookingPassenger passenger = BookingPassenger.builder()
                    .booking(saved)
                    .fullName(draft.fullName())
                    .birthDate(draft.birthDate())
                    .gender(draft.gender())
                    .email(draft.email())
                    .identityNumber(draft.identityNumber())
                    .guestType(draft.guestType())
                    .price(draft.price())
                    .countsTowardSlot(draft.countsTowardSlot())
                    // Người đặt tour được liên kết với tài khoản ngay.
                    .bookingCustomer(draft.bookingCustomer())
                    .linkedUserId(draft.bookingCustomer() ? touristId : null)
                    .status(BookingPassengerStatus.ACTIVE)
                    .build();
            passengerRepository.save(passenger);
        }

        // Lời mời hành khách chỉ được gửi SAU khi đơn thanh toán thành công (CONFIRMED)
        // tại PaymentService.confirmBookingAfterVerifiedPayment — tránh spam email khi đơn
        // chưa thanh toán hoặc bị hủy/hết hạn sau 10 phút.

        // ── Ghi nhận slot đã giữ ─────────────────────────────────────────────
        BookingSlotHold hold = BookingSlotHold.builder()
                .booking(saved)
                .slotType(tour.isWizardTour() ? BookingSlotType.TOUR : BookingSlotType.EXPERIENCE)
                .tourSlot(tourSlot)
                .experienceSlot(legacySlot)
                .experienceId(legacySlot != null && legacySlot.getExperience() != null
                        ? legacySlot.getExperience().getId() : null)
                .slotDate(request.experienceDate())
                .slotCount(price.slotCount())
                .build();
        slotHoldRepository.save(hold);

        log.info("Đã tạo booking id={} code={} tourist={} tour={} amount={} slotCount={} passengers={}",
                saved.getId(), saved.getBookingCode(), touristId, tour.getTourId(),
                price.totalAmount(), price.slotCount(), price.passengers().size());
        return BookingResponse.fromEntity(saved);
    }

    /**
     * Giữ chỗ trên {@link TourSlot}; nếu slot đang nằm trong đoàn ghép {@code APPROVED},
     * khoá cả 2 slot theo thứ tự ID tăng dần (tránh deadlock) và kiểm tra trần {@code mergedCapacity}.
     *
     * <p>⚠️ (CON-02 / Batch 0.4.3) THỨ TỰ KHOÁ THỐNG NHẤT TOÀN HỆ THỐNG:
     * <b>{@code TourSlot (id TĂNG DẦN) → TourMerge}</b>.
     * <ul>
     *   <li>Trước đây: khoá {@code TourMerge} TRƯỚC rồi mới khoá {@code TourSlot}, trong khi
     *       {@code TourMergeService.reviewByMod} khoá theo chiều ngược lại ⇒ deadlock AB-BA
     *       khi du khách đặt tour đúng lúc Moderator duyệt ghép đoàn.</li>
     *   <li>Nay: đọc yêu cầu ghép (KHÔNG khoá) để biết trước slot đối tác ⇒ khoá cả 2 slot
     *       theo id tăng dần ⇒ SAU ĐÓ mới khoá {@code TourMerge}.</li>
     * </ul>
     */
    private TourSlot reserveWizardTourSlot(Tour tour, LocalDate experienceDate, int requestedSeats) {
        if (requestedSeats <= 0) {
            throw new AppException(ErrorCode.BOOKING_NO_AVAILABLE_EXPERIENCE,
                    "Tour này không có hành khách nào chiếm chỗ — không thể đặt");
        }

        TourSlot candidate = tourSlotRepository
                .findByTour_TourIdAndSlotDate(tour.getTourId(), experienceDate)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_SLOT_NOT_FOUND,
                        "Tour chưa mở bán ngày " + experienceDate));

        // ── Bước 1: đọc (KHÔNG khoá) yêu cầu ghép để biết trước CẢ HAI slot ──
        TourMerge preMerge = tourMergeRepository.findApprovedBySlotId(candidate.getId()).orElse(null);

        // ── Bước 2: khoá slot theo ID TĂNG DẦN (luôn TourSlot trước TourMerge) ──
        Long candidateId = candidate.getId();
        Long otherId = preMerge == null ? null : otherSlotIdOf(preMerge, candidateId);

        Map<Long, TourSlot> locked = lockSlotsAscending(candidateId, otherId);

        TourSlot lockedSlot = locked.get(candidateId);
        if (lockedSlot == null) {
            throw new AppException(ErrorCode.BOOKING_SLOT_NOT_FOUND,
                    "Tour chưa mở bán ngày " + experienceDate);
        }
        // Slot đã khoá phải đúng ngày khởi hành yêu cầu (phòng trường hợp lịch tour
        // vừa bị Provider sửa giữa lúc đọc và lúc khoá).
        if (!experienceDate.equals(lockedSlot.getSlotDate())) {
            throw new AppException(ErrorCode.BOOKING_SLOT_RETRY,
                    "Lịch khởi hành vừa được cập nhật, vui lòng thử lại");
        }

        // ── Bước 3: SAU KHI đã khoá slot thì mới khoá TourMerge ──
        TourMerge merge = tourMergeRepository
                .findApprovedBySlotIdForUpdate(candidateId)
                .orElse(null);

        if (merge != null) {
            Long mergeOtherId = otherSlotIdOf(merge, candidateId);
            if (!locked.containsKey(mergeOtherId)) {
                // Yêu cầu ghép đã đổi sang cặp slot khác giữa lúc đọc và lúc khoá
                // (hiếm gặp) ⇒ không thể khoá slot đối tác theo thứ tự tăng dần nữa.
                // Trả lỗi để client thử lại thay vì khoá sai thứ tự (tránh deadlock).
                throw new AppException(ErrorCode.BOOKING_SLOT_RETRY,
                        "Lịch khởi hành vừa được cập nhật, vui lòng thử lại");
            }
            return reserveWithinMergedGroup(merge, locked.get(candidateId), locked.get(mergeOtherId),
                    experienceDate, requestedSeats);
        }

        if (lockedSlot.getStatus() != TourSlotStatus.OPEN) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã đóng bán ngày " + experienceDate);
        }
        if (lockedSlot.getCapacity() == null || lockedSlot.getCapacity() <= 0) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã hết chỗ ngày " + experienceDate);
        }
        int updated = tourSlotRepository.atomicReserveSlots(lockedSlot.getId(), requestedSeats);
        if (updated == 0) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã hết chỗ ngày " + experienceDate);
        }
        // ⚠️ (CON-06 / Phase 3.1) TUYỆT ĐỐI KHÔNG ghi đè entity bằng giá trị TUYỆT ĐỐI.
        //
        // `atomicReserveSlots` đã cập nhật `booked_count` trong DB bằng câu UPDATE nguyên tử.
        // Nếu ta gọi `lockedSlot.setBookedCount(currentBooked + requestedSeats)` với giá trị
        // đọc từ PersistenceContext (có thể đã cũ), Hibernate sẽ flush entity đó ở cuối
        // transaction và GHI ĐÈ đèm đúng giá trị trong DB ⇒ MẤT CẬP NHẬT (lost update).
        //
        // Hệ quả đã quan sát được bằng test tích hợp (BookingOversellingIT):
        // 12 đơn đặt đồng thời trên slot sức chứa 5 ⇒ cả 12 đều "thành công" (vì
        // `atomicReserveSlots` vẫn chạy đúng), nhưng `booked_count` cuối cùng chỉ = 2
        // thay vì 5 ⇒ sức chứa thực tế vượt quá `capacity` ⇒ OVERSELLING.
        //
        // Cách sửa: đồng bộ entity với giá trị THỰC TẾ đọc lại từ DB (scalar query,
        // bypass PersistenceContext) ⇒ không bao giờ ghi một giá trị tuyệt đối có thể đã cũ.
        syncBookedCountFromDatabase(lockedSlot);
        return lockedSlot;
    }

    /**
     * (CON-06 / Phase 3.1) Đồng bộ {@code bookedCount} của entity trong PersistenceContext
     * với GIÁ TRỊ THỰC TẾ trong DB sau khi một bulk UPDATE đã chạy.
     *
     * <p>⚠️ Vì sao cần?
     * Bulk UPDATE không cập nhật PersistenceContext ⇒ entity vẫn giữ giá trị cũ. Nếu ta
     * ghi entity đó (đặc biệt là {@code setBookedCount}), Hibernate sẽ flush giá trị cũ
     * xuống DB ở cuối transaction ⇒ mất cập nhật ⇒ overselling.
     *
     * <p>⇒ Đọc lại từ DB bằng scalar query (không bị cache trong PersistenceContext).
     */
    private void syncBookedCountFromDatabase(TourSlot slot) {
        Integer actual = tourSlotRepository.findBookedCountForUpdate(slot.getId());
        if (actual != null) {
            slot.setBookedCount(actual);
        }
    }

    /** Slot đối tác (khác {@code slotId}) trong cặp ghép. */
    private Long otherSlotIdOf(TourMerge merge, Long slotId) {
        Long hostId = merge.getHostSlot().getId();
        Long guestId = merge.getGuestSlot().getId();
        if (slotId.equals(hostId)) {
            return guestId;
        }
        if (slotId.equals(guestId)) {
            return hostId;
        }
        return null;
    }

    /**
     * Khoá 1 hoặc 2 {@link TourSlot} theo {@code id} TĂNG DẦN — thứ tự khoá thống nhất
     * với {@code TourMergeService} (CON-02 / Batch 0.4.3).
     */
    private Map<Long, TourSlot> lockSlotsAscending(Long firstId, Long secondId) {
        Map<Long, TourSlot> result = new java.util.LinkedHashMap<>();
        Long low = firstId;
        Long high = secondId;
        if (high != null && high < low) {
            Long tmp = low;
            low = high;
            high = tmp;
        }
        if (low != null) {
            TourSlot slot = tourSlotRepository.findByIdForUpdate(low)
                    .orElseThrow(() -> new AppException(ErrorCode.BOOKING_SLOT_NOT_FOUND,
                            "Tour chưa mở bán ngày này"));
            result.put(low, slot);
        }
        if (high != null) {
            TourSlot slot = tourSlotRepository.findByIdForUpdate(high)
                    .orElseThrow(() -> new AppException(ErrorCode.BOOKING_SLOT_NOT_FOUND,
                            "Tour chưa mở bán ngày này"));
            result.put(high, slot);
        }
        return result;
    }

    /**
     * Giữ chỗ trong đoàn ghép: kiểm tra tổng sức chứa ghép rồi cộng số chỗ vào slot đích.
     *
     * <p>Cả 2 slot đã được khoá pessimistic write ⇒ việc đọc {@code bookedCount} rồi ghi
     * lại là an toàn (không có request nào khác ghi vào 2 slot này trong lúc khoá).
     */
    private TourSlot reserveWithinMergedGroup(TourMerge merge, TourSlot targetSlot, TourSlot otherSlot,
                                              LocalDate experienceDate, int requestedSeats) {
        return checkMergedCapacityAndReserve(merge, targetSlot, otherSlot, targetSlot,
                experienceDate, requestedSeats);
    }

    private TourSlot checkMergedCapacityAndReserve(TourMerge merge, TourSlot slotA, TourSlot slotB,
                                                   TourSlot targetSlot, LocalDate experienceDate, int requestedSeats) {
        if (targetSlot.getStatus() != TourSlotStatus.OPEN) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã đóng bán ngày " + experienceDate);
        }
        int bookedA = slotA.getBookedCount() == null ? 0 : slotA.getBookedCount();
        int bookedB = slotB.getBookedCount() == null ? 0 : slotB.getBookedCount();
        int mergedCapacity = merge.getMergedCapacity() == null ? 0 : merge.getMergedCapacity();
        if (mergedCapacity <= 0 || bookedA + bookedB + requestedSeats > mergedCapacity) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã hết chỗ ngày " + experienceDate);
        }
        // ⚠️ (CON-06 / Phase 3.1) Cập nhật NGUYÊN TỬ bằng SQL.
        // Xem giải thích đầy đủ trong `reserveWizardTourSlot`.
        //
        // ⚠️ Dùng `atomicIncrementBookedCount` (KHÔNG dùng `atomicReserveSlots`) vì trong
        // doàn ghép, sức chứa là `mergedCapacity` — MỘT con số dùng chung cho CẢ HAI slot —
        // nên điều kiện `booked_count + n <= capacity` của từng slot không áp dụng được.
        // Việc kiểm tra sức chứa ghép đã thực hiện ở trên, dưới khoá pessimistic write
        // của CẢ HAI slot.
        int updated = tourSlotRepository.atomicIncrementBookedCount(targetSlot.getId(), requestedSeats);
        if (updated == 0) {
            throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                    "Tour đã hết chỗ ngày " + experienceDate);
        }
        syncBookedCountFromDatabase(targetSlot);
        return targetSlot;
    }

    /**
     * Tìm ExperienceSlot của tour luồng cũ tại một ngày.
     *
     * <p>Tour luồng cũ gồm nhiều điểm đến, mỗi điểm đến có Experience; chỉ cần một slot
     * đại diện để giữ chỗ (giữ trên mọi Experience để không vỡ đối xứng).
     */
    private ExperienceSlot findLegacyExperienceSlot(Tour tour, LocalDate date) {
        List<Long> destinationIds = tour.getTourDestinations() == null
                ? List.of()
                : tour.getTourDestinations().stream()
                .map(td -> td.getDestination())
                .filter(d -> d != null)
                .map(d -> d.getId())
                .toList();
        if (destinationIds.isEmpty()) {
            return null;
        }
        List<ExperienceSlot> slots = experienceSlotRepository.findByExperienceIdsAndDate(
                experienceRepository.findByDestination_IdInOrderById(destinationIds).stream()
                        .map(e -> e.getId())
                        .toList(),
                date);
        return slots.stream().findFirst().orElse(null);
    }

    /** ID Experience đầu tiên của tour luồng cũ (dùng khi tự mở slot). */
    private Long findFirstExperienceId(Tour tour) {
        if (tour.getTourDestinations() == null) {
            throw new AppException(ErrorCode.BOOKING_NO_AVAILABLE_EXPERIENCE,
                    "Tour không có trải nghiệm nào khả dụng để đặt");
        }
        return tour.getTourDestinations().stream()
                .map(td -> td.getDestination())
                .filter(d -> d != null)
                .flatMap(d -> experienceRepository.findByDestination_Id(d.getId()).stream())
                .map(e -> e.getId())
                .findFirst()
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NO_AVAILABLE_EXPERIENCE,
                        "Tour không có trải nghiệm nào khả dụng để đặt"));
    }

    /**
     * Tự mở slot cho ngày Provider chưa cấu hình (app.finance.auto-open-slots).
     */
    private ExperienceSlot openSlot(Long experienceId, LocalDate date) {
        ExperienceSlot slot = experienceSlotRepository.saveAndFlush(ExperienceSlot.builder()
                .experience(experienceRepository.getReferenceById(experienceId))
                .slotDate(date)
                .maxTourPerDay(financeProperties.getAutoOpenSlotCapacity())
                .bookedTourCount(0)
                .build());
        log.info("Tự mở slot id={} cho experience={} ngày {} (sức chứa {})",
                slot.getId(), experienceId, date, slot.getMaxTourPerDay());
        return slot;
    }

    // ── Chuẩn bị hành khách & chốt giá ───────────────────────────────────────

    /** Một hành khách đã được xác định loại + giá, sẵn sàng lưu. */
    private record PassengerDraft(String fullName, LocalDate birthDate, String gender, String email,
                                  String identityNumber, GuestType guestType, BigDecimal price,
                                  boolean countsTowardSlot, boolean bookingCustomer) {
    }

    /** Kết quả chốt giá cho một Booking nhóm. */
    private record PriceSnapshot(List<PassengerDraft> passengers, BigDecimal totalAmount, int slotCount) {
    }

    /**
     * Xác định loại khách, giá và số slot từ danh sách hành khách khách gửi lên.
     *
     * <p>Quy tắc:
     * <ul>
     *   <li>Loại khách: nếu khách chỉ định → dùng; ngược lại tự tính từ ngày sinh tại ngày
     *       trải nghiệm.</li>
     *   <li>Tour không bán loại khách đó ⇒ lỗi nghiệp vụ (đối tác chưa mở bán loại khách).</li>
     *   <li>Giá: lấy từ bảng giá của tour theo loại khách. Em bé luôn miễn phí.</li>
     *   <li>Slot: mỗi hành khách có {@code countsTowardSlot} chiếm 1 slot.</li>
     * </ul>
     */
    private PriceSnapshot buildPriceSnapshot(Tour tour, CreateBookingRequest request, User tourist) {
        TourBookingCatalogService.PriceTable table = resolvePriceTable(tour);
        LocalDate experienceDate = request.experienceDate();
        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        String touristEmail = (tourist != null && tourist.getEmail() != null && !tourist.getEmail().isBlank())
                ? tourist.getEmail().trim().toLowerCase()
                : null;

        List<PassengerDraft> drafts = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        int slotCount = 0;
        int nonSlotCount = 0;
        int adultCount = 0;
        java.util.Set<String> seenEmails = new java.util.LinkedHashSet<>();
        java.util.Set<String> seenIdentities = new java.util.LinkedHashSet<>();

        for (CreateBookingRequest.PassengerRequest p : request.passengers()) {
            // Ngày sinh không được sau hôm nay, không được sau ngày trải nghiệm, và tuổi <= 120.
            if (p.birthDate() != null && (p.birthDate().isAfter(today) || p.birthDate().isAfter(experienceDate))) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_BIRTHDATE_INVALID,
                        "Ngày sinh không hợp lệ — không thể sau ngày hiện tại hoặc ngày trải nghiệm");
            }

            // Chuẩn hóa và kiểm tra giới tính.
            String normalizedGender = p.gender() == null ? "" : p.gender().trim().toUpperCase();
            if (!VALID_GENDERS.contains(normalizedGender)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Giới tính không hợp lệ (chỉ chấp nhận MALE, FEMALE hoặc OTHER)");
            }

            // Loại khách: nếu khách CHỌN thì dùng, nhưng phải khớp với tuổi tính từ
            // ngày sinh (giống màn gửi yêu cầu đổi hành khách) — tránh tình trạng
            // chọn "Trẻ em" nhưng nhập ngày sinh của người lớn ⇒ tính sai giá vé.
            GuestType guestType = p.guestType() != null
                    ? p.guestType()
                    : GuestAgeResolver.resolveGuestTypeOrAdult(p.birthDate(), experienceDate);
            if (p.guestType() != null) {
                validateGuestTypeMatchesBirthDate(p, experienceDate);
            }

            // FIN-03: đếm người lớn theo TUỔI THỰC tại ngày trải nghiệm (không tin loại khách
            // do client khai) — một đơn phải có ít nhất 1 người từ 12 tuổi trở lên.
            Integer age = GuestAgeResolver.ageAt(p.birthDate(), experienceDate);
            if (age != null && (age < 0 || age > MAX_PASSENGER_AGE)) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_BIRTHDATE_INVALID,
                        "Ngày sinh không hợp lệ — tuổi hành khách phải nằm trong khoảng 0 đến "
                                + MAX_PASSENGER_AGE + " tuổi");
            }
            if (age != null && age >= MIN_ADULT_AGE) {
                adultCount++;
            }

            if (!table.sells(guestType)) {
                throw new AppException(ErrorCode.BOOKING_GUEST_TYPE_NOT_AVAILABLE,
                        "Tour hiện không bán vé cho loại khách \""
                                + guestType.getLabel() + "\" — vui lòng kiểm tra lại thông tin hành khách");
            }

            // Người lớn bắt buộc có email (để nhận vé và quyền truy cập tour).
            String email = p.email() == null || p.email().isBlank()
                    ? null
                    : p.email().trim().toLowerCase();
            if (guestType == GuestType.ADULT && email == null) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_EMAIL_REQUIRED,
                        "Hành khách người lớn bắt buộc phải có email");
            }
            // Không được trùng email trong cùng nhóm (mỗi email = một tài khoản).
            if (email != null && !seenEmails.add(email)) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_DUPLICATE_EMAIL,
                        "Email \"" + email + "\" bị trùng trong nhóm hành khách");
            }

            // Số CCCD / Hộ chiếu: chỉ áp dụng với Người lớn; bắt buộc từ 14 tuổi trở lên, 12–13 tuổi không bắt buộc.
            String identityNumber = com.journeygo.modules.booking.support.PassengerIdentityValidator
                    .normalizeAndValidate(p.identityNumber(), guestType == GuestType.ADULT, age, p.fullName());
            if (identityNumber != null && !seenIdentities.add(identityNumber)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Số CCCD / Hộ chiếu \"" + identityNumber + "\" bị trùng trong nhóm hành khách");
            }

            // Giá theo bảng giá đối tác khai báo (0đ = miễn phí).
            BigDecimal price = table.priceOf(guestType);

            boolean countsSlot = table.countsTowardSlot(guestType);

            drafts.add(new PassengerDraft(
                    p.fullName().trim(), p.birthDate(), normalizedGender,
                    email, identityNumber,
                    guestType, price, countsSlot, false));

            total = total.add(price);
            if (countsSlot) {
                slotCount++;
            } else {
                nonSlotCount++;
            }
        }

        if (adultCount == 0) {
            throw new AppException(ErrorCode.BOOKING_NO_ADULT_PASSENGER,
                    "Đơn đặt phải có ít nhất 1 hành khách từ "
                            + MIN_ADULT_AGE + " tuổi trở lên");
        }

        // Quy tắc đi kèm chỉ áp dụng cho các loại khách KHÔNG tính suất (countsTowardSlot = false):
        // mỗi Người lớn chỉ được kèm tối đa 1 hành khách không tính suất (tính gộp tất cả loại không tính suất).
        // Nếu đối tác tick "Tính slot" cho loại khách đó (countsTowardSlot = true) thì đã trừ vào suất chính
        // nên KHÔNG áp dụng giới hạn 1 Người lớn kèm 1 khách.
        if (nonSlotCount > adultCount) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Mỗi Người lớn chỉ được kèm tối đa 1 hành khách không tính suất (hiện có "
                            + nonSlotCount + " khách không tính suất nhưng chỉ có " + adultCount + " Người lớn)");
        }

        // Chọn đúng hành khách đóng vai chủ đơn (isBookingCustomer):
        // ưu tiên ADULT có email trùng tài khoản người đặt; fallback ADULT đầu tiên (không bao giờ gán cho trẻ em).
        int customerIdx = -1;
        if (touristEmail != null) {
            for (int i = 0; i < drafts.size(); i++) {
                PassengerDraft d = drafts.get(i);
                if (d.guestType() == GuestType.ADULT && touristEmail.equalsIgnoreCase(d.email())) {
                    customerIdx = i;
                    break;
                }
            }
        }
        if (customerIdx < 0) {
            for (int i = 0; i < drafts.size(); i++) {
                if (drafts.get(i).guestType() == GuestType.ADULT) {
                    customerIdx = i;
                    break;
                }
            }
        }
        if (customerIdx < 0) {
            customerIdx = 0;
        }
        PassengerDraft booker = drafts.get(customerIdx);
        drafts.set(customerIdx, new PassengerDraft(booker.fullName(), booker.birthDate(), booker.gender(),
                booker.email(), booker.identityNumber(), booker.guestType(), booker.price(),
                booker.countsTowardSlot(), true));

        return new PriceSnapshot(drafts, total, slotCount);
    }

    /**
     * Bảng giá của tour.
     *
     * <p>Tour luồng 5 bước dùng {@code tour_prices}. Tour luồng cũ không có bảng giá theo loại
     * khách ⇒ dùng giá trước đây (tổng giá Experience) cho mọi loại khách.
     */
    private TourBookingCatalogService.PriceTable resolvePriceTable(Tour tour) {
        TourBookingCatalogService.PriceTable table = catalogService.priceTable(tour);
        if (!table.prices().isEmpty()) {
            return table;
        }
        BigDecimal flat = catalogService.flatPriceOf(tour);
        return catalogService.legacyFlatPriceTable(flat);
    }

    /**
     * Kiểm tra loại khách client CHỌN có khớp với tuổi tính từ ngày sinh hay không.
     *
     * <p>⚠️ Giống hành vi màn gửi yêu cầu thay đổi hành khách
     * ({@code BookingPassengerChangeService.validateGuestTypeMatchesBirthDate}):
     * chọn "Trẻ em" (5 – 11 tuổi) nhưng nhập ngày sinh của người lớn ⇒ loại khách
     * thực tế là ADULT ⇒ báo lỗi NGAY để khách sửa, thay vì tính sai giá vé.
     *
     * <p>Chỉ kiểm tra khi client gửi {@code guestType} — client cũ không gửi thì server
     * tự tính từ ngày sinh như trước ⇒ không gãy client cũ.
     */
    private void validateGuestTypeMatchesBirthDate(CreateBookingRequest.PassengerRequest p,
                                                    LocalDate experienceDate) {
        GuestType claimed = p.guestType();
        if (claimed == null) {
            return;
        }
        GuestType resolved = GuestAgeResolver.resolveGuestType(p.birthDate(), experienceDate);
        if (resolved == null || resolved == claimed) {
            return;
        }
        LocalDate todayVn = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh"));
        Integer ageAtTour = GuestAgeResolver.ageAt(p.birthDate(), experienceDate);
        Integer ageToday = GuestAgeResolver.ageAt(p.birthDate(), todayVn);
        GuestType resolvedToday = GuestAgeResolver.resolveGuestType(p.birthDate(), todayVn);
        String dateVn = experienceDate.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        String who = (p.fullName() != null && !p.fullName().isBlank()) ? " (" + p.fullName().trim() + ")" : "";

        if (ageAtTour != null && ageToday != null && resolvedToday == claimed && ageAtTour > ageToday) {
            throw new AppException(ErrorCode.BOOKING_GUEST_TYPE_MISMATCH,
                    "Hành khách" + who + " hiện " + ageToday + " tuổi (" + claimed.getLabel()
                            + "), nhưng đến ngày khởi hành (" + dateVn + ") sẽ qua sinh nhật và tròn "
                            + ageAtTour + " tuổi — thuộc loại vé \"" + resolved.getLabel() + "\" ("
                            + resolved.getAgeRange() + "). Vui lòng chọn lại đúng loại vé theo tuổi tại ngày khởi hành.");
        }

        String detail = ageAtTour == null
                ? ""
                : " — vào ngày khởi hành (" + dateVn + ") hành khách " + ageAtTour + " tuổi, thuộc loại vé \""
                        + resolved.getLabel() + "\" (" + resolved.getAgeRange() + ")";
        throw new AppException(ErrorCode.BOOKING_GUEST_TYPE_MISMATCH,
                "Ngày sinh không khớp với loại hành khách đã chọn (\""
                        + claimed.getLabel() + "\" — " + claimed.getAgeRange() + ")" + detail);
    }

    // ── Read ──────────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public BookingResponse getById(Long bookingId, Long callerId, boolean isAdmin) {
        Booking booking = findOrThrow(bookingId);
        checkViewAccess(booking, callerId, isAdmin);
        return buildResponse(booking, callerId, isAdmin);
    }

    /**
     * Dựng response chi tiết Booking theo QUYỀN của người đang xem.
     *
     * <p>Ma trận quyền (theo tài liệu "Mời tham gia Tour"):
     * <ul>
     *   <li><b>Booking Customer</b> — xem tất cả thông tin cá nhân của mọi hành khách.</li>
     *   <li><b>Hành khách được mời</b> — xem chi tiết Booking, xem thông tin của chính mình,
     *       nhưng KHÔNG xem thông tin cá nhân của hành khách khác (che email / ngày sinh / giới tính).</li>
     *   <li><b>Admin</b> — xem tất cả.</li>
     * </ul>
     */
    @Transactional(readOnly = true)
    public BookingResponse buildResponse(Booking booking, Long callerId, boolean isAdmin) {
        List<BookingPassenger> passengers = passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId());

        boolean isOwner = booking.getTourist() != null && callerId != null
                && booking.getTourist().getId().equals(callerId);
        // Hành khách được mời: xem được Booking nhưng không xem PII của người khác.
        boolean isGuestPassenger = !isOwner && !isAdmin && callerId != null
                && passengers.stream().anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && callerId.equals(p.getLinkedUserId()));
        // ⚠️ BUG-BIZ-06: người được mời CHƯA xác nhận (xem trước) ⇒ cũng chỉ thấy PII
        // của chính mình (nếu đã có tài khoản khớp email) — không thấy của người khác.
        String callerMail = (callerId != null) ? callerEmail(callerId) : null;
        boolean isPendingInvitee = !isOwner && !isAdmin && !isGuestPassenger && callerId != null
                && invitationService.hasUsablePendingInvitation(booking.getId(), callerMail);
        boolean isLimitedViewer = isGuestPassenger || isPendingInvitee;

        // Lời mời gần nhất của từng hành khách (để UI hiển thị trạng thái "đã gửi mời"...).
        Map<Long, BookingPassengerInvitation> latestInvitations = new HashMap<>();
        for (BookingPassengerInvitation inv : invitationService
                .listInvitationsOfBooking(booking.getId())) {
            latestInvitations.putIfAbsent(inv.getPassenger().getId(), inv);
        }

        Instant now = Instant.now();
        List<BookingPassengerResponse> passengerResponses = passengers.stream()
                .map(p -> {
                    boolean self = callerId != null && callerId.equals(p.getLinkedUserId());
                    // ⚠️ BUG-BIZ-06: người xem trước (chưa xác nhận lời mời) cũng chỉ thấy
                    // PII của chính mình (khớp email được mời) — không thấy của người khác.
                    boolean visible = isAdmin || isOwner || self
                            || (isLimitedViewer && isSelfByEmail(p, callerMail));
                    BookingPassengerInvitation inv = latestInvitations.get(p.getId());
                    InvitationStatus invStatus = inv != null ? inv.getStatus() : null;
                    Instant invExpires = inv != null ? inv.getExpiresAt() : null;
                    return BookingPassengerResponse.fromEntity(
                            p, booking.getExperienceDate(), visible, invStatus, invExpires);
                })
                .toList();

        return BookingResponse.fromEntity(booking, passengerResponses, null, now,
                resolvePassengerChangeRefundAmount(booking.getId()));
    }

    /**
     * (BUG-REF-01) Số tiền ĐÃ HOÀN do yêu cầu đổi hành khách của đơn này.
     *
     * <p>⚠️ Vì sao cần?
     * {@code Booking.totalAmount} là số tiền ĐÃ CHỐT khi thanh toán — giữ nguyên để
     * đối soát sổ sách. Nhưng khi khách đổi hành khách (giảm giá) và Admin đã hoàn
     * phần chênh lệch, số tiền THỰC TRẢ của đơn = {@code totalAmount − đã hoàn}.
     *
     * <p>Chỉ tính yêu cầu có {@code refundSource = PASSENGER_CHANGE} và trạng thái
     * {@code REFUNDED} (tiền đã về tài khoản khách) — yêu cầu do khách TỰ HỦY
     * tour không được trừ vào (đơn đó đã bị hủy, không còn hiệu lực).
     *
     * <p>Trả về {@code null} khi lỗi truy vấn ⇒ không làm hỏng cả request xem đơn
     * (chỉ thiếu thông tin hiển thị).
     */
    private BigDecimal resolvePassengerChangeRefundAmount(Long bookingId) {
        if (bookingId == null) {
            return null;
        }
        try {
            return refundRequestRepository.sumPassengerChangeRefundedByBooking(bookingId);
        } catch (RuntimeException ex) {
            log.warn("[Booking] Không lấy được số tiền hoàn do đổi hành khách cho booking {}: {}",
                    bookingId, ex.getMessage());
            return null;
        }
    }

    @Transactional(readOnly = true)
    public PageResponse<BookingResponse> getMyBookings(Long touristId, Pageable pageable) {
        Page<Booking> page = bookingRepository.findByTourist_Id(touristId, pageable);
        return PageResponse.from(page, b -> buildResponse(b, touristId, false));
    }

    /**
     * Danh sách booking mà user có quyền xem: vừa là người đặt, vừa là hành khách được mời.
     *
     * <p>⚠️ Hành khách được mời KHÔNG được xem thông tin cá nhân của hành khách khác
     * ⇒ {@link #buildResponse} tự ẩn PII tương ứng.
     */
    @Transactional(readOnly = true)
    public List<BookingResponse> getAccessibleBookings(Long userId) {
        List<Booking> owned = bookingRepository.findByTourist_IdOrderByCreatedAtDesc(userId);
        List<Booking> joined = bookingRepository
                .findByPassengerLinkedUserId(userId, Pageable.unpaged()).getContent();
        Map<Long, Booking> merged = new LinkedHashMap<>();
        for (Booking b : owned) merged.put(b.getId(), b);
        for (Booking b : joined) merged.putIfAbsent(b.getId(), b);
        return merged.values().stream()
                .map(b -> buildResponse(b, userId, false))
                .toList();
    }

    @Transactional(readOnly = true)
    public PageResponse<BookingResponse> getAll(BookingStatus status, Pageable pageable) {
        Page<Booking> page = (status != null)
                ? bookingRepository.findByStatus(status, pageable)
                : bookingRepository.findAll(pageable);
        return PageResponse.from(page, BookingResponse::fromEntity);
    }

    // ── Cancel ────────────────────────────────────────────────────────────────

    /**
     * Hủy Booking — giải phóng slot đúng một lần.
     *
     * <p>Chỉ cho phép hủy khi Booking chưa thanh toán (PENDING_PAYMENT). Booking đã thanh toán
     * thành công phải đi qua luồng Refund.
     *
     * <p>⚠️ SECURITY / BUG-BIZ-02: nhánh "đơn đã quá hạn thanh toán" gọi
     * {@link #expireAndRelease(Booking)} rồi NÉM lỗi. Nếu cả hai cùng nằm trong transaction
     * này ⇒ lỗi làm ROLLBACK toàn bộ ⇒ "EXPIRED + giải phóng slot" bị mất ⇒ slot vẫn bị giữ
     * ⇒ overselling và khách vẫn bị chặn thanh toán vô lý. Vì vậy phần hết hạn được tách sang
     * transaction RIÊNG ({@link BookingExpiryService#expireIfNeeded(Long)},
     * {@code Propagation.REQUIRES_NEW}) để được COMMIT độc lập, rồi mới ném lỗi.
     */
    @Transactional
    public BookingResponse cancelBooking(Long bookingId, Long callerId, boolean isAdmin, String reason) {
        // Kiểm tra trước ngoài lock để nhánh hết hạn (REQUIRES_NEW) không tự deadlock.
        Booking preCheck = findOrThrow(bookingId);
        checkOwnership(preCheck, callerId, isAdmin);

        if (preCheck.getStatus() == BookingStatus.PENDING_PAYMENT && preCheck.isDeadlinePassed(Instant.now())) {
            // Transaction RIÊNG: hết hạn + giải phóng slot phải được commit dù caller ném lỗi.
            expiryService.expireIfNeeded(bookingId);
            throw new AppException(ErrorCode.BOOKING_ALREADY_EXPIRED,
                    "Booking đã hết hạn thanh toán và được chuyển sang EXPIRED");
        }

        // Khoá bi quan Booking trước khi đổi trạng thái ⇒ chặn race với VNPay IPN / Return / Expiry.
        Booking booking = bookingRepository.findByIdForUpdate(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));

        if (booking.getStatus().isPaid()) {
            throw new AppException(ErrorCode.BOOKING_CANNOT_CANCEL_PAID,
                    "Booking đã thanh toán thành công — vui lòng gửi yêu cầu hoàn tiền");
        }

        if (booking.getStatus() != BookingStatus.PENDING_PAYMENT) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Không thể hủy Booking ở trạng thái " + booking.getStatus());
        }

        if (booking.isDeadlinePassed(Instant.now())) {
            throw new AppException(ErrorCode.BOOKING_ALREADY_EXPIRED,
                    "Booking đã hết hạn thanh toán — không thể hủy");
        }

        booking.cancel(reason);
        bookingRepository.save(booking);
        releaseSlots(booking);
        releaseVoucherIfApplied(booking);

        // Lời mời chưa sử dụng bị vô hiệu hóa khi booking bị hủy.
        invitationService.revokeAllForBooking(bookingId);

        log.info("Đã hủy booking id={} bởi user={}", bookingId, callerId);
        return BookingResponse.fromEntity(booking);
    }

    // ── Complete ──────────────────────────────────────────────────────────────

    /**
     * Đánh dấu Booking đã hoàn thành trải nghiệm.
     *
     * <p>Đây là mốc quyết định doanh thu ProviderProfile được xét điều kiện tất toán
     * (Mục 4.1 — "Booking chỉ phát sinh doanh thu có thể tất toán sau khi trải nghiệm hoàn thành";
     * ngày hoàn thành trải nghiệm là căn cứ xác định kỳ doanh thu).
     *
     * <p>Phát {@link BookingCompletedEvent} để {@code ProviderRevenueService} đánh giá lại
     * điều kiện tất toán.
     *
     * @param bookingId   Booking cần hoàn thành
     * @param completedAt Thời điểm hoàn thành (mặc định = hiện tại)
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public BookingResponse completeBooking(Long bookingId, Instant completedAt) {
        Booking booking = bookingRepository.findByIdForUpdate(bookingId).orElse(null);
        if (booking == null) {
            throw new AppException(ErrorCode.BOOKING_NOT_FOUND);
        }

        if (booking.getStatus() == BookingStatus.COMPLETED) {
            // Idempotent — không phát lại sự kiện, tránh tạo trùng doanh thu.
            return BookingResponse.fromEntity(booking);
        }

        if (!booking.getStatus().isPaid()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Chỉ Booking đã thanh toán thành công mới có thể đánh dấu hoàn thành trải nghiệm");
        }

        Instant at = completedAt != null ? completedAt : Instant.now();
        booking.complete(at);
        bookingRepository.save(booking);

        // Slot giữ cho Booking đã thanh toán — KHÔNG giải phóng (tour đã diễn ra).
        eventPublisher.publishEvent(new BookingCompletedEvent(booking.getId(), at));

        log.info("Đã đánh dấu hoàn thành booking id={} tại {}", booking.getId(), at);
        return BookingResponse.fromEntity(booking);
    }

    // ── Timeout / expiry ──────────────────────────────────────────────────────

    /**
     * Kiểm tra và xử lý hết hạn cho MỘT Booking (dùng khi có request liên quan tới Booking).
     *
     * <p>⚠️ Ủy quyền cho {@link BookingExpiryService} (bean RIÊNG) vì {@code REQUIRES_NEW}
     * chỉ có hiệu lực khi gọi qua proxy của Spring — self-invocation sẽ bỏ qua proxy và
     * dùng chung transaction với caller ⇒ caller ném lỗi ⇒ mọi thay đổi bị rollback.
     *
     * @return true nếu Booking vừa được chuyển sang EXPIRED
     */
    public boolean expireIfNeeded(Long bookingId) {
        return expiryService.expireIfNeeded(bookingId);
    }

    /**
     * Quét và xử lý các Booking đã quá hạn thanh toán (tác vụ nền).
     */
    @Transactional
    public int expireOverdueBookings() {
        List<Booking> overdue = bookingRepository.findExpiredPendingBookings(Instant.now());
        int count = 0;
        for (Booking booking : overdue) {
            Booking locked = bookingRepository.findByIdForUpdate(booking.getId()).orElse(null);
            if (locked == null || locked.getStatus() != BookingStatus.PENDING_PAYMENT) {
                continue;
            }
            if (!locked.isDeadlinePassed(Instant.now())) {
                continue;
            }
            expireAndRelease(locked);
            count++;
        }
        if (count > 0) {
            log.info("Đã chuyển {} booking quá hạn thanh toán sang EXPIRED và giải phóng slot", count);
        }
        return count;
    }

    /**
     * Đánh dấu hết hạn và giải phóng slot (gọi trong transaction hiện tại).
     *
     * <p>Ủy quyền cho {@link BookingExpiryService} để chỉ có MỘT bản triển khai logic
     * giải phóng slot/voucher (tránh trôi logic giữa 2 class).
     */
    private void expireAndRelease(Booking booking) {
        expiryService.expireAndReleaseInCurrentTransaction(booking);
    }

    /**
     * Giải phóng các slot đã giữ — đúng một lần nhờ cờ {@code released}.
     *
     * <p>⚠️ Vì sao phải gom ID slot TRƯỚC rồi mới gọi bulk UPDATE?
     * <ul>
     *   <li>Bulk UPDATE có thể {@code clear} PersistenceContext ⇒ entity {@code Booking} đang
     *       quản lý sẽ bị detach ⇒ {@code BookingResponse.fromEntity(booking)} ném
     *       {@code LazyInitializationException} khi truy cập {@code booking.getSlotHolds()}.</li>
     *   <li>Gom ID trước còn giúp tránh truy cập lazy {@code hold.getExperienceSlot()}
     *       sau khi bulk update đã làm thay đổi trạng thái của các entity liên quan.</li>
     * </ul>
     */
    private void releaseSlots(Booking booking) {
        expiryService.releaseSlots(booking);
    }

    /**
     * Giải phóng slot nếu Booking đã hết hạn — gọi từ PaymentService trước khi cho phép
     * tạo Payment attempt mới (UC-01: "Không cho tạo Payment attempt mới cho Booking đã hết hạn").
     *
     * <p>⚠️ (Batch 1.5.4) Dùng {@code REQUIRES_NEW} ⇒ giao dịch hết hạn được COMMIT
     * NGAY, độc lập với giao dịch của caller. Lý do: caller (PaymentService) ném
     * {@code AppException} ngay sau khi gọi hàm này ⇒ nếu dùng {@code REQUIRED}, toàn bộ
     * thay đổi "EXPIRED + giải phóng slot" sẽ bị ROLLBACK ⇒ slot vẫn bị giữ ⇒
     * overselling và khách vẫn bị chặn thanh toán vô lý.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean expireIfNeededInCurrentTransaction(Long bookingId) {
        return expiryService.expireIfNeeded(bookingId);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Kiểm tra du khách có được phép bắt đầu hành trình của một Booking hay chưa.
     *
     * <p>Quy tắc "Tour bị khoá cho tới ngày trải nghiệm":
     * <ul>
     *   <li>Chỉ người đặt tour hoặc hành khách đã liên kết tài khoản mới được bắt đầu.</li>
     *   <li>Chưa tới ngày trải nghiệm thì bị chặn (tour bị khoá).</li>
     *   <li>Booking chưa thanh toán / bị hủy / quá hạn thì không được bắt đầu.</li>
     * </ul>
     *
     * @throws AppException nếu không được phép
     */
    @Transactional(readOnly = true)
    public Booking assertJourneyAllowed(Long bookingId, Long userId) {
        return assertJourneyAllowed(bookingId, userId, true);
    }

    /**
     * @param enforceEndDate true khi tạo hành trình MỚI ⇒ chặn nếu đã qua ngày cuối của tour;
     *                       false khi mở lại hành trình đã bắt đầu (vẫn kiểm tra quyền / trạng thái đơn).
     */
    @Transactional(readOnly = true)
    public Booking assertJourneyAllowed(Long bookingId, Long userId, boolean enforceEndDate) {
        Booking booking = findOrThrow(bookingId);

        boolean isOwner = booking.getTourist() != null && userId.equals(booking.getTourist().getId());
        boolean isPassenger = passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId()).stream()
                .anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && userId.equals(p.getLinkedUserId()));
        if (!isOwner && !isPassenger) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Bạn không có quyền bắt đầu hành trình của booking này");
        }

        if (!booking.getStatus().isPaid()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Booking chưa thanh toán thành công — chưa thể bắt đầu hành trình");
        }
        if (booking.getStatus() == BookingStatus.CANCELLED || booking.getStatus() == BookingStatus.EXPIRED) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Booking đã bị hủy hoặc hết hạn — không thể bắt đầu hành trình");
        }

        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        if (booking.getExperienceDate() != null && booking.getExperienceDate().isAfter(today)) {
            throw new AppException(ErrorCode.BOOKING_TOUR_LOCKED,
                    "Tour chỉ mở từ ngày trải nghiệm ("
                            + booking.getExperienceDate() + ") — còn "
                            + java.time.temporal.ChronoUnit.DAYS.between(today, booking.getExperienceDate())
                            + " ngày nữa");
        }
        // Chỉ được BẮT ĐẦU trong thời gian tour diễn ra (ngày khởi hành → ngày cuối của tour).
        // Hành trình đã bắt đầu trong hạn vẫn mở lại được (enforceEndDate = false).
        LocalDate endDate = booking.experienceEndDate();
        if (enforceEndDate && endDate != null && today.isAfter(endDate)) {
            throw new AppException(ErrorCode.BOOKING_EXPERIENCE_EXPIRED,
                    "Đã quá ngày trải nghiệm (" + booking.getExperienceDate()
                            + (endDate.equals(booking.getExperienceDate()) ? "" : " – " + endDate)
                            + ") — không thể bắt đầu hành trình");
        }

        return booking;
    }

    /** Ngày trải nghiệm của một booking (dùng để tính đồng hồ đếm ngược). */
    @Transactional(readOnly = true)
    public LocalDate experienceDateOf(Long bookingId) {
        return findOrThrow(bookingId).getExperienceDate();
    }

    /**
     * Tìm Booking kèm khóa write — dùng khi xử lý callback thanh toán để tránh race condition
     * với tác vụ hết hạn (UC-01: "Backend phải đảm bảo không vừa giải phóng chỗ vừa xác nhận Booking").
     */
    @Transactional(readOnly = true)
    public Booking findByIdForUpdate(Long bookingId) {
        return bookingRepository.findByIdForUpdate(bookingId).orElse(null);
    }

    /**
     * Nạp Booking theo id, kèm sẵn {@code tourist}, {@code tour}, {@code tour.createdBy}.
     *
     * <p>⚠️ Vì sao KHÔNG dùng {@code findById}?
     * Hàm này được gọi từ controller — NGOÀI giao dịch — nên entity trả về sẽ bị DETACH
     * khỏi PersistenceContext. Mọi truy cập vào proxy lười ({@code getTour()},
     * {@code getTourist()}, {@code getTour().getCreatedBy()}) sau đó sẽ ném
     * {@code LazyInitializationException: could not initialize proxy - no Session}.
     * Đó chính là lý do email lời mời không được gửi (lỗi bị nuốt trong log) và
     * API danh sách hành khách trả về 500.
     *
     * <p>⇒ Dùng EntityGraph để nạp sẵn các liên kết này ⇒ không còn phụ thuộc session.
     */
    public Booking findOrThrow(Long bookingId) {
        return bookingRepository.findByIdWithRelations(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
    }

    /**
     * Kiểm tra quyền XEM chi tiết Booking.
     *
     * <p>⚠️ Ngoài người đặt (Booking Customer) và Admin, HÀNH KHÁCH ĐƯỢC MỜI
     * (đã liên kết tài khoản) cũng được xem chi tiết Booking — theo ma trận quyền.
     * Họ KHÔNG được quyền sửa/hủy/thanh toán ⇒ các luồng đó dùng {@link #checkOwnership}
     * (chỉ người đặt).
     */
    private void checkViewAccess(Booking booking, Long callerId, boolean isAdmin) {
        if (isAdmin) {
            return;
        }
        Long ownerId = booking.getTourist() != null ? booking.getTourist().getId() : null;
        if (ownerId != null && ownerId.equals(callerId)) {
            return;
        }
        if (callerId != null && passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId()).stream()
                .anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && callerId.equals(p.getLinkedUserId()))) {
            return;
        }
        // ⚠️ BUG-BIZ-06: người được mời CHƯA xác nhận cũng được XEM thông tin tour
        // (chỉ xem — không mua/thanh toán/hủy được). Nếu không có nhánh này, nút
        // "Xem đơn" ở màn "Lời mời tham gia tour" báo 403 "Bạn không có quyền truy cập".
        if (callerId != null && invitationService.hasUsablePendingInvitation(
                booking.getId(), callerEmail(callerId))) {
            return;
        }
        throw new AppException(ErrorCode.UNAUTHORIZED,
                "Bạn không có quyền truy cập Booking này");
    }

    /** Email của user (null nếu không tìm thấy). */
    private String callerEmail(Long userId) {
        if (userId == null || userRepository == null) return null;
        return userRepository.findById(userId)
                .map(User::getEmail)
                .orElse(null);
    }

    /**
     * Hành khách này là của chính người đang xem (khớp email) — dùng cho người được mời
     * CHƯA xác nhận lời mời (chưa có {@code linkedUserId}).
     */
    private boolean isSelfByEmail(BookingPassenger passenger, String callerMail) {
        if (passenger == null || callerMail == null || callerMail.isBlank()) return false;
        String passengerEmail = passenger.getEmail();
        return passengerEmail != null && callerMail.trim().equalsIgnoreCase(passengerEmail.trim());
    }

    /**
     * Kiểm tra quyền QUẢN LÝ Booking — CHỈ người đặt (Booking Customer) và Admin.
     *
     * <p>⚠️ Hành khách được mời KHÔNG được quyền sửa / hủy / thanh toán (quy tắc 9).
     */
    private void checkOwnership(Booking booking, Long callerId, boolean isAdmin) {
        if (isAdmin) {
            return;
        }
        Long ownerId = booking.getTourist() != null ? booking.getTourist().getId() : null;
        if (ownerId == null || !ownerId.equals(callerId)) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Bạn không có quyền truy cập Booking này");
        }
    }

    private void validateTourBookable(Tour tour) {
        if (tour.getStatus() != TourStatus.PUBLISHED || !tour.isApproved()) {
            throw new AppException(ErrorCode.BOOKING_TOUR_NOT_AVAILABLE,
                    "Tour chưa được xuất bản — không thể đặt");
        }
    }

    private void validateTourVisibility(Tour tour, User tourist) {
        if (tour.getVisibility() == TourVisibility.SPECIFIC_USER) {
            if (tourist == null || tourist.getEmail() == null
                    || !tourist.getEmail().trim().equalsIgnoreCase(tour.getSpecificUserEmail())) {
                throw new AppException(ErrorCode.TOUR_ACCESS_DENIED,
                        "Tour này là tour thiết kế riêng, chỉ người yêu cầu mới có quyền đặt mua");
            }
        }
    }

    /**
     * Chặn đặt lại một tour mà du khách ĐÃ MUA và CHƯA ĐI XONG.
     *
     * <p>⚠️ Chỉ chặn khi còn booking {@code CONFIRMED} có ngày đi CHƯA TỚI. Đơn đã đi
     * xong (ngày đi đã qua, hoặc {@code COMPLETED}) KHÔNG chặn — du khách muốn thì
     * đặt tiếp tour đó cho lần sau. Khớp với {@code blocksRebook} ở frontend.
     *
     * <p>Booking {@code PENDING_PAYMENT} (chưa thanh toán), {@code EXPIRED} hay
     * {@code CANCELLED} cũng không chặn đặt lại.
     *
     * @throws AppException {@link ErrorCode#BOOKING_TOUR_ALREADY_PURCHASED} nếu đã mua tour này
     */
    private void validateTourNotAlreadyPurchased(Long tourId, Long touristId) {
        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        boolean alreadyBought = bookingRepository.existsActiveConfirmedBooking(tourId, touristId, today);
        if (alreadyBought) {
            throw new AppException(ErrorCode.BOOKING_TOUR_ALREADY_PURCHASED,
                    "Bạn đã mua tour này rồi — không thể đặt lại.");
        }
    }

    /**
     * Chặn tạo đơn mới khi du khách còn đơn {@code PENDING_PAYMENT} chưa hết hạn cho cùng tour.
     *
     * @throws AppException {@link ErrorCode#BOOKING_PENDING_EXISTS} — app tra đơn đó qua
     *                      {@code GET /bookings/my/pending?tourId=} để mời tiếp tục thanh toán
     */
    private void validateNoActivePendingBooking(Long tourId, Long touristId) {
        List<Booking> pending = bookingRepository.findActivePendingByTouristAndTour(touristId, tourId, Instant.now());
        if (!pending.isEmpty()) {
            Booking existing = pending.get(0);
            throw new AppException(ErrorCode.BOOKING_PENDING_EXISTS,
                    "Bạn đang có đơn " + existing.getBookingCode() + " giữ chỗ cho tour này — hãy tiếp tục thanh toán "
                            + "hoặc hủy đơn đó trước khi đặt lại.");
        }
    }

    /**
     * Đơn đang giữ chỗ (chờ thanh toán, còn hạn) của du khách; {@code tourId} khác null thì chỉ của tour đó.
     * Dùng cho thanh nhắc "Bạn có đơn chờ thanh toán" ở Trang chủ / trang tour.
     */
    @Transactional(readOnly = true)
    public List<BookingResponse> getMyActivePendingBookings(Long touristId, Long tourId) {
        Instant now = Instant.now();
        List<Booking> pending = tourId == null
                ? bookingRepository.findActivePendingByTourist(touristId, now)
                : bookingRepository.findActivePendingByTouristAndTour(touristId, tourId, now);
        return pending.stream().map(b -> buildResponse(b, touristId, false)).toList();
    }

    private void validateExperienceDate(Tour tour, LocalDate experienceDate) {
        LocalDate firstBookable = LocalDate.now(VIETNAM_ZONE).plusDays(1);
        if (experienceDate == null || experienceDate.isBefore(firstBookable)) {
            throw new AppException(ErrorCode.BOOKING_INVALID_DATE,
                    "Chỉ có thể đặt tour từ ngày mai, không đặt cho hôm nay hoặc ngày đã qua");
        }
        // Tour luồng 5 bước: ngày trải nghiệm phải nằm trong lịch khởi hành đã công bố.
        if (tour.isWizardTour() && catalogService.findDepartureDate(tour, experienceDate).isEmpty()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_DATE,
                    "Ngày " + experienceDate + " không có trong lịch khởi hành của tour");
        }
    }

    /**
     * Hoàn trả voucher về trạng thái AVAILABLE nếu booking áp dụng voucher bị hủy hoặc hết hạn.
     */
    private void releaseVoucherIfApplied(Booking booking) {
        expiryService.releaseVoucherIfApplied(booking);
    }

    /**
     * Xác định ProviderProfile ID đại diện cho Tour.
     */
    private Long resolvePartnerId(Tour tour) {
        if (tour == null) {
            return null;
        }
        if (tour.getCreatedBy() != null) {
            var profile = providerProfileRepository.findByUserId(tour.getCreatedBy().getId());
            if (profile.isPresent()) {
                return profile.get().getId();
            }
        }
        // Fallback: tìm qua destinations -> experiences -> createdBy
        if (tour.getTourDestinations() != null) {
            List<Long> destIds = tour.getTourDestinations().stream()
                    .map(td -> td.getDestination() != null ? td.getDestination().getId() : null)
                    .filter(java.util.Objects::nonNull)
                    .toList();
            if (!destIds.isEmpty()) {
                List<Experience> exps = experienceRepository.findByDestination_IdInOrderById(destIds);
                for (Experience exp : exps) {
                    if (exp.getCreatedBy() != null) {
                        var profile = providerProfileRepository.findByUserId(exp.getCreatedBy().getId());
                        if (profile.isPresent()) {
                            return profile.get().getId();
                        }
                    }
                }
            }
        }
        return null;
    }

    private String generateBookingCode() {
        return "JG" + UUID.randomUUID().toString().replace("-", "").substring(0, 18).toUpperCase();
    }

    /** Thời điểm hiện tại theo múi giờ VNPay. */
    public LocalDateTime nowVnPay() {
        return LocalDateTime.ofInstant(Instant.now(), VIETNAM_ZONE);
    }
}
