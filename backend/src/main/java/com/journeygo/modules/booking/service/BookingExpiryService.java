package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingSlotHold;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import com.journeygo.modules.gamification.repository.UserVoucherRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tách riêng nghiệp vụ HẾT HẠN Booking + GIẢI PHÓNG slot.
 *
 * <p>⚠️ VÌ SAO TÁCH RA BÉO RIÊNG? (BUG-BIZ-02)
 * <p>Trước đây {@code BookingService.cancelBooking} gọi {@code expireAndRelease(booking)} rồi
 * NÉM {@code AppException(BOOKING_ALREADY_EXPIRED)}. Vì cả hai nằm trong CÙNG transaction
 * (mặc định {@code REQUIRED}) ⇒ lỗi làm ROLLBACK toàn bộ ⇒ phần "EXPIRED + giải phóng slot"
 * bị MẤT ⇒ slot vẫn bị giữ ⇒ <b>overselling</b> và khách vẫn bị chặn thanh toán vô lý.
 *
 * <p>Cách sửa chuẩn của Spring: chạy phần hết hạn ở {@link Propagation#REQUIRES_NEW} để nó
 * được COMMIT ĐỘC LẬP với transaction của caller. Nhưng {@code REQUIRES_NEW} chỉ có tác dụng
 * khi gọi qua <b>proxy</b> của Spring — gọi {@code this.expireIfNeeded(...)} (self-invocation)
 * sẽ BỎ QUA proxy ⇒ vẫn dùng transaction của caller ⇒ vẫn rollback ⇒ BUG VẪN CÒN.
 *
 * <p>⇒ Giải pháp: bean RIÊNG {@link BookingExpiryService}. {@code BookingService} gọi
 * {@code bookingExpiryService.expireIfNeeded(...)} qua proxy đã inject ⇒
 * {@code REQUIRES_NEW} có hiệu lực ⇒ hết hạn được commit ⇒ rồi mới ném lỗi.
 *
 * <p>⚠️ Ngoài ra dùng khóa pessimistic write (xem
 * {@code BookingRepository#findByIdForUpdate}) để chống race với callback thanh toán đang
 * chạy song song (UC-01): chỉ một bên được chuyển sang EXPIRED.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BookingExpiryService {

    private final BookingRepository bookingRepository;
    private final BookingSlotHoldRepository slotHoldRepository;
    private final ExperienceSlotRepository experienceSlotRepository;
    private final TourSlotRepository tourSlotRepository;
    private final UserVoucherRepository userVoucherRepository;
    private final BookingInvitationService invitationService;

    /**
     * Nếu Booking đã quá hạn thanh toán ⇒ chuyển sang EXPIRED + giải phóng slot.
     *
     * <p>⚠️ Chạy trong {@link Propagation#REQUIRES_NEW} ⇒ được COMMIT ĐỘC LẬP với transaction
     * của caller. Caller thường ném {@code AppException} ngay sau khi gọi ⇒ nếu dùng
     * {@code REQUIRED} thì toàn bộ thay đổi bị rollback ⇒ slot vẫn bị giữ ⇒ overselling.
     *
     * @return true nếu Booking vừa được chuyển sang EXPIRED
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean expireIfNeeded(Long bookingId) {
        Booking booking = bookingRepository.findByIdForUpdate(bookingId).orElse(null);
        if (booking == null) {
            return false;
        }
        if (booking.getStatus() != BookingStatus.PENDING_PAYMENT) {
            return false;
        }
        if (!booking.isDeadlinePassed(Instant.now())) {
            return false;
        }
        expireAndRelease(booking);
        return true;
    }

    /**
     * Đánh dấu hết hạn và giải phóng slot — chạy trong transaction HIỆN TẠI của caller.
     *
     * <p>Dùng cho các luồng hủy/expire mà KHÔNG ném lỗi sau đó (nên không cần transaction
     * riêng). Luồng cần commit độc lập thì dùng {@link #expireIfNeeded(Long)}.
     */
    public void expireAndReleaseInCurrentTransaction(Booking booking) {
        expireAndRelease(booking);
    }

    /**
     * Đánh dấu hết hạn và giải phóng slot (trong transaction hiện tại của lời gọi này).
     */
    private void expireAndRelease(Booking booking) {
        booking.expire();
        bookingRepository.save(booking);
        releaseSlots(booking);
        releaseVoucherIfApplied(booking);
        // Lời mời chưa sử dụng cũng bị vô hiệu hóa khi booking hết hạn thanh toán.
        invitationService.revokeAllForBooking(booking.getId());
    }

    /**
     * Giải phóng các slot đã giữ — đúng một lần nhờ cờ {@code released}.
     *
     * <p>⚠️ Gom ID slot TRƯỚC rồi mới gọi bulk UPDATE:
     * <ul>
     *   <li>Bulk UPDATE có thể {@code clear} PersistenceContext ⇒ entity {@code Booking} đang
     *       quản lý sẽ bị detach ⇒ {@code BookingResponse.fromEntity(booking)} ném
     *       {@code LazyInitializationException} khi truy cập {@code booking.getSlotHolds()}.</li>
     *   <li>Gom ID trước còn giúp tránh truy cập lazy {@code hold.getExperienceSlot()}
     *       sau khi bulk update đã làm thay đổi trạng thái của các entity liên quan.</li>
     * </ul>
     */
    public void releaseSlots(Booking booking) {
        List<BookingSlotHold> holds = slotHoldRepository.findByBooking_Id(booking.getId());
        if (holds.isEmpty()) {
            return;
        }

        // Gom ID slot cần giải phóng + đánh dấu hold TRƯỚC khi chạy bulk UPDATE.
        List<Long> slotIds = new ArrayList<>();
        Map<Long, Integer> tourSlotCounts = new LinkedHashMap<>();
        for (BookingSlotHold hold : holds) {
            if (!hold.markReleased()) {
                // Đã giải phóng trước đó — bỏ qua để không cộng/trừ sai số chỗ.
                continue;
            }
            slotHoldRepository.save(hold);
            int count = Math.max(1, hold.getSlotCount());
            if (hold.getTourSlot() != null) {
                // (CON-03 / Batch 0.4.2) Gom theo TỪNG HOLD: một booking có thể giữ nhiều
                // hold trên các slot khác nhau, mỗi hold giữ số chỗ RIÊNG.
                tourSlotCounts.merge(hold.getTourSlot().getId(), count, Integer::sum);
            } else if (hold.getExperienceSlot() != null) {
                slotIds.add(hold.getExperienceSlot().getId());
            }
        }

        // Bulk UPDATE sau khi đã thu thập xong ID ⇒ PersistenceContext không bị clear
        // giữa chừng ⇒ lazy collection của Booking vẫn khởi tạo được trong transaction.
        for (Long slotId : slotIds) {
            experienceSlotRepository.atomicReleaseSlot(slotId);
        }
        for (Map.Entry<Long, Integer> entry : tourSlotCounts.entrySet()) {
            int released = tourSlotRepository.atomicReleaseSlots(entry.getKey(), entry.getValue());
            if (released == 0) {
                // (CON-03 / Batch 0.4.2) `bookedCount` nhỏ hơn số chỗ cần trả ⇒ KHÔNG
                // giảm (để không thành âm). Cảnh báo để điều tra dữ liệu lệch.
                log.warn("Giải phóng slot {} không đủ số chỗ đã giữ (cần {}) — bỏ qua để tránh âm",
                        entry.getKey(), entry.getValue());
            }
        }
    }

    /**
     * Hoàn trả voucher về trạng thái AVAILABLE nếu booking áp dụng voucher bị hủy hoặc hết hạn.
     *
     * <p>Khoá bi quan bản ghi voucher và kiểm tra {@code usedOrderReference} trùng khớp với
     * {@code bookingCode} để tránh race condition hoàn ngược voucher đang thuộc về đơn mới.
     */
    public void releaseVoucherIfApplied(Booking booking) {
        if (booking.getAppliedVoucherCode() != null && !booking.getAppliedVoucherCode().isBlank()) {
            userVoucherRepository.findByUserVoucherCodeForUpdate(booking.getAppliedVoucherCode())
                    .or(() -> userVoucherRepository.findByUserVoucherCode(booking.getAppliedVoucherCode()))
                    .filter(uv -> uv.getStatus() == UserVoucherStatus.USED)
                    .filter(uv -> uv.getUsedOrderReference() == null
                            || uv.getUsedOrderReference().equals(booking.getBookingCode()))
                    .ifPresent(uv -> {
                        uv.setStatus(UserVoucherStatus.AVAILABLE);
                        uv.setUsedAt(null);
                        uv.setUsedOrderReference(null);
                        userVoucherRepository.save(uv);
                        log.info("Đã hoàn lại voucher {} về AVAILABLE cho user {} do booking {} bị hủy/hết hạn",
                                uv.getUserVoucherCode(), uv.getUserId(), booking.getBookingCode());
                    });
        }
    }
}
