package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.support.IntegrationTestBase;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * BUG-DATA-01 — tour bị XOÁ MỀM không được làm sập / làm mất dữ liệu ở các luồng đọc Booking.
 *
 * <p>{@code Tour} có {@code @SQLRestriction("deleted = false")}. Hai hệ quả:
 * <ol>
 *   <li><b>Mất dữ liệu âm thầm:</b> mọi join vào {@code tours} (kể cả join do
 *       {@code @EntityGraph} sinh ra) trở thành INNER JOIN ⇒ booking của tour đã xoá
 *       mềm biến mất khỏi báo cáo xuất dữ liệu — mất cả dòng tài chính.</li>
 *   <li><b>Sập 500:</b> truy cập proxy lười {@code booking.getTour()} khi tour đã bị
 *       xoá mềm ném {@code EntityNotFoundException}.</li>
 * </ol>
 *
 * <p>Sau khi sửa: {@code LEFT JOIN FETCH} (giữ đủ dòng) + {@code @NotFound(IGNORE)}
 * (proxy trả {@code null} an toàn).
 */
@SpringBootTest
class SoftDeletedTourBookingReadIT extends IntegrationTestBase {

    @Autowired
    private BookingRepository bookingRepository;

    @Autowired
    private TourRepository tourRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private TransactionTemplate transactionTemplate;

    private Tour tour;
    private User tourist;
    private Booking booking;

    @BeforeEach
    void setUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);

        User provider = userRepository.save(User.builder()
                .email("softdel-provider-" + suffix + "@example.com")
                .fullName("Soft Delete Provider")
                .build());
        tourist = userRepository.save(User.builder()
                .email("softdel-tourist-" + suffix + "@example.com")
                .fullName("Soft Delete Tourist")
                .build());

        tour = tourRepository.save(Tour.builder()
                .title("Soft Deleted Tour " + suffix)
                .tourFormat(TourFormat.DAY_TRIP)
                .durationDays(1)
                .status(TourStatus.PUBLISHED)
                .approved(true)
                .maxGuestsPerSlot(10)
                .createdBy(provider)
                .build());

        booking = new Booking();
        booking.setBookingCode("SD" + suffix.toUpperCase());
        booking.setTour(tour);
        booking.setTourist(tourist);
        booking.setExperienceDate(LocalDate.now().plusDays(3));
        booking.setTotalAmount(new BigDecimal("500000"));
        booking.setDiscountAmount(BigDecimal.ZERO);
        booking.setStatus(BookingStatus.CONFIRMED);
        booking.setPaymentDeadline(Instant.now().plusSeconds(3600));
        bookingRepository.save(booking);
    }

    /**
     * Xoá mềm tour rồi XOÁ SẠCH persistence context ⇒ mô phỏng đúng tình huống
     * thật: một request xoá tour, request sau (export / nhắc nhở) đọc lại từ DB.
     */
    private void softDeleteTourAndDetach() {
        transactionTemplate.executeWithoutResult(status -> {
            Tour t = tourRepository.findById(tour.getTourId()).orElseThrow();
            t.softDelete();
            tourRepository.save(t);
        });
        entityManager.clear();
    }

    @Test
    @DisplayName("BUG-DATA-01 - tour xoá mềm: booking.getTour() trả null thay vì ném EntityNotFoundException")
    void softDeletedTourReturnsNullInsteadOfThrowing() {
        softDeleteTourAndDetach();

        Booking reloaded = bookingRepository.findById(booking.getId()).orElseThrow();
        assertNotNull(reloaded);

        Tour resolved = assertDoesNotThrow(reloaded::getTour);
        assertNull(resolved, "Tour đã xoá mềm phải trả null thay vì ném EntityNotFoundException");
    }

    @Test
    @DisplayName("BUG-DATA-01 - export bookings vẫn xuất được dòng khi tour đã xoá mềm")
    void exportSurvivesSoftDeletedTour() {
        softDeleteTourAndDetach();

        List<Booking> rows = assertDoesNotThrow(() -> bookingRepository.findForExport(
                null, null, null, null, PageRequest.of(0, 500)));

        assertNotNull(rows);
        Booking row = rows.stream()
                .filter(b -> booking.getId().equals(b.getId()))
                .findFirst()
                .orElse(null);
        assertNotNull(row,
                "Booking của tour đã xoá mềm KHÔNG được mất khỏi báo cáo xuất dữ liệu");
        assertNull(row.getTour(),
                "Tour đã xoá mềm phải trả null thay vì ném EntityNotFoundException");
    }

    @Test
    @DisplayName("BUG-DATA-01 - nhắc nhở không sập khi tour đã xoá mềm")
    void reminderQueryDoesNotThrow() {
        softDeleteTourAndDetach();

        List<Booking> upcoming = assertDoesNotThrow(() -> bookingRepository.findUpcomingForReminder(
                LocalDate.now(), LocalDate.now().plusDays(5), List.of(BookingStatus.CONFIRMED)));
        assertNotNull(upcoming);
        assertTrue(upcoming.stream().anyMatch(b -> booking.getId().equals(b.getId())),
                "Booking của tour đã xoá mềm vẫn phải được nhắc nhở");
    }
}
