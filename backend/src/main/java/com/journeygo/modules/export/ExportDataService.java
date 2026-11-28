package com.journeygo.modules.export;

import com.journeygo.modules.audit.entity.SystemAuditLog;
import com.journeygo.modules.audit.repository.SystemAuditLogRepository;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.providerrevenue.entity.ProviderRevenue;
import com.journeygo.modules.providerrevenue.entity.enums.ProviderRevenueStatus;
import com.journeygo.modules.providerrevenue.repository.ProviderRevenueRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tourfeedback.entity.TourCustomerReview;
import com.journeygo.modules.tourfeedback.repository.TourCustomerReviewRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Thu thập dữ liệu cho các tập dữ liệu xuất (D2 — "Export dữ liệu").
 *
 * <p>⚠️ Vì sao tách khỏi lớp sinh file?
 * <ul>
 *   <li>Tách "lấy dữ liệu" và "ghi file" ⇒ có thể kiểm thử phần dữ liệu không cần đụng POI.</li>
 *   <li>Mỗi tập dữ liệu có BỘ LỌC RIÊNG (khoảng ngày, trạng thái, từ khoá) — trả về
 *       một bảng dữ liệu phẳng (danh sách cột + danh số dòng) để lớp ghi file chỉ
 *       cần biết "in ra".</li>
 * </ul>
 *
 * <p>Giới hạn an toàn: mỗi lần xuất tối đa {@link #MAX_ROWS} dòng để không làm cạn
 * bộ nhớ / không tạo file quá lớn khi bảng có hàng triệu bản ghi.
 *
 * <p>⚠️ Batch 2.1 — BỘ LỌC ĐƯỢC ĐẨY XUỐNG SQL.
 * Trước đây mỗi tập dữ liệu gọi {@code findAll(pageable)} (50 000 dòng) rồi lọc
 * trong bộ nhớ ⇒ tải toàn bộ bảng lên RAM chỉ để chọn ra vài chục dòng khớp bộ lọc.
 * Nay mọi điều kiện lọc nằm trong {@code WHERE} của câu truy vấn ⇒ DB chỉ trả về
 * đúng những dòng cần xuất, và {@code fetch join} sẵn các quan hệ để không N+1.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ExportDataService {

    /** Trần số dòng cho một lần xuất. */
    public static final int MAX_ROWS = 50_000;

    /** Múi giờ dùng để quy đổi {@code Instant} (createdAt) → {@code LocalDate} khi lọc theo ngày. */
    private static final ZoneId EXPORT_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final BookingRepository bookingRepository;
    private final RefundRequestRepository refundRequestRepository;
    private final ProviderRevenueRepository providerRevenueRepository;
    private final TourCustomerReviewRepository reviewRepository;
    private final SystemAuditLogRepository auditLogRepository;

    /**
     * Dịch mã trạng thái enum sang nhãn tiếng Việt cho các cột trạng thái trong file xuất.
     *
     * <p>⚠️ File xuất được đọc trực tiếp bởi quản trị viên (đối soát tài chính) ⇒
     * hiển thị {@code CONFIRMED} / {@code COMPLETED} gây khó hiểu. Xem
     * {@link ExportStatusTranslator}.
     */
    private final ExportStatusTranslator statusTranslator;

    // ── Bảng dữ liệu phẳng ───────────────────────────────────────────────────

    /**
     * Một bảng dữ liệu phẳng: tên cột + các dòng (mỗi dòng là danh sách ô kiểu
     * {@link Object} — để lớp ghi file tự quyết định kiểu hiển thị (số / ngày / chuỗi).
     */
    public record ExportTable(List<String> columns, List<List<Object>> rows) {

        public int rowCount() {
            return rows.size();
        }
    }

    // ── Entry point ──────────────────────────────────────────────────────────

    /**
     * Thu thập dữ liệu cho một tập dữ liệu với bộ lọc đã chuẩn hoá.
     *
     * @param dataset   tập dữ liệu (null ⇒ không hợp lệ)
     * @param from      ngày bắt đầu (null = không lọc)
     * @param to        ngày kết thúc (null = không lọc)
     * @param status    trạng thái lọc (null = không lọc) — ý nghĩa phụ thuộc tập dữ liệu
     * @param keyword   từ khoá lọc (null/blank = không lọc)
     */
    @Transactional(readOnly = true)
    public ExportTable collect(ExportDataset dataset,
                               LocalDate from,
                               LocalDate to,
                               String status,
                               String keyword) {
        return switch (dataset) {
            case BOOKINGS -> bookings(from, to, status, keyword);
            case REFUNDS -> refunds(from, to, status, keyword);
            case PROVIDER_REVENUES -> providerRevenues(from, to, status, keyword);
            case TOUR_REVIEWS -> tourReviews(from, to, status, keyword);
            case AUDIT_LOGS -> auditLogs(from, to, status, keyword);
        };
    }

    // ── Từng tập dữ liệu ────────────────────────────────────────────────────

    private ExportTable bookings(LocalDate from, LocalDate to, String status, String keyword) {
        List<String> columns = List.of(
                "Mã đơn", "Tên tour", "Khách hàng", "Email khách", "Ngày trải nghiệm",
                "Trạng thái đơn", "Tổng tiền", "Giảm giá voucher", "Số slot", "Ngày tạo đơn");

        Pageable pageable = exportPageable();
        List<Booking> rows = bookingRepository.findForExport(
                from,
                to,
                parseBookingStatus(status),
                likePattern(keyword),
                pageable);

        List<List<Object>> data = new ArrayList<>(rows.size());
        for (Booking b : rows) {
            data.add(List.of(
                    nz(b.getBookingCode()),
                    nz(b.getTour() != null ? b.getTour().getTitle() : null),
                    nz(b.getTourist() != null ? b.getTourist().getFullName() : null),
                    nz(b.getTourist() != null ? b.getTourist().getEmail() : null),
                    b.getExperienceDate() != null ? b.getExperienceDate().toString() : "",
                    b.getStatus() != null ? statusTranslator.translate(b.getStatus()) : "",
                    b.getTotalAmount() != null ? b.getTotalAmount() : "",
                    b.getDiscountAmount() != null ? b.getDiscountAmount() : "",
                    b.getSlotCount(),
                    b.getCreatedAt() != null ? b.getCreatedAt().toString() : ""));
        }
        return new ExportTable(columns, data);
    }

    private ExportTable refunds(LocalDate from, LocalDate to, String status, String keyword) {
        List<String> columns = List.of(
                "Mã yêu cầu", "Mã đơn", "Khách hàng", "Trạng thái", "Phương thức",
                "Số tiền đề xuất", "Số tiền duyệt", "Số tiền đã hoàn", "Lý do",
                "Ngày tạo", "Ngày xử lý");

        Pageable pageable = exportPageable();
        List<RefundRequest> rows = refundRequestRepository.findForExport(
                startOfDay(from),
                startOfNextDay(to),
                parseRefundStatus(status),
                likePattern(keyword),
                pageable);

        List<List<Object>> data = new ArrayList<>(rows.size());
        for (RefundRequest r : rows) {
            data.add(List.of(
                    nz(r.getRefundCode()),
                    nz(r.getPayment() != null && r.getPayment().getBooking() != null
                            ? r.getPayment().getBooking().getBookingCode() : null),
                    nz(r.getTourist() != null ? r.getTourist().getFullName() : null),
                    r.getStatus() != null ? statusTranslator.translate(r.getStatus()) : "",
                    r.getMethod() != null ? statusTranslator.translate(r.getMethod()) : "",
                    r.getProposedAmount() != null ? r.getProposedAmount() : "",
                    r.getApprovedAmount() != null ? r.getApprovedAmount() : "",
                    r.getRefundedAmount() != null ? r.getRefundedAmount() : "",
                    nz(r.getApprovedReasonCode() != null ? r.getApprovedReasonCode() : r.getDeclaredReasonCode()),
                    r.getCreatedAt() != null ? r.getCreatedAt().toString() : "",
                    r.getReviewedAt() != null ? r.getReviewedAt().toString() : ""));
        }
        return new ExportTable(columns, data);
    }

    private ExportTable providerRevenues(LocalDate from, LocalDate to, String status, String keyword) {
        List<String> columns = List.of(
                "Kỳ doanh thu", "Đối tác", "Mã đơn", "Ngày hoàn thành", "Tổng tiền gốc",
                "Tổng hoàn tiền", "Tỷ lệ hoa hồng", "Hoa hồng nền tảng", "Điều chỉnh",
                "Giảm giá voucher", "Tiền đối tác nhận", "Trạng thái", "Ngày tất toán");

        Pageable pageable = exportPageable();
        List<ProviderRevenue> rows = providerRevenueRepository.findForExport(
                from,
                to,
                parseRevenueStatus(status),
                likePattern(keyword),
                pageable);

        List<List<Object>> data = new ArrayList<>(rows.size());
        for (ProviderRevenue r : rows) {
            data.add(List.of(
                    nz(r.getRevenuePeriod()),
                    nz(r.getProviderProfile() != null ? r.getProviderProfile().getProviderName() : null),
                    nz(r.getBooking() != null ? r.getBooking().getBookingCode() : null),
                    r.getCompletedDate() != null ? r.getCompletedDate().toString() : "",
                    r.getGrossAmount() != null ? r.getGrossAmount() : "",
                    r.getRefundAmount() != null ? r.getRefundAmount() : "",
                    r.getCommissionRate() != null ? r.getCommissionRate() : "",
                    r.getCommissionAmount() != null ? r.getCommissionAmount() : "",
                    r.getAdjustmentAmount() != null ? r.getAdjustmentAmount() : "",
                    r.getVoucherDiscount() != null ? r.getVoucherDiscount() : "",
                    r.getProviderNetAmount() != null ? r.getProviderNetAmount() : "",
                    r.getStatus() != null ? statusTranslator.translate(r.getStatus()) : "",
                    r.getSettledAt() != null ? r.getSettledAt().toString() : ""));
        }
        return new ExportTable(columns, data);
    }

    private ExportTable tourReviews(LocalDate from, LocalDate to, String status, String keyword) {
        List<String> columns = List.of(
                "ID đánh giá", "Tour", "Người viết", "Tổng điểm", "Hướng dẫn viên",
                "Văn hóa", "Lịch trình", "Đáng giá tiền", "Tiêu đề", "Nội dung",
                "Trạng thái hiển thị", "Lý do ẩn", "Có phản hồi", "Ngày trải nghiệm",
                "Ngày tạo");

        Pageable pageable = exportPageable();
        List<TourCustomerReview> rows = reviewRepository.findForExport(
                from,
                to,
                parseReviewVisibility(status),
                likePattern(keyword),
                pageable);

        List<List<Object>> data = new ArrayList<>(rows.size());
        for (TourCustomerReview r : rows) {
            data.add(List.of(
                    r.getId(),
                    nz(r.getTour() != null ? r.getTour().getTitle() : null),
                    nz(r.getReviewer() != null ? r.getReviewer().getFullName() : null),
                    r.getOverallRating() != null ? r.getOverallRating() : "",
                    r.getGuideRating() != null ? r.getGuideRating() : "",
                    r.getCultureRating() != null ? r.getCultureRating() : "",
                    r.getScheduleRating() != null ? r.getScheduleRating() : "",
                    r.getValueRating() != null ? r.getValueRating() : "",
                    nz(r.getTitle()),
                    nz(r.getComment()),
                    r.isHidden() ? "Đã ẩn" : "Đang hiển thị",
                    nz(r.getHiddenReason()),
                    r.getProviderReply() != null ? "Có" : "Không",
                    r.getExperienceDate() != null ? r.getExperienceDate().toString() : "",
                    r.getCreatedAt() != null ? r.getCreatedAt().toString() : ""));
        }
        return new ExportTable(columns, data);
    }

    private ExportTable auditLogs(LocalDate from, LocalDate to, String status, String keyword) {
        List<String> columns = List.of(
                "Thời điểm", "Người thực hiện", "Email", "Vai trò", "Nhóm", "Hành động",
                "Đối tượng", "IP", "Kết quả", "Chi tiết");

        Pageable pageable = exportPageable();
        List<SystemAuditLog> rows = auditLogRepository.findForExport(
                startOfDay(from),
                startOfNextDay(to),
                parseAuditCategory(status),
                likePattern(keyword),
                pageable);

        List<List<Object>> data = new ArrayList<>(rows.size());
        for (SystemAuditLog l : rows) {
            data.add(List.of(
                    l.getCreatedAt() != null ? l.getCreatedAt().toString() : "",
                    nz(l.getActor() != null ? l.getActor().getFullName() : null),
                    nz(l.getActorEmail()),
                    nz(l.getActorRole()),
                    l.getCategory() != null ? statusTranslator.translate(l.getCategory()) : "",
                    nz(l.getAction()),
                    nz(l.getEntityType() != null
                            ? l.getEntityType() + (l.getEntityId() != null ? "#" + l.getEntityId() : "")
                            : null),
                    nz(l.getIpAddress()),
                    l.getOutcome() != null ? statusTranslator.translate(l.getOutcome()) : "",
                    nz(l.getDetail())));
        }
        return new ExportTable(columns, data);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    /** Phân trang chuẩn cho mọi tập dữ liệu xuất: mới nhất trước, giới hạn {@link #MAX_ROWS}. */
    private static Pageable exportPageable() {
        return PageRequest.of(0, MAX_ROWS,
                Sort.by(Sort.Direction.DESC, "createdAt"));
    }

    /**
     * Chuẩn hoá từ khoá thành mẫu {@code LIKE} (đã lower-case).
     *
     * <p>Trả về {@code null} khi không lọc ⇒ câu truy vấn bỏ qua nhánh từ khoá.
     *
     * <p>⚠️ Escape ký tự {@code %} / {@code _} của người dùng để tránh truy vấn
     * "rộng" ngoài ý muốn (ví dụ từ khoá {@code %} sẽ khớp toàn bộ bảng).
     */
    private static String likePattern(String keyword) {
        if (keyword == null || keyword.isBlank()) {
            return null;
        }
        String escaped = keyword.trim().toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
        return "%" + escaped + "%";
    }

    /** Đầu ngày (Asia/Ho_Chi_Minh) — {@code null} nếu không lọc. */
    private static Instant startOfDay(LocalDate date) {
        return date == null ? null : date.atStartOfDay(EXPORT_ZONE).toInstant();
    }

    /** Đầu ngày KẾ TIẾP (Asia/Ho_Chi_Minh) — dùng làm mốc trên (exclusive) cho {@code createdAt}. */
    private static Instant startOfNextDay(LocalDate date) {
        return date == null ? null : date.plusDays(1).atStartOfDay(EXPORT_ZONE).toInstant();
    }

    private BookingStatus parseBookingStatus(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        try {
            return BookingStatus.valueOf(statusTranslator.toStatusCode(status));
        } catch (IllegalArgumentException ex) {
            // Trạng thái lạ ⇒ không lọc theo trạng thái (không ném lỗi cho Admin).
            return null;
        }
    }

    private RefundStatus parseRefundStatus(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        try {
            return RefundStatus.valueOf(statusTranslator.toStatusCode(status));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private ProviderRevenueStatus parseRevenueStatus(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        try {
            return ProviderRevenueStatus.valueOf(statusTranslator.toStatusCode(status));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private SystemAuditLog.Category parseAuditCategory(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        try {
            return SystemAuditLog.Category.valueOf(statusTranslator.toStatusCode(status));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    /**
     * Quy đổi bộ lọc "trạng thái hiển thị" của đánh giá sang cờ {@code hidden}.
     *
     * @return {@code null} = không lọc, {@code true} = chỉ đánh giá bị ẩn,
     *         {@code false} = chỉ đánh giá đang hiển thị
     */
    private Boolean parseReviewVisibility(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        String normalized = statusTranslator.toStatusCode(status).toUpperCase(Locale.ROOT);
        if ("HIDDEN".equals(normalized)) {
            return Boolean.TRUE;
        }
        if ("VISIBLE".equals(normalized)) {
            return Boolean.FALSE;
        }
        return null;
    }

    private static String nz(String value) {
        return value == null ? "" : value;
    }
}
