package com.journeygo.modules.booking.service;

import com.journeygo.common.dto.PageResponse;
import com.journeygo.modules.booking.dto.response.ProviderPassengerChangeResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.repository.TourRepository;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

/**
 * Màn "Xét duyệt đổi hành khách" của ĐỐI TÁC.
 *
 * <p>Kiểm chứng việc dựng DTO góc nhìn đối tác: phải kèm ngữ cảnh của đơn (tên tour,
 * mã đơn, người đặt, ngày khởi hành) + chi tiết lô hành khách + chênh lệch giá +
 * thông tin tài khoản nhận tiền hoàn.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ProviderPassengerChangeListTest {

    @Mock
    private BookingRepository bookingRepository;
    @Mock
    private BookingPassengerRepository passengerRepository;
    @Mock
    private BookingPassengerChangeRepository changeRepository;
    @Mock
    private TourRepository tourRepository;
    @Mock
    private TourSlotRepository tourSlotRepository;
    @Mock
    private RefundRequestRepository refundRequestRepository;

    @InjectMocks
    private ProviderBookingService service;

    private static final Long PROVIDER_ID = 4L;
    private static final Long BOOKING_ID = 42L;

    private Booking booking;
    private BookingPassengerChange change;

    @BeforeEach
    void setUp() {
        User tourist = User.builder().id(8L).fullName("Nguyen Van A").email("a@example.com").build();
        User provider = User.builder().id(PROVIDER_ID).fullName("Ban Quản Lý").build();
        Tour tour = Tour.builder().tourId(7L).title("Tour Hà Nội").createdBy(provider).build();

        booking = Booking.builder()
                .id(BOOKING_ID)
                .bookingCode("JG-001")
                .tourist(tourist)
                .tour(tour)
                .experienceDate(LocalDate.of(2026, 12, 28))
                .totalAmount(new BigDecimal("2500000"))
                .build();

        BookingPassenger passenger = BookingPassenger.builder()
                .id(20L)
                .booking(booking)
                .fullName("Tran Thi A")
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("1000000"))
                .build();

        change = BookingPassengerChange.builder()
                .id(99L)
                .booking(booking)
                .passenger(passenger)
                .requestedBy(8L)
                .priceDelta(new BigDecimal("-500000"))
                .reason("Đổi cho con")
                .status(PassengerChangeStatus.PENDING)
                .bankAccountNumber("0123456789")
                .bankAccountName("NGUYEN VAN A")
                .bankName("Vietcombank")
                .items(new ArrayList<>())
                .build();

        change.getItems().add(BookingPassengerChangeItem.builder()
                .id(11L)
                .change(change)
                .passenger(passenger)
                .oldData("{\"fullName\":\"Tran Thi A\",\"guestType\":\"ADULT\",\"price\":1000000}")
                .newData("{\"fullName\":\"Nguyen Van New\",\"guestType\":\"CHILD\",\"price\":500000}")
                .priceDelta(new BigDecimal("-500000"))
                .build());
    }

    @Test
    @DisplayName("Danh sach yeu cau doi hanh khach kem day du ngu canh cua don + chi tiet lo")
    void listPassengerChanges_mapsBookingContextAndItems() {
        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.PENDING),
                eq(null), any()))
                .thenReturn(new PageImpl<>(List.of(change), PageRequest.of(0, 10), 1));

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.PENDING, null,
                        PageRequest.of(0, 10));

        assertEquals(1, res.getTotalElements());
        ProviderPassengerChangeResponse row = res.getContent().get(0);

        assertEquals(99L, row.id());
        assertEquals(BOOKING_ID, row.bookingId());
        assertEquals("JG-001", row.bookingCode());
        assertEquals("Tour Hà Nội", row.tourTitle());
        assertEquals("Nguyen Van A", row.touristName());
        assertEquals(LocalDate.of(2026, 12, 28), row.experienceDate());
        assertEquals(new BigDecimal("2500000"), row.bookingTotalAmount());
        assertEquals("Tran Thi A", row.passengerName());
        assertEquals(1, row.passengerCount());
        assertEquals(new BigDecimal("-500000"), row.priceDelta());
        assertEquals("PENDING", row.status());
        assertEquals("0123456789", row.bankAccountNumber());
        assertEquals("NGUYEN VAN A", row.bankAccountName());
        assertEquals("Vietcombank", row.bankName());
        assertEquals("Đổi cho con", row.reason());

        // Chi tiết lô: mỗi item kèm dữ liệu trước / sau + chênh lệch riêng.
        assertEquals(1, row.items().size());
        assertEquals(11L, row.items().get(0).id());
        assertEquals(new BigDecimal("-500000"), row.items().get(0).priceDelta());
        assertEquals("Tran Thi A", row.items().get(0).passengerName());
    }

    @Test
    @DisplayName("Loc trang thai + tour duoc truyen xuong repository")
    void listPassengerChanges_passesFiltersToRepository() {
        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.APPROVED),
                eq(7L), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 10), 0));

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.APPROVED, 7L,
                        PageRequest.of(0, 10));

        assertEquals(0, res.getTotalElements());
        assertNull(res.getContent().isEmpty() ? null : res.getContent().get(0));
    }

    /**
     * Yêu cầu làm GIẢM giá ⇒ phải kèm bậc chính sách hoàn + số tiền hoàn DỰ KIẾN.
     *
     * <p>⚠️ (BUG-REF-01) Đổi hành khách KHÔNG phải hủy tour — khách VẪN đi tour, chỉ
     * được giảm giá ⇒ HOÀN 100% PHẦN CHÊNH LỆCH, KHÔNG áp bậc thời gian 80%/50%/0%
     * của nhóm "Lỗi khách hàng".
     *
     * <p>Gốc tiền = KHOẢN CHÊNH LỆCH (500.000đ) ⇒ 500.000 × 1.00 = 500.000đ,
     * KHỚP với số tiền Admin duyệt trong luồng hoàn tiền.
     */
    @Test
    @DisplayName("Yeu cau giam gia ⇒ hoan 100% phan chenh lech + so tien hoan du kien")
    void listPassengerChanges_computesRefundTierAndEstimate() {
        // Ngày trải nghiệm 10 ngày nữa, khách gửi yêu cầu 8 ngày trước ⇒
        // TRƯỚC ĐÂY rơi vào bậc EARLY (80%) ⇒ 400.000đ.
        // ⚠️ Giờ áp dụng FULL (100%) ⇒ 500.000đ, KHÔNG phụ thuộc mốc thời gian.
        booking.setExperienceDate(LocalDate.now().plusDays(10));
        change.setCreatedAt(java.time.Instant.now().minus(8, java.time.temporal.ChronoUnit.DAYS));

        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.PENDING),
                eq(null), any()))
                .thenReturn(new PageImpl<>(List.of(change), PageRequest.of(0, 10), 1));

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.PENDING, null,
                        PageRequest.of(0, 10));

        ProviderPassengerChangeResponse row = res.getContent().get(0);
        assertEquals("FULL", row.refundTier());
        assertEquals(0, row.refundRate().compareTo(new BigDecimal("1.00")));
        assertEquals(0, row.estimatedRefundAmount().compareTo(new BigDecimal("500000")));
    }

    /**
     * Yêu cầu KHÔNG làm giảm giá ⇒ KHÔNG có số tiền hoàn dự kiến.
     */
    @Test
    @DisplayName("Yeu cau khong giam gia ⇒ khong co so tien hoan du kien")
    void listPassengerChanges_noRefundEstimateWhenDeltaNotNegative() {
        change.setPriceDelta(BigDecimal.ZERO);

        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.PENDING),
                eq(null), any()))
                .thenReturn(new PageImpl<>(List.of(change), PageRequest.of(0, 10), 1));

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.PENDING, null,
                        PageRequest.of(0, 10));

        assertNull(res.getContent().get(0).estimatedRefundAmount());
    }

    /**
     * (SPAM-01) Đối tác phải THẤY được số lần khách đã gửi yêu cầu đổi hành khách
     * cho đơn này — căn cứ để đánh giá spam / trục lợi trước khi duyệt.
     */
    @Test
    @DisplayName("SPAM-01: kem so lan yeu cau doi hanh khach cua don (tong / cho / bi tu choi)")
    void listPassengerChanges_includesChangeRequestCount() {
        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.PENDING),
                eq(null), any()))
                .thenReturn(new PageImpl<>(List.of(change), PageRequest.of(0, 10), 1));

        // Khách đã gửi 3 lần: 1 đang chờ, 1 đã bị từ chối, 1 đã duyệt.
        List<Object[]> totalRows = new ArrayList<>();
        totalRows.add(new Object[]{BOOKING_ID, 3L});
        when(changeRepository.countChangesByBookingIds(List.of(BOOKING_ID)))
                .thenReturn(totalRows);

        List<Object[]> statusRows = new ArrayList<>();
        statusRows.add(new Object[]{PassengerChangeStatus.PENDING, 1L});
        statusRows.add(new Object[]{PassengerChangeStatus.REJECTED, 1L});
        statusRows.add(new Object[]{PassengerChangeStatus.APPROVED, 1L});
        when(changeRepository.countByBooking_IdGroupByStatus(BOOKING_ID))
                .thenReturn(statusRows);

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.PENDING, null,
                        PageRequest.of(0, 10));

        ProviderPassengerChangeResponse row = res.getContent().get(0);
        assertEquals(3, row.totalChangeRequestCount());
        assertEquals(1, row.pendingChangeRequestCount());
        assertEquals(1, row.rejectedChangeRequestCount());
    }

    /**
     * (SPAM-01) Đơn CHƯA có yêu cầu nào ⇒ các số đếm = 0 (không phải null).
     */
    @Test
    @DisplayName("SPAM-01: don chua co yeu cau ⇒ so lan = 0")
    void listPassengerChanges_changeCountZeroWhenNone() {
        when(changeRepository.findForProvider(eq(PROVIDER_ID), eq(PassengerChangeStatus.PENDING),
                eq(null), any()))
                .thenReturn(new PageImpl<>(List.of(change), PageRequest.of(0, 10), 1));
        when(changeRepository.countChangesByBookingIds(List.of(BOOKING_ID)))
                .thenReturn(java.util.Collections.emptyList());
        when(changeRepository.countByBooking_IdGroupByStatus(BOOKING_ID))
                .thenReturn(java.util.Collections.emptyList());

        PageResponse<ProviderPassengerChangeResponse> res =
                service.listPassengerChanges(PROVIDER_ID, PassengerChangeStatus.PENDING, null,
                        PageRequest.of(0, 10));

        ProviderPassengerChangeResponse row = res.getContent().get(0);
        assertEquals(1, row.totalChangeRequestCount());
        assertEquals(0, row.pendingChangeRequestCount());
        assertEquals(0, row.rejectedChangeRequestCount());
    }
}
