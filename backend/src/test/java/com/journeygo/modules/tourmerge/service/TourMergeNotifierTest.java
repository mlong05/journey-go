package com.journeygo.modules.tourmerge.service;

import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tourmerge.entity.TourMerge;
import com.journeygo.modules.tourmerge.entity.enums.TourMergeStatus;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Batch 2.8 — Thông báo cho vòng đời yêu cầu ghép tour.
 *
 * <p>Trước đây luồng ghép tour chạy "âm thầm": đối tác nhận yêu cầu không được
 * báo, Moderator duyệt xong 2 bên không được báo, du khách đã đặt tour không biết
 * giờ xuất phát / điểm tập trung đã đổi.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TourMergeNotifierTest {

    @Mock private NotificationPublisher notifications;
    @Mock private NotificationPublisher.Builder builder;
    @Mock private BookingPassengerRepository bookingPassengerRepository;

    private TourMergeNotifier notifier;

    @BeforeEach
    void setUp() {
        notifier = new TourMergeNotifier(notifications, bookingPassengerRepository);
        when(notifications.send(org.mockito.ArgumentMatchers.any())).thenReturn(builder);
        when(builder.to(org.mockito.ArgumentMatchers.anyLong())).thenReturn(builder);
        when(builder.title(org.mockito.ArgumentMatchers.anyString())).thenReturn(builder);
        when(builder.body(org.mockito.ArgumentMatchers.anyString())).thenReturn(builder);
        when(builder.link(org.mockito.ArgumentMatchers.anyString())).thenReturn(builder);
        when(builder.ref(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn(builder);
    }

    private TourMerge merge(TourMergeStatus status) {
        User host = User.builder().id(1L).fullName("Công ty A").build();
        User guest = User.builder().id(2L).fullName("Công ty B").build();
        TourSlot hostSlot = TourSlot.builder().id(10L)
                .tour(Tour.builder().tourId(100L).title("Tour A").createdBy(host).build())
                .slotDate(LocalDate.now()).build();
        TourSlot guestSlot = TourSlot.builder().id(20L)
                .tour(Tour.builder().tourId(200L).title("Tour B").createdBy(guest).build())
                .slotDate(LocalDate.now()).build();
        return TourMerge.builder()
                .id(55L)
                .hostSlot(hostSlot)
                .guestSlot(guestSlot)
                .initiatorProvider(host)
                .targetProvider(guest)
                .departureDate(LocalDate.now().plusDays(3))
                .mergedDepartureTime(LocalTime.of(8, 0))
                .mergedMeetingPoint("Bến Ninh Kiều")
                .mergedCapacity(20)
                .status(status)
                .build();
    }

    @Test
    @DisplayName("Yêu cầu mới ⇒ báo cho đối tác NHẬN yêu cầu")
    void newRequest_notifiesTarget() {
        TourMerge merge = merge(TourMergeStatus.PENDING_PROVIDER);

        notifier.notifyTargetOfNewRequest(merge, merge.getInitiatorProvider());

        verify(builder).to(2L);
        verify(builder).publish();
    }

    @Test
    @DisplayName("Xác nhận ở tầng đối tác ⇒ báo cho CẢ HAI bên")
    void confirm_notifiesBothProviders() {
        TourMerge merge = merge(TourMergeStatus.PENDING_MOD);

        notifier.notifyMergeStatusChange(merge, merge.getTargetProvider());

        verify(builder).to(1L);
        verify(builder).to(2L);
        verify(builder).publish();
    }

    @Test
    @DisplayName("Moderator duyệt ⇒ báo cho 2 đối tác VÀ cho du khách đã đặt tour")
    void approve_notifiesProvidersAndTourists() {
        BookingPassenger passenger = BookingPassenger.builder().id(1L).linkedUserId(77L).build();
        when(bookingPassengerRepository.findAttendingPassengersByTourSlotIds(anyList(), anyList(), anyList()))
                .thenReturn(List.<Object[]>of(new Object[]{passenger, "JGC-001", 100L, "Tour A", 1L, 10L}));

        TourMerge merge = merge(TourMergeStatus.APPROVED);

        notifier.notifyMergeApproved(merge, merge.getTargetProvider());

        verify(builder).to(1L);
        verify(builder).to(2L);
        verify(builder).to(77L);
        verify(builder, org.mockito.Mockito.atLeast(2)).publish();
    }

    @Test
    @DisplayName("Không có hành khách đã liên kết tài khoản ⇒ không gửi thông báo cho du khách")
    void approve_noTourists_noTouristNotification() {
        when(bookingPassengerRepository.findAttendingPassengersByTourSlotIds(anyList(), anyList(), anyList()))
                .thenReturn(List.<Object[]>of());

        TourMerge merge = merge(TourMergeStatus.APPROVED);

        notifier.notifyMergeApproved(merge, merge.getTargetProvider());

        // Chỉ 1 lần publish (cho 2 đối tác) — không có lần publish cho du khách.
        verify(builder).publish();
    }

    @Test
    @DisplayName("Hủy yêu cầu ⇒ báo cho cả hai bên")
    void cancel_notifiesBothProviders() {
        TourMerge merge = merge(TourMergeStatus.CANCELLED);

        notifier.notifyMergeCancelled(merge);

        verify(builder).to(1L);
        verify(builder).to(2L);
        verify(builder).publish();
    }

    @Test
    @DisplayName("Moderator từ chối ⇒ báo cho cả hai bên")
    void moderatorReject_notifiesBothProviders() {
        TourMerge merge = merge(TourMergeStatus.REJECTED);

        notifier.notifyModeratorRejection(merge, merge.getTargetProvider());

        verify(builder).to(1L);
        verify(builder).to(2L);
        verify(builder).publish();
    }
}
