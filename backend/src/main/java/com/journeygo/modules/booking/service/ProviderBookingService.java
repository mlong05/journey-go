package com.journeygo.modules.booking.service;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.response.BookingResponse;
import com.journeygo.modules.booking.dto.response.PassengerChangeItemResponse;
import com.journeygo.modules.booking.dto.response.ProviderDepartureResponse;
import com.journeygo.modules.booking.dto.response.ProviderPassengerChangeResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.refund.entity.enums.RefundStatus;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.refund.service.PersonalRefundPolicy;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourSlot;
import com.journeygo.modules.tour.entity.TourSlotStatus;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Góc nhìn dành cho <b>Đối tác (Content Provider)</b> — danh sách khách đã đặt tour
 * của họ, kèm danh sách hành khách đầy đủ.
 *
 * <p>Quy tắc:
 * <ul>
 *   <li>Đối tác chỉ xem được booking của tour do chính mình tạo ({@code Tour.createdBy}).</li>
 *   <li>Đối tác không được sửa thông tin booking của khách — mọi thay đổi phải qua
 *       yêu cầu thay đổi hành khách mà người đặt gửi.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ProviderBookingService {

    private final BookingRepository bookingRepository;
    private final BookingPassengerRepository passengerRepository;
    private final BookingPassengerChangeRepository changeRepository;
    private final TourRepository tourRepository;
    private final TourSlotRepository tourSlotRepository;
    private final RefundRequestRepository refundRequestRepository;

    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    /** Biên dưới / trên khi lọc "tất cả" hoặc "đã qua" (tránh tham số null với PostgreSQL). */
    private static final LocalDate MIN_DATE = LocalDate.of(2000, 1, 1);
    private static final LocalDate MAX_DATE = LocalDate.of(2100, 12, 31);

    /**
     * Trạng thái đơn ĐÃ THANH TOÁN ⇒ khách thực sự tham gia chuyến đi.
     *
     * <p>Danh sách "Khách hàng đã đặt tour" của đối tác dùng để đối tác biết chuyến đi
     * có bao nhiêu người tham gia để quản lý ⇒ đơn chưa thanh toán (PENDING_PAYMENT),
     * đơn quá hạn (EXPIRED) và đơn đã hủy (CANCELLED) KHÔNG được xuất hiện.
     */
    private static final List<BookingStatus> ATTENDING_STATUSES = List.of(
            BookingStatus.CONFIRMED, BookingStatus.COMPLETED);

    /**
     * Trạng thái yêu cầu hoàn tiền ⇒ khách đã (đang) được hoàn tiền ⇒ không còn tham gia.
     *
     * <p>Gồm cả {@code APPROVED} (Admin đã duyệt nhưng tiền chưa về) và các trạng thái
     * đang xử lý / hoàn thành. Yêu cầu chưa được duyệt ({@code PENDING_REVIEW}) vẫn giữ
     * khách trong danh sách cho tới khi Admin quyết định.
     */
    private static final List<RefundStatus> REFUNDED_OUT_STATUSES = List.of(
            RefundStatus.APPROVED,
            RefundStatus.VNPAY_PROCESSING,
            RefundStatus.MANUAL_TRANSFER_PENDING,
            RefundStatus.REFUND_PROCESSING,
            RefundStatus.REFUNDED);

    /**
     * Danh sách booking của các tour mà đối tác sở hữu, lọc tuỳ chọn theo tour, ngày
     * khởi hành và trạng thái.
     *
     * <p>⚠️ Đây là danh sách "khách THAM GIA" cho đối tác quản lý chuyến đi ⇒ chỉ trả về
     * đơn ĐÃ THANH TOÁN thành công ({@code CONFIRMED} / {@code COMPLETED}).
     * Đơn chưa thanh toán ({@code PENDING_PAYMENT}), quá hạn ({@code EXPIRED}) hoặc đã hủy
     * ({@code CANCELLED}) bị loại. Đơn đã được Admin duyệt hoàn tiền cũng bị loại.
     */
    @Transactional(readOnly = true)
    public PageResponse<BookingResponse> listProviderBookings(Long providerId, Long tourId, LocalDate date,
                                                              List<BookingStatus> statuses, Pageable pageable) {
        Set<Long> refundedBookingIds = findRefundedBookingIds(providerId);
        Specification<Booking> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("tour").get("createdBy").get("id"), providerId));
            // Chỉ đơn đã thanh toán ⇒ khách thực sự tham gia chuyến đi.
            where.add(root.get("status").in(ATTENDING_STATUSES));
            if (tourId != null) {
                where.add(cb.equal(root.get("tour").get("tourId"), tourId));
            }
            if (date != null) {
                where.add(cb.equal(root.get("experienceDate"), date));
            }
            if (statuses != null && !statuses.isEmpty()) {
                where.add(root.get("status").in(statuses));
            }
            // Đơn đã được Admin duyệt hoàn tiền ⇒ khách không còn tham gia ⇒ loại.
            if (!refundedBookingIds.isEmpty()) {
                where.add(cb.not(root.get("id").in(refundedBookingIds)));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        Page<Booking> page = bookingRepository.findAll(spec, pageable);
        // ⚠️ (SPAM-01) Số yêu cầu đổi hành khách theo từng booking — gom 1 câu
        // query cho cả trang (không N+1) ⇒ đối tác thấy ngay đơn nào khách gửi
        // yêu cầu nhiều lần (dấu hiệu spam / trục lợi) để cân nhắc từ chối.
        Map<Long, ChangeRequestStats> statsByBooking = loadBookingChangeStats(page.getContent());
        return PageResponse.from(page,
                b -> toProviderBookingResponse(b, statsByBooking));
    }

    /**
     * (SPAM-01) Thống kê số yêu cầu đổi hành khách theo booking (cho danh sách đơn).
     *
     * @param bookings các booking của trang hiện tại
     * @return map {@code bookingId → thống kê}
     */
    private Map<Long, ChangeRequestStats> loadBookingChangeStats(List<Booking> bookings) {
        Map<Long, ChangeRequestStats> result = new HashMap<>();
        if (bookings == null || bookings.isEmpty()) {
            return result;
        }
        List<Long> bookingIds = bookings.stream()
                .map(Booking::getId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (bookingIds.isEmpty()) {
            return result;
        }
        for (Object[] row : changeRepository.countChangesByBookingIds(bookingIds)) {
            Long bookingId = (Long) row[0];
            result.put(bookingId, new ChangeRequestStats(((Number) row[1]).intValue(), 0, 0));
        }
        for (Long bookingId : bookingIds) {
            for (Object[] row : changeRepository.countByBooking_IdGroupByStatus(bookingId)) {
                PassengerChangeStatus st = (PassengerChangeStatus) row[0];
                int count = ((Number) row[1]).intValue();
                ChangeRequestStats current = result.get(bookingId);
                if (current == null) {
                    current = new ChangeRequestStats(0, 0, 0);
                    result.put(bookingId, current);
                }
                if (st == PassengerChangeStatus.PENDING) {
                    current.pending = count;
                } else if (st == PassengerChangeStatus.REJECTED) {
                    current.rejected = count;
                }
            }
        }
        return result;
    }

    /**
     * (SPAM-01) Dựng {@link BookingResponse} cho đối tác kèm số yêu cầu đổi hành khách.
     */
    private BookingResponse toProviderBookingResponse(Booking booking,
                                                      Map<Long, ChangeRequestStats> statsByBooking) {
        ChangeRequestStats stats = statsByBooking.get(booking.getId());
        BookingResponse response = BookingResponse.fromEntity(booking);
        if (response == null) {
            return null;
        }
        return response.toBuilder()
                .changeRequestCount(stats != null ? stats.total() : 0)
                .build();
    }

    /** ID các đơn của đối tác đã được Admin duyệt hoàn tiền. */
    private Set<Long> findRefundedBookingIds(Long providerId) {
        return new HashSet<>(refundRequestRepository
                .findRefundedBookingIds(providerId, REFUNDED_OUT_STATUSES));
    }

    /** Phạm vi thời gian của màn "Theo lịch khởi hành". */
    public enum DepartureScope { UPCOMING, PAST, ALL }

    /**
     * Danh sách lịch khởi hành (tour × ngày) của đối tác kèm số khách đã đăng ký.
     *
     * <p>Nguồn dữ liệu: slot của tour ({@code tour_slots}) hợp với các ngày có booking
     * (tour cũ có thể có booking mà không có slot). Mặc định chỉ trả các ngày có ít nhất
     * một đơn (bất kỳ trạng thái nào); {@code includeEmpty = true} trả cả slot chưa có ai đặt.
     */
    @Transactional(readOnly = true)
    public PageResponse<ProviderDepartureResponse> listDepartures(Long providerId, Long tourId,
                                                                   DepartureScope scope, LocalDate from, LocalDate to,
                                                                   boolean includeEmpty, Pageable pageable) {
        LocalDate today = LocalDate.now(VIETNAM_ZONE);
        DepartureScope effectiveScope = scope == null ? DepartureScope.UPCOMING : scope;
        LocalDate lower = from != null ? from
                : effectiveScope == DepartureScope.UPCOMING ? today : MIN_DATE;
        LocalDate upper = to != null ? to
                : effectiveScope == DepartureScope.PAST ? today.minusDays(1) : MAX_DATE;

        Map<DepartureKey, DepartureAccumulator> rows = new LinkedHashMap<>();
        if (!lower.isAfter(upper)) {
            for (TourSlot slot : tourSlotRepository.findProviderSlotsBetween(providerId, lower, upper)) {
                Tour tour = slot.getTour();
                if (tourId != null && !tourId.equals(tour.getTourId())) continue;
                DepartureAccumulator acc = rows.computeIfAbsent(
                        new DepartureKey(tour.getTourId(), slot.getSlotDate()), k -> new DepartureAccumulator());
                acc.tourTitle = tour.getTitle();
                acc.capacity = slot.getCapacity();
                acc.reservedSeats = slot.getBookedCount();
                acc.slotStatus = slot.getStatus();
            }
            // Chỗ bị chiếm bởi đơn đã hoàn tiền ⇒ trừ ra khỏi số chỗ đang giữ.
            for (Object[] r : bookingRepository.aggregateProviderRefundedSlots(
                    providerId, lower, upper, REFUNDED_OUT_STATUSES)) {
                Long rowTourId = (Long) r[0];
                if (tourId != null && !tourId.equals(rowTourId)) continue;
                DepartureAccumulator acc = rows.get(new DepartureKey(rowTourId, (LocalDate) r[1]));
                if (acc == null) continue;
                acc.refundedSeats += ((Number) r[2]).intValue();
            }
            for (Object[] r : bookingRepository.aggregateProviderBookings(
                    providerId, lower, upper, REFUNDED_OUT_STATUSES)) {
                Long rowTourId = (Long) r[0];
                if (tourId != null && !tourId.equals(rowTourId)) continue;
                BookingStatus status = (BookingStatus) r[2];
                int count = ((Number) r[3]).intValue();
                // ⚠️ Đơn EXPIRED (quá hạn thanh toán) / CANCELLED (đã hủy) bị LOẠI hoàn toàn
                // — đây là danh sách khách THAM GIA, chúng không phải khách của chuyến đi.
                if (status == BookingStatus.EXPIRED || status == BookingStatus.CANCELLED) {
                    continue;
                }
                DepartureAccumulator acc = rows.computeIfAbsent(
                        new DepartureKey(rowTourId, (LocalDate) r[1]), k -> new DepartureAccumulator());
                acc.anyBooking = true;
                if (isRegistered(status)) {
                    acc.confirmedBookings += count;
                    acc.revenue = acc.revenue.add(toBigDecimal(r[4]));
                } else if (status == BookingStatus.PENDING_PAYMENT) {
                    acc.pendingBookings += count;
                }
            }
            for (Object[] r : passengerRepository.aggregateProviderPassengers(
                    providerId, lower, upper, REFUNDED_OUT_STATUSES)) {
                Long rowTourId = (Long) r[0];
                if (tourId != null && !tourId.equals(rowTourId)) continue;
                DepartureAccumulator acc = rows.get(new DepartureKey(rowTourId, (LocalDate) r[1]));
                if (acc == null) continue;
                BookingStatus status = (BookingStatus) r[2];
                // ⚠️ Hành khách của đơn quá hạn / đã hủy KHÔNG tham gia chuyến đi.
                if (status == BookingStatus.EXPIRED || status == BookingStatus.CANCELLED) {
                    continue;
                }
                GuestType guestType = (GuestType) r[3];
                int guests = ((Number) r[4]).intValue();
                int seats = r[5] == null ? 0 : ((Number) r[5]).intValue();
                if (isRegistered(status)) {
                    acc.confirmedGuests += guests;
                    acc.confirmedSeats += seats;
                    acc.guestBreakdown.merge(guestType, guests, Integer::sum);
                } else if (status == BookingStatus.PENDING_PAYMENT) {
                    acc.pendingGuests += guests;
                    acc.pendingSeats += seats;
                }
            }
        }

        // Tour không có slot trong khoảng ngày ⇒ chưa có tên, nạp bổ sung.
        Set<Long> missingTitles = new HashSet<>();
        rows.forEach((k, acc) -> { if (acc.tourTitle == null) missingTitles.add(k.tourId()); });
        Map<Long, String> titles = new HashMap<>();
        tourRepository.findAllById(missingTitles).forEach(t -> titles.put(t.getTourId(), t.getTitle()));

        Comparator<Map.Entry<DepartureKey, DepartureAccumulator>> byDate = buildDateComparator(effectiveScope, today);
        List<ProviderDepartureResponse> all = rows.entrySet().stream()
                .filter(e -> includeEmpty || e.getValue().anyBooking)
                .sorted(byDate.thenComparing(e -> e.getKey().tourId()))
                .map(e -> e.getValue().toResponse(e.getKey(),
                        titles.getOrDefault(e.getKey().tourId(), null), today))
                .toList();

        int start = (int) Math.min(pageable.getOffset(), all.size());
        int end = Math.min(start + pageable.getPageSize(), all.size());
        return PageResponse.from(new PageImpl<>(all.subList(start, end), pageable, all.size()));
    }

    /**
     * Sắp xếp departure theo ngày đi:
     * <ul>
     *   <li>{@code UPCOMING}: ngày tăng dần (gần nhất lên đầu).</li>
     *   <li>{@code PAST}: ngày giảm dần (gần nhất vừa qua lên đầu).</li>
     *   <li>{@code ALL}: các chuyến sắp diễn ra (ngày &gt;= hôm nay) tăng dần đứng trước,
     *       sau đó tới các chuyến đã qua giảm dần.</li>
     * </ul>
     */
    private static Comparator<Map.Entry<DepartureKey, DepartureAccumulator>> buildDateComparator(
            DepartureScope scope, LocalDate today) {
        Comparator<Map.Entry<DepartureKey, DepartureAccumulator>> asc =
                Comparator.comparing(e -> e.getKey().date());
        Comparator<Map.Entry<DepartureKey, DepartureAccumulator>> desc = asc.reversed();
        if (scope == DepartureScope.PAST) return desc;
        if (scope == DepartureScope.ALL) {
            // Chuyến sắp diễn ra (>= hôm nay) đứng trước & tăng dần;
            // sau đó là các chuyến đã qua, giảm dần.
            return (a, b) -> {
                boolean pastA = a.getKey().date().isBefore(today);
                boolean pastB = b.getKey().date().isBefore(today);
                if (pastA != pastB) return pastA ? 1 : -1;
                return pastA
                        ? b.getKey().date().compareTo(a.getKey().date())
                        : a.getKey().date().compareTo(b.getKey().date());
            };
        }
        return asc;
    }

    /** Booking được tính là "khách đã đăng ký". */
    private static boolean isRegistered(BookingStatus status) {
        return status == BookingStatus.CONFIRMED || status == BookingStatus.COMPLETED;
    }

    private static BigDecimal toBigDecimal(Object value) {
        if (value == null) return BigDecimal.ZERO;
        if (value instanceof BigDecimal bd) return bd;
        return new BigDecimal(value.toString());
    }

    private record DepartureKey(Long tourId, LocalDate date) {
    }

    private static final class DepartureAccumulator {
        String tourTitle;
        Integer capacity;
        Integer reservedSeats;
        TourSlotStatus slotStatus;
        boolean anyBooking;
        int confirmedBookings;
        int confirmedGuests;
        int confirmedSeats;
        int pendingBookings;
        int pendingGuests;
        int pendingSeats;
        /** Số chỗ còn bị giữ bởi đơn đã được Admin duyệt hoàn tiền. */
        int refundedSeats;
        BigDecimal revenue = BigDecimal.ZERO;
        final Map<GuestType, Integer> guestBreakdown = new EnumMap<>(GuestType.class);

        ProviderDepartureResponse toResponse(DepartureKey key, String fallbackTitle, LocalDate today) {
            // Số chỗ đang chiếm thực tế = chỗ đã giữ trên slot − chỗ của đơn đã hoàn tiền.
            Integer seatsHeld = reservedSeats == null ? null : Math.max(0, reservedSeats - refundedSeats);
            return new ProviderDepartureResponse(key.tourId(),
                    tourTitle != null ? tourTitle : fallbackTitle,
                    key.date(), capacity, seatsHeld, slotStatus,
                    confirmedBookings, confirmedGuests, confirmedSeats,
                    pendingBookings, pendingGuests, pendingSeats,
                    guestBreakdown, revenue, key.date().isBefore(today));
        }
    }

    /**
     * Chi tiết booking kèm danh sách hành khách — dành cho đối tác.
     */
    @Transactional(readOnly = true)
    public BookingResponse getProviderBooking(Long bookingId, Long providerId) {
        Booking booking = bookingRepository.findByIdWithRelations(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        requireOwnTour(booking, providerId);
        // ⚠️ (SPAM-01) Kèm số yêu cầu đổi hành khách — đối tác cần thấy ngay
        // "khách đã gửi N yêu cầu" để đánh giá spam / trục lợi trước khi duyệt.
        ChangeRequestStats stats = getChangeRequestStats(bookingId);
        return BookingResponse.fromEntity(booking).toBuilder()
                .changeRequestCount(stats.total())
                .build();
    }

    /**
     * Danh sách hành khách của một booking — dành cho đối tác (quyền xem "toàn bộ khách hàng
     * đã đặt tour" và "danh sách hành khách").
     */
    @Transactional(readOnly = true)
    public List<BookingPassenger> listPassengers(Long bookingId, Long providerId) {
        Booking booking = bookingRepository.findByIdWithRelations(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        requireOwnTour(booking, providerId);
        return passengerRepository.findByBooking_IdOrderByCreatedAtAsc(bookingId);
    }

    // ── Yêu cầu đổi hành khách (góc nhìn đối tác) ────────────────────────────

    /**
     * Danh sách yêu cầu đổi hành khách của các tour do đối tác tạo.
     *
     * <p>Đây là màn "xét duyệt" riêng cho đối tác: trước đây đối tác phải mở từng đơn
     * ở tab "Theo đơn" mới thấy yêu cầu đổi hành khách ⇒ dễ bỏ sót.
     *
     * @param status lọc theo trạng thái (null = tất cả)
     * @param tourId lọc theo tour (null = tất cả)
     */
    @Transactional(readOnly = true)
    public PageResponse<ProviderPassengerChangeResponse> listPassengerChanges(Long providerId,
                                                                               PassengerChangeStatus status,
                                                                               Long tourId,
                                                                               Pageable pageable) {
        Page<BookingPassengerChange> page = changeRepository.findForProvider(providerId, status, tourId, pageable);
        // ⚠️ (SPAM-01) Thống kê số yêu cầu đổi hành khách theo từng booking — gom 1
        // câu query cho cả trang (không N+1) ⇒ đối tác thấy ngay "khách đã gửi N
        // yêu cầu" để đánh giá spam / trục lợi trước khi duyệt.
        Map<Long, ChangeRequestStats> statsByBooking = loadChangeRequestStats(page.getContent());
        return PageResponse.from(page, c -> toProviderChangeResponse(c, statsByBooking));
    }

    /**
     * (SPAM-01) Thống kê số yêu cầu đổi hành khách của các booking trong trang.
     *
     * @param changes các yêu cầu của trang hiện tại
     * @return map {@code bookingId → thống kê số yêu cầu}
     */
    private Map<Long, ChangeRequestStats> loadChangeRequestStats(List<BookingPassengerChange> changes) {
        Map<Long, ChangeRequestStats> result = new HashMap<>();
        if (changes == null || changes.isEmpty()) {
            return result;
        }
        List<Long> bookingIds = changes.stream()
                .map(BookingPassengerChange::getBooking)
                .filter(b -> b != null && b.getId() != null)
                .map(Booking::getId)
                .distinct()
                .toList();
        if (bookingIds.isEmpty()) {
            return result;
        }
        for (Object[] row : changeRepository.countChangesByBookingIds(bookingIds)) {
            Long bookingId = (Long) row[0];
            int total = ((Number) row[1]).intValue();
            result.put(bookingId, new ChangeRequestStats(total, 0, 0));
        }
        // Số lần theo trạng thái — gom thêm 1 câu query cho toàn bộ booking trong trang.
        for (Long bookingId : bookingIds) {
            for (Object[] row : changeRepository.countByBooking_IdGroupByStatus(bookingId)) {
                PassengerChangeStatus st = (PassengerChangeStatus) row[0];
                int count = ((Number) row[1]).intValue();
                ChangeRequestStats current = result.get(bookingId);
                if (current == null) {
                    current = new ChangeRequestStats(0, 0, 0);
                    result.put(bookingId, current);
                }
                if (st == PassengerChangeStatus.PENDING) {
                    current.pending = count;
                } else if (st == PassengerChangeStatus.REJECTED) {
                    current.rejected = count;
                }
            }
        }
        return result;
    }

    /**
     * (SPAM-01) Thống kê số yêu cầu đổi hành khách của một booking.
     *
     * @param bookingId id booking
     * @return thống kê (tổng / đang chờ / đã từ chối)
     */
    @Transactional(readOnly = true)
    public ChangeRequestStats getChangeRequestStats(Long bookingId) {
        if (bookingId == null) {
            return new ChangeRequestStats(0, 0, 0);
        }
        long total = changeRepository.countByBooking_Id(bookingId);
        int pending = 0;
        int rejected = 0;
        for (Object[] row : changeRepository.countByBooking_IdGroupByStatus(bookingId)) {
            PassengerChangeStatus st = (PassengerChangeStatus) row[0];
            int count = ((Number) row[1]).intValue();
            if (st == PassengerChangeStatus.PENDING) {
                pending = count;
            } else if (st == PassengerChangeStatus.REJECTED) {
                rejected = count;
            }
        }
        return new ChangeRequestStats((int) total, pending, rejected);
    }

    /**
     * (SPAM-01) Thống kê số yêu cầu đổi hành khách.
     *
     * <p>⚠️ Dùng class có field gán được (không phải {@code record}) vì cần
     * cập nhật dần theo từng trạng thái trong vòng lặp.
     *
     * @param total    tổng số yêu cầu (mọi trạng thái)
     * @param pending  số yêu cầu đang chờ xử lý
     * @param rejected số yêu cầu đã bị từ chối
     */
    public static final class ChangeRequestStats {
        int total;
        int pending;
        int rejected;

        ChangeRequestStats(int total, int pending, int rejected) {
            this.total = total;
            this.pending = pending;
            this.rejected = rejected;
        }

        public int total() {
            return total;
        }

        public int pending() {
            return pending;
        }

        public int rejected() {
            return rejected;
        }
    }

    /** Chuyển entity yêu cầu đổi hành khách sang DTO góc nhìn đối tác. */
    private ProviderPassengerChangeResponse toProviderChangeResponse(BookingPassengerChange c) {
        return toProviderChangeResponse(c, Map.of());
    }

    /**
     * Chuyển entity yêu cầu đổi hành khách sang DTO góc nhìn đối tác.
     *
     * @param statsByBooking thống kê số yêu cầu theo booking (SPAM-01)
     */
    private ProviderPassengerChangeResponse toProviderChangeResponse(BookingPassengerChange c,
                                                                     Map<Long, ChangeRequestStats> statsByBooking) {
        if (c == null) {
            return null;
        }
        Booking booking = c.getBooking();
        List<BookingPassengerChangeItem> entityItems = c.getItems();
        List<PassengerChangeItemResponse> items = entityItems == null ? List.of() : entityItems.stream()
                .map(i -> PassengerChangeItemResponse.fromEntity(i,
                        i.getPassenger() != null ? i.getPassenger().getFullName() : null))
                .toList();

        // ⚠️ (BUG-REF-01) Chính sách hoàn cho đổi hành khách: HOÀN 100% PHẦN CHÊNH LỆCH.
        //
        // Khách KHÔNG hủy tour — họ vẫn đi tour với danh sách hành khách mới, chỉ
        // được giảm giá ⇒ KHÔNG áp bậc thời gian 80%/50%/0% của nhóm "Lỗi khách
        // hàng" (bậc đó dành cho khách HỦY tour). Khớp với
        // `RefundService.calculatePassengerChangeRefundAmount`.
        //
        // ⇒ `refundTier` = "FULL" và `refundRate` = 1.0 ⇒ số tiền hoàn dự kiến
        //   = đúng phần chênh lệch giá (VD: 500.000đ), khớp với số tiền Admin duyệt.
        PersonalRefundPolicy.Tier refundTier = PersonalRefundPolicy.Tier.FULL;

        // ⚠️ (SPAM-01) Số yêu cầu đổi hành khách của đơn này — đối tác dùng để
        // đánh giá yêu cầu là spam / trục lợi hay hợp lệ trước khi duyệt.
        ChangeRequestStats stats = booking != null && booking.getId() != null
                ? statsByBooking.get(booking.getId())
                : null;
        int totalCount = stats != null ? stats.total() : 1;
        int pendingCount = stats != null ? stats.pending() : 0;
        int rejectedCount = stats != null ? stats.rejected() : 0;

        return ProviderPassengerChangeResponse.builder()
                .id(c.getId())
                .bookingId(booking != null ? booking.getId() : null)
                .bookingCode(booking != null ? booking.getBookingCode() : null)
                .touristName(booking != null && booking.getTourist() != null
                        ? booking.getTourist().getFullName() : null)
                .touristEmail(booking != null && booking.getTourist() != null
                        ? booking.getTourist().getEmail() : null)
                .tourId(booking != null && booking.getTour() != null ? booking.getTour().getTourId() : null)
                .tourTitle(booking != null && booking.getTour() != null ? booking.getTour().getTitle() : null)
                .experienceDate(booking != null ? booking.getExperienceDate() : null)
                .bookingTotalAmount(booking != null ? booking.getTotalAmount() : null)
                .passengerName(c.getPassenger() != null ? c.getPassenger().getFullName() : null)
                .passengerCount(items.isEmpty() ? 1 : items.size())
                .priceDelta(c.getPriceDelta())
                .reason(c.getReason())
                .status(c.getStatus() != null ? c.getStatus().name() : null)
                .bankAccountNumber(c.getBankAccountNumber())
                .bankAccountName(c.getBankAccountName())
                .bankName(c.getBankName())
                .tourRefundPolicy(booking != null && booking.getTour() != null
                        ? booking.getTour().getRefundPolicy() : null)
                .refundTier(refundTier.name())
                .refundRate(refundTier.getRate())
                .estimatedRefundAmount(estimatedRefund(c))
                .totalChangeRequestCount(totalCount)
                .pendingChangeRequestCount(pendingCount)
                .rejectedChangeRequestCount(rejectedCount)
                .items(items)
                .createdAt(c.getCreatedAt())
                .processedAt(c.getProcessedAt())
                .build();
    }

    /**
     * Bậc chính sách hoàn áp dụng cho yêu cầu đổi hành khách.
     *
     * @deprecated (BUG-REF-01) Yêu cầu đổi hành khách luôn hoàn <b>100%</b> phần chênh
     * lệch giá ⇒ không còn bậc thời gian 80%/50%/0%. Giữ hàm để các chỗ gọi cũ
     * không vỡ, nhưng kết quả KHÔNG dùng để tính tiền nữa.
     */
    @Deprecated
    private PersonalRefundPolicy.Tier refundTierOf(BookingPassengerChange c) {
        LocalDate experienceDate = c.getBooking() != null ? c.getBooking().getExperienceDate() : null;
        return PersonalRefundPolicy.tierOf(experienceDate, c.getCreatedAt());
    }

    /**
     * Số tiền hoàn DỰ KIẾN = 100% phần chênh lệch giá.
     *
     * <p>⚠️ (BUG-REF-01) KHÔNG nhân với bậc thời gian 80%/50%/0% — yêu cầu đổi hành
     * khách luôn hoàn 100% phần chênh lệch. Khớp với
     * {@code RefundService.calculatePassengerChangeRefundAmount} ⇒ số tiền đối tác
     * thấy ở đây = đúng số tiền Admin sẽ duyệt.
     *
     * <p>⚠️ Chỉ là ước tính — số tiền thực nhận do nhà tour duyệt trong luồng hoàn tiền.
     */
    private BigDecimal estimatedRefund(BookingPassengerChange c) {
        BigDecimal delta = c.getPriceDelta();
        if (delta == null || delta.compareTo(BigDecimal.ZERO) >= 0) {
            return null;
        }
        return delta.abs().setScale(2, java.math.RoundingMode.HALF_UP);
    }

    /**
     * Kiểm tra đối tác có sở hữu tour của booking hay không.
     */
    public void requireOwnTour(Booking booking, Long providerId) {
        Tour tour = booking.getTour();
        Long ownerId = tour != null && tour.getCreatedBy() != null ? tour.getCreatedBy().getId() : null;
        if (ownerId == null || !ownerId.equals(providerId)) {
            throw new AppException(ErrorCode.UNAUTHORIZED,
                    "Bạn chỉ có thể xem booking của tour do mình tạo");
        }
    }

    /**
     * Đối tác có sở hữu tour này không.
     */
    public boolean ownsTour(Long tourId, Long providerId) {
        return tourRepository.findByTourId(tourId)
                .map(t -> t.getCreatedBy() != null && providerId.equals(t.getCreatedBy().getId()))
                .orElse(false);
    }
}
