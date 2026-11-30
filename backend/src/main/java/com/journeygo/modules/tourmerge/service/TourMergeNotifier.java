package com.journeygo.modules.tourmerge.service;

import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.notification.entity.enums.NotificationType;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.tourmerge.entity.TourMerge;
import com.journeygo.modules.tourmerge.entity.enums.TourMergeStatus;
import com.journeygo.modules.user.entity.User;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Gửi thông báo cho vòng đời yêu cầu ghép tour (Batch 2.8).
 *
 * <p>Trước đây luồng ghép tour chạy "âm thầm": đối tác gửi yêu cầu, đối tác kia
 * không hề biết mình có yêu cầu đang chờ; Moderator duyệt xong thì 2 bên cũng
 * không nhận được thông báo; du khách đã đặt tour không biết giờ xuất phát /
 * điểm tập trung đã thay đổi.
 *
 * <p>Tách thành component riêng để {@link TourMergeService} không bị dài và để
 * test được độc lập.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TourMergeNotifier {

    /** Booking đang tham gia ⇒ du khách vẫn đi chuyến ghép. */
    private static final List<BookingStatus> ATTENDING_STATUSES = List.of(
            BookingStatus.CONFIRMED, BookingStatus.COMPLETED);

    /** Yêu cầu hoàn tiền đã được duyệt ⇒ du khách không còn đi chuyến ghép. */
    private static final List<RefundStatus> REFUNDED_OUT_STATUSES = List.of(
            RefundStatus.APPROVED,
            RefundStatus.VNPAY_PROCESSING,
            RefundStatus.MANUAL_TRANSFER_PENDING,
            RefundStatus.REFUND_PROCESSING,
            RefundStatus.REFUNDED);

    private final NotificationPublisher notifications;
    private final BookingPassengerRepository bookingPassengerRepository;

    /**
     * Báo cho đối tác NHẬN yêu cầu ghép (không báo lại người gửi).
     */
    public void notifyTargetOfNewRequest(TourMerge merge, User initiator) {
        User target = merge.getTargetProvider();
        if (target == null) {
            return;
        }
        notifications.send(NotificationType.TOUR_MERGE_REQUESTED)
                .to(target.getId())
                .title("Có yêu cầu ghép tour mới")
                .body(providerName(initiator) + " đề nghị ghép chuyến "
                        + formatDate(merge.getDepartureDate())
                        + ". Bạn cần xác nhận để chuyển sang hàng chờ duyệt.")
                .link("/provider/tour-merges")
                .ref("TOUR_MERGE", merge.getId())
                .publish();
    }

    /**
     * Xác nhận / từ chối ở tầng đối tác — báo cho cả hai bên.
     */
    public void notifyMergeStatusChange(TourMerge merge, User actor) {
        boolean confirmed = merge.getStatus() == TourMergeStatus.PENDING_MOD;
        notifications.send(confirmed
                        ? NotificationType.TOUR_MERGE_CONFIRMED
                        : NotificationType.TOUR_MERGE_REJECTED)
                .to(userIdOf(merge.getInitiatorProvider()))
                .to(userIdOf(merge.getTargetProvider()))
                .title(confirmed ? "Yêu cầu ghép tour đã được xác nhận" : "Yêu cầu ghép tour bị từ chối")
                .body(confirmed
                        ? "Yêu cầu ghép chuyến " + formatDate(merge.getDepartureDate())
                                + " đã được xác nhận và đang chờ duyệt."
                        : "Yêu cầu ghép chuyến " + formatDate(merge.getDepartureDate())
                                + " đã bị từ chối" + reasonSuffix(merge.getRejectReason()) + ".")
                .link("/provider/tour-merges")
                .ref("TOUR_MERGE", merge.getId())
                .publish();
    }

    /**
     * Moderator từ chối — báo cho cả hai bên.
     */
    public void notifyModeratorRejection(TourMerge merge, User moderator) {
        notifications.send(NotificationType.TOUR_MERGE_REJECTED)
                .to(userIdOf(merge.getInitiatorProvider()))
                .to(userIdOf(merge.getTargetProvider()))
                .title("Yêu cầu ghép tour bị từ chối")
                .body("Yêu cầu ghép chuyến " + formatDate(merge.getDepartureDate())
                        + " đã bị từ chối" + reasonSuffix(merge.getRejectReason()) + ".")
                .link("/provider/tour-merges")
                .ref("TOUR_MERGE", merge.getId())
                .publish();
    }

    /**
     * Moderator duyệt — báo cho cả hai bên VÀ cho du khách đã đặt tour.
     */
    public void notifyMergeApproved(TourMerge merge, User moderator) {
        String time = merge.getMergedDepartureTime() != null
                ? merge.getMergedDepartureTime().toString()
                : null;

        notifications.send(NotificationType.TOUR_MERGE_APPROVED)
                .to(userIdOf(merge.getInitiatorProvider()))
                .to(userIdOf(merge.getTargetProvider()))
                .title("Yêu cầu ghép tour đã được duyệt")
                .body("Chuyến ghép ngày " + formatDate(merge.getDepartureDate())
                        + (time != null ? " lúc " + time : "")
                        + " đã được duyệt. Điểm tập trung: " + merge.getMergedMeetingPoint() + ".")
                .link("/provider/tour-merges")
                .ref("TOUR_MERGE", merge.getId())
                .publish();

        notifyBookedTourists(merge, time);
    }
    /**
     * Báo cho du khách đã đặt tour của 2 slot được ghép.
     */
    private void notifyBookedTourists(TourMerge merge, String time) {
        Set<Long> slotIds = new LinkedHashSet<>();
        if (merge.getHostSlot() != null) {
            slotIds.add(merge.getHostSlot().getId());
        }
        if (merge.getGuestSlot() != null) {
            slotIds.add(merge.getGuestSlot().getId());
        }
        if (slotIds.isEmpty()) {
            return;
        }

        Set<Long> touristIds;
        try {
            List<Object[]> rows = bookingPassengerRepository.findAttendingPassengersByTourSlotIds(
                    List.copyOf(slotIds), ATTENDING_STATUSES, REFUNDED_OUT_STATUSES);
            touristIds = new LinkedHashSet<>();
            for (Object[] row : rows) {
                BookingPassenger passenger = (BookingPassenger) row[0];
                if (passenger != null && passenger.getLinkedUserId() != null) {
                    touristIds.add(passenger.getLinkedUserId());
                }
            }
        } catch (Exception e) {
            log.warn("[TourMerge] Không lấy được danh sách khách đã đặt cho merge id={}: {}",
                    merge.getId(), e.getMessage());
            return;
        }

        if (touristIds.isEmpty()) {
            return;
        }

        NotificationPublisher.Builder builder = notifications.send(NotificationType.TOUR_MERGE_APPROVED)
                .title("Chuyến của bạn đã được ghép thành công")
                .body("Chuyến ngày " + formatDate(merge.getDepartureDate())
                        + (time != null ? " lúc " + time : "")
                        + " đã được ghép. Điểm tập trung mới: " + merge.getMergedMeetingPoint() + ".")
                .link("/my-tours")
                .ref("TOUR_MERGE", merge.getId());
        for (Long touristId : touristIds) {
            builder.to(touristId);
        }
        builder.publish();
    }

    /**
     * Hủy yêu cầu — báo cho cả hai bên.
     */
    public void notifyMergeCancelled(TourMerge merge) {
        notifications.send(NotificationType.TOUR_MERGE_CANCELLED)
                .to(userIdOf(merge.getInitiatorProvider()))
                .to(userIdOf(merge.getTargetProvider()))
                .title("Yêu cầu ghép tour đã bị hủy")
                .body("Yêu cầu ghép chuyến " + formatDate(merge.getDepartureDate())
                        + " đã bị hủy" + reasonSuffix(merge.getRejectReason()) + ".")
                .link("/provider/tour-merges")
                .ref("TOUR_MERGE", merge.getId())
                .publish();
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private static Long userIdOf(User user) {
        return user != null ? user.getId() : null;
    }

    private static String providerName(User user) {
        if (user == null) {
            return "Một đối tác";
        }
        String name = user.getFullName();
        return (name == null || name.isBlank()) ? "Một đối tác" : name;
    }

    private static String formatDate(LocalDate date) {
        return date != null ? date.toString() : "chuyến đi";
    }

    private static String reasonSuffix(String reason) {
        return (reason == null || reason.isBlank()) ? "" : ": " + reason.trim();
    }
}
