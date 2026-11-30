package com.journeygo.modules.booking.service;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.tour.entity.GuestType;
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

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ⚠️ (BUG-LAZY-01) — Lỗi 500 khi đối tác bấm "Duyệt" yêu cầu đổi hành khách:
 * {@code failed to lazily initialize a collection of role:
 * com.journeygo.modules.booking.entity.BookingPassengerChange.items:
 * could not initialize proxy - no Session}.
 *
 * <p>Nguyên nhân: controller gọi {@code changeRepository.findById(changeId)} (NGOÀI
 * transaction) ⇒ {@code items} là collection LAZY ⇒ khi service đọc
 * {@code change.getItems()} thì không còn Session nào ⇒ ném LazyInitializationException.
 *
 * <p>⇒ Lỗi được sửa bằng {@code findByIdWithRelations} (@EntityGraph nạp sẵn items).
 * Test này chạy JPQL thật để bảo đảm query + entity graph hợp lệ và `items` được
 * nạp SẴN (không phải proxy).
 */
@SpringBootTest
@ActiveProfiles("dev")
class BookingPassengerChangeLazyItemsTest {

    @Autowired
    private BookingPassengerChangeRepository changeRepository;

    @PersistenceContext
    private EntityManager entityManager;

    @Test
    @Transactional
    @DisplayName("findByIdWithRelations nap SAN items (khong phai proxy) ⇒ khong loi lazy init")
    void findByIdWithRelations_eagerlyLoadsItems() {
        Long changeId = seedChangeWithItem();

        // Đọc entity rồi ĐÓNG session (mô phỏng controller gọi ngoài transaction).
        BookingPassengerChange detached = loadDetached(changeId);

        // Không có Session ⇒ nếu `items` còn là proxy thì sẽ ném LazyInitializationException.
        assertTrue(org.hibernate.Hibernate.isInitialized(detached.getItems()),
                "items phải được nạp sẵn để dùng được ngoài transaction");

        assertDoesNotThrow(() -> {
            assertEquals(1, detached.getItems().size());
            BookingPassengerChangeItem item = detached.getItems().get(0);
            assertEquals("Hành Khách Cũ", item.getPassenger().getFullName());
        }, "Đọc items + passenger ngoài Session phải không ném LazyInitializationException");
    }

    @Test
    @Transactional
    @DisplayName("findByIdWithRelations tra ve dung yêu cầu theo id")
    void findByIdWithRelations_findsById() {
        Long changeId = seedChangeWithItem();

        assertTrue(changeRepository.findByIdWithRelations(changeId).isPresent());
        assertTrue(changeRepository.findByIdWithRelations(999_999L).isEmpty());
    }

    /**
     * Nạp entity rồi đóng session ⇒ entity trở thành detached, mọi lazy collection
     * sẽ ném LazyInitializationException khi truy cập.
     *
     * <p>⚠️ Phải {@code clear()} TRƯỚC khi nạp — nếu không, entity đã seed còn nằm trong
     * persistence context ⇒ Hibernate trả về ĐÚNG instance đó (đã cache) mà KHÔNG chạy
     * lại query có @EntityGraph ⇒ `items` vẫn là collection rỗng của builder.
     */
    private BookingPassengerChange loadDetached(Long id) {
        // Bỏ mọi entity đã seed khỏi persistence context ⇒ buộc Hibernate chạy query thật.
        entityManager.flush();
        entityManager.clear();

        BookingPassengerChange change = changeRepository.findByIdWithRelations(id).orElseThrow();

        // Dọn session lần nữa ⇒ entity trả về là DETACHED, không còn Session nào.
        entityManager.flush();
        entityManager.clear();
        return change;
    }

    /**
     * Tạo booking + yêu cầu đổi hành khách có 1 item.
     */
    private Long seedChangeWithItem() {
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
                .totalAmount(new BigDecimal("1000000"))
                // ⚠️ `payment_deadline` là NOT NULL ⇒ phải set khi seed thủ công.
                .paymentDeadline(java.time.Instant.now().plusSeconds(600))
                .build();
        entityManager.persist(booking);
        entityManager.flush();

        BookingPassenger passenger = BookingPassenger.builder()
                .booking(booking)
                .fullName("Hành Khách Cũ")
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("1000000"))
                .countsTowardSlot(true)
                .bookingCustomer(false)
                .status(com.journeygo.modules.booking.entity.enums.BookingPassengerStatus.ACTIVE)
                .build();
        entityManager.persist(passenger);
        entityManager.flush();

        BookingPassengerChange change = BookingPassengerChange.builder()
                .booking(booking)
                .passenger(passenger)
                .requestedBy(tourist.getId())
                .priceDelta(new BigDecimal("-500000"))
                .reason("Đổi cho con")
                .status(PassengerChangeStatus.PENDING)
                .bankAccountNumber("0123456789")
                .bankAccountName("NGUYEN VAN A")
                .bankName("Vietcombank")
                .build();
        entityManager.persist(change);
        entityManager.flush();

        BookingPassengerChangeItem item = BookingPassengerChangeItem.builder()
                .change(change)
                .passenger(passenger)
                .oldData("{\"fullName\":\"Hành Khách Cũ\",\"guestType\":\"ADULT\",\"price\":1000000}")
                .newData("{\"fullName\":\"Hành Khách Mới\",\"guestType\":\"CHILD\",\"price\":500000}")
                .priceDelta(new BigDecimal("-500000"))
                .build();
        entityManager.persist(item);
        entityManager.flush();

        return change.getId();
    }
}
