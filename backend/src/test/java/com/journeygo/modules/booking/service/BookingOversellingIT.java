package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.CreateBookingRequest;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourDepartureDate;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.TourPrice;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.repository.TourPriceRepository;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.support.IntegrationTestBase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Phase 3.1 — kiem thu TICH HOP chong OVERSELLING o tang NGHIEP VU (BookingService)
 * tren PostgreSQL that (Testcontainers).
 *
 * <p>Kich ban: tour co suc chua 5 cho, 12 du khach khac nhau dat cung 1 ngay, chay
 * SONG SONG. Ket qua mong doi:
 * <ul>
 *   <li>Dung 5 don duoc tao (khong don nao vuot suc chua).</li>
 *   <li>{@code booked_count} cuoi cung = 5 (khong co overselling).</li>
 *   <li>7 du khach con lai nhan loi {@code BOOKING_SLOT_FULL}.</li>
 * </ul>
 *
 * <p>Day la bai test quan trong nhat cua Batch 0.4 (CON-01) vi no kiem tra TOAN BO
 * chuoi: khoa pessimistic → cap nhat nguyen tu → rollback transaction khi het cho.
 */
@SpringBootTest
class BookingOversellingIT extends IntegrationTestBase {

    @Autowired
    private BookingService bookingService;

    @Autowired
    private TourRepository tourRepository;

    @Autowired
    private TourPriceRepository tourPriceRepository;

    @Autowired
    private TourSlotRepository tourSlotRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TransactionTemplate transactionTemplate;

    private Tour tour;
    private Long slotId;
    private final LocalDate experienceDate = LocalDate.now().plusDays(30);

    @BeforeEach
    void setUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);

        User provider = userRepository.save(User.builder()
                .email("it-booking-provider-" + suffix + "@example.com")
                .fullName("IT Provider")
                .build());

        tour = tourRepository.save(Tour.builder()
                .title("IT Booking Tour " + suffix)
                .tourFormat(TourFormat.DAY_TRIP)
                .durationDays(1)
                .status(TourStatus.PUBLISHED)
                .approved(true)
                .maxGuestsPerSlot(5)
                .createdBy(provider)
                .build());

        // Bang gia + ngay khoi hanh phai gan FK tour_id ⇒ tao SAU khi tour da co id.
        tourPriceRepository.save(TourPrice.builder()
                .tour(tour)
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("500000"))
                .countsTowardSlot(true)
                .build());

        TourDepartureDate departure = new TourDepartureDate();
        departure.setTour(tour);
        departure.setDepartureDate(experienceDate);
        tour.getDepartureDates().add(departure);
        tourRepository.save(tour);

        TourSlot slot = tourSlotRepository.save(TourSlot.builder()
                .tour(tour)
                .slotDate(experienceDate)
                .capacity(5)
                .bookedCount(0)
                .status(TourSlotStatus.OPEN)
                .build());
        slotId = slot.getId();
    }

    @Test
    @DisplayName("3.1 - 12 du khach dat SONG SANG tren slot 5 cho => dung 5 don, khong oversell")
    void concurrentBookingsNeverExceedCapacity() throws Exception {
        final int capacity = 5;
        final int tourists = 12;

        // Tao 12 du khach (moi nguoi 1 email rieng — chong trung email trong nhom).
        List<Long> touristIds = new ArrayList<>();
        for (int i = 0; i < tourists; i++) {
            String suffix = UUID.randomUUID().toString().substring(0, 8);
            User tourist = userRepository.save(User.builder()
                    .email("it-tourist-" + suffix + "@example.com")
                    .fullName("IT Tourist " + i)
                    .build());
            touristIds.add(tourist.getId());
        }

        ExecutorService pool = Executors.newFixedThreadPool(tourists);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger created = new AtomicInteger(0);
        AtomicInteger full = new AtomicInteger(0);
        AtomicInteger otherErrors = new AtomicInteger(0);

        try {
            for (Long touristId : touristIds) {
                pool.submit(() -> {
                    try {
                        start.await();
                        boolean ok = transactionTemplate.execute(status ->
                                bookingService.createBooking(requestFor(touristId), touristId) != null);
                        if (Boolean.TRUE.equals(ok)) {
                            created.incrementAndGet();
                        }
                    } catch (AppException ex) {
                        if (ex.getErrorCode() == ErrorCode.BOOKING_SLOT_FULL) {
                            full.incrementAndGet();
                        } else {
                            otherErrors.incrementAndGet();
                        }
                    } catch (Exception ex) {
                        otherErrors.incrementAndGet();
                    }
                });
            }
            start.countDown();
            pool.shutdown();
            assertTrue(pool.awaitTermination(3, TimeUnit.MINUTES), "Cac luong dat tour phai ket thuc");
        } finally {
            pool.shutdownNow();
        }

        assertEquals(0, otherErrors.get(), "Khong duoc co loi ngoai y dung (chao slot hoac loi ky thuat)");
        assertEquals(capacity, created.get(), "Dinh so don duoc tao phai bang dung suc chua");
        assertEquals(tourists - capacity, full.get(), "Cac du khach con lai phai nhan loi het cho");

        int finalBooked = tourSlotRepository.findById(slotId).orElseThrow().getBookedCount();
        assertEquals(capacity, finalBooked,
                "booked_count cuoi cung phai bang 5 — tuyet doi khong vuot qua capacity");
    }

    private CreateBookingRequest requestFor(Long touristId) {
        return new CreateBookingRequest(
                tour.getTourId(),
                experienceDate,
                List.of(new CreateBookingRequest.PassengerRequest(
                        "Khach " + touristId,
                        LocalDate.of(1992, 1, 1),
                        "MALE",
                        "passenger-" + touristId + "-" + UUID.randomUUID() + "@test.com",
                        GuestType.ADULT,
                        String.format("079192%06d", Math.abs(touristId) % 1_000_000))),
                null,
                null);
    }
}
