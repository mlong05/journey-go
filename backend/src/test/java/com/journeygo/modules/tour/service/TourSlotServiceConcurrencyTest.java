package com.journeygo.modules.tour.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourDepartureDate;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Batch 0.4.1 (CON-01) — {@code TourSlotService.syncSlots} KHÔNG được ghi đè
 * {@code booked_count} khi Provider sửa giá / lịch tour đang PUBLISHED.
 *
 * <p>Trước Batch 0.4: {@code syncSlots} đọc slot KHÔNG khoá rồi {@code saveAll(entity)}
 * ⇒ Hibernate ghi đè cả {@code booked_count} bằng giá trị CŨ trong entity ⇒ mất cập
 * nhật số chỗ đã đặt (booking đang chờ thanh toán) ⇒ overselling.
 */
@ExtendWith(MockitoExtension.class)
class TourSlotServiceConcurrencyTest {

    @Mock private TourSlotRepository slotRepository;

    @InjectMocks private TourSlotService service;

    private static final LocalDate FUTURE = LocalDate.now().plusDays(7);
    private static final LocalDate FUTURE2 = LocalDate.now().plusDays(14);

    private Tour tour(int maxGuests, LocalDate... dates) {
        Tour tour = Tour.builder().tourId(1L).title("Tour A").maxGuestsPerSlot(maxGuests).build();
        tour.setDepartureDates(List.of(dates).stream()
                .map(d -> TourDepartureDate.builder().departureDate(d).build())
                .toList());
        return tour;
    }

    private TourSlot slot(long id, LocalDate date, int capacity, int booked, TourSlotStatus status) {
        return TourSlot.builder()
                .id(id).slotDate(date).capacity(capacity).bookedCount(booked).status(status).build();
    }

    @Test
    @DisplayName("0.4.1 - syncSlots dùng khoá pessimistic write theo id TĂNG DẦN")
    void syncSlots_locksAllSlotsInAscendingIdOrder() {
        Tour tour = tour(10, FUTURE);
        TourSlot a = slot(5L, FUTURE, 10, 0, TourSlotStatus.OPEN);
        TourSlot b = slot(9L, FUTURE2, 10, 0, TourSlotStatus.OPEN);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of(a, b));

        service.syncSlots(tour);

        // Phải khoá (không đọc thường) ⇒ không race với BookingService đang giữ chỗ.
        verify(slotRepository).findByTour_TourIdForUpdateOrderByIdAsc(1L);
        verify(slotRepository, never()).findByTour_TourIdOrderBySlotDateAsc(anyLong());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots KHÔNG ghi đè booked_count của slot đã có booking")
    void syncSlots_doesNotOverwriteBookedCount() {
        Tour tour = tour(20, FUTURE, FUTURE2);
        // Slot ngày FUTURE đã có 7 khách đặt; slot ngày FUTURE2 chưa có khách.
        TourSlot withBookings = slot(5L, FUTURE, 10, 7, TourSlotStatus.OPEN);
        TourSlot withoutBookings = slot(9L, FUTURE2, 10, 0, TourSlotStatus.OPEN);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L))
                .thenReturn(List.of(withBookings, withoutBookings));

        service.syncSlots(tour);

        // Không được dùng saveAll (ghi đè cả entity) cho slot đã có booking.
        verify(slotRepository, never()).saveAll(any());
        verify(slotRepository, never()).save(any(TourSlot.class));

        // Slot có booking: KHÔNG đổi capacity (giữ nguyên theo BR-05), không đụng booked_count.
        verify(slotRepository, never()).updateCapacityOnly(eq(5L), anyInt());

        // Slot chưa có booking: chỉ cập nhật cột capacity qua UPDATE có điều kiện.
        verify(slotRepository).updateCapacityOnly(9L, 20);

        // bookedCount trong entity KHÔNG bị mutate.
        assertEquals(7, withBookings.getBookedCount());
        assertEquals(0, withoutBookings.getBookedCount());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots đóng slot bằng UPDATE riêng cột status")
    void syncSlots_closesSlotViaTargetedUpdate() {
        // Tour không còn có ngày FUTURE ⇒ slot đó phải đóng.
        Tour tour = tour(10);
        TourSlot toClose = slot(5L, FUTURE, 10, 0, TourSlotStatus.OPEN);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of(toClose));

        service.syncSlots(tour);

        verify(slotRepository).updateStatusOnly(5L, TourSlotStatus.CLOSED);
        verify(slotRepository, never()).saveAll(any());
        // Entity trong bộ nhớ được đồng bộ để các lần đọc sau trong cùng transaction
        // thấy đúng trạng thái (bulk UPDATE không tự cập nhật PersistenceContext).
        assertEquals(TourSlotStatus.CLOSED, toClose.getStatus());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots mở lại slot đã đóng bằng UPDATE riêng cột status")
    void syncSlots_reopensClosedSlotViaTargetedUpdate() {
        Tour tour = tour(10, FUTURE);
        TourSlot closed = slot(5L, FUTURE, 10, 0, TourSlotStatus.CLOSED);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of(closed));

        service.syncSlots(tour);

        verify(slotRepository).updateStatusOnly(5L, TourSlotStatus.OPEN);
        verify(slotRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots chặn đóng slot đã có booking (BR-06)")
    void syncSlots_rejectsClosingSlotWithBookings() {
        Tour tour = tour(10);
        TourSlot toClose = slot(5L, FUTURE, 10, 3, TourSlotStatus.OPEN);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of(toClose));

        AppException ex = assertThrows(AppException.class, () -> service.syncSlots(tour));
        assertEquals(ErrorCode.TOUR_SLOT_HAS_BOOKINGS, ex.getErrorCode());
        verify(slotRepository, never()).updateStatusOnly(anyLong(), any());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots tạo slot mới với booked_count = 0")
    void syncSlots_createsNewSlotWithZeroBookedCount() {
        Tour tour = tour(15, FUTURE);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of());

        service.syncSlots(tour);

        ArgumentCaptor<TourSlot> captor = ArgumentCaptor.forClass(TourSlot.class);
        verify(slotRepository).save(captor.capture());
        TourSlot created = captor.getValue();
        assertEquals(0, created.getBookedCount());
        assertEquals(15, created.getCapacity());
        assertEquals(TourSlotStatus.OPEN, created.getStatus());
        assertEquals(FUTURE, created.getSlotDate());
    }

    @Test
    @DisplayName("0.4.1 - syncSlots khoá TRƯỚC rồi mới cập nhật (thứ tự thống nhất)")
    void syncSlots_locksBeforeMutating() {
        Tour tour = tour(10, FUTURE);
        TourSlot s = slot(5L, FUTURE, 5, 0, TourSlotStatus.OPEN);
        when(slotRepository.findByTour_TourIdForUpdateOrderByIdAsc(1L)).thenReturn(List.of(s));

        service.syncSlots(tour);

        InOrder order = inOrder(slotRepository);
        order.verify(slotRepository).findByTour_TourIdForUpdateOrderByIdAsc(1L);
        order.verify(slotRepository).updateCapacityOnly(5L, 10);
        assertTrue(true);
    }
}
