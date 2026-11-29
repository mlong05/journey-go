package com.journeygo.modules.booking.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.ChangePassengerRequest;
import com.journeygo.modules.booking.dto.response.PassengerChangeResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Thay đổi hành khách trong một Booking (ví dụ: Booking có A–E, người đặt muốn thay E bằng F).
 *
 * <p>Quy tắc nghiệp vụ:
 * <ul>
 *   <li>Chỉ người đặt tour mới được gửi yêu cầu thay đổi.</li>
 *   <li>Đối tác chỉ được xử lý Booking thuộc tour của mình.</li>
 *   <li>Không được thay đổi hành khách đã hoàn thành trải nghiệm.</li>
 *   <li>Không được thay đổi loại khách nếu làm sai lệch giá mà chưa xử lý phần chênh lệch.</li>
 *   <li>Lưu thông tin trước và sau khi thay đổi.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BookingPassengerChangeService {

    private final BookingPassengerChangeRepository changeRepository;
    private final BookingPassengerRepository passengerRepository;
    private final BookingRepository bookingRepository;
    private final BookingSlotHoldRepository slotHoldRepository;
    private final TourSlotRepository tourSlotRepository;
    private final ExperienceSlotRepository experienceSlotRepository;
    private final PaymentRepository paymentRepository;
    private final RefundRequestRepository refundRepository;
    private final UserRepository userRepository;
    private final TourBookingCatalogService catalogService;
    private final NotificationPublisher notifications;
    private final ObjectMapper objectMapper;

    // ── Người đặt gửi yêu cầu ─────────────────────────────────────────────────

    /**
     * Người đặt tour gửi yêu cầu thay đổi một hành khách.
     */
    @Transactional
    public PassengerChangeResponse requestChange(Booking booking, Long passengerId, Long requesterId,
                                                 ChangePassengerRequest request) {
        if (booking.isLockedForPassengerChange()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Không thể thay đổi hành khách của booking đã hoàn thành hoặc đã hủy");
        }

        // Quy tắc: chỉ người đặt tour mới được gửi yêu cầu thay đổi.
        Long ownerId = booking.getTourist() != null ? booking.getTourist().getId() : null;
        if (ownerId == null || !ownerId.equals(requesterId)) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_OWNER);
        }

        BookingPassenger passenger = passengerRepository.findByIdAndBooking_Id(passengerId, booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_NOT_FOUND));

        if (passenger.isBookingCustomer()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Không thể thay đổi hành khách chính là người đặt tour");
        }
        if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED);
        }

        // Chỉ có một yêu cầu đang chờ cho mỗi hành khách.
        boolean hasPending = changeRepository
                .findByBooking_IdAndStatusOrderByCreatedAtDesc(booking.getId(), PassengerChangeStatus.PENDING)
                .stream()
                .anyMatch(c -> passengerId.equals(c.getPassenger() != null ? c.getPassenger().getId() : null));
        if (hasPending) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_PENDING);
        }

        // Chốt giá của hành khách mới để tính chênh lệch.
        GuestType newGuestType = request.guestType() != null
                ? request.guestType()
                : GuestAgeResolver.resolveGuestTypeOrAdult(request.birthDate(), booking.getExperienceDate());

        TourBookingCatalogService.PriceTable table = catalogService.priceTable(booking.getTour());
        BigDecimal newPrice = table.sells(newGuestType) ? table.priceOf(newGuestType) : BigDecimal.ZERO;
        BigDecimal priceDelta = newPrice.subtract(passenger.getPrice() != null ? passenger.getPrice() : BigDecimal.ZERO);

        BookingPassengerChange change = BookingPassengerChange.builder()
                .booking(booking)
                .passenger(passenger)
                .requestedBy(requesterId)
                .oldData(toJson(snapshot(passenger)))
                .newData(toJson(snapshotOf(request, newGuestType, newPrice)))
                .priceDelta(priceDelta)
                .reason(request.reason())
                .status(PassengerChangeStatus.PENDING)
                .build();
        changeRepository.save(change);

        log.info("Nhận yêu cầu thay đổi hành khách booking={} passenger={} delta={}",
                booking.getId(), passengerId, priceDelta);
        return PassengerChangeResponse.fromEntity(change, passenger.getFullName());
    }

    // ── Đối tác xử lý ────────────────────────────────────────────────────────

    /**
     * Đối tác duyệt yêu cầu thay đổi — hành khách cũ bị thay, hành khách mới được thêm vào Booking.
     *
     * @param acceptPriceDifference true = đối tác đã xử lý phần chênh lệch giá (bằng cách
     *                              điều chỉnh trực tiếp trên hệ thống hoặc thỏa thuận ngoài).
     */
    @Transactional
    public PassengerChangeResponse approve(BookingPassengerChange change, Long processorId,
                                           boolean acceptPriceDifference) {
        if (!change.isPending()) {
            throw new AppException(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL,
                    "Yêu cầu này đã được xử lý");
        }

        // ⚠️ (BIZ-02 / Batch 1.4.5) KHOÁ Booking trước khi đọc/ghi bất cứ thứ gì.
        // Nếu không khoá, hai yêu cầu duyệt chạy song song có thể cùng đọc
        // `totalAmount` cũ rồi cùng ghi ⇒ mất tiền / mất slot.
        Booking booking = bookingRepository.findByIdForUpdate(change.getBooking().getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));

        if (booking.isLockedForPassengerChange()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED);
        }

        // Quy tắc: "Không được thay đổi loại khách nếu làm sai lệch giá mà chưa xử lý phần chênh lệch."
        BigDecimal delta = change.getPriceDelta() == null ? BigDecimal.ZERO : change.getPriceDelta();
        if (delta.compareTo(BigDecimal.ZERO) != 0 && !acceptPriceDifference) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_PRICE_DIFF,
                    "Chênh lệch giá " + delta
                            + " đ chưa được xử lý — vui lòng điều chỉnh trước khi duyệt");
        }

        BookingPassenger oldPassenger = change.getPassenger();
        Map<String, Object> newData = fromJson(change.getNewData());
        TourBookingCatalogService.PriceTable table = catalogService.priceTable(booking.getTour());

        oldPassenger.setStatus(BookingPassengerStatus.REPLACED);
        passengerRepository.save(oldPassenger);

        GuestType newGuestType = GuestType.valueOf(String.valueOf(newData.get("guestType")));
        LocalDate newBirthDate = newData.get("birthDate") == null
                ? null : LocalDate.parse(String.valueOf(newData.get("birthDate")));
        BigDecimal newPrice = toBigDecimal(newData.get("price"));
        boolean newCountsTowardSlot = table.countsTowardSlot(newGuestType);

        BookingPassenger replacement = BookingPassenger.builder()
                .booking(booking)
                .fullName(String.valueOf(newData.get("fullName")))
                .birthDate(newBirthDate)
                .gender((String) newData.get("gender"))
                .email((String) newData.get("email"))
                .guestType(newGuestType)
                .price(newPrice)
                .countsTowardSlot(newCountsTowardSlot)
                .bookingCustomer(false)
                .linkedUserId(null)
                .status(BookingPassengerStatus.ACTIVE)
                .build();
        passengerRepository.save(replacement);

        // ⚠️ (BIZ-02 / Batch 1.4.3) TUỔI LỚN: đơn đã thanh toán vẫn phải giữ ≥1 người lớn.
        // Nếu thay hết người lớn bằng trẻ em ⇒ vi phạm quy tắc FIN-03 ⇒ từ chối.
        if (!hasAdultPassenger(booking, oldPassenger, replacement)) {
            throw new AppException(ErrorCode.BOOKING_NO_ADULT_PASSENGER,
                    "Đơn đặt phải có ít nhất 1 hành khách từ 12 tuổi trở lên");
        }

        // ⚠️ (BIZ-02 / Batch 1.4.5) Cập nhật `TourSlot.bookedCount` khi số chỗ thay đổi.
        // Ví dụ: thay 1 người lớn (chiếm 1 chỗ) bằng 1 em bé (KHÔNG chiếm chỗ) ⇒
        // phải TRẢ LẠI 1 chỗ trên slot, nếu không thì sức chứa bị chiếm oan ⇒ overselling.
        boolean oldCounts = oldPassenger.isCountsTowardSlot();
        if (oldCounts != newCountsTowardSlot) {
            adjustSlotCapacity(booking, oldCounts ? 1 : -1);
        }

        // ⚠️ (BIZ-02 / Batch 1.4.3) KHÔNG sửa trực tiếp `Booking.totalAmount` của một
        // đơn ĐÃ THANH TOÁN. Việc giảm giá phải đi qua `RefundRequest` để có dấu vết
        // kiểm toán + không làm lệch sổ sách doanh thu (Booking.totalAmount là số tiền
        // ĐÃ CHỐT khi thanh toán).
        if (delta.compareTo(BigDecimal.ZERO) < 0) {
            createPriceReductionRefund(booking, delta.negate(), replacement, change);
        }

        change.setStatus(PassengerChangeStatus.APPROVED);
        change.setProcessedBy(processorId);
        change.setProcessedAt(Instant.now());
        changeRepository.save(change);

        log.info("Đối tác duyệt thay đổi hành khách booking={} cũ={} mới={} delta={}",
                booking.getId(), oldPassenger.getId(), replacement.getId(), delta);
        return PassengerChangeResponse.fromEntity(change, oldPassenger.getFullName());
    }

    /**
     * (BIZ-02 / Batch 1.4.3) Tạo {@code RefundRequest} cho phần chênh lệch GIẢM giá.
     *
     * <p>Yêu cầu duyệt của khách: "Đổi hành khách làm giảm giá phải thông qua RefundRequest,
     * không sửa trực tiếp giá trên Booking đã thanh toán."
     *
     * <p>Yêu cầu được tạo ở trạng thái {@code PENDING_REVIEW} với nhóm lý do mặc định
     * {@code PERSONAL} — vì yêu cầu đổi hành khách luôn do KHÁCH gửi (chỉ người đặt
     * tour mới được gửi yêu cầu) ⇒ thuộc nhóm chính sách cá nhân 80%/50%/0%.
     * Admin vẫn có thể chỉ định nhóm khác khi duyệt.
     *
     * <p>⚠️ (BUG-FIN-01) Phải lưu:
     * <ul>
     *   <li>{@code policyBaseAmount} = khoản CHÊNH LỆCH (400.000đ) — KHÔNG phải tổng
     *       tiền khách đã trả (2.000.000đ). Nếu không, chính sách bị áp sai gốc.</li>
     *   <li>{@code policyRequestTime} = thời điểm KHÁCH gửi yêu cầu đổi
     *       ({@code change.getCreatedAt()}) — KHÔNG phải lúc Admin duyệt. Nếu dùng lúc
     *       Admin duyệt thì một yêu cầu hợp lệ gửi từ 7 ngày trước bị tính thành 0%
     *       chỉ vì Admin duyệt chậm.</li>
     * </ul>
     */
    private void createPriceReductionRefund(Booking booking, BigDecimal amount, BookingPassenger replacement,
                                           BookingPassengerChange change) {
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            return;
        }
        // Payment thành công gần nhất của booking (giao dịch đã thu tiền thật).
        Optional<Payment> paymentOpt = paymentRepository
                .findByBooking_IdOrderByCreatedAtDesc(booking.getId())
                .stream()
                .filter(p -> p.getStatus() == PaymentStatus.SUCCESS && !p.isDuplicatePayment())
                .findFirst();
        if (paymentOpt.isEmpty()) {
            log.warn("Không tìm thấy giao dịch đã thanh toán cho booking {} — bỏ qua tạo yêu cầu hoàn "
                    + "phần chênh lệch {}", booking.getId(), amount);
            return;
        }
        Payment payment = paymentOpt.get();

        // Không tạo trùng yêu cầu cho cùng một khoản chênh lệch.
        boolean exists = refundRepository.findByPayment_IdOrderByCreatedAtDesc(payment.getId()).stream()
                .anyMatch(r -> r.getStatus() == RefundStatus.PENDING_REVIEW
                        && r.getProposedAmount() != null
                        && r.getProposedAmount().compareTo(amount) == 0
                        && "PASSENGER_CHANGE".equals(r.getReasonSummary()));
        if (exists) {
            return;
        }

        User tourist = booking.getTourist();
        RefundRequest refund = RefundRequest.builder()
                .refundCode("RF" + UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase())
                .payment(payment)
                .tourist(tourist)
                .status(RefundStatus.PENDING_REVIEW)
                .declaredReason(RefundReason.PERSONAL)
                .reasonSummary("PASSENGER_CHANGE")
                .reasonDetail("Hoàn phần chênh lệch khi đổi hành khách: hành khách mới "
                        + replacement.getFullName() + " (" + replacement.getGuestType().name() + ").")
                .proposedAmount(amount)
                // ⚠️ (BUG-FIN-01): gốc tiền = khoản CHÊNH LỆCH, mốc thời gian = lúc
                // KHÁCH gửi yêu cầu đổi hành khách.
                .policyBaseAmount(amount)
                .policyRequestTime(change != null ? change.getCreatedAt() : null)
                .currency(payment.getCurrency() != null ? payment.getCurrency() : "VND")
                .build();
        refundRepository.save(refund);

        notifications.send(NotificationType.REFUND_REQUESTED)
                .toRole(com.journeygo.modules.user.entity.Role.ADMIN)
                .title("Yêu cầu hoàn tiền do đổi hành khách")
                .body("Đơn " + booking.getBookingCode() + " đổi hành khách làm giảm giá "
                        + amount.toPlainString() + " đ — cần duyệt hoàn tiền.")
                .link("/admin/finance")
                .ref("REFUND", refund.getId())
                .queue(NotificationPublisher.Queue.REFUND_REVIEW)
                .publish();

        log.info("Đã tạo yêu cầu hoàn {} cho booking {} do đổi hành khách",
                amount.toPlainString(), booking.getBookingCode());
    }

    /**
     * (BIZ-02 / Batch 1.4.3) Booking còn ít nhất một hành khách NGƯỜI LỚN (12+)?
     *
     * <p>Tính trên danh sách hành khách Còn hiệu lực, sau khi hành khách cũ đã bị thay.
     */
    private boolean hasAdultPassenger(Booking booking, BookingPassenger oldPassenger,
                                     BookingPassenger replacement) {
        LocalDate experienceDate = booking.getExperienceDate();
        List<BookingPassenger> others = passengerRepository
                .findByBooking_IdAndStatusOrderByCreatedAtAsc(
                        booking.getId(), BookingPassengerStatus.ACTIVE)
                .stream()
                .filter(p -> !p.getId().equals(oldPassenger.getId()))
                .toList();
        for (BookingPassenger p : others) {
            Integer age = GuestAgeResolver.ageAt(p.getBirthDate(), experienceDate);
            if (age != null && age >= BookingService.MIN_ADULT_AGE) {
                return true;
            }
        }
        Integer newAge = GuestAgeResolver.ageAt(replacement.getBirthDate(), experienceDate);
        return newAge != null && newAge >= BookingService.MIN_ADULT_AGE;
    }

    /**
     * (BIZ-02 / Batch 1.4.5) Điều chỉnh số chỗ đã giữ trên slot khi thay hành khách.
     *
     * @param delta {@code +1} = trả lại 1 chỗ, {@code -1} = chiếm thêm 1 chỗ
     */
    private void adjustSlotCapacity(Booking booking, int delta) {
        if (delta == 0) {
            return;
        }
        for (var hold : slotHoldRepository.findByBooking_Id(booking.getId())) {
            if (hold.isReleased()) {
                continue;
            }
            if (hold.getTourSlot() != null) {
                Long slotId = hold.getTourSlot().getId();
                int updated = delta < 0
                        ? tourSlotRepository.atomicReserveSlots(slotId, 1)
                        : tourSlotRepository.atomicReleaseSlots(slotId, 1);
                if (updated == 0) {
                    throw new AppException(ErrorCode.BOOKING_SLOT_FULL,
                            "Không còn chỗ trống trên lịch khởi hành để thay hành khách");
                }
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
    }

    /** Đối tác từ chối yêu cầu thay đổi. */
    @Transactional
    public PassengerChangeResponse reject(BookingPassengerChange change, Long processorId, String reason) {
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

    /** Snapshot dữ liệu hành khách cũ (để lưu "trước khi thay đổi"). */
    private Map<String, Object> snapshot(BookingPassenger p) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("fullName", p.getFullName());
        map.put("birthDate", p.getBirthDate() != null ? p.getBirthDate().toString() : null);
        map.put("gender", p.getGender());
        map.put("email", p.getEmail());
        map.put("guestType", p.getGuestType() != null ? p.getGuestType().name() : null);
        map.put("price", p.getPrice());
        map.put("countsTowardSlot", p.isCountsTowardSlot());
        return map;
    }

    /** Snapshot dữ liệu hành khách mới (đề xuất thay thế). */
    private Map<String, Object> snapshotOf(ChangePassengerRequest req, GuestType guestType, BigDecimal price) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("fullName", req.fullName());
        map.put("birthDate", req.birthDate() != null ? req.birthDate().toString() : null);
        map.put("gender", req.gender());
        map.put("email", req.email());
        map.put("guestType", guestType.name());
        map.put("price", price);
        map.put("countsTowardSlot", true);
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
}
