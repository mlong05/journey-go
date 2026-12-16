package com.journeygo.modules.booking.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.BatchChangePassengerRequest;
import com.journeygo.modules.booking.dto.request.ChangePassengerRequest;
import com.journeygo.modules.booking.dto.request.PassengerChangeItemRequest;
import com.journeygo.modules.booking.dto.response.PassengerChangeResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.BookingPassengerInvitation;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.InvitationStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerInvitationRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.booking.support.GuestAgeResolver;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.notification.entity.enums.NotificationType;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.payment.entity.enums.PaymentStatus;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.providerrevenue.entity.ProviderRevenue;
import com.journeygo.modules.providerrevenue.repository.ProviderRevenueRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundReason;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Thay đổi hành khách trong một Booking theo mô hình HEADER + ITEMS.
 *
 * <p>Booking có A, B, C, D, E — người đặt muốn đổi E → F và D → G trong <b>một lô</b>.
 * <ol>
 *   <li>Người đặt gửi yêu cầu (1..N items + lý do + tài khoản ngân hàng nếu cần hoàn tiền)
 *       → header {@code PENDING}.</li>
 *   <li>Đối tác duyệt → {@code APPROVED}: toàn bộ hành khách cũ trong lô chuyển
 *       {@code REPLACED}, hành khách mới được thêm vào Booking, slot được tính lại một lần,
 *       và nếu tổng chênh lệch giá &lt; 0 thì tạo đúng 1 {@code RefundRequest}.</li>
 *   <li>Đối tác từ chối → {@code REJECTED}.</li>
 *   <li>Người đặt tự hủy (khi còn {@code PENDING}) → {@code CANCELLED}.</li>
 * </ol>
 *
 * <p>Quy tắc nghiệp vụ:
 * <ul>
 *   <li>Chỉ người đặt tour mới được gửi yêu cầu thay đổi.</li>
 *   <li>Đối tác chỉ được xử lý Booking thuộc tour của mình.</li>
 *   <li>Không được thay đổi hành khách đã hoàn thành trải nghiệm.</li>
 *   <li>⚠️ Loại khách LUÔN được tính lại từ {@code birthDate} (quyết định Q3) — không tin
 *       giá trị client gửi lên (chống gian lận giảm giá).</li>
 *   <li>⚠️ Hướng 1 (quyết định Q4): tổng chênh lệch giá &gt; 0 ⇒ TỪ CHỐI ngay lúc gửi.
 *       Tổng &lt; 0 ⇒ phần chênh lệch được hoàn qua {@code RefundRequest}.</li>
 *   <li>Sau khi áp dụng, đơn phải còn ít nhất 1 hành khách từ 12 tuổi trở lên.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BookingPassengerChangeService {

    /**
     * Mã lý do rút gọn cho yêu cầu hoàn sinh ra từ đổi hành khách.
     *
     * <p>Dùng làm KHÓA nhận diện (idempotency) khi tìm yêu cầu hoàn trùng.
     */
    public static final String PASSENGER_CHANGE_REASON_SUMMARY = "PASSENGER_CHANGE";

    /**
     * Trang xét duyệt yêu cầu hoàn của quản trị viên.
     *
     * <p>⚠️ KHÔNG dùng {@code /admin/finance} — đó là sổ giao dịch, KHÔNG có giao diện
     * duyệt hoàn. Admin duyệt hoàn ở {@code /admin/refunds}.
     */
    public static final String ADMIN_REFUND_QUEUE_PATH = "/admin/refunds";

    private final BookingPassengerChangeRepository changeRepository;
    private final BookingPassengerRepository passengerRepository;
    private final BookingPassengerInvitationRepository invitationRepository;
    private final BookingRepository bookingRepository;
    private final BookingSlotHoldRepository slotHoldRepository;
    private final TourSlotRepository tourSlotRepository;
    private final ExperienceSlotRepository experienceSlotRepository;
    private final PaymentRepository paymentRepository;
    private final ProviderRevenueRepository providerRevenueRepository;
    private final RefundRequestRepository refundRepository;
    private final UserRepository userRepository;
    private final TourBookingCatalogService catalogService;
    private final NotificationPublisher notifications;
    private final ObjectMapper objectMapper;

    // ── Người đặt gửi yêu cầu ─────────────────────────────────────────────────

    /**
     * Người đặt tour gửi yêu cầu thay đổi MỘT hành khách (wrapper của {@link #requestBatchChange}).
     *
     * <p>Giữ lại để tương thích ngược với client cũ.
     */
    @Transactional
    public PassengerChangeResponse requestChange(Booking booking, Long passengerId, Long requesterId,
                                                 ChangePassengerRequest request) {
        PassengerChangeItemRequest item = new PassengerChangeItemRequest(
                passengerId,
                request.fullName(),
                request.birthDate(),
                request.gender(),
                request.email(),
                request.guestType(),
                request.identityNumber());
        BatchChangePassengerRequest batch = new BatchChangePassengerRequest(
                List.of(item), request.reason(),
                request.bankAccountNumber(), request.bankAccountName(), request.bankName());
        return requestBatchChange(booking, requesterId, batch);
    }

    /**
     * Người đặt tour gửi yêu cầu đổi 1..N hành khách trong MỘT lô.
     *
     * <p>⚠️ Hướng 1: nếu tổng chênh lệch giá &gt; 0 (đổi sang loại khách đắt hơn) ⇒
     * từ chối ngay tại đây, KHÔNG tạo yêu cầu.
     */
    @Transactional
    public PassengerChangeResponse requestBatchChange(Booking booking, Long requesterId,
                                                      BatchChangePassengerRequest request) {
        if (booking.isLockedForPassengerChange()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Chỉ có thể yêu cầu đổi hành khách khi đơn đã được xác nhận và trước ngày trải nghiệm");
        }

        // Quy tắc: chỉ người đặt tour mới được gửi yêu cầu thay đổi.
        Long ownerId = booking.getTourist() != null ? booking.getTourist().getId() : null;
        if (ownerId == null || !ownerId.equals(requesterId)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_OWNER);
        }

        List<PassengerChangeItemRequest> items = request.items();
        if (items == null || items.isEmpty()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Cần ít nhất một hành khách để đổi");
        }

        // Không được trùng hành khách trong cùng một lô.
        Set<Long> seen = new LinkedHashSet<>();
        for (PassengerChangeItemRequest item : items) {
            if (item.passengerId() == null || !seen.add(item.passengerId())) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                        "Yêu cầu đổi hành khách chứa hành khách bị trùng hoặc không hợp lệ");
            }
        }

        TourBookingCatalogService.PriceTable table = resolvePriceTable(booking.getTour());
        LocalDate experienceDate = booking.getExperienceDate();

        // Tập số CCCD/Hộ chiếu và email người lớn đang giữ bởi các hành khách ACTIVE KHÔNG bị thay,
        // cộng thêm CCCD trong các yêu cầu PENDING khác cùng đơn để chặn vượt rào xuyên request.
        Set<String> activeIdentities = new LinkedHashSet<>();
        Set<String> activeAdultEmails = new LinkedHashSet<>();
        for (BookingPassenger existingPassenger : passengerRepository.findByBooking_IdOrderByCreatedAtAsc(booking.getId())) {
            if (existingPassenger.getStatus() == BookingPassengerStatus.ACTIVE
                    && !seen.contains(existingPassenger.getId())) {
                if (existingPassenger.getIdentityNumber() != null
                        && !existingPassenger.getIdentityNumber().isBlank()) {
                    activeIdentities.add(existingPassenger.getIdentityNumber().trim().toUpperCase(java.util.Locale.ROOT));
                }
                if (existingPassenger.getGuestType() == GuestType.ADULT
                        && existingPassenger.getEmail() != null
                        && !existingPassenger.getEmail().isBlank()) {
                    activeAdultEmails.add(existingPassenger.getEmail().trim().toLowerCase(java.util.Locale.ROOT));
                }
            }
        }
        for (BookingPassengerChange pendingChange : changeRepository
                .findByBooking_IdAndStatusOrderByCreatedAtDesc(booking.getId(), PassengerChangeStatus.PENDING)) {
            for (BookingPassengerChangeItem pendingItem : safeItems(pendingChange)) {
                Map<String, Object> pendingNew = fromJson(pendingItem.getNewData());
                Object pendingId = pendingNew.get("identityNumber");
                if (pendingId != null && !String.valueOf(pendingId).isBlank()) {
                    activeIdentities.add(String.valueOf(pendingId).trim().toUpperCase(java.util.Locale.ROOT));
                }
            }
        }

        // Chuẩn bị dữ liệu từng item + tính tổng chênh lệch giá.
        List<PendingItem> prepared = new ArrayList<>();
        BigDecimal totalDelta = BigDecimal.ZERO;
        for (PassengerChangeItemRequest item : items) {
            BookingPassenger passenger = passengerRepository
                    .findByIdAndBooking_Id(item.passengerId(), booking.getId())
                    .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_NOT_FOUND));
            if (passenger.isBookingCustomer()) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                        "Không thể thay đổi hành khách chính là người đặt tour");
            }
            if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED);
            }
            if (hasPendingChangeFor(booking.getId(), passenger.getId())) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_PENDING);
            }

            // ⚠️ (Q3) Loại khách LUÔN tính từ ngày sinh — bỏ qua giá trị client gửi lên.
            GuestType newGuestType = GuestAgeResolver.resolveGuestTypeOrAdult(
                    item.birthDate(), experienceDate);

            // ⚠️ Nếu client CHỌN loại khách ⇒ ngày sinh phải khớp đúng khoảng tuổi
            // của loại đó (tại ngày trải nghiệm). Tránh việc khách chọn "Trẻ em"
            // nhưng nhập ngày sinh của người lớn ⇒ hệ thống báo sai ở bước duyệt.
            validateGuestTypeMatchesBirthDate(item, newGuestType, experienceDate);

            // Người lớn BẮT BUỘC có email hợp lệ và không trùng giữa các người lớn trong đơn.
            if (newGuestType == GuestType.ADULT) {
                if (item.email() == null || item.email().isBlank()) {
                    throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_EMAIL_REQUIRED,
                            "Hành khách người lớn bắt buộc phải có email");
                }
                String normalizedEmail = item.email().trim().toLowerCase(java.util.Locale.ROOT);
                if (!activeAdultEmails.add(normalizedEmail)) {
                    throw new AppException(ErrorCode.VALIDATION_ERROR,
                            "Email \"" + normalizedEmail + "\" đã được sử dụng cho hành khách người lớn khác trong đơn");
                }
            }

            // Số CCCD / Hộ chiếu: chỉ áp dụng với Người lớn; bắt buộc từ 14 tuổi trở lên, 12–13 tuổi không bắt buộc.
            Integer newAge = GuestAgeResolver.ageAt(item.birthDate(), experienceDate);
            String normalizedIdentity = com.journeygo.modules.booking.support.PassengerIdentityValidator
                    .normalizeAndValidate(item.identityNumber(), newGuestType == GuestType.ADULT, newAge, item.fullName());
            if (normalizedIdentity != null && !activeIdentities.add(normalizedIdentity)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Số CCCD / Hộ chiếu \"" + normalizedIdentity + "\" đã tồn tại trong danh sách hành khách của đơn");
            }

            PassengerChangeItemRequest normalizedItem = new PassengerChangeItemRequest(
                    item.passengerId(), item.fullName(), item.birthDate(), item.gender(),
                    item.email(), item.guestType(), normalizedIdentity);

            if (!table.sells(newGuestType)) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                        "Tour này không mở bán loại vé cho hành khách mới (" + newGuestType + ")");
            }
            BigDecimal newPrice = table.priceOf(newGuestType);
            BigDecimal oldPrice = passenger.getPrice() != null ? passenger.getPrice() : BigDecimal.ZERO;
            BigDecimal delta = newPrice.subtract(oldPrice);

            prepared.add(new PendingItem(passenger, normalizedItem, newGuestType, newPrice, delta));
            totalDelta = totalDelta.add(delta);
        }

        // ⚠️ (Q4 — Hướng 1) Tăng giá KHÔNG được phép ⇒ chặn ngay lúc khách gửi.
        if (totalDelta.compareTo(BigDecimal.ZERO) > 0) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_PRICE_DIFF,
                    "Yêu cầu đổi hành khách làm tăng giá "
                            + totalDelta.toPlainString()
                            + " đ — không được phép gửi yêu cầu tăng giá. "
                            + "Vui lòng liên hệ đối tác để thỏa thuận.");
        }

        // Nếu đơn có áp dụng voucher giảm giá ⇒ quy đổi chênh lệch giảm giá theo tỷ lệ thực trả
        // (totalAmount / (totalAmount + discountAmount)) để không hoàn vượt tiền đã thanh toán
        // và không tạo tour 0 đồng khi thay nhiều người lớn bằng em bé.
        if (totalDelta.compareTo(BigDecimal.ZERO) < 0
                && booking.getDiscountAmount() != null
                && booking.getDiscountAmount().compareTo(BigDecimal.ZERO) > 0
                && booking.getTotalAmount() != null
                && booking.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal grossBeforeVoucher = booking.getTotalAmount().add(booking.getDiscountAmount());
            if (grossBeforeVoucher.compareTo(BigDecimal.ZERO) > 0) {
                BigDecimal proratedReduction = totalDelta.negate()
                        .multiply(booking.getTotalAmount())
                        .divide(grossBeforeVoucher, 0, java.math.RoundingMode.HALF_UP);
                if (proratedReduction.compareTo(booking.getTotalAmount()) > 0) {
                    proratedReduction = booking.getTotalAmount();
                }
                totalDelta = proratedReduction.negate();
            }
        }

        // Giảm giá ⇒ cần thông tin tài khoản nhận tiền hoàn.
        validateBankDetails(request, totalDelta);

        // Tạo header.
        BookingPassengerChange change = BookingPassengerChange.builder()
                .booking(booking)
                .passenger(prepared.get(0).passenger())
                .requestedBy(requesterId)
                .oldData(toJson(snapshot(prepared.get(0).passenger())))
                .newData(toJson(snapshotOf(prepared.get(0).item(), prepared.get(0).newGuestType(),
                        prepared.get(0).newPrice(), table)))
                .priceDelta(totalDelta)
                .reason(request.reason())
                .status(PassengerChangeStatus.PENDING)
                .bankAccountNumber(trimToNull(request.bankAccountNumber()))
                .bankAccountName(trimToNull(request.bankAccountName()))
                .bankName(trimToNull(request.bankName()))
                .items(new ArrayList<>())
                .build();

        // Tạo items.
        for (PendingItem p : prepared) {
            BookingPassengerChangeItem item = BookingPassengerChangeItem.builder()
                    .change(change)
                    .passenger(p.passenger())
                    .oldData(toJson(snapshot(p.passenger())))
                    .newData(toJson(snapshotOf(p.item(), p.newGuestType(), p.newPrice(), table)))
                    .priceDelta(p.delta())
                    .build();
            change.getItems().add(item);
        }
        changeRepository.save(change);

        notifyProvider(booking, change);

        log.info("Nhận yêu cầu đổi hành khách (lô {} người) booking={} delta={}",
                prepared.size(), booking.getId(), totalDelta);
        return PassengerChangeResponse.fromEntity(change, prepared.get(0).passenger().getFullName());
    }

    /**
     * Người đặt tour TỰ HỦY yêu cầu đổi hành khách (chỉ khi còn {@code PENDING}).
     */
    @Transactional
    public PassengerChangeResponse cancel(Booking booking, BookingPassengerChange change, Long requesterId) {
        // Khoá Booking và nạp lại bản ghi change để tránh race với approve/reject đồng thời.
        Booking lockedBooking = bookingRepository.findByIdForUpdate(booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        BookingPassengerChange managedChange = changeRepository.findById(change.getId())
                .orElse(change);
        if (!managedChange.isPending()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Yêu cầu này đã được xử lý — không thể hủy");
        }
        Long ownerId = lockedBooking.getTourist() != null ? lockedBooking.getTourist().getId() : null;
        if (ownerId == null || !ownerId.equals(requesterId)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_OWNER);
        }
        managedChange.setStatus(PassengerChangeStatus.CANCELLED);
        managedChange.setProcessedAt(Instant.now());
        changeRepository.save(managedChange);

        notifyProvider(lockedBooking, managedChange, NotificationType.PASSENGER_CHANGE_CANCELLED,
                "Yêu cầu đổi hành khách đã bị khách hủy",
                "Khách đã hủy yêu cầu đổi hành khách của đơn " + lockedBooking.getBookingCode() + ".");

        log.info("Khách hủy yêu cầu đổi hành khách booking={} change={}",
                lockedBooking.getId(), managedChange.getId());
        return PassengerChangeResponse.fromEntity(managedChange,
                managedChange.getPassenger() != null ? managedChange.getPassenger().getFullName() : null);
    }

    // ── Đối tác xử lý ────────────────────────────────────────────────────────

    /**
     * Đối tác duyệt yêu cầu thay đổi — áp dụng TOÀN BỘ lô.
     *
     * <p>⚠️ {@code acceptPriceDifference} được giữ lại nhưng KHÔNG còn tác dụng
     * (deprecated — quyết định Q5): chính sách giá đã được chốt ở bước gửi yêu cầu
     * (tăng giá bị chặn ngay; giảm giá đi qua RefundRequest).
     */
    @Transactional
    public PassengerChangeResponse approve(BookingPassengerChange detachedChange, Long processorId,
                                           boolean acceptPriceDifference) {
        // ⚠️ (BIZ-02 / Batch 1.4.5) KHOÁ Booking TRƯỚC rồi mới nạp lại bản ghi change từ DB
        // ⇒ chặn hoàn toàn race 2 request approve đồng thời hoặc race với cancel/reject.
        Booking booking = bookingRepository.findByIdForUpdate(detachedChange.getBooking().getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        BookingPassengerChange change = changeRepository.findById(detachedChange.getId())
                .orElse(detachedChange);

        if (!change.isPending()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Yêu cầu này đã được xử lý");
        }

        if (booking.isLockedForPassengerChange()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED);
        }

        List<BookingPassengerChangeItem> items = safeItems(change);
        if (items.isEmpty()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_FOUND,
                    "Yêu cầu không có chi tiết hành khách để áp dụng");
        }

        TourBookingCatalogService.PriceTable table = resolvePriceTable(booking.getTour());
        BigDecimal totalDelta = change.getPriceDelta() == null ? BigDecimal.ZERO : change.getPriceDelta();

        // ⚠️ (Hướng 1) Đối tác KHÔNG được duyệt yêu cầu làm TĂNG giá — chặn lại ở
        // đây để phòng trường hợp dữ liệu bị sửa ngoài luồng (import cũ, SQL tay).
        if (totalDelta.compareTo(BigDecimal.ZERO) > 0) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_PRICE_DIFF,
                    "Yêu cầu này làm tăng giá " + totalDelta.toPlainString()
                            + " đ — không được phép duyệt.");
        }

        // Kiểm tra lại tại thời điểm duyệt: hành khách cũ vẫn còn ACTIVE và CCCD/email mới không bị trùng.
        Set<Long> replacingIds = new LinkedHashSet<>();
        for (BookingPassengerChangeItem item : items) {
            if (item.getPassenger() != null) {
                replacingIds.add(item.getPassenger().getId());
            }
        }
        Set<String> existingIdentities = new LinkedHashSet<>();
        for (BookingPassenger p : passengerRepository.findByBooking_IdOrderByCreatedAtAsc(booking.getId())) {
            if (p.getStatus() == BookingPassengerStatus.ACTIVE
                    && !replacingIds.contains(p.getId())
                    && p.getIdentityNumber() != null
                    && !p.getIdentityNumber().isBlank()) {
                existingIdentities.add(p.getIdentityNumber().trim().toUpperCase(java.util.Locale.ROOT));
            }
        }

        // Áp dụng từng item.
        int netSlotDelta = 0;
        List<String> replacedNames = new ArrayList<>();
        List<Long> replacedPassengerIds = new ArrayList<>();
        for (BookingPassengerChangeItem item : items) {
            BookingPassenger oldPassenger = item.getPassenger();
            if (oldPassenger.getStatus() != BookingPassengerStatus.ACTIVE) {
                throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                        "Hành khách \"" + oldPassenger.getFullName() + "\" đã bị thay thế trước đó");
            }
            Map<String, Object> newData = fromJson(item.getNewData());
            String newIdNum = newData.get("identityNumber") != null
                    ? String.valueOf(newData.get("identityNumber")).trim().toUpperCase(java.util.Locale.ROOT)
                    : null;
            if (newIdNum != null && !newIdNum.isBlank() && !existingIdentities.add(newIdNum)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Số CCCD / Hộ chiếu \"" + newIdNum + "\" bị trùng với hành khách hiện có trong đơn");
            }

            oldPassenger.setStatus(BookingPassengerStatus.REPLACED);
            passengerRepository.save(oldPassenger);

            GuestType newGuestType = GuestType.valueOf(String.valueOf(newData.get("guestType")));
            LocalDate newBirthDate = newData.get("birthDate") == null
                    ? null : LocalDate.parse(String.valueOf(newData.get("birthDate")));
            BigDecimal newPrice = toBigDecimal(newData.get("price"));
            // ⚠️ (BUG) Dùng bảng giá của TOUR, không phải mặc định "true" — nếu không
            // thì thay người lớn bằng em bé vẫn bị tính là chiếm slot ⇒ mất chỗ oan.
            boolean newCountsTowardSlot = table.countsTowardSlot(newGuestType);

            BookingPassenger replacement = BookingPassenger.builder()
                    .booking(booking)
                    .fullName(String.valueOf(newData.get("fullName")))
                    .birthDate(newBirthDate)
                    .gender((String) newData.get("gender"))
                    .email((String) newData.get("email"))
                    .identityNumber(newIdNum != null && !newIdNum.isBlank() ? newIdNum : null)
                    .guestType(newGuestType)
                    .price(newPrice)
                    .countsTowardSlot(newCountsTowardSlot)
                    .bookingCustomer(false)
                    .linkedUserId(null)
                    .status(BookingPassengerStatus.ACTIVE)
                    .build();
            passengerRepository.save(replacement);

            // Slot: chênh lệch riêng của item này.
            netSlotDelta += (newCountsTowardSlot ? 1 : 0) - (oldPassenger.isCountsTowardSlot() ? 1 : 0);
            replacedNames.add(oldPassenger.getFullName());
            replacedPassengerIds.add(oldPassenger.getId());
        }

        // ⚠️ Thu hồi lời mời đang PENDING của các hành khách cũ — nếu không, người
        // được mời vẫn xác nhận được và gia nhập đơn với thông tin đã bị thay.
        revokePendingInvitations(replacedPassengerIds);

        // ⚠️ (BIZ-02 / Batch 1.4.3) TUỔI LỚN: đơn đã thanh toán vẫn phải giữ ≥1 người lớn.
        if (!hasAdultPassenger(booking)) {
            throw new AppException(ErrorCode.BOOKING_NO_ADULT_PASSENGER,
                    "Đơn đặt phải có ít nhất 1 hành khách từ 12 tuổi trở lên");
        }

        // ⚠️ (BIZ-02 / Batch 1.4.5) Cập nhật `TourSlot.bookedCount` cho CẢ LÔ, MỘT LẦN.
        // Ví dụ: đổi 1 người lớn (chiếm 1 chỗ) bằng 1 em bé (KHÔNG chiếm chỗ) ⇒
        // phải TRẢ LẠI 1 chỗ trên slot, nếu không thì sức chứa bị chiếm oan ⇒ overselling.
        adjustSlotCapacity(booking, -netSlotDelta);

        // ⚠️ (BIZ-02 / Batch 1.4.3) KHÔNG sửa trực tiếp `Booking.totalAmount` của một
        // đơn ĐÃ THANH TOÁN. Việc giảm giá phải đi qua `RefundRequest` để có dấu vết
        // kiểm toán + không làm lệch sổ sách doanh thu (Booking.totalAmount là số tiền
        // ĐÃ CHỐT khi thanh toán).
        //
        // ⚠️ (WORKFLOW-01) Đối tác duyệt KHÔNG phải là "đã hoàn tiền" — chỉ tạo yêu cầu
        // hoàn (PENDING_REVIEW) rồi bàn giao cho Admin xét duyệt ở /admin/refunds.
        RefundRequest refundRequest = null;
        if (totalDelta.compareTo(BigDecimal.ZERO) < 0) {
            refundRequest = createPriceReductionRefund(booking, totalDelta.negate(), change);
        }

        change.setStatus(PassengerChangeStatus.APPROVED);
        change.setProcessedBy(processorId);
        change.setProcessedAt(Instant.now());
        changeRepository.save(change);

        // ⚠️ (WORKFLOW-01) Chỉ MỘT thông báo cho khách:
        //   • Yêu cầu đổi hành khách ĐÃ ĐƯỢC DUYỆT (áp dụng xong).
        //   • Nếu có giảm giá ⇒ đã tạo yêu cầu hoàn, CHỜ Admin duyệt — KHÔNG nói
        //     "đã hoàn tiền" (chỉ Admin duyệt + xác minh mới là đã hoàn tiền).
        String touristBody = "Đơn " + booking.getBookingCode() + ": yêu cầu đổi "
                + replacedNames.size() + " hành khách đã được duyệt.";
        if (refundRequest != null) {
            touristBody += " Phần giảm giá " + refundRequest.getProposedAmount().toPlainString()
                    + " đ đã được tạo yêu cầu hoàn tiền (mã " + refundRequest.getRefundCode()
                    + ") — chờ quản trị viên duyệt và chuyển về tài khoản "
                    + (change != null && change.getBankAccountNumber() != null
                    ? change.getBankAccountNumber() : "của bạn")
                    + ". Bạn sẽ nhận được thông báo khi tiền được hoàn.";
        }
        notifyTourist(booking, change, NotificationType.PASSENGER_CHANGE_APPROVED,
                "Yêu cầu đổi hành khách đã được duyệt", touristBody);

        log.info("Đối tác duyệt đổi hành khách (lô {}) booking={} delta={} netSlotDelta={} refund={}",
                replacedNames.size(), booking.getId(), totalDelta, netSlotDelta,
                refundRequest != null ? refundRequest.getRefundCode() : "không có");
        return PassengerChangeResponse.fromEntity(change,
                change.getPassenger() != null ? change.getPassenger().getFullName() : null);
    }

    /**
     * (BIZ-02 / Batch 1.4.3) Tạo {@code RefundRequest} cho phần chênh lệch GIẢM giá.
     *
     * <p>Yêu cầu duyệt của khách: "Đổi hành khách làm giảm giá phải thông qua RefundRequest,
     * không sửa trực tiếp giá trên Booking đã thanh toán."
     *
     * <p>⚠️ Với mô hình LÔ: tạo đúng <b>1</b> RefundRequest cho TỔNG chênh lệch của cả lô
     * (không tạo 1 request cho mỗi item) — tránh Admin phải duyệt nhiều lần.
     *
     * <p>⚠️ (BUG-FIN-01) Phải lưu:
     * <ul>
     *   <li>{@code policyBaseAmount} = khoản CHÊNH LỆCH — KHÔNG phải tổng tiền khách đã trả.
     *       Nếu không, chính sách bị áp sai gốc.</li>
     *   <li>{@code policyRequestTime} = thời điểm KHÁCH gửi yêu cầu đổi
     *       ({@code change.getCreatedAt()}) — KHÔNG phải lúc Admin duyệt. Nếu dùng lúc
     *       Admin duyệt thì một yêu cầu hợp lệ gửi từ 7 ngày trước bị tính thành 0%
     *       chỉ vì Admin duyệt chậm.</li>
     * </ul>
     *
     * @return yêu cầu hoàn đã tạo, hoặc {@code null} nếu đã tồn tại yêu cầu trùng
     */
    private RefundRequest createPriceReductionRefund(Booking booking, BigDecimal amount,
                                                     BookingPassengerChange change) {
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        Payment payment = resolvePaidPayment(booking);
        if (payment == null) {
            // ⚠️ (BUG-FIN-02) KHÔNG được bỏ qua âm thầm.
            //
            // Nếu im lặng bỏ qua, khách đã trả tiền mà không có giao dịch nào thu
            // (VD giao dịch bị đánh dấu SUPERSEDED oops do race) ⇒ mất tiền khách
            // VÀ Admin không thấy yêu cầu hoàn ⇒ không ai xử lý được.
            //
            // ⇒ Ném lỗi để ROLL BACK toàn bộ thao tác duyệt: đối tác bấm duyệt lại
            //   sau khi hệ thống đã đối soát giao dịch ⇒ không mất tiền khách.
            throw new AppException(ErrorCode.REFUND_PAYMENT_NOT_SUCCESS,
                    "Không tìm thấy giao dịch đã thanh toán của đơn " + booking.getBookingCode()
                            + " — chưa thể tạo yêu cầu hoàn " + amount.toPlainString()
                            + " đ cho yêu cầu đổi hành khách. Vui lòng đối soát giao dịch trước khi duyệt.");
        }

        // Không tạo trùng yêu cầu cho cùng một khoản chênh lệch.
        boolean exists = refundRepository.findByPayment_IdOrderByCreatedAtDesc(payment.getId()).stream()
                .anyMatch(r -> r.getStatus() == RefundStatus.PENDING_REVIEW
                        && r.getProposedAmount() != null
                        && r.getProposedAmount().compareTo(amount) == 0
                        && PASSENGER_CHANGE_REASON_SUMMARY.equals(r.getRefundSource()));
        if (exists) {
            log.info("Yêu cầu hoàn {} cho booking {} đã tồn tại — không tạo trùng.",
                    amount.toPlainString(), booking.getBookingCode());
            return null;
        }

        User tourist = booking.getTourist();
        RefundRequest refund = RefundRequest.builder()
                .refundCode("RF" + UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase())
                .payment(payment)
                .tourist(tourist)
                .status(RefundStatus.PENDING_REVIEW)
                // ⚠️ (BUG-REF-01) Nhóm lý do cho yêu cầu đổi hành khách là do HỆ
                // THỐNG xác định (PROVIDER_FAULT — hoàn 100% phần chênh lệch), KHÔNG
                // phải do Admin chọn. Trước đây để trống "PERSONAL" làm Admin thấy
                // "Lỗi khách hàng" — sai, vì khách không sai (họ vẫn đi tour, chỉ
                // được giảm giá) và cũng khiến Admin phải chọn lại nhóm khi duyệt.
                .declaredReason(RefundReason.PROVIDER_FAULT)
                // ⚠️ (WORKFLOW-02) Hai ô "Lý do ngắn gọn" / "Chi tiết lý do" trong
                // màn Admin xét duyệt phải nói RÕ việc gì đã xảy ra ⇒ Admin đọc là
                // hiểu ngay, không phải đoán.
                .reasonSummary(buildPassengerChangeReasonSummary(booking, change))
                .refundSource(PASSENGER_CHANGE_REASON_SUMMARY)
                .reasonDetail(buildPassengerChangeReasonDetail(booking, amount, change))
                .proposedAmount(amount)
                // ⚠️ (BUG-FIN-01): gốc tiền = khoản CHÊNH LỆCH, mốc thời gian = lúc
                // KHÁCH gửi yêu cầu đổi hành khách.
                .policyBaseAmount(amount)
                .policyRequestTime(change != null ? change.getCreatedAt() : null)
                .currency(payment.getCurrency() != null ? payment.getCurrency() : "VND")
                // Copy thông tin tài khoản ngân hàng do khách cung cấp khi gửi yêu cầu.
                .bankAccountNumber(change != null ? change.getBankAccountNumber() : null)
                .bankAccountName(change != null ? change.getBankAccountName() : null)
                .bankName(change != null ? change.getBankName() : null)
                .build();
        refundRepository.save(refund);

        notifications.send(NotificationType.REFUND_REQUESTED)
                .toRole("ADMIN")
                .title("Yêu cầu hoàn tiền do đổi hành khách")
                .body("Đơn " + booking.getBookingCode() + " đổi hành khách làm giảm giá "
                        + amount.toPlainString() + " đ — cần quản trị viên duyệt hoàn tiền.")
                .link(ADMIN_REFUND_QUEUE_PATH)
                .ref("REFUND", refund.getId())
                .queue(NotificationPublisher.Queue.REFUND_REVIEW)
                .publish();

        log.info("Đã tạo yêu cầu hoàn {} cho booking {} do đổi hành khách — chờ Admin duyệt",
                amount.toPlainString(), booking.getBookingCode());
        return refund;
    }

    // ── (WORKFLOW-02) Nội dung lý do cho màn Admin xét duyệt hoàn ──────────────

    /**
     * (WORKFLOW-02) Lý do NGẮN GỌN cho yêu cầu hoàn sinh ra từ đổi hành khách.
     *
     * <p>Hiển thị ở ô "Lý do ngắn gọn (khách khai báo)" của màn Admin xét duyệt.
     *
     * <p>⚠️ Vì sao cần viết rõ? Yêu cầu hoàn này KHÔNG do khách tự bấm "yêu cầu
     * hoàn tiền" ⇒ không có lý do khách khai báo ⇒ nếu để trống hoặc ghi chung
     * chung ("Đổi hành khách") thì Admin đọc không hiểu đang duyệt cái gì ⇒
     * phải nói rõ: yêu cầu đổi hành khách của tour nào.
     */
    private String buildPassengerChangeReasonSummary(Booking booking, BookingPassengerChange change) {
        String tourTitle = resolveTourTitle(booking);
        return "Yêu cầu đổi hành khách tour " + tourTitle + ".";
    }

    /**
     * (WORKFLOW-02) CHI TIẾT lý do cho yêu cầu hoàn sinh ra từ đổi hành khách.
     *
     * <p>Hiển thị ở ô "Chi tiết lý do" của màn Admin xét duyệt.
     *
     * <p>Nội dung gồm 3 phần, đúng như bối cảnh yêu cầu:
     * <ol>
     *   <li>Hoàn tiền do khách có yêu cầu thay đổi hành khách của tour …</li>
     *   <li>Danh sách "khách thay đổi X thành Y" (kèm loại khách & giá).</li>
     *   <li>Số tiền chênh lệch cần hoàn + trạng thái đã được đối tác duyệt.</li>
     * </ol>
     *
     * <p>⚠️ Mỗi phần nằm trên MỘT DÒNG riêng (dùng `\n`, không phải `\n\n`) —
     * frontend render bằng `whitespace-pre-line` ⇒ Admin đọc là hiểu ngay, không
     * phải nhìn 1 khối chữ dài.
     */
    private String buildPassengerChangeReasonDetail(Booking booking, BigDecimal amount,
                                                     BookingPassengerChange change) {
        String tourTitle = resolveTourTitle(booking);
        StringBuilder sb = new StringBuilder();

        sb.append("Hoàn tiền do khách có yêu cầu thay đổi hành khách của tour ")
                .append(tourTitle)
                .append(".");

        // ── Danh sách hành khách bị thay ──
        List<BookingPassengerChangeItem> items = change != null ? safeItems(change) : List.of();
        if (!items.isEmpty()) {
            sb.append("\nKhách thay đổi:");
            for (BookingPassengerChangeItem item : items) {
                Map<String, Object> oldData = safeJson(item.getOldData());
                Map<String, Object> newData = safeJson(item.getNewData());
                sb.append("\n• ")
                        .append(describeGuest(oldData))
                        .append(" → ")
                        .append(describeGuest(newData))
                        .append(describeItemDelta(item.getPriceDelta()));
            }
        }

        // ── Lý do khách ghi kèm (nếu có) ──
        if (change != null && change.getReason() != null && !change.getReason().isBlank()) {
            sb.append("\nLý do khách ghi kèm: ")
                    .append(change.getReason().trim());
        }

        // ── Số tiền + trạng thái ──
        sb.append("\nPhần chênh lệch giá cần hoàn: ")
                .append(NotificationPublisher.money(amount))
                .append(".")
                .append("\nYêu cầu đã được đối tác duyệt, chờ quản trị viên duyệt hoàn tiền.");

        return sb.toString();
    }

    /** Tên tour — dùng làm tiêu đề trong lý do hoàn (null-safe). */
    private String resolveTourTitle(Booking booking) {
        if (booking == null || booking.getTour() == null || booking.getTour().getTitle() == null) {
            return "không xác định";
        }
        String title = booking.getTour().getTitle().trim();
        return title.isEmpty() ? "không xác định" : title;
    }

    /** Đọc JSON snapshot hành khách — trả về map rỗng nếu dữ liệu lỗi/hư. */
    private Map<String, Object> safeJson(String json) {
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return fromJson(json);
        } catch (RuntimeException e) {
            log.warn("Không đọc được dữ liệu hành khách đã lưu: {}", e.getMessage());
            return Map.of();
        }
    }

    /**
     * Mô tả 1 hành khách cho phần "Chi tiết lý do".
     *
     * <p>VD: {@code "Nguyễn An (Người lớn, 1.500.000 đ)"}.
     */
    private String describeGuest(Map<String, Object> data) {
        if (data == null || data.isEmpty()) {
            return "hành khách không xác định";
        }
        String name = String.valueOf(data.getOrDefault("fullName", "hành khách không xác định"));
        StringBuilder sb = new StringBuilder(name.trim());

        Object guestType = data.get("guestType");
        if (guestType != null) {
            try {
                sb.append(" (").append(GuestType.valueOf(String.valueOf(guestType)).getLabel());
            } catch (IllegalArgumentException ignored) {
                sb.append(" (").append(guestType);
            }
        }

        BigDecimal price = toBigDecimal(data.get("price"));
        if (price.compareTo(BigDecimal.ZERO) > 0) {
            sb.append(", ").append(NotificationPublisher.money(price));
        }
        return sb.append(")").toString();
    }

    /** Phần chênh lệch của riêng 1 hành khách — VD: " (giảm 720.000 đ)". */
    private String describeItemDelta(BigDecimal delta) {
        if (delta == null || delta.compareTo(BigDecimal.ZERO) == 0) {
            return "";
        }
        if (delta.compareTo(BigDecimal.ZERO) < 0) {
            return " (giảm " + NotificationPublisher.money(delta.negate()) + ")";
        }
        return " (tăng " + NotificationPublisher.money(delta) + ")";
    }

    /**
     * (BUG-FIN-02) Tìm giao dịch ĐÃ THU TIỀN thật của một Booking.
     *
     * <p>── Vì sao cần fallback? ──
     * Bản ghi {@code payments.status} có thể bị ghi đè sai do race condition giữa
     * tác vụ đối soá (QueryDR) và luồng IPN/Return: một luồng đọc snapshot cũ
     * ({@code PROCESSING}) rồi ghi đè trạng thái {@code SUCCESS} đã commit ⇒
     * giao dịch thành công bị đánh dấu {@code SUPERSEDED}, mất {@code paid_at}.
     *
     * <p>Nếu chỉ lọc {@code status == SUCCESS}, ta sẽ KHÔNG tìm thấy giao dịch ⇒
     * không tạo được yêu cầu hoàn ⇒ mất tiền khách mà không ai xử lý.
     *
     * <p>⇒ Thứ tự tìm kiếm:
     * <ol>
     *   <li>Giao dịch {@code SUCCESS} &amp; KHÔNG phải tiền dư — nguồn chuẩn.</li>
     *   <li>Giao dịch đã ghi nhận doanh thu cho Booking ({@code provider_revenues})
     *       — nghĩa là hệ thống ĐÃ công nhận đơn này đã thu tiền.</li>
     *   <li>Giao dịch {@code SUCCESS} kèm {@code paid_at} — fallback cuối.</li>
     * </ol>
     *
     * @return giao dịch dùng làm gốc cho yêu cầu hoàn, hoặc {@code null} nếu không xác định được
     */
    private Payment resolvePaidPayment(Booking booking) {
        List<Payment> payments = paymentRepository
                .findByBooking_IdOrderByCreatedAtDesc(booking.getId());
        if (payments.isEmpty()) {
            return null;
        }

        // (1) Chuẩn: đã thanh toán, không phải khoản tiền dư.
        Optional<Payment> standard = payments.stream()
                .filter(p -> p.getStatus() == PaymentStatus.SUCCESS && !p.isDuplicatePayment())
                .findFirst();
        if (standard.isPresent()) {
            return standard.get();
        }

        // (2) Giao dịch mà hệ thống đã ghi nhận doanh thu ⇒ đơn ĐÃ thu tiền.
        //    Kể cả khi bản ghi `payments.status` bị ghi đè sai (race), thì việc có
        //    DOANH THU gắn với giao dịch này ⇒ chứng minh tiền ĐÃ thu ⇒ dùng làm gốc.
        Optional<Payment> revenueLinked = providerRevenueRepository
                .findByBooking_Id(booking.getId()).stream()
                .map(ProviderRevenue::getPayment)
                .filter(Objects::nonNull)
                .filter(p -> !p.isDuplicatePayment())
                .findFirst();
        if (revenueLinked.isPresent()) {
            Payment p = revenueLinked.get();
            if (p.getStatus() != PaymentStatus.SUCCESS) {
                log.warn("[PassengerChange] Giao dịch thu tiền của booking {} bị ghi đè trạng thái "
                                + "({}) — khôi phục SUCCESS vì đơn đã ghi nhận doanh thu (paymentId={}).",
                        booking.getId(), p.getStatus(), p.getId());
                p.markSuccess(p.getPaidAt() != null ? p.getPaidAt() : Instant.now(),
                        p.getVnpTransactionNo(), p.getVnpBankTranNo(), p.getBankCode(),
                        p.getVnpResponseCode(), p.getVnpTransactionStatus(),
                        "Khôi phục trạng thái thành công do đối soát lại (có doanh thu đã ghi nhận).");
                paymentRepository.save(p);
            }
            return p;
        }

        // (3) Fallback cuối: có SUCCESS + đã có thời điểm thanh toán.
        Optional<Payment> withPaidAt = payments.stream()
                .filter(p -> p.getStatus() == PaymentStatus.SUCCESS && p.getPaidAt() != null)
                .findFirst();
        return withPaidAt.orElse(null);
    }

    /**
     * (BIZ-02 / Batch 1.4.3) Booking còn ít nhất một hành khách NGƯỜI LỚN (12+)?
     *
     * <p>Tính trên danh sách hành khách Còn hiệu lực, SAU khi đã áp dụng toàn bộ lô.
     */
    private boolean hasAdultPassenger(Booking booking) {
        LocalDate experienceDate = booking.getExperienceDate();
        for (BookingPassenger p : passengerRepository
                .findByBooking_IdAndStatusOrderByCreatedAtAsc(booking.getId(), BookingPassengerStatus.ACTIVE)) {
            Integer age = GuestAgeResolver.ageAt(p.getBirthDate(), experienceDate);
            if (age != null && age >= BookingService.MIN_ADULT_AGE) {
                return true;
            }
        }
        return false;
    }

    /** Bảng giá của tour — fallback sang bảng giá phẳng đối với tour legacy (khớp BookingService). */
    private TourBookingCatalogService.PriceTable resolvePriceTable(Tour tour) {
        TourBookingCatalogService.PriceTable table = catalogService.priceTable(tour);
        if (!table.prices().isEmpty()) {
            return table;
        }
        BigDecimal flat = catalogService.flatPriceOf(tour);
        return catalogService.legacyFlatPriceTable(flat);
    }

    /**
     * (BIZ-02 / Batch 1.4.5) Điều chỉnh ĐÚNG số chỗ đã giữ trên slot khi thay hành khách,
     * đồng thời đồng bộ lại {@code BookingSlotHold.slotCount} và {@code Booking.slotCount}
     * để nếu sau này hủy hoàn tiền thì giải phóng khớp chính xác số chỗ thực giữ.
     *
     * @param delta {@code > 0} = trả lại {@code delta} chỗ, {@code < 0} = chiếm thêm {@code -delta} chỗ
     */
    private void adjustSlotCapacity(Booking booking, int delta) {
        if (delta == 0) {
            return;
        }
        int qty = Math.abs(delta);
        for (var hold : slotHoldRepository.findByBooking_Id(booking.getId())) {
            if (hold.isReleased()) {
                continue;
            }
            if (hold.getTourSlot() != null) {
                Long slotId = hold.getTourSlot().getId();
                int updated = delta < 0
                        ? tourSlotRepository.atomicReserveSlots(slotId, qty)
                        : tourSlotRepository.atomicReleaseSlots(slotId, qty);
                if (updated == 0) {
                    throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                            "Không còn chỗ trống trên lịch khởi hành để thay hành khách");
                }
                hold.setSlotCount(Math.max(0, hold.getSlotCount() - delta));
                slotHoldRepository.save(hold);
            } else if (hold.getExperienceSlot() != null) {
                Long slotId = hold.getExperienceSlot().getId();
                if (delta > 0) {
                    experienceSlotRepository.atomicReleaseSlot(slotId);
                } else {
                    int updated = experienceSlotRepository.atomicReserveSlot(slotId);
                    if (updated == 0) {
                        throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                                "Không còn chỗ trống để thay hành khách");
                    }
                }
            }
        }
        booking.setSlotCount(Math.max(0, booking.getSlotCount() - delta));
        bookingRepository.save(booking);
    }

    /**
     * Thu hồi lời mời đang chờ xác nhận của các hành khách vừa bị thay.
     *
     * <p>⚠️ Nếu không thu hồi, người đã được mời vẫn xác nhận được lời mời và gia
     * nhập đơn với thông tin (tên/ngày sinh) đã bị thay ⇒ dữ liệu sai.
     */
    private void revokePendingInvitations(List<Long> passengerIds) {
        if (passengerIds == null || passengerIds.isEmpty()) {
            return;
        }
        List<BookingPassengerInvitation> revoked = new ArrayList<>();
        for (Long passengerId : passengerIds) {
            for (BookingPassengerInvitation inv : invitationRepository
                    .findByPassenger_IdAndStatus(passengerId, InvitationStatus.PENDING)) {
                inv.revoke();
                revoked.add(inv);
            }
        }
        if (!revoked.isEmpty()) {
            invitationRepository.saveAll(revoked);
            log.info("Đã thu hồi {} lời mời của các hành khách bị thay", revoked.size());
        }
    }

    /** Đối tác từ chối yêu cầu thay đổi. */
    @Transactional
    public PassengerChangeResponse reject(BookingPassengerChange detachedChange, Long processorId, String reason) {
        Booking booking = detachedChange.getBooking();
        if (booking != null && booking.getId() != null) {
            booking = bookingRepository.findByIdForUpdate(booking.getId()).orElse(booking);
        }
        BookingPassengerChange change = changeRepository.findById(detachedChange.getId())
                .orElse(detachedChange);
        if (!change.isPending()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Yêu cầu này đã được xử lý");
        }
        change.setStatus(PassengerChangeStatus.REJECTED);
        change.setProcessedBy(processorId);
        change.setProcessedAt(Instant.now());
        if (reason != null && !reason.isBlank()) {
            change.setReason(change.getReason() + "\n[Đối tác] " + reason.trim());
        }
        changeRepository.save(change);

        notifyTourist(booking, change, NotificationType.PASSENGER_CHANGE_REJECTED,
                "Yêu cầu đổi hành khách bị từ chối",
                "Đơn " + (booking != null ? booking.getBookingCode() : "")
                        + ": yêu cầu đổi hành khách đã bị từ chối."
                        + (reason != null && !reason.isBlank() ? " Lý do: " + reason.trim() : ""));

        return PassengerChangeResponse.fromEntity(change,
                change.getPassenger() != null ? change.getPassenger().getFullName() : null);
    }

    /** Danh sách yêu cầu thay đổi của một Booking. */
    @Transactional(readOnly = true)
    public List<PassengerChangeResponse> listChanges(Long bookingId) {
        return changeRepository.findByBooking_IdOrderByCreatedAtDesc(bookingId).stream()
                .map(c -> PassengerChangeResponse.fromEntity(c,
                        c.getPassenger() != null ? c.getPassenger().getFullName() : null))
                .toList();
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Lấy danh sách item của lô — an toàn với collection lazy.
     *
     * <p>⚠️ Nếu entity được nạp NGOÀI transaction (controller gọi `findById`), thì
     * {@code change.getItems()} ném {@code LazyInitializationException: could not
     * initialize proxy - no Session}. Ở đây ta bắt lỗi và trả về danh sách rỗng
     * ⇒ service trả về lỗi nghiệp vụ rõ ràng thay vì 500 lỗi hệ thống.
     *
     * <p>Luồng chuẩn (controller gọi {@code findByIdWithRelations}) đã nạp sẵn `items`
     * nên nhánh này không xảy ra.
     */
    private List<BookingPassengerChangeItem> safeItems(BookingPassengerChange change) {
        if (change == null) {
            return List.of();
        }
        try {
            List<BookingPassengerChangeItem> items = change.getItems();
            return items == null ? List.of() : items;
        } catch (jakarta.persistence.PersistenceException e) {
            log.warn("Không nạp được danh sách hành khách của yêu cầu {}: {}",
                    change.getId(), e.getMessage());
            return List.of();
        }
    }

    /** Item đã chuẩn bị (chưa lưu) trong lô yêu cầu. */
    private record PendingItem(BookingPassenger passenger,
                               PassengerChangeItemRequest item,
                               GuestType newGuestType,
                               BigDecimal newPrice,
                               BigDecimal delta) {
    }

    /** Hành khách này đang có yêu cầu đổi chờ xử lý? */
    private boolean hasPendingChangeFor(Long bookingId, Long passengerId) {
        return changeRepository
                .findByBooking_IdAndStatusOrderByCreatedAtDesc(bookingId, PassengerChangeStatus.PENDING)
                .stream()
                .anyMatch(c -> {
                    Long representative = c.getPassenger() != null ? c.getPassenger().getId() : null;
                    if (passengerId.equals(representative)) {
                        return true;
                    }
                    return safeItems(c).stream()
                            .anyMatch(i -> i.getPassenger() != null
                                    && passengerId.equals(i.getPassenger().getId()));
                });
    }

    /**
     * Kiểm tra thông tin tài khoản ngân hàng.
     *
     * <p>⚠️ Nếu tổng chênh lệch giá &lt; 0 ⇒ sẽ tạo RefundRequest ⇒ BẮT BUỘC có số tài khoản
     * và tên chủ tài khoản. Nếu chỉ nhập một phần ⇒ lỗi dữ liệu.
     */
    private void validateBankDetails(BatchChangePassengerRequest request, BigDecimal totalDelta) {
        String number = trimToNull(request.bankAccountNumber());
        String name = trimToNull(request.bankAccountName());
        String bank = trimToNull(request.bankName());

        boolean anyProvided = number != null || name != null || bank != null;
        if (anyProvided && (number == null || name == null)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Thông tin tài khoản ngân hàng không đầy đủ — vui lòng nhập số tài khoản và tên chủ tài khoản");
        }
        if (totalDelta.compareTo(BigDecimal.ZERO) < 0 && (number == null || name == null)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Yêu cầu đổi hành khách làm giảm giá — vui lòng cung cấp số tài khoản và tên "
                            + "chủ tài khoản nhận tiền hoàn");
        }
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /**
     * Kiểm tra loại khách client CHỌN có khớp với tuổi tính từ ngày sinh hay không.
     *
     * <p>⚠️ Chỉ kiểm tra khi client gửi {@code guestType} — nếu client KHÔNG gửi
     * (client cũ) thì server tự tính từ ngày sinh như trước ⇒ không gãy client cũ.
     *
     * <p>Ví dụ: chọn "Trẻ em" (5 – 11 tuổi) nhưng nhập ngày sinh của người lớn ⇒
     * loại khách thực tế là ADULT ⇒ báo lỗi để khách sửa lại ngay, thay vì tạo
     * yêu cầu sai rồi mới bị đối tác từ chối.
     */
    private void validateGuestTypeMatchesBirthDate(PassengerChangeItemRequest item,
                                                    GuestType resolvedFromBirthDate,
                                                    LocalDate experienceDate) {
        GuestType claimed = item.guestType();
        if (claimed == null || claimed == resolvedFromBirthDate) {
            return;
        }
        LocalDate todayVn = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh"));
        Integer ageAtTour = GuestAgeResolver.ageAt(item.birthDate(), experienceDate);
        Integer ageToday = GuestAgeResolver.ageAt(item.birthDate(), todayVn);
        GuestType resolvedToday = GuestAgeResolver.resolveGuestType(item.birthDate(), todayVn);
        String dateVn = experienceDate.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        if (ageAtTour != null && ageToday != null && resolvedToday == claimed && ageAtTour > ageToday) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_GUEST_TYPE_MISMATCH,
                    "Hành khách hiện " + ageToday + " tuổi (" + claimed.getLabel()
                            + "), nhưng đến ngày khởi hành (" + dateVn + ") sẽ qua sinh nhật và tròn "
                            + ageAtTour + " tuổi — thuộc loại vé \"" + resolvedFromBirthDate.getLabel()
                            + "\" (" + resolvedFromBirthDate.getAgeRange() + ").");
        }
        String ageRange = claimed.getAgeRange();
        String detail = ageAtTour == null
                ? ""
                : " — vào ngày khởi hành (" + dateVn + ") hành khách " + ageAtTour + " tuổi, thuộc loại vé \""
                        + resolvedFromBirthDate.getLabel() + "\" (" + resolvedFromBirthDate.getAgeRange() + ")";
        throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_GUEST_TYPE_MISMATCH,
                "Ngày sinh không khớp với loại hành khách đã chọn (\""
                        + claimed.getLabel() + "\" — " + ageRange + ")" + detail);
    }

    /** Snapshot dữ liệu hành khách cũ (để lưu "trước khi thay đổi"). */
    private Map<String, Object> snapshot(BookingPassenger p) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("fullName", p.getFullName());
        map.put("birthDate", p.getBirthDate() != null ? p.getBirthDate().toString() : null);
        map.put("gender", p.getGender());
        map.put("email", p.getEmail());
        map.put("identityNumber", p.getIdentityNumber());
        map.put("guestType", p.getGuestType() != null ? p.getGuestType().name() : null);
        map.put("price", p.getPrice());
        map.put("countsTowardSlot", p.isCountsTowardSlot());
        return map;
    }

    /**
     * Snapshot dữ liệu hành khách mới (đề xuất thay thế).
     *
     * <p>⚠️ {@code countsTowardSlot} phải lấy từ BẢNG GIÁ của tour — không mặc định
     * {@code true}, nếu không thì em bé (không chiếm chỗ) sẽ bị tính là chiếm chỗ ⇒
     * mất slot oan khi đối tác duyệt.
     */
    private Map<String, Object> snapshotOf(PassengerChangeItemRequest req, GuestType guestType, BigDecimal price,
                                           TourBookingCatalogService.PriceTable table) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("fullName", req.fullName());
        map.put("birthDate", req.birthDate() != null ? req.birthDate().toString() : null);
        map.put("gender", req.gender());
        map.put("email", req.email());
        map.put("identityNumber", req.identityNumber());
        map.put("guestType", guestType.name());
        map.put("price", price);
        map.put("countsTowardSlot", table.countsTowardSlot(guestType));
        return map;
    }

    private String toJson(Map<String, Object> data) {
        try {
            return objectMapper.writeValueAsString(data);
        } catch (Exception e) {
            throw new IllegalStateException("Không serialize được dữ liệu hành khách", e);
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> fromJson(String json) {
        try {
            return objectMapper.readValue(json, LinkedHashMap.class);
        } catch (Exception e) {
            throw new IllegalStateException("Không đọc được dữ liệu hành khách", e);
        }
    }

    /** Chuyển giá trị số đọc từ JSON sang {@link BigDecimal}. */
    private BigDecimal toBigDecimal(Object value) {
        if (value == null) {
            return BigDecimal.ZERO;
        }
        if (value instanceof BigDecimal bd) {
            return bd;
        }
        return new BigDecimal(String.valueOf(value));
    }

    /** Tên người dùng — phục vụ hiển thị. */
    public String displayName(Long userId) {
        if (userId == null) {
            return null;
        }
        return userRepository.findById(userId).map(User::getFullName).orElse(null);
    }

    // ── Thông báo ─────────────────────────────────────────────────────────────

    /** Thông báo cho đối tác sở hữu tour về yêu cầu đổi hành khách. */
    private void notifyProvider(Booking booking, BookingPassengerChange change) {
        notifyProvider(booking, change, NotificationType.PASSENGER_CHANGE_REQUESTED,
                "Có yêu cầu đổi hành khách mới",
                "Đơn " + booking.getBookingCode() + ": khách yêu cầu đổi "
                        + safeItems(change).size()
                        + " hành khách.");
    }

    private void notifyProvider(Booking booking, BookingPassengerChange change, NotificationType type,
                                String title, String body) {
        Long providerId = booking.getTour() != null && booking.getTour().getCreatedBy() != null
                ? booking.getTour().getCreatedBy().getId() : null;
        notifications.send(type)
                .to(providerId)
                .title(title)
                .body(body)
                // ⚠️ Trỏ thẳng tới màn "Xét duyệt đổi hành khách" — trước đây link tới
                // /provider/bookings khiến đối tác phải tự tìm trong danh sách đơn.
                .link("/provider/passenger-changes")
                .ref("BOOKING", booking.getId())
                .queue(NotificationPublisher.Queue.BOOKINGS)
                .publish();
    }

    /** Thông báo cho người đặt tour về kết quả xử lý. */
    private void notifyTourist(Booking booking, BookingPassengerChange change, NotificationType type,
                               String title, String body) {
        Long touristId = booking != null && booking.getTourist() != null
                ? booking.getTourist().getId() : null;
        notifications.send(type)
                .to(touristId)
                .title(title)
                .body(body)
                .link("/trips/" + (booking != null ? booking.getId() : ""))
                .ref("BOOKING", booking != null ? booking.getId() : null)
                .queue(NotificationPublisher.Queue.BOOKINGS)
                .publish();
    }
}
