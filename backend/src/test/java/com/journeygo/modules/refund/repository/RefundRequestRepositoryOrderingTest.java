package com.journeygo.modules.refund.repository;

import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.payment.entity.Payment;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.enums.TourStatus;
import com.journeygo.modules.user.entity.User;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Kiểm thử thứ tự hiển thị danh sách yêu cầu hoàn tiền ở trang "Yêu cầu hoàn tiền"
 * (Admin) — {@code GET /refunds}.
 *
 * <p>⚠️ Hồi quy cho yêu cầu "Đẩy những yêu cầu cần xử lý lên đầu": danh sách mặc
 * định sắp theo {@code createdAt DESC} ⇒ yêu cầu mới tạo nằm trên cùng, còn yêu
 * cầu chờ xử lý từ lâu bị đẩy xuống dưới ⇒ Admin phải lật nhiều trang mới thấy
 * việc cần làm.
 *
 * <p>⇒ Nay thứ tự là:
 * <ol>
 *   <li>Bậc 0 — {@code PENDING_REVIEW}: chờ Admin duyệt.</li>
 *   <li>Bậc 1 — {@code MANUAL_TRANSFER_PENDING}: chờ Admin chuyển khoản + ghi nhận
 *       bằng chứng.</li>
 *   <li>Bậc 2 — {@code FAILED}: cổng thanh toán kẹt ⇒ phải duyệt lại.</li>
 *   <li>Bậc 3–4 — {@code APPROVED} / {@code VNPAY_PROCESSING}: đã gửi đi, đang
 *       chờ VNPay ⇒ Admin không làm được gì thêm.</li>
 *   <li>Bậc 5 — đã kết thúc ({@code REFUNDED} / {@code REJECTED} / {@code CANCELLED}).</li>
 * </ol>
 *
 * <p>⚠️ Test dùng CSDL `dev` dùng chung ⇒ mọi khẳng định chỉ xét TỪNG YÊU CẦU DO
 * TEST NÀY TẠO RA (lọc theo mã {@code RF-ORD-}), không phụ thuộc dữ liệu cũ.
 */
@SpringBootTest
@ActiveProfiles("dev")
class RefundRequestRepositoryOrderingTest {

    /** Tiền tố mã yêu cầu của riêng test này — dùng để lọc bỏ dữ liệu cũ. */
    private static final String CODE_PREFIX = "RF-ORD-";

    @Autowired
    private RefundRequestRepository repository;

    @PersistenceContext
    private EntityManager entityManager;

    private User tourist;
    private Tour tour;

    @BeforeEach
    void setUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        tourist = User.builder()
                .email("refund-order-tourist-" + suffix + "@test.local")
                .fullName("Khách Hoàn Tiền Test")
                .active(true)
                .build();
        entityManager.persist(tourist);
        entityManager.flush();

        tour = Tour.builder()
                .title("Tour kiểm thử thứ tự hoàn tiền " + suffix)
                .durationDays(1)
                .status(TourStatus.PUBLISHED)
                .approved(true)
                .createdBy(tourist)
                .build();
        entityManager.persist(tour);
        entityManager.flush();
    }

    /**
     * Tạo một yêu cầu hoàn tiền với trạng thái cho trước.
     *
     * @param status     trạng thái yêu cầu
     * @param ageSeconds tuổi của yêu cầu (giây) — để kiểm tra thứ tự FIFO
     * @return mã yêu cầu (dùng để lọc bỏ dữ liệu cũ)
     */
    private String seedRefund(RefundStatus status, long ageSeconds) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);

        Booking booking = Booking.builder()
                .bookingCode("BK-ORD-" + suffix)
                .tourist(tourist)
                .tour(tour)
                .experienceDate(LocalDate.now().plusDays(20))
                .totalAmount(new BigDecimal("1000000"))
                .paymentDeadline(Instant.now().plusSeconds(600))
                .build();
        entityManager.persist(booking);
        entityManager.flush();

        Payment payment = Payment.builder()
                .booking(booking)
                .txnRef("TXN-ORD-" + suffix)
                .amount(new BigDecimal("1000000"))
                .expiresAt(Instant.now().plusSeconds(3600))
                .build();
        entityManager.persist(payment);
        entityManager.flush();

        RefundRequest refund = RefundRequest.builder()
                .refundCode(CODE_PREFIX + suffix)
                .payment(payment)
                .tourist(tourist)
                .status(status)
                .proposedAmount(new BigDecimal("500000"))
                .build();
        entityManager.persist(refund);
        entityManager.flush();

        // Lùi thời điểm tạo để mô phỏng "chờ lâu" / "mới tạo".
        entityManager.createNativeQuery(
                        "UPDATE refund_requests SET created_at = :created WHERE id = :id")
                .setParameter("created", Instant.now().minusSeconds(ageSeconds))
                .setParameter("id", refund.getId())
                .executeUpdate();
        entityManager.flush();
        entityManager.clear();

        return refund.getRefundCode();
    }

    /**
     * Lấy danh sách yêu cầu từ truy vấn, CHỈ giữ lại các yêu cầu do test này tạo,
     * theo đúng thứ tự mà truy vấn trả về.
     */
    private List<RefundRequest> mineOnly(List<RefundRequest> refunds) {
        List<RefundRequest> mine = new ArrayList<>();
        for (RefundRequest r : refunds) {
            if (r.getRefundCode() != null && r.getRefundCode().startsWith(CODE_PREFIX)) {
                mine.add(r);
            }
        }
        return mine;
    }

    @Test
    @Transactional
    @DisplayName("Yêu cầu CẦN XỬ LÝ nằm trên yêu cầu đã kết thúc / đang chờ VNPay")
    void pendingFirst_ordersActionableRequestsOnTop() {
        // Tạo theo thứ tự NGƯỢC với thứ tự mong muốn để bắt được lỗi sắp xếp.
        seedRefund(RefundStatus.REFUNDED, 10);
        seedRefund(RefundStatus.VNPAY_PROCESSING, 20);
        seedRefund(RefundStatus.APPROVED, 30);
        seedRefund(RefundStatus.FAILED, 40);
        seedRefund(RefundStatus.MANUAL_TRANSFER_PENDING, 50);
        seedRefund(RefundStatus.PENDING_REVIEW, 60);

        Pageable pageable = PageRequest.of(0, 1000);
        List<RefundRequest> mine = mineOnly(
                repository.findAllPendingFirst(pageable).getContent());

        List<RefundStatus> ordered = mine.stream().map(RefundRequest::getStatus).toList();

        assertEquals(
                List.of(
                        RefundStatus.PENDING_REVIEW,
                        RefundStatus.MANUAL_TRANSFER_PENDING,
                        RefundStatus.FAILED,
                        RefundStatus.APPROVED,
                        RefundStatus.VNPAY_PROCESSING,
                        RefundStatus.REFUNDED),
                ordered,
                "Thứ tự phải là: việc cần Admin làm trước → chờ VNPay → đã kết thúc");
    }

    @Test
    @Transactional
    @DisplayName("Trong nhóm 'chờ duyệt', yêu cầu chờ LÂU hơn nằm trước (FIFO)")
    void pendingReview_ordersOldestFirst() {
        seedRefund(RefundStatus.PENDING_REVIEW, 500); // chờ lâu nhất
        seedRefund(RefundStatus.PENDING_REVIEW, 100); // mới nhất

        Pageable pageable = PageRequest.of(0, 1000);
        List<RefundRequest> mine = mineOnly(
                repository.findAllPendingFirst(pageable).getContent());

        assertEquals(2, mine.size(), "Phải tìm thấy đúng 2 yêu cầu vừa tạo");
        assertTrue(
                mine.get(0).getCreatedAt().isBefore(mine.get(1).getCreatedAt()),
                "Yêu cầu chờ lâu hơn phải đứng trước trong cùng nhóm (hàng đợi FIFO)");
    }

    @Test
    @Transactional
    @DisplayName("Lọc theo trạng thái vẫn giữ thứ tự ưu tiên (chờ lâu trước)")
    void findByStatus_keepsPriorityOrder() {
        seedRefund(RefundStatus.PENDING_REVIEW, 300);
        seedRefund(RefundStatus.PENDING_REVIEW, 100);

        Pageable pageable = PageRequest.of(0, 1000);
        List<RefundRequest> mine = mineOnly(
                repository.findByStatusPendingFirst(RefundStatus.PENDING_REVIEW, pageable)
                        .getContent());

        assertEquals(2, mine.size());
        assertTrue(
                mine.get(0).getCreatedAt().isBefore(mine.get(1).getCreatedAt()),
                "Yêu cầu chờ lâu hơn phải đứng trước");
    }

    @Test
    @Transactional
    @DisplayName("Tìm kiếm theo từ khoá cũng giữ thứ tự ưu tiên")
    void searchByKeyword_keepsPriorityOrder() {
        String codeOld = seedRefund(RefundStatus.PENDING_REVIEW, 400);
        seedRefund(RefundStatus.REFUNDED, 50);

        Pageable pageable = PageRequest.of(0, 1000);
        List<RefundRequest> mine = mineOnly(
                repository.searchByKeywordPendingFirst("RF-ORD-", pageable).getContent());

        assertEquals(2, mine.size());
        assertEquals(RefundStatus.PENDING_REVIEW, mine.get(0).getStatus(),
                "Yêu cầu đang chờ xét duyệt phải nằm trên yêu cầu đã hoàn tiền");
        assertEquals(codeOld, mine.get(0).getRefundCode());
    }
}
