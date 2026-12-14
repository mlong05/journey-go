package com.journeygo.modules.refund.repository;

import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface RefundRequestRepository extends JpaRepository<RefundRequest, Long> {

    Optional<RefundRequest> findByRefundCode(String refundCode);

    List<RefundRequest> findByPayment_IdOrderByCreatedAtDesc(Long paymentId);

    Page<RefundRequest> findByPayment_Id(Long paymentId, Pageable pageable);

    Page<RefundRequest> findByTourist_Id(Long touristId, Pageable pageable);

    Page<RefundRequest> findByStatus(RefundStatus status, Pageable pageable);

    /**
     * Danh sách yêu cầu hoàn tiền — ưu tiên yêu cầu CẦN XỬ LÝ lên đầu.
     *
     * <p>⚠️ Vì sao cần? Danh sách mặc định sắp theo {@code createdAt DESC} ⇒ yêu cầu mới
     * tạo nằm trên cùng, còn yêu cầu chờ xử lý từ lâu bị đẩy xuống dưới ⇒ Admin
     * phải lật nhiều trang mới thấy việc cần làm. Đây là "hàng đợi" nên việc đang
     * chờ phải nằm trên cùng.
     *
     * <p>⚠️ Vì sao CHIA BẬC, thay vì gom mọi trạng thái "đang xử lý" vào một nhóm?
     * Vì trong đó có 2 loại việc KHÁC NHAU về mặt vận hành:
     * <ul>
     *   <li><b>Admin PHẢI hành động</b> — {@code PENDING_REVIEW} (chờ duyệt),
     *       {@code MANUAL_TRANSFER_PENDING} (chờ Admin chuyển khoản + ghi nhận
     *       bằng chứng), {@code FAILED} (cổng thanh toán kẹt ⇒ phải duyệt lại).</li>
     *   <li><b>Đang chờ bên thứ ba</b> — {@code APPROVED} / {@code VNPAY_PROCESSING}
     *       (đã gửi sang VNPay, chờ cổng thanh toán xác nhận ⇒ Admin không làm
     *       được gì thêm).</li>
     * </ul>
     * Nếu gom chung (như bản cũ), các dòng "Chờ VNPay xác nhận" chen lên trên
     * các dòng việc Admin thật sự phải làm ⇒ Admin phải lật qua nhiều dòng mới
     * tìm thấy yêu cầu cần duyệt. ⇒ Bậc ưu tiên tách rõ 2 nhóm này.
     *
     * <p>Thứ tự đầy đủ:
     * <ol>
     *   <li>Bậc 0–2: yêu cầu Admin PHẢI hành động (chờ duyệt / chờ chuyển khoản
     *       thủ công / kẹt cổng thanh toán).</li>
     *   <li>Bậc 3–4: đã gửi đi, đang chờ VNPay — không làm được gì thêm.</li>
     *   <li>Bậc 5: đã kết thúc (đã hoàn / từ chối / đã hủy) — mới nhất trước.</li>
     * </ol>
     */
    @Query("""
            SELECT r FROM RefundRequest r
            ORDER BY CASE
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW THEN 0
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING THEN 1
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED THEN 2
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.APPROVED THEN 3
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.VNPAY_PROCESSING THEN 4
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUND_PROCESSING THEN 4
                ELSE 5
            END,
            CASE WHEN r.status IN (
                    com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED)
                 THEN r.createdAt ELSE NULL END ASC,
            r.createdAt DESC
            """)
    Page<RefundRequest> findAllPendingFirst(Pageable pageable);

    /**
     * Lọc theo trạng thái + ưu tiên yêu cầu đang chờ xử lý lên đầu.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE r.status = :status
            ORDER BY CASE
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW THEN 0
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING THEN 1
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED THEN 2
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.APPROVED THEN 3
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.VNPAY_PROCESSING THEN 4
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUND_PROCESSING THEN 4
                ELSE 5
            END,
            CASE WHEN r.status IN (
                    com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED)
                 THEN r.createdAt ELSE NULL END ASC,
            r.createdAt DESC
            """)
    Page<RefundRequest> findByStatusPendingFirst(@Param("status") RefundStatus status, Pageable pageable);

    /**
     * Tìm yêu cầu hoàn tiền theo từ khoá + ưu tiên yêu cầu CẦN XỬ LÝ lên đầu.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE LOWER(r.refundCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(r.payment.txnRef) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(r.payment.booking.bookingCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.declaredReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.approvedReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.reasonDetail, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
            ORDER BY CASE
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW THEN 0
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING THEN 1
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED THEN 2
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.APPROVED THEN 3
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.VNPAY_PROCESSING THEN 4
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUND_PROCESSING THEN 4
                ELSE 5
            END,
            CASE WHEN r.status IN (
                    com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED)
                 THEN r.createdAt ELSE NULL END ASC,
            r.createdAt DESC
            """)
    Page<RefundRequest> searchByKeywordPendingFirst(@Param("keyword") String keyword, Pageable pageable);

    /**
     * Tìm yêu cầu hoàn tiền theo từ khoá + trạng thái + ưu tiên yêu cầu đang chờ xử lý.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE r.status = :status
              AND (
                    LOWER(r.refundCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.payment.txnRef) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.payment.booking.bookingCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.declaredReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.approvedReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.reasonDetail, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
              )
            ORDER BY CASE
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW THEN 0
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING THEN 1
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED THEN 2
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.APPROVED THEN 3
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.VNPAY_PROCESSING THEN 4
                WHEN r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUND_PROCESSING THEN 4
                ELSE 5
            END,
            CASE WHEN r.status IN (
                    com.journeygo.modules.refund.entity.enums.RefundStatus.PENDING_REVIEW,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.MANUAL_TRANSFER_PENDING,
                    com.journeygo.modules.refund.entity.enums.RefundStatus.FAILED)
                 THEN r.createdAt ELSE NULL END ASC,
            r.createdAt DESC
            """)
    Page<RefundRequest> searchByKeywordAndStatusPendingFirst(
            @Param("keyword") String keyword,
            @Param("status") RefundStatus status,
            Pageable pageable);

    /**
     * Tìm yêu cầu hoàn tiền theo từ khoá (mã yêu cầu / mã đơn / mã giao dịch /
     * mã lý do / mô tả lý do) — dùng cho ô tìm kiếm ở trang "Yêu cầu hoàn tiền".
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE LOWER(r.refundCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(r.payment.txnRef) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(r.payment.booking.bookingCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.declaredReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.approvedReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
               OR LOWER(COALESCE(r.reasonDetail, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
            """)
    Page<RefundRequest> searchByKeyword(@Param("keyword") String keyword, Pageable pageable);

    /**
     * Tìm yêu cầu hoàn tiền theo từ khoá + trạng thái.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE r.status = :status
              AND (
                    LOWER(r.refundCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.payment.txnRef) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(r.payment.booking.bookingCode) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.declaredReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.approvedReasonCode, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
                 OR LOWER(COALESCE(r.reasonDetail, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
              )
            """)
    Page<RefundRequest> searchByKeywordAndStatus(
            @Param("keyword") String keyword,
            @Param("status") RefundStatus status,
            Pageable pageable);

    List<RefundRequest> findByStatus(RefundStatus status);

    /**
     * Đếm số yêu cầu hoàn tiền theo nhóm trạng thái.
     *
     * <p>Dùng cho dải số liệu ở tab "Yêu cầu hoàn tiền" — số liệu TOÀN HỆ THỐNG
     * (không phụ thuộc phân trang đang xem) ⇒ phải đếm ở database, không cộng tay
     * trên nội dung trang (sẽ sai khi đổi trang).
     *
     * @param statuses nhóm trạng thái cần đếm
     */
    @Query("SELECT COUNT(r) FROM RefundRequest r WHERE r.status IN :statuses")
    long countByStatusIn(@Param("statuses") List<RefundStatus> statuses);

    /** Đếm các yêu cầu đã hoàn tiền THỰC SỰ (refundedAmount > 0), không gộp yêu cầu hoàn 0%. */
    @Query("""
            SELECT COUNT(r) FROM RefundRequest r
            WHERE r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUNDED
              AND r.refundedAmount > 0
            """)
    long countRefundedWithPositiveAmount();

    /**
     * Tìm yêu cầu Refund đang mở (đang xử lý hoặc đã hoàn tất) của một Payment.
     *
     * <p>Dùng để chặn tạo yêu cầu trùng — "Mỗi Payment chỉ được có tối đa một yêu cầu Refund
     * đang xử lý hoặc đã hoàn tất."
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE r.payment.id = :paymentId
              AND r.status IN :statuses
            """)
    List<RefundRequest> findOpenOrCompletedByPayment(
            @Param("paymentId") Long paymentId,
            @Param("statuses") List<RefundStatus> statuses);

    /**
     * Các ID đơn (booking) của một đối tác đã có yêu cầu hoàn tiền được Admin duyệt
     * (đang xử lý hoặc đã hoàn thành) — dùng để loại các đơn này khỏi danh sách
     * "khách tham gia" của đối tác.
     *
     * <p>⚠️ (BUG-REF-01) CHỈ loại đơn bị hoàn vì KHÁCH TỪ HỦY. Yêu cầu hoàn do
     * ĐỔI HÀNH KHÁCH chỉ hoàn phần chênh lệch giá ⇒ khách VẪN đi tour ⇒ đơn đó
     * phải được giữ trong danh sách khách tham gia.
     */
    @Query("""
            SELECT DISTINCT r.payment.booking.id
            FROM RefundRequest r
            WHERE r.status IN :statuses
              AND (r.refundSource IS NULL OR r.refundSource NOT IN ('PASSENGER_CHANGE', 'DUPLICATE_PAYMENT'))
              AND r.payment.booking.tour.createdBy.id = :providerId
            """)
    List<Long> findRefundedBookingIds(@Param("providerId") Long providerId,
                                      @Param("statuses") List<RefundStatus> statuses);

    /**
     * TỔNG số tiền đã hoàn thành thành công trên TOÀN HỆ THỐNG.
     *
     * <p>Dùng cho ô chỉ số "Tổng tiền đã hoàn" ở tab Tài chính & Thanh toán —
     * số tiền thực đã trả lại cho khách (chỉ tính yêu cầu hoàn đã hoàn tất).
     */
    @Query("""
            SELECT COALESCE(SUM(r.refundedAmount), 0)
            FROM RefundRequest r
            WHERE r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUNDED
            """)
    java.math.BigDecimal sumTotalRefundedAmount();

    /**
     * Tổng số tiền đã hoàn theo TỪNG giao dịch — dùng cho cột "Chi tiết dòng tiền"
     * của bảng Nhật ký giao dịch toàn sàn.
     *
     * <p>Gom theo payment trong MỘT câu truy vấn (không N+1): trả về cặp
     * {@code [paymentId, tổng tiền đã hoàn]} cho các payment đã hoàn thành.
     *
     * @param paymentIds danh sách id payment của trang đang xem
     */
    @Query("""
            SELECT r.payment.id, COALESCE(SUM(r.refundedAmount), 0)
            FROM RefundRequest r
            WHERE r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUNDED
              AND r.payment.id IN :paymentIds
            GROUP BY r.payment.id
            """)
    List<Object[]> sumRefundedAmountByPaymentIds(@Param("paymentIds") List<Long> paymentIds);

    /**
     * Tổng số tiền đã hoàn thành thành công cho một Payment — dùng để chặn hoàn vượt quá
     * số tiền thanh toán (UC-06).
     */
    @Query("""
            SELECT COALESCE(SUM(r.refundedAmount), 0)
            FROM RefundRequest r
            WHERE r.payment.id = :paymentId
              AND r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUNDED
            """)
    java.math.BigDecimal sumRefundedAmountByPayment(@Param("paymentId") Long paymentId);

    /**
     * Tìm các Refund thuộc một Booking (qua Payment) — dùng để biết đơn đang/có
     * yêu cầu hoàn tiền mà không cần gọi từng payment.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE r.payment.booking.id = :bookingId
            ORDER BY r.createdAt DESC
            """)
    List<RefundRequest> findByBooking_IdOrderByCreatedAtDesc(@Param("bookingId") Long bookingId);

    /**
     * Tổng số tiền ĐÃ HOÀN THÀNH do yêu cầu đổi hành khách của một Booking.
     *
     * <p>⚠️ (BUG-REF-01) Yêu cầu hoàn do đổi hành khách KHÁC với yêu cầu hoàn do
     * khách tự hủy tour: khách VẪN ĐI TOUR, chỉ được giảm giá ⇒ số tiền này là
     * khoản CHÊNH LỆCH đã trả lại, dùng để tính SỐ TIỀN RÒNG của đơn
     * ({@code totalAmount − passengerChangeRefundAmount}).
     *
     * <p>Chỉ tính trạng thái {@code REFUNDED} (tiền ĐÃ về tài khoản khách) — các
     * trạng thái đang chờ duyệt / đang xử lý KHÔNG được trừ vào số tiền ròng.
     *
     * @param bookingId id booking cần tính
     * @return tổng tiền đã hoàn do đổi hành khách (0 nếu không có)
     */
    @Query("""
            SELECT COALESCE(SUM(r.refundedAmount), 0)
            FROM RefundRequest r
            WHERE r.payment.booking.id = :bookingId
              AND r.refundSource = 'PASSENGER_CHANGE'
              AND r.status = com.journeygo.modules.refund.entity.enums.RefundStatus.REFUNDED
            """)
    java.math.BigDecimal sumPassengerChangeRefundedByBooking(@Param("bookingId") Long bookingId);

    /**
     * Lấy Refund kèm khóa pessimistic write — dùng khi duyệt/từ chối/xác minh kết quả
     * để tránh xử lý đồng thời.
     */
    @Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM RefundRequest r WHERE r.id = :id")
    Optional<RefundRequest> findByIdForUpdate(@Param("id") Long id);

    /**
     * Tìm các Refund đang chờ xác minh kết quả cuối cùng từ VNPay.
     */
    List<RefundRequest> findByStatusAndMethod(RefundStatus status, com.journeygo.modules.refund.entity.enums.RefundMethod method);

    List<RefundRequest> findByStatusInAndMethod(List<RefundStatus> statuses, com.journeygo.modules.refund.entity.enums.RefundMethod method);

    /**
     * Đếm số yêu cầu hoàn tiền đã dùng một mã lý do chi tiết — dùng để chặn
     * xóa mã lý do đã có lịch sử (giữ dấu vết tài chính).
     */
    @Query("""
            SELECT COUNT(r) FROM RefundRequest r
            WHERE r.declaredReasonCode = :code OR r.approvedReasonCode = :code
            """)
    long countByDeclaredReasonCodeOrApprovedReasonCode(@Param("code") String code);

    /**
     * (Batch 2.1) Xuất dữ liệu — đẩy bộ lọc xuống SQL.
     *
     * <p>⚠️ Vì sao cần method riêng? Trước đây {@code ExportDataService} gọi
     * {@code findAll(pageable)} (50 000 dòng) rồi lọc trong bộ nhớ ⇒ tải toàn bộ
     * bảng lên RAM dù có bộ lọc rất hẹp.
     *
     * <p>Khoảng ngày được tính theo múi giờ {@code Asia/Ho_Chi_Minh} — giống hệt
     * logic cũ (in-memory) nên kết quả xuất không đổi.
     */
    @Query("""
            SELECT r FROM RefundRequest r
            WHERE (:from IS NULL OR r.createdAt >= :from)
              AND (:to IS NULL OR r.createdAt < :to)
              AND (:status IS NULL OR r.status = :status)
              AND (:keyword IS NULL
                   OR LOWER(r.refundCode) LIKE :keyword
                   OR LOWER(COALESCE(r.payment.booking.bookingCode, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.tourist.fullName, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.tourist.email, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.approvedReasonCode, '')) LIKE :keyword
                   OR LOWER(COALESCE(r.declaredReasonCode, '')) LIKE :keyword)
            """)
    List<RefundRequest> findForExport(@Param("from") Instant from,
                                      @Param("to") Instant to,
                                      @Param("status") RefundStatus status,
                                      @Param("keyword") String keyword,
                                      Pageable pageable);
}
