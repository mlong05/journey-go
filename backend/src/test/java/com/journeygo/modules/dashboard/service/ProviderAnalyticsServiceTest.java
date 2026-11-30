package com.journeygo.modules.dashboard.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.dashboard.dto.ProviderDashboardResponse;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.user.entity.User;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Kiểm thử tích hợp {@link ProviderAnalyticsService#actionItems} — chạy JPQL thật.
 *
 * <p>Mục tiêu: câu truy vấn "yêu cầu đổi hành khách chờ duyệt" (mục mới thêm cho màn
 * Xét duyệt của đối tác) phải hợp lệ với schema hiện tại. Lỗi cú pháp JPQL chỉ lộ ra
 * lúc chạy, không lộ ra lúc compile.
 */
@SpringBootTest
@ActiveProfiles("dev")
class ProviderAnalyticsServiceTest {

    @Autowired
    private ProviderAnalyticsService service;

    @PersistenceContext
    private EntityManager entityManager;

    @Test
    @DisplayName("Trung tâm hành động của đối tác chạy được và trả về danh sách việc")
    void actionItems_runsWithoutError() {
        List<ProviderDashboardResponse.ActionItem> items = service.actionItems(999_999L);
        assertNotNull(items);
    }

    @Test
    @Transactional
    @DisplayName("Có yêu cầu đổi hành khách PENDING ⇒ trung tâm hành động báo việc chờ duyệt")
    void actionItems_reportsPendingPassengerChanges() {
        // ⚠️ CI dựng DB TRẮNG ⇒ phải TỰ tạo dữ liệu (transaction tự rollback).
        User provider = User.builder()
                .email("prov-" + UUID.randomUUID().toString().substring(0, 8) + "@test.local")
                .fullName("Đối Tác Test")
                .build();
        entityManager.persist(provider);
        entityManager.flush();

        Tour tour = Tour.builder()
                .title("Tour Test " + UUID.randomUUID().toString().substring(0, 8))
                .createdBy(provider)
                .build();
        entityManager.persist(tour);
        entityManager.flush();

        User tourist = User.builder()
                .email("tourist-" + UUID.randomUUID().toString().substring(0, 8) + "@test.local")
                .fullName("Khách Test")
                .build();
        entityManager.persist(tourist);
        entityManager.flush();

        Booking booking = Booking.builder()
                .bookingCode("JG-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase())
                .tourist(tourist)
                .tour(tour)
                .experienceDate(LocalDate.now().plusDays(30))
                .totalAmount(new java.math.BigDecimal("1000000"))
                // ⚠️ `payment_deadline` là NOT NULL ⇒ phải set khi seed thủ công.
                .paymentDeadline(java.time.Instant.now().plusSeconds(600))
                .build();
        entityManager.persist(booking);
        entityManager.flush();

        BookingPassenger passenger = BookingPassenger.builder()
                .booking(booking)
                .fullName("Hành Khách Test")
                .guestType(com.journeygo.modules.tour.entity.GuestType.ADULT)
                .price(new java.math.BigDecimal("1000000"))
                .build();
        entityManager.persist(passenger);
        entityManager.flush();

        BookingPassengerChange change = BookingPassengerChange.builder()
                .booking(booking)
                .passenger(passenger)
                .requestedBy(tourist.getId())
                .priceDelta(java.math.BigDecimal.ZERO)
                .reason("Đổi cho con")
                .status(PassengerChangeStatus.PENDING)
                .build();
        entityManager.persist(change);
        entityManager.flush();

        List<ProviderDashboardResponse.ActionItem> items = service.actionItems(provider.getId());

        ProviderDashboardResponse.ActionItem passengerChange = items.stream()
                .filter(i -> "PASSENGER_CHANGE_PENDING".equals(i.id()))
                .findFirst()
                .orElse(null);

        assertNotNull(passengerChange, "Phải có việc 'Yêu cầu đổi hành khách chờ duyệt' trong trung tâm hành động");
        assertEquals(1, passengerChange.count());
        assertEquals("URGENT", passengerChange.severity());
        assertEquals("/provider/passenger-changes", passengerChange.href());
        assertTrue(passengerChange.actionLabel() != null && !passengerChange.actionLabel().isBlank());
    }
}
