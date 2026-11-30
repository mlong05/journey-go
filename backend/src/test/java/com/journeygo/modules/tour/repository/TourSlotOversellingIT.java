package com.journeygo.modules.tour.repository;

import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.support.IntegrationTestBase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
class TourSlotOversellingIT extends IntegrationTestBase {

    @Autowired
    private TourSlotRepository tourSlotRepository;

    @Autowired
    private TourRepository tourRepository;

    @Autowired
    private UserRepository userRepository;

    private Tour tour;

    @BeforeEach
    @Transactional
    void setUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        User provider = userRepository.save(User.builder()
                .email("it-provider-" + suffix + "@example.com")
                .fullName("IT Provider")
                .build());
        tour = tourRepository.save(Tour.builder()
                .title("IT Tour " + suffix)
                .durationDays(1)
                .createdBy(provider)
                .build());
    }

    @Test
    @DisplayName("3.1 - 20 luong dat cho SONG SONG tren slot 10 cho, khong bao gio oversell")
    void concurrentReservationsNeverExceedCapacity() throws Exception {
        final int capacity = 10;
        final int threads = 20;

        TourSlot slot = tourSlotRepository.save(TourSlot.builder()
                .tour(tour)
                .slotDate(LocalDate.now().plusDays(30))
                .capacity(capacity)
                .bookedCount(0)
                .status(TourSlotStatus.OPEN)
                .build());
        final Long slotId = slot.getId();

        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger success = new AtomicInteger(0);
        AtomicInteger rejected = new AtomicInteger(0);

        try {
            for (int i = 0; i < threads; i++) {
                pool.submit(() -> {
                    try {
                        start.await();
                        int updated = reserveInNewTransaction(slotId);
                        if (updated == 1) {
                            success.incrementAndGet();
                        } else {
                            rejected.incrementAndGet();
                        }
                    } catch (Exception ex) {
                        rejected.incrementAndGet();
                    }
                });
            }
            start.countDown();
            pool.shutdown();
            assertTrue(pool.awaitTermination(2, TimeUnit.MINUTES), "Cac luong dat cho phai ket thuc");
        } finally {
            pool.shutdownNow();
        }

        assertEquals(capacity, success.get(), "So lan giu cho thanh cong phai dung bang suc chua");
        assertEquals(threads - capacity, rejected.get(), "Cac luong con lai phai bi tu choi");

        int finalBooked = tourSlotRepository.findById(slotId).orElseThrow().getBookedCount();
        assertEquals(capacity, finalBooked, "booked_count cuoi cung khong duoc vuot qua capacity");
    }

    private int reserveInNewTransaction(Long slotId) {
        return transactionTemplate.execute(status ->
                tourSlotRepository.atomicReserveSlots(slotId, 1));
    }

    @Autowired
    private org.springframework.transaction.support.TransactionTemplate transactionTemplate;
}
