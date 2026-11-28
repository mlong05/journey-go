package com.journeygo.modules.tour.repository;

import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Batch 0.4.1 + 0.4.2 (CON-01 / CON-03) — kiểm thử TÍCH HỢP các câu UPDATE nguyên tử
 * trên {@code tour_slots} chạy thật trên PostgreSQL.
 *
 * <p>Mục tiêu: bảo đảm JPQL hợp lệ và hành vi đúng:
 * <ul>
 *   <li>{@code atomicReserveSlots} không bao giờ vượt quá {@code capacity} (chống overselling).</li>
 *   <li>{@code atomicReleaseSlots} KHÔNG BAO GIỜ làm {@code booked_count} âm.</li>
 *   <li>{@code updateStatusOnly} / {@code updateCapacityOnly} KHÔNG đụng {@code booked_count}
 *       (nguyên nhân gốc của CON-01).</li>
 * </ul>
 *
 * <p>⚠️ CI dựng PostgreSQL TRẮNG ⇒ test tự tạo dữ liệu và {@code @Transactional} để rollback.
 */
@SpringBootTest
@ActiveProfiles("dev")
class TourSlotRepositoryConcurrencyTest {

    @Autowired
    private TourSlotRepository tourSlotRepository;

    @Autowired
    private TourRepository tourRepository;

    @Autowired
    private UserRepository userRepository;

    @PersistenceContext
    private EntityManager entityManager;

    private Tour tour;

    @BeforeEach
    @Transactional
    void setUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        User provider = userRepository.save(User.builder()
                .email("slot-provider-" + suffix + "@example.com")
                .fullName("Slot Provider")
                .build());
        tour = tourRepository.save(Tour.builder()
                .title("Slot Tour " + suffix)
                .durationDays(1)
                .createdBy(provider)
                .build());
        entityManager.flush();
    }

    private TourSlot newSlot(int capacity, int bookedCount) {
        return newSlot(capacity, bookedCount, LocalDate.now().plusDays(30));
    }

    private TourSlot newSlot(int capacity, int bookedCount, LocalDate slotDate) {
        TourSlot slot = tourSlotRepository.save(TourSlot.builder()
                .tour(tour)
                .slotDate(slotDate)
                .capacity(capacity)
                .bookedCount(bookedCount)
                .status(TourSlotStatus.OPEN)
                .build());
        entityManager.flush();
        return slot;
    }

    private int bookedCountOf(TourSlot slot) {
        entityManager.clear();
        return tourSlotRepository.findById(slot.getId()).orElseThrow().getBookedCount();
    }

    @Test
    @Transactional
    @DisplayName("0.4.2 - atomicReserveSlots chỉ giữ chỗ khi còn đủ sức chứa (chống overselling)")
    void atomicReserveSlots_neverExceedsCapacity() {
        TourSlot slot = newSlot(10, 0);

        assertEquals(1, tourSlotRepository.atomicReserveSlots(slot.getId(), 6));
        assertEquals(6, bookedCountOf(slot));

        // Còn 4 chỗ ⇒ giữ thêm 4 được, giữ thêm 5 thì KHÔNG.
        assertEquals(1, tourSlotRepository.atomicReserveSlots(slot.getId(), 4));
        assertEquals(10, bookedCountOf(slot));

        assertEquals(0, tourSlotRepository.atomicReserveSlots(slot.getId(), 1));
        assertEquals(10, bookedCountOf(slot));
    }

    @Test
    @Transactional
    @DisplayName("0.4.2 - atomicReleaseSlots KHÔNG làm booked_count âm (CON-03)")
    void atomicReleaseSlots_neverGoesNegative() {
        TourSlot slot = newSlot(10, 1);

        // Giải phóng 3 chỗ trong khi chỉ giữ 1 ⇒ phải KHÔNG giảm (trả về 0).
        assertEquals(0, tourSlotRepository.atomicReleaseSlots(slot.getId(), 3));
        assertEquals(1, bookedCountOf(slot));

        // Giải phóng đúng số chỗ đã giữ ⇒ thành công.
        assertEquals(1, tourSlotRepository.atomicReleaseSlots(slot.getId(), 1));
        assertEquals(0, bookedCountOf(slot));

        // Đã về 0 ⇒ giải phóng thêm không được làm âm.
        assertEquals(0, tourSlotRepository.atomicReleaseSlots(slot.getId(), 1));
        assertEquals(0, bookedCountOf(slot));
    }

    @Test
    @Transactional
    @DisplayName("0.4.2 - giữ + trả cân bằng: booked_count trở về đúng giá trị ban đầu")
    void reserveThenRelease_isBalanced() {
        TourSlot slot = newSlot(20, 0);

        assertEquals(1, tourSlotRepository.atomicReserveSlots(slot.getId(), 5));
        assertEquals(1, tourSlotRepository.atomicReleaseSlots(slot.getId(), 5));
        assertEquals(0, bookedCountOf(slot));
    }

    @Test
    @Transactional
    @DisplayName("0.4.1 - updateStatusOnly KHÔNG ghi đè booked_count (CON-01)")
    void updateStatusOnly_doesNotTouchBookedCount() {
        TourSlot slot = newSlot(10, 7);

        tourSlotRepository.updateStatusOnly(slot.getId(), TourSlotStatus.CLOSED);

        entityManager.clear();
        TourSlot reloaded = tourSlotRepository.findById(slot.getId()).orElseThrow();
        assertEquals(TourSlotStatus.CLOSED, reloaded.getStatus());
        assertEquals(7, reloaded.getBookedCount(), "booked_count phải được giữ nguyên");
    }

    @Test
    @Transactional
    @DisplayName("0.4.1 - updateCapacityOnly KHÔNG ghi đè booked_count (CON-01)")
    void updateCapacityOnly_doesNotTouchBookedCount() {
        TourSlot slot = newSlot(10, 4);

        tourSlotRepository.updateCapacityOnly(slot.getId(), 25);

        entityManager.clear();
        TourSlot reloaded = tourSlotRepository.findById(slot.getId()).orElseThrow();
        assertEquals(25, reloaded.getCapacity());
        assertEquals(4, reloaded.getBookedCount(), "booked_count phải được giữ nguyên");
    }

    @Test
    @Transactional
    @DisplayName("0.4.3 - findByTour_TourIdForUpdateOrderByIdAsc trả slot theo id TĂNG DẦN")
    void findByTour_TourIdForUpdateOrderByIdAsc_isAscending() {
        TourSlot a = newSlot(10, 0, LocalDate.now().plusDays(30));
        TourSlot b = newSlot(10, 0, LocalDate.now().plusDays(31));
        TourSlot c = newSlot(10, 0, LocalDate.now().plusDays(32));

        var locked = tourSlotRepository.findByTour_TourIdForUpdateOrderByIdAsc(tour.getTourId());

        assertNotNull(locked);
        assertTrue(locked.size() >= 3);
        long prev = Long.MIN_VALUE;
        for (TourSlot s : locked) {
            assertTrue(s.getId() > prev, "slot phải được sắp xếp theo id TĂNG DẦN");
            prev = s.getId();
        }
        assertTrue(locked.stream().anyMatch(s -> s.getId().equals(a.getId())));
        assertTrue(locked.stream().anyMatch(s -> s.getId().equals(b.getId())));
        assertTrue(locked.stream().anyMatch(s -> s.getId().equals(c.getId())));
    }
}
