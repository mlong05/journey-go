package com.journeygo.modules.tourmerge.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.providerprofile.entity.ProviderProfile;
import com.journeygo.modules.providerprofile.repository.ProviderProfileRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.tourmerge.dto.request.CancelTourMergeRequest;
import com.journeygo.modules.tourmerge.dto.request.ConfirmTourMergeRequest;
import com.journeygo.modules.tourmerge.dto.request.CreateTourMergeRequest;
import com.journeygo.modules.tourmerge.dto.request.ReviewTourMergeRequest;
import com.journeygo.modules.tourmerge.dto.response.TourMergeValidationResponse.MatchedPrefixStop;
import com.journeygo.modules.tourmerge.entity.TourMerge;
import com.journeygo.modules.tourmerge.entity.enums.TourMergeStatus;
import com.journeygo.modules.tourmerge.repository.TourMergeRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TourMergeServiceTest {

    @Mock private TourMergeRepository tourMergeRepository;
    @Mock private TourSlotRepository tourSlotRepository;
    @Mock private TourMergeValidationService validationService;
    @Mock private BookingPassengerRepository bookingPassengerRepository;
    @Mock private ProviderProfileRepository providerProfileRepository;
    @Mock private UserRepository userRepository;
    @Mock private TourMergeNotifier notifier;

    @InjectMocks
    private TourMergeService service;

    private final LocalDate date = LocalDate.now().plusDays(4);

    private TourSlot slot(long slotId, long tourId, long ownerId, int booked) {
        User owner = User.builder().id(ownerId).email("p" + ownerId + "@test.com").build();
        Tour tour = Tour.builder()
                .tourId(tourId)
                .title("Tour " + tourId)
                .status(TourStatus.PUBLISHED)
                .createdBy(owner)
                .build();
        return TourSlot.builder()
                .id(slotId)
                .tour(tour)
                .slotDate(date)
                .capacity(15)
                .bookedCount(booked)
                .status(TourSlotStatus.OPEN)
                .build();
    }

    @Test
    void stateMachine_createConfirmApproveCancel() {
        TourSlot host = slot(20L, 100L, 1L, 5);
        TourSlot guest = slot(10L, 200L, 2L, 4);

        TourMerge pending = TourMerge.builder()
                .id(99L)
                .hostSlot(host)
                .guestSlot(guest)
                .initiatorProvider(host.getTour().getCreatedBy())
                .targetProvider(guest.getTour().getCreatedBy())
                .departureDate(date)
                .mergedDepartureTime(LocalTime.of(8, 0))
                .mergedMeetingPoint("Bến Ninh Kiều")
                .mergedCapacity(16)
                .status(TourMergeStatus.PENDING_PROVIDER)
                .build();

        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(host));
        when(tourSlotRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(guest));
        when(tourMergeRepository.findById(99L)).thenReturn(Optional.of(pending));
        when(tourMergeRepository.save(any(TourMerge.class))).thenAnswer(inv -> {
            TourMerge m = inv.getArgument(0);
            if (m.getId() == null) m.setId(99L);
            return m;
        });
        when(providerProfileRepository.findByUserIds(anyList())).thenReturn(List.of(
                ProviderProfile.builder().user(host.getTour().getCreatedBy()).providerName("Provider Host").build(),
                ProviderProfile.builder().user(guest.getTour().getCreatedBy()).providerName("Provider Guest").build()
        ));

        var created = service.createMergeRequest(new CreateTourMergeRequest(
                20L, 10L, LocalTime.of(8, 0), "Bến Ninh Kiều", 16, "Ghép chặng đầu"), 1L);
        assertEquals(TourMergeStatus.PENDING_PROVIDER, created.status());
        assertEquals(2L, created.targetProviderId());

        // (CON-02 / Batch 0.4.5) createMergeRequest khoá 2 slot theo id TĂNG DẦN.
        InOrder createOrder = inOrder(tourSlotRepository);
        createOrder.verify(tourSlotRepository).findByIdForUpdate(10L);
        createOrder.verify(tourSlotRepository).findByIdForUpdate(20L);

        when(tourMergeRepository.findByIdForUpdate(99L)).thenReturn(Optional.of(pending));
        var confirmed = service.confirmOrReject(99L, new ConfirmTourMergeRequest(true, null), 2L);
        assertEquals(TourMergeStatus.PENDING_MOD, confirmed.status());
        assertTrue(confirmed.targetConfirmed());

        // Mod approves -> locks min(10) then max(20)
        when(userRepository.findById(900L)).thenReturn(Optional.of(User.builder().id(900L).build()));

        var approved = service.reviewByMod(99L, new ReviewTourMergeRequest(true, null), 900L);
        assertEquals(TourMergeStatus.APPROVED, approved.status());

        InOrder inOrder = inOrder(tourSlotRepository);
        inOrder.verify(tourSlotRepository).findByIdForUpdate(10L);
        inOrder.verify(tourSlotRepository).findByIdForUpdate(20L);

        var cancelled = service.cancelMerge(99L, new CancelTourMergeRequest("Hủy ghép"), 1L, false);
        assertEquals(TourMergeStatus.CANCELLED, cancelled.status());
    }

    /**
     * Batch 0.4.5 (CON-02) — {@code createMergeRequest} khoá CẢ HAI slot theo id TĂNG DẦN
     * TRƯỚC khi insert ⇒ 2 slot không thể cùng lúc bị 2 yêu cầu ghép khác nhau chiếm,
     * và thứ tự khoá khớp với {@code BookingService} (không deadlock AB-BA).
     */
    @Test
    void createMergeRequest_locksBothSlotsInAscendingIdOrderBeforeInsert() {
        TourSlot host = slot(20L, 100L, 1L, 5);
        TourSlot guest = slot(10L, 200L, 2L, 4);

        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(host));
        when(tourSlotRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(guest));
        when(tourMergeRepository.save(any(TourMerge.class))).thenAnswer(inv -> {
            TourMerge m = inv.getArgument(0);
            if (m.getId() == null) m.setId(99L);
            return m;
        });
        when(providerProfileRepository.findByUserIds(anyList())).thenReturn(List.of(
                ProviderProfile.builder().user(host.getTour().getCreatedBy()).providerName("Provider Host").build(),
                ProviderProfile.builder().user(guest.getTour().getCreatedBy()).providerName("Provider Guest").build()
        ));

        service.createMergeRequest(new CreateTourMergeRequest(
                20L, 10L, LocalTime.of(8, 0), "Bến Ninh Kiều", 16, "Ghép chặng đầu"), 1L);

        InOrder order = inOrder(tourSlotRepository, tourMergeRepository);
        order.verify(tourSlotRepository).findByIdForUpdate(10L);
        order.verify(tourSlotRepository).findByIdForUpdate(20L);
        order.verify(tourMergeRepository).save(any(TourMerge.class));
    }

    /**
     * Batch 0.4.5 — nếu 1 trong 2 slot không tồn tại thì KHÔNG được tạo yêu cầu ghép.
     */
    @Test
    void createMergeRequest_failsWhenSlotMissing() {
        // Slot id=10 bị khoá trước (id nhỏ hơn) và không tồn tại ⇒ abort.
        when(tourSlotRepository.findByIdForUpdate(10L)).thenReturn(Optional.empty());

        AppException ex = assertThrows(AppException.class,
                () -> service.createMergeRequest(new CreateTourMergeRequest(
                        20L, 10L, LocalTime.of(8, 0), "Bến Ninh Kiều", 16, "Ghép"), 1L));

        assertEquals(ErrorCode.TOUR_MERGE_SLOT_NOT_OPEN, ex.getErrorCode());
        verify(tourMergeRepository, never()).save(any());
    }

    /**
     * Batch 0.4.3 — {@code reviewByMod} khoá slot TRƯỚC rồi mới khoá {@code TourMerge}
     * (thứ tự thống nhất toàn hệ thống).
     */
    @Test
    void reviewByMod_locksSlotsBeforeMerge() {
        TourSlot host = slot(20L, 100L, 1L, 5);
        TourSlot guest = slot(10L, 200L, 2L, 4);
        TourMerge pendingMod = TourMerge.builder()
                .id(55L)
                .hostSlot(host)
                .guestSlot(guest)
                .initiatorProvider(host.getTour().getCreatedBy())
                .targetProvider(guest.getTour().getCreatedBy())
                .mergedCapacity(16)
                .status(TourMergeStatus.PENDING_MOD)
                .build();

        when(tourMergeRepository.findById(55L)).thenReturn(Optional.of(pendingMod));
        when(tourMergeRepository.findByIdForUpdate(55L)).thenReturn(Optional.of(pendingMod));
        when(userRepository.findById(900L)).thenReturn(Optional.of(User.builder().id(900L).build()));
        when(tourSlotRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(guest));
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(host));
        when(tourMergeRepository.save(any(TourMerge.class))).thenAnswer(inv -> inv.getArgument(0));

        service.reviewByMod(55L, new ReviewTourMergeRequest(true, null), 900L);

        InOrder order = inOrder(tourSlotRepository, tourMergeRepository);
        order.verify(tourSlotRepository).findByIdForUpdate(10L);
        order.verify(tourSlotRepository).findByIdForUpdate(20L);
        order.verify(tourMergeRepository).findByIdForUpdate(55L);
    }

    @Test
    void reviewByMod_throwsCapacityExceededAndDoesNotApprove() {
        TourSlot host = slot(20L, 100L, 1L, 10);
        TourSlot guest = slot(10L, 200L, 2L, 8);
        TourMerge pendingMod = TourMerge.builder()
                .id(55L)
                .hostSlot(host)
                .guestSlot(guest)
                .initiatorProvider(host.getTour().getCreatedBy())
                .targetProvider(guest.getTour().getCreatedBy())
                .mergedCapacity(15)
                .status(TourMergeStatus.PENDING_MOD)
                .build();

        when(tourMergeRepository.findById(55L)).thenReturn(Optional.of(pendingMod));
        when(tourMergeRepository.findByIdForUpdate(55L)).thenReturn(Optional.of(pendingMod));
        when(userRepository.findById(900L)).thenReturn(Optional.of(User.builder().id(900L).build()));
        when(tourSlotRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(guest));
        when(tourSlotRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(host));
        doThrow(new AppException(ErrorCode.TOUR_MERGE_CAPACITY_EXCEEDED))
                .when(validationService).validateOrThrow(host, guest, 15, 55L);

        AppException ex = assertThrows(AppException.class,
                () -> service.reviewByMod(55L, new ReviewTourMergeRequest(true, null), 900L));
        assertEquals(ErrorCode.TOUR_MERGE_CAPACITY_EXCEEDED, ex.getErrorCode());
        assertEquals(TourMergeStatus.PENDING_MOD, pendingMod.getStatus());
        verify(tourMergeRepository, never()).save(any());
    }

    @Test
    void getPassengerManifest_tagsTourAndProviderAndMasksHostEmailForGuest() {
        TourSlot host = slot(20L, 100L, 1L, 1);
        TourSlot guest = slot(10L, 200L, 2L, 1);
        TourMerge merge = TourMerge.builder()
                .id(77L)
                .hostSlot(host)
                .guestSlot(guest)
                .initiatorProvider(host.getTour().getCreatedBy())
                .targetProvider(guest.getTour().getCreatedBy())
                .departureDate(date)
                .mergedDepartureTime(LocalTime.of(8, 0))
                .mergedMeetingPoint("Bến Ninh Kiều")
                .mergedCapacity(20)
                .status(TourMergeStatus.APPROVED)
                .build();

        when(tourMergeRepository.findById(77L)).thenReturn(Optional.of(merge));

        BookingPassenger pHost = BookingPassenger.builder()
                .id(1L).fullName("Nguyễn Văn A").email("vana@gmail.com")
                .guestType(GuestType.ADULT).countsTowardSlot(true).bookingCustomer(true).build();
        BookingPassenger pGuest = BookingPassenger.builder()
                .id(2L).fullName("Trần Thị B").email("thib@gmail.com")
                .guestType(GuestType.CHILD).countsTowardSlot(true).bookingCustomer(false).build();

        when(bookingPassengerRepository.findAttendingPassengersByTourSlotIds(eq(List.of(20L, 10L)), anyList(), anyList()))
                .thenReturn(List.of(
                        new Object[]{pHost, "JGC-001", 100L, "Tour Miền Tây A", 1L, 20L},
                        new Object[]{pGuest, "JGC-002", 200L, "Tour Miền Tây B", 2L, 10L}
                ));
        when(providerProfileRepository.findByUserIds(anyList())).thenReturn(List.of(
                ProviderProfile.builder().user(host.getTour().getCreatedBy()).providerName("Công ty A").build(),
                ProviderProfile.builder().user(guest.getTour().getCreatedBy()).providerName("Công ty B").build()
        ));

        var manifestForGuest = service.getPassengerManifest(77L, 2L, false);
        assertEquals(2, manifestForGuest.totalPassengers());
        assertEquals("HOST", manifestForGuest.passengers().get(0).slotRole());
        assertEquals("Tour Miền Tây A", manifestForGuest.passengers().get(0).originalTourName());
        assertEquals("Công ty A", manifestForGuest.passengers().get(0).providerName());
        assertEquals("va***@gmail.com", manifestForGuest.passengers().get(0).email());
        assertEquals("thib@gmail.com", manifestForGuest.passengers().get(1).email());
    }

    @Test
    void listEligibleOwnSlots_returnsFormattedSlots() {
        TourSlot mySlot = slot(10L, 100L, 1L, 5);
        mySlot.getTour().setDepartureTime("08:00 sáng");
        mySlot.getTour().setMeetingPoint("Bến Ninh Kiều");

        when(tourMergeRepository.findEligibleOwnSlots(eq(1L), any(LocalDate.class), eq(TourMergeStatus.ACTIVE_STATUSES)))
                .thenReturn(List.of(mySlot));

        var result = service.listEligibleOwnSlots(1L);
        assertEquals(1, result.size());
        assertEquals(10L, result.get(0).slotId());
        assertEquals(LocalTime.of(8, 0), result.get(0).parsedDepartureTime());
        assertEquals("Bến Ninh Kiều", result.get(0).meetingPoint());
    }

    @Test
    void listCandidateSlots_filtersValidAndSortsBestMatchFirst() {
        TourSlot mySlot = slot(10L, 100L, 1L, 5);
        TourSlot invalidCandidate = slot(20L, 200L, 2L, 4);
        TourSlot validCandidate = slot(30L, 300L, 3L, 6);
        validCandidate.getTour().setDepartureTime("08:15 sáng");

        when(tourSlotRepository.findById(10L)).thenReturn(Optional.of(mySlot));
        when(tourMergeRepository.findOpenUnmergedCandidateSlots(eq(date), eq(10L), eq(100L), eq(TourMergeStatus.ACTIVE_STATUSES)))
                .thenReturn(List.of(invalidCandidate, validCandidate));
        when(providerProfileRepository.findByUserIds(anyList())).thenReturn(List.of(
                ProviderProfile.builder().user(invalidCandidate.getTour().getCreatedBy()).providerName("Đối tác X").build(),
                ProviderProfile.builder().user(validCandidate.getTour().getCreatedBy()).providerName("Đối tác Y").build()
        ));

        when(validationService.evaluate(mySlot, invalidCandidate, null, null))
                .thenReturn(new TourMergeValidationService.ValidationResult(
                        false, List.of(), LocalTime.of(8, 0), null, 5, 4, 9, List.of()));
        when(validationService.evaluate(mySlot, validCandidate, null, null))
                .thenReturn(new TourMergeValidationService.ValidationResult(
                        true, List.of(), LocalTime.of(8, 0), LocalTime.of(8, 15), 5, 6, 11,
                        List.of(MatchedPrefixStop.builder().orderIndex(1).stopName("Bến Ninh Kiều").matchType("GPS").build())));

        var result = service.listCandidateSlots(10L, 1L);
        assertEquals(1, result.size());
        assertEquals(30L, result.get(0).slotId());
        assertEquals("Đối tác Y", result.get(0).providerName());
        assertEquals(15L, result.get(0).timeDiffMinutes());
        assertFalse(result.get(0).sameProvider());
    }

    @Test
    void listCandidateSlots_throwsForbiddenWhenNotOwner() {
        TourSlot otherSlot = slot(10L, 100L, 99L, 5);
        when(tourSlotRepository.findById(10L)).thenReturn(Optional.of(otherSlot));

        AppException ex = assertThrows(AppException.class, () -> service.listCandidateSlots(10L, 1L));
        assertEquals(ErrorCode.TOUR_MERGE_FORBIDDEN, ex.getErrorCode());
    }
}
