package com.journeygo.modules.tourfeedback.repository;

import com.journeygo.modules.tourfeedback.entity.TourCustomerReview;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface TourCustomerReviewRepository extends JpaRepository<TourCustomerReview, Long> {

    boolean existsByBooking_IdAndReviewer_Id(Long bookingId, Long reviewerId);

    /**
     * ⚠️ BUG-DATA-01: dùng {@code LEFT JOIN FETCH} (không dùng {@code @EntityGraph}) cho
     * {@code tour}. {@code Tour} có {@code @SQLRestriction("deleted = false")} ⇒ join do
     * {@code @EntityGraph} sinh là INNER JOIN ⇒ đánh giá của tour đã XOÁ MỀM sẽ không
     * tìm thấy được ⇒ không ẩn/khôi phục/xem lịch sử kiểm duyệt được.
     */
    @Query("""
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.booking
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.tour.createdBy
            LEFT JOIN FETCH r.reviewer
            LEFT JOIN FETCH r.providerRepliedBy
            LEFT JOIN FETCH r.hiddenBy
            WHERE r.booking.id = :bookingId AND r.reviewer.id = :reviewerId
            """)
    Optional<TourCustomerReview> findByBooking_IdAndReviewer_Id(@Param("bookingId") Long bookingId,
                                                                 @Param("reviewerId") Long reviewerId);

    /** ⚠️ BUG-DATA-01: xem {@link #findByBooking_IdAndReviewer_Id} — dùng {@code LEFT JOIN FETCH}. */
    @Query("""
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.booking
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.tour.createdBy
            LEFT JOIN FETCH r.reviewer
            LEFT JOIN FETCH r.providerRepliedBy
            LEFT JOIN FETCH r.hiddenBy
            WHERE r.id = :id
            """)
    Optional<TourCustomerReview> findByIdWithRelations(@Param("id") Long id);

    /** ⚠️ BUG-DATA-01: dùng {@code LEFT JOIN FETCH} — xem {@link #findByIdWithRelations}. */
    @Query(value = """
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.booking
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.reviewer
            LEFT JOIN FETCH r.providerRepliedBy
            WHERE r.tour.tourId = :tourId
              AND r.hidden = false
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (:onlyWithPhotos = false OR SIZE(r.imageUrls) > 0)
            """,
            countQuery = """
            SELECT COUNT(r) FROM TourCustomerReview r
            WHERE r.tour.tourId = :tourId
              AND r.hidden = false
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (:onlyWithPhotos = false OR SIZE(r.imageUrls) > 0)
            """)
    Page<TourCustomerReview> findPublicByTourId(@Param("tourId") Long tourId,
                                                @Param("rating") Integer rating,
                                                @Param("onlyWithPhotos") boolean onlyWithPhotos,
                                                Pageable pageable);

    /** ⚠️ BUG-DATA-01: dùng {@code LEFT JOIN FETCH} — xem {@link #findByIdWithRelations}. */
    @Query("""
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.booking
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.reviewer
            LEFT JOIN FETCH r.providerRepliedBy
            WHERE r.reviewer.id = :reviewerId
            ORDER BY r.createdAt DESC
            """)
    Page<TourCustomerReview> findByReviewer_IdOrderByCreatedAtDesc(@Param("reviewerId") Long reviewerId,
                                                                    Pageable pageable);

    /** ⚠️ BUG-DATA-01: dùng {@code LEFT JOIN FETCH} — xem {@link #findByIdWithRelations}. */
    @Query(value = """
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.booking
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.reviewer
            LEFT JOIN FETCH r.providerRepliedBy
            WHERE r.tour.createdBy.id = :providerId
              AND r.hidden = false
              AND (:tourId IS NULL OR r.tour.tourId = :tourId)
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (
                    :repliedFilter = 'ALL'
                 OR (:repliedFilter = 'REPLIED' AND r.providerReply IS NOT NULL)
                 OR (:repliedFilter = 'UNREPLIED' AND r.providerReply IS NULL)
              )
            """,
            countQuery = """
            SELECT COUNT(r) FROM TourCustomerReview r
            WHERE r.tour.createdBy.id = :providerId
              AND r.hidden = false
              AND (:tourId IS NULL OR r.tour.tourId = :tourId)
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (
                    :repliedFilter = 'ALL'
                 OR (:repliedFilter = 'REPLIED' AND r.providerReply IS NOT NULL)
                 OR (:repliedFilter = 'UNREPLIED' AND r.providerReply IS NULL)
              )
            """)
    Page<TourCustomerReview> findForProvider(@Param("providerId") Long providerId,
                                             @Param("tourId") Long tourId,
                                             @Param("rating") Integer rating,
                                             @Param("repliedFilter") String repliedFilter,
                                             Pageable pageable);

    /**
     * Danh sách đánh giá cho trang kiểm duyệt (Moderator / Admin).
     *
     * <p>⚠️ BUG-DATA-01: KHÔNG dùng {@code @EntityGraph} cho {@code tour} —
     * {@code Tour} có {@code @SQLRestriction("deleted = false")} ⇒ join sinh ra trở
     * thành INNER JOIN ⇒ đánh giá của tour đã XOÁ MỀM biến mất khỏi hàng đợi kiểm duyệt
     * (moderator không thể ẩn/khôi phục được). ⇒ Dùng {@code LEFT JOIN FETCH}.
     */
    @Query(value = """
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.reviewer
            WHERE (
                    :visibilityFilter = 'ALL'
                 OR (:visibilityFilter = 'VISIBLE' AND r.hidden = false)
                 OR (:visibilityFilter = 'HIDDEN' AND r.hidden = true)
            )
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (
                    :keyword = ''
                 OR LOWER(r.reviewer.fullName) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.tour.title, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
              )
            """,
            countQuery = """
            SELECT COUNT(r) FROM TourCustomerReview r
            LEFT JOIN r.tour ct
            WHERE (
                    :visibilityFilter = 'ALL'
                 OR (:visibilityFilter = 'VISIBLE' AND r.hidden = false)
                 OR (:visibilityFilter = 'HIDDEN' AND r.hidden = true)
            )
              AND (:rating IS NULL OR r.overallRating = :rating)
              AND (
                    :keyword = ''
                 OR LOWER(r.reviewer.fullName) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.comment) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(ct.title, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
              )
            """)
    Page<TourCustomerReview> findForModeration(@Param("visibilityFilter") String visibilityFilter,
                                               @Param("rating") Integer rating,
                                               @Param("keyword") String keyword,
                                               Pageable pageable);

    @Query("""
            SELECT COUNT(r),
                   AVG(r.overallRating),
                   AVG(r.guideRating),
                   AVG(r.cultureRating),
                   AVG(r.scheduleRating),
                   AVG(r.valueRating),
                   SUM(CASE WHEN SIZE(r.imageUrls) > 0 THEN 1 ELSE 0 END),
                   SUM(CASE WHEN r.providerReply IS NOT NULL THEN 1 ELSE 0 END)
            FROM TourCustomerReview r
            WHERE r.tour.tourId = :tourId AND r.hidden = false
            """)
    List<Object[]> aggregateTourSummary(@Param("tourId") Long tourId);

    @Query("""
            SELECT r.overallRating, COUNT(r)
            FROM TourCustomerReview r
            WHERE r.tour.tourId = :tourId AND r.hidden = false
            GROUP BY r.overallRating
            """)
    List<Object[]> countStarsByTourId(@Param("tourId") Long tourId);

    @Query("""
            SELECT COUNT(r),
                   AVG(r.overallRating),
                   SUM(CASE WHEN r.providerReply IS NULL THEN 1 ELSE 0 END),
                   AVG(r.guideRating),
                   AVG(r.cultureRating),
                   AVG(r.scheduleRating),
                   AVG(r.valueRating)
            FROM TourCustomerReview r
            WHERE r.tour.createdBy.id = :providerId AND r.hidden = false
            """)
    List<Object[]> aggregateProviderSummary(@Param("providerId") Long providerId);

    @Query("""
            SELECT r.overallRating, COUNT(r)
            FROM TourCustomerReview r
            WHERE r.tour.createdBy.id = :providerId AND r.hidden = false
            GROUP BY r.overallRating
            """)
    List<Object[]> countStarsByProviderId(@Param("providerId") Long providerId);

    @Query("""
            SELECT r.tour.tourId, AVG(r.overallRating), COUNT(r)
            FROM TourCustomerReview r
            WHERE r.tour.tourId IN :tourIds AND r.hidden = false
            GROUP BY r.tour.tourId
            """)
    List<Object[]> aggregateBatchByTourIds(@Param("tourIds") Collection<Long> tourIds);

    /**
     * (Batch 2.1) Xuất dữ liệu — đẩy bộ lọc xuống SQL.
     *
     * <p>⚠️ Vì sao cần method riêng? Trước đây {@code ExportDataService} gọi
     * {@code findAll(pageable)} (50 000 dòng) rồi lọc trong bộ nhớ ⇒ tải toàn bộ
     * bảng lên RAM dù có bộ lọc rất hẹp.
     *
     * <p>⚠️ BUG-DATA-01: KHÔNG dùng {@code @EntityGraph} cho {@code tour} —
     * {@code Tour} có {@code @SQLRestriction("deleted = false")} ⇒ join sinh ra trở
     * thành INNER JOIN ⇒ đánh giá của tour đã XOÁ MỀM biến mất khỏi báo cáo xuất
     * dữ liệu. ⇒ Dùng {@code LEFT JOIN FETCH} ⇒ giữ nguyên mọi dòng đánh giá.
     *
     * @param hidden {@code null} = không lọc, {@code true} = chỉ đánh giá bị ẩn,
     *               {@code false} = chỉ đánh giá đang hiển thị
     */
    @Query("""
            SELECT r FROM TourCustomerReview r
            LEFT JOIN FETCH r.tour
            LEFT JOIN FETCH r.reviewer
            WHERE (:from IS NULL OR r.experienceDate >= :from)
              AND (:to IS NULL OR r.experienceDate <= :to)
              AND (:hidden IS NULL OR r.hidden = :hidden)
              AND (:keyword IS NULL
                   OR LOWER(COALESCE(r.reviewer.fullName, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.title, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.comment, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.tour.title, '')) LIKE :keyword)
            """)
    List<TourCustomerReview> findForExport(@Param("from") LocalDate from,
                                            @Param("to") LocalDate to,
                                            @Param("hidden") Boolean hidden,
                                            @Param("keyword") String keyword,
                                            Pageable pageable);
}
