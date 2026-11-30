package com.journeygo.modules.booking.repository;

import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BookingPassengerChangeRepository
        extends JpaRepository<BookingPassengerChange, Long>,
        JpaSpecificationExecutor<BookingPassengerChange> {

    List<BookingPassengerChange> findByBooking_IdOrderByCreatedAtDesc(Long bookingId);

    List<BookingPassengerChange> findByBooking_IdAndStatusOrderByCreatedAtDesc(Long bookingId,
                                                                               PassengerChangeStatus status);

    /**
     * Yêu cầu đổi hành khách của các tour do một đối tác tạo (góc nhìn đối tác).
     *
     * <p>⚠️ Vì sao KHÔNG dùng {@code JOIN FETCH} ở đây?
     * <ul>
     *   <li>Fetch join trong query phân trang (Page) khiến Hibernate phải dựng count
     *       query riêng — dễ lỗi "Cannot simultaneously fetch multiple bags" / count
     *       không khớp ⇒ sai số trang.</li>
     *   <li>Fetch join {@code items} (collection) còn khiến mỗi yêu cầu bị nhân bản
     *       theo số item ⇒ phải thêm {@code DISTINCT} và làm sai count query.</li>
     * </ul>
     * ⇒ Để lazy loading trong transaction, các quan hệ đều được nạp khi service
     * dựng DTO — đơn giản, đúng, và không ảnh hưởng số lượng bản ghi trả về.
     *
     * @param providerId ID đối tác sở hữu tour
     * @param status     lọc theo trạng thái (null = không lọc)
     * @param tourId     lọc theo tour (null = không lọc)
     */
    @Query("""
            SELECT c FROM BookingPassengerChange c
            WHERE c.booking.tour.createdBy.id = :providerId
              AND (:status IS NULL OR c.status = :status)
              AND (:tourId IS NULL OR c.booking.tour.tourId = :tourId)
            """)
    Page<BookingPassengerChange> findForProvider(@Param("providerId") Long providerId,
                                                 @Param("status") PassengerChangeStatus status,
                                                 @Param("tourId") Long tourId,
                                                 Pageable pageable);

    /**
     * Lấy yêu cầu kèm TOÀN BỘ quan hệ cần thiết — dùng khi DUYỆT / TỪ CHỐI.
     *
     * <p>⚠️ Vì sao cần hàm này?
     * {@link #findById(Long)} trả về entity với {@code items} là collection LAZY. Nếu
     * controller gọi service ngoài giao dịch (hoặc service không mở transaction),
     * {@code change.getItems()} sẽ ném:
     * {@code LazyInitializationException: failed to lazily initialize a collection of
     * role: ...BookingPassengerChange.items: could not initialize proxy - no Session}.
     *
     * <p>⇒ Nạp sẵn bằng {@code @EntityGraph} (SUBSELECT cho collection ⇒ không nhân bản
     * bản ghi cha, không làm sai count) gồm: {@code items}, {@code items.passenger},
     * {@code booking}, {@code booking.tour}, {@code booking.tour.createdBy},
     * {@code booking.tourist}.
     */
    @EntityGraph(attributePaths = {
            "items",
            "items.passenger",
            "booking",
            "booking.tour",
            "booking.tour.createdBy",
            "booking.tourist"
    })
    @Query("SELECT c FROM BookingPassengerChange c WHERE c.id = :id")
    Optional<BookingPassengerChange> findByIdWithRelations(@Param("id") Long id);

    /**
     * (SPAM-01) Số yêu cầu đổi hành khách theo TỪNG BOOKING — dùng để đối tác
     * đánh giá yêu cầu là spam / trục lợi hay hợp lệ trước khi duyệt.
     *
     * <p>⚠️ Vì sao cần?
     * Một khách gửi hàng loạt yêu cầu đổi hành khách (lặp lại nhiều lần để ép
     * giảm giá rồi hoàn tiền) là dấu hiệu trục lợi ⇒ đối tác cần thấy ngay
     * "đơn này khách đã gửi N yêu cầu" để quyết định duyệt hay từ chối.
     *
     * <p>Trả về map {@code bookingId → số yêu cầu} cho các booking đã lọc.
     *
     * @param bookingIds danh sách id booking cần thống kê
     * @return map bookingId → tổng số yêu cầu đổi hành khách (mọi trạng thái)
     */
    @Query("""
            SELECT c.booking.id, COUNT(c)
            FROM BookingPassengerChange c
            WHERE c.booking.id IN :bookingIds
            GROUP BY c.booking.id
            """)
    List<Object[]> countChangesByBookingIds(@Param("bookingIds") List<Long> bookingIds);

    /**
     * (SPAM-01) Số yêu cầu đổi hành khách của một booking (mọi trạng thái).
     *
     * @param bookingId id booking
     * @return số yêu cầu (0 nếu chưa có)
     */
    @Query("SELECT COUNT(c) FROM BookingPassengerChange c WHERE c.booking.id = :bookingId")
    long countByBooking_Id(@Param("bookingId") Long bookingId);

    /**
     * (SPAM-01) Số yêu cầu đổi hành khách của một booking theo từng trạng thái.
     *
     * <p>Dùng để đối tác thấy: gửi N lần, trong đó M lần đã bị từ chối ⇒ dấu hiệu
     * khách cố gắng lặp lại cho tới khi được duyệt.
     *
     * @param bookingId id booking
     * @return map {@code status → số lần}
     */
    @Query("""
            SELECT c.status, COUNT(c)
            FROM BookingPassengerChange c
            WHERE c.booking.id = :bookingId
            GROUP BY c.status
            """)
    List<Object[]> countByBooking_IdGroupByStatus(@Param("bookingId") Long bookingId);
}
