package com.journeygo.modules.booking.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.booking.dto.request.BatchChangePassengerRequest;
import com.journeygo.modules.booking.dto.request.PassengerChangeItemRequest;
import com.journeygo.modules.booking.dto.response.PassengerChangeResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerChange;
import com.journeygo.modules.booking.entity.BookingPassengerChangeItem;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.BookingStatus;
import com.journeygo.modules.booking.entity.enums.PassengerChangeStatus;
import com.journeygo.modules.booking.repository.BookingPassengerChangeRepository;
import com.journeygo.modules.booking.repository.BookingPassengerInvitationRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.booking.repository.BookingSlotHoldRepository;
import com.journeygo.modules.experience.repository.ExperienceSlotRepository;
import com.journeygo.modules.notification.service.NotificationPublisher;
import com.journeygo.modules.payment.repository.PaymentRepository;
import com.journeygo.modules.refund.entity.RefundRequest;
import com.journeygo.modules.refund.repository.RefundRequestRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.Tour;
import com.journeygo.modules.tour.entity.TourPrice;
import com.journeygo.modules.tour.repository.TourSlotRepository;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Luồng đổi hành khách theo LÔ (HEADER + ITEMS).
 *
 * <p>Trọng tâm:
 * <ul>
 *   <li>(Q3) Loại khách luôn tính từ {@code birthDate}, bỏ qua giá trị client gửi lên.</li>
 *   <li>(Q4 — Hướng 1) Tổng chênh lệch giá &gt; 0 ⇒ từ chối ngay lúc khách gửi yêu cầu.</li>
 *   <li>Giảm giá ⇒ bắt buộc có thông tin tài khoản ngân hàng.</li>
 *   <li>Slot được tính lại MỘT LẦN cho cả lô (net delta).</li>
 *   <li>Giảm giá ⇒ tạo đúng 1 RefundRequest cho tổng chênh lệch của cả lô.</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class BookingPassengerChangeServiceBatchTest {

    @Mock
    private BookingPassengerChangeRepository changeRepository;
    @Mock
    private BookingPassengerRepository passengerRepository;
    @Mock
    private BookingPassengerInvitationRepository invitationRepository;
    @Mock
    private BookingRepository bookingRepository;
    @Mock
    private BookingSlotHoldRepository slotHoldRepository;
    @Mock
    private TourSlotRepository tourSlotRepository;
    @Mock
    private ExperienceSlotRepository experienceSlotRepository;
    @Mock
    private PaymentRepository paymentRepository;
    @Mock
    private com.journeygo.modules.providerrevenue.repository.ProviderRevenueRepository providerRevenueRepository;
    @Mock
    private RefundRequestRepository refundRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private TourBookingCatalogService catalogService;
    /** Publisher thật (dùng event publisher mock) để builder trả về đúng kiểu. */
    @Mock
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private BookingPassengerChangeService service;

    private static final Long BOOKING_ID = 42L;
    private static final Long TOURIST_ID = 8L;
    private static final Long PROVIDER_ID = 4L;
    private static final Long PASSENGER_A = 20L;
    private static final Long PASSENGER_B = 21L;

    private Booking booking;
    private Tour tour;
    private BookingPassenger passengerA;
    private BookingPassenger passengerB;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(service, "objectMapper", new ObjectMapper());
        ReflectionTestUtils.setField(service, "notifications", new NotificationPublisher(eventPublisher));

        User tourist = User.builder().id(TOURIST_ID).fullName("Nguyen Van A").build();
        User provider = User.builder().id(PROVIDER_ID).fullName("Ban Quản Lý").build();
        tour = Tour.builder().createdBy(provider).build();
        booking = Booking.builder()
                .id(BOOKING_ID)
                .tourist(tourist)
                .tour(tour)
                .bookingCode("JG-001")
                .status(BookingStatus.CONFIRMED)
                .experienceDate(LocalDate.of(2026, 12, 28))
                .build();

        passengerA = BookingPassenger.builder()
                .id(PASSENGER_A)
                .booking(booking)
                .fullName("Tran Thi A")
                .birthDate(LocalDate.of(1990, 1, 1))
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("1000000"))
                .countsTowardSlot(true)
                .bookingCustomer(false)
                .status(BookingPassengerStatus.ACTIVE)
                .build();

        passengerB = BookingPassenger.builder()
                .id(PASSENGER_B)
                .booking(booking)
                .fullName("Tran Thi B")
                .birthDate(LocalDate.of(1992, 2, 2))
                .guestType(GuestType.ADULT)
                .price(new BigDecimal("1000000"))
                .countsTowardSlot(true)
                .bookingCustomer(false)
                .status(BookingPassengerStatus.ACTIVE)
                .build();

        when(catalogService.priceTable(any())).thenReturn(priceTable());
        when(passengerRepository.findByIdAndBooking_Id(PASSENGER_A, BOOKING_ID))
                .thenReturn(Optional.of(passengerA));
        when(passengerRepository.findByIdAndBooking_Id(PASSENGER_B, BOOKING_ID))
                .thenReturn(Optional.of(passengerB));
        when(changeRepository.findByBooking_IdAndStatusOrderByCreatedAtDesc(any(), any()))
                .thenReturn(List.of());
        when(changeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(passengerRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // ⚠️ (BUG-FIN-02) Mặc định có giao dịch đã thanh toán cho đơn — các test
        // duyệt có chênh lệch giá giảm cần một Payment hợp lệ để tạo yêu cầu hoàn.
        var paidPayment = com.journeygo.modules.payment.entity.Payment.builder()
                .id(500L)
                .status(com.journeygo.modules.payment.entity.enums.PaymentStatus.SUCCESS)
                .currency("VND")
                .build();
        when(paymentRepository.findByBooking_IdOrderByCreatedAtDesc(BOOKING_ID))
                .thenReturn(List.of(paidPayment));
        when(providerRevenueRepository.findByBooking_Id(BOOKING_ID)).thenReturn(List.of());
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(any())).thenReturn(List.of());
        when(refundRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    /** Bảng giá: ADULT 1.000.000, CHILD 500.000, INFANT 0 (không chiếm slot). */
    private TourBookingCatalogService.PriceTable priceTable() {
        Map<GuestType, TourPrice> map = new EnumMap<>(GuestType.class);
        map.put(GuestType.ADULT, TourPrice.builder().guestType(GuestType.ADULT)
                .price(new BigDecimal("1000000")).countsTowardSlot(true).build());
        map.put(GuestType.CHILD, TourPrice.builder().guestType(GuestType.CHILD)
                .price(new BigDecimal("500000")).countsTowardSlot(true).build());
        map.put(GuestType.TODDLER, TourPrice.builder().guestType(GuestType.TODDLER)
                .price(new BigDecimal("300000")).countsTowardSlot(true).build());
        map.put(GuestType.INFANT, TourPrice.builder().guestType(GuestType.INFANT)
                .price(BigDecimal.ZERO).countsTowardSlot(false).build());
        return new TourBookingCatalogService.PriceTable(map);
    }

    private PassengerChangeItemRequest item(Long passengerId, LocalDate birthDate, GuestType claimedType) {
        String idNum = birthDate.isBefore(LocalDate.now().minusYears(14))
                ? String.format("079190%06d", passengerId)
                : null;
        return new PassengerChangeItemRequest(passengerId, "Nguyen Van New", birthDate, "MALE",
                "new@example.com", claimedType, idNum);
    }

    /** Item KHÔNG khai loại khách (client cũ) — server tự tính từ ngày sinh. */
    private PassengerChangeItemRequest itemWithoutType(Long passengerId, LocalDate birthDate) {
        String idNum = birthDate.isBefore(LocalDate.now().minusYears(14))
                ? String.format("079190%06d", passengerId)
                : null;
        return new PassengerChangeItemRequest(passengerId, "Nguyen Van New", birthDate, "MALE",
                "new@example.com", null, idNum);
    }

    // ── Gửi yêu cầu ───────────────────────────────────────────────────────────

    /**
     * (Q3) Client KHÔNG gửi loại khách (client cũ) ⇒ server tự tính từ ngày sinh.
     */
    @Test
    void requestBatch_alwaysRecomputesGuestTypeFromBirthDate() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(itemWithoutType(PASSENGER_A, LocalDate.of(1990, 1, 1))),
                "Lý do", "0123456789", "NGUYEN VAN A", "Vietcombank");

        PassengerChangeResponse res = service.requestBatchChange(booking, TOURIST_ID, req);

        assertEquals(PassengerChangeStatus.PENDING, res.status());
        assertEquals(1, res.items().size());
        assertTrue(res.items().get(0).newData().contains("\"guestType\":\"ADULT\""),
                "server phải tự tính guestType từ birthDate, không tin giá trị client gửi");
    }

    /**
     * Client CHỌN loại khách không khớp với ngày sinh ⇒ từ chối ngay.
     *
     * <p>Ví dụ: chọn "Trẻ em" (5 – 11 tuổi) nhưng ngày sinh là của người lớn.
     */
    @Test
    void requestBatch_rejectsWhenGuestTypeDoesNotMatchBirthDate() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(1990, 1, 1), GuestType.CHILD)),
                "Lý do", "0123456789", "NGUYEN VAN A", "Vietcombank");

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_GUEST_TYPE_MISMATCH, ex.getErrorCode());
        verify(changeRepository, never()).save(any());
    }

    /**
     * Người lớn mà KHÔNG có email ⇒ từ chối (email là bắt buộc cho người lớn).
     */
    @Test
    void requestBatch_requiresEmailForAdult() {
        PassengerChangeItemRequest noEmail = new PassengerChangeItemRequest(
                PASSENGER_A, "Nguyen Van New", LocalDate.of(1990, 1, 1), "MALE", null, GuestType.ADULT);
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(noEmail), "Lý do", "0123456789", "NGUYEN VAN A", "Vietcombank");

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_EMAIL_REQUIRED, ex.getErrorCode());
        verify(changeRepository, never()).save(any());
    }

    /**
     * (Q4 — Hướng 1) Tổng chênh lệch giá &gt; 0 ⇒ từ chối NGAY lúc khách gửi,
     * KHÔNG tạo yêu cầu nào.
     */
    @Test
    void requestBatch_rejectsWhenTotalDeltaIsPositive() {
        // ADULT 1.000.000 → ADULT mới giá 1.000.000 = 0; dùng CHILD→ADULT để tăng giá:
        // đổi hành khách B (giá 1.000.000) sang người lớn 1.000.000 ⇒ delta 0.
        // Để tăng giá: hành khách hiện có giá 1.000.000, thay bằng ADULT giá 2.000.000.
        TourBookingCatalogService.PriceTable expensive = new TourBookingCatalogService.PriceTable(
                Map.of(GuestType.ADULT, TourPrice.builder().guestType(GuestType.ADULT)
                        .price(new BigDecimal("2000000")).countsTowardSlot(true).build()));
        when(catalogService.priceTable(any())).thenReturn(expensive);

        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(1990, 1, 1), GuestType.ADULT)),
                "Lý do", null, null, null);

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_PRICE_DIFF, ex.getErrorCode());
        verify(changeRepository, never()).save(any());
    }

    /**
     * Lô nhiều hành khách ⇒ tạo 1 header + N items, tổng delta = TỔNG item delta.
     */
    @Test
    void requestBatch_createsHeaderAndMultipleItems() {
        // A (1.000.000) → CHILD 500.000 ⇒ -500.000
        // B (1.000.000) → CHILD 500.000 ⇒ -500.000
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD),
                        item(PASSENGER_B, LocalDate.of(2016, 1, 1), GuestType.CHILD)),
                "Đổi cho con", "0123456789", "NGUYEN VAN A", "Vietcombank");

        PassengerChangeResponse res = service.requestBatchChange(booking, TOURIST_ID, req);

        assertEquals(2, res.items().size());
        assertEquals(2, res.passengerCount());
        assertEquals(new BigDecimal("-1000000"), res.priceDelta());

        ArgumentCaptor<BookingPassengerChange> captor =
                ArgumentCaptor.forClass(BookingPassengerChange.class);
        verify(changeRepository).save(captor.capture());
        BookingPassengerChange change = captor.getValue();
        assertEquals(2, change.getItems().size());
        // Hành khách đại diện = hành khách ĐẦU TIÊN trong lô.
        assertEquals(PASSENGER_A, change.getPassenger().getId());
        assertEquals("0123456789", change.getBankAccountNumber());
    }

    /**
     * Giảm giá mà KHÔNG có tài khoản ngân hàng ⇒ từ chối.
     */
    @Test
    void requestBatch_requiresBankDetailsWhenPriceDecreases() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD)),
                "Đổi cho con", null, null, null);

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED, ex.getErrorCode());
        verify(changeRepository, never()).save(any());
    }

    /**
     * Chỉ nhập MỘT phần thông tin ngân hàng ⇒ từ chối (dữ liệu không đầy đủ).
     */
    @Test
    void requestBatch_rejectsPartialBankDetails() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD)),
                "Đổi cho con", "0123456789", null, null);

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED, ex.getErrorCode());
    }

    /**
     * Trùng hành khách trong cùng lô ⇒ từ chối.
     */
    @Test
    void requestBatch_rejectsDuplicatePassengerInSameBatch() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD),
                        item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD)),
                "Đổi cho con", "0123456789", "NGUYEN VAN A", "Vietcombank");

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, TOURIST_ID, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED, ex.getErrorCode());
    }

    /**
     * Không phải người đặt tour ⇒ từ chối.
     */
    @Test
    void requestBatch_rejectsNonOwner() {
        BatchChangePassengerRequest req = new BatchChangePassengerRequest(
                List.of(item(PASSENGER_A, LocalDate.of(2016, 1, 1), GuestType.CHILD)),
                "Đổi cho con", "0123456789", "NGUYEN VAN A", "Vietcombank");

        AppException ex = assertThrows(AppException.class,
                () -> service.requestBatchChange(booking, 999L, req));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_OWNER, ex.getErrorCode());
    }

    // ── Đối tác duyệt ────────────────────────────────────────────────────────

    /**
     * Duyệt lô: slot tính lại MỘT LẦN cho cả lô, hành khách cũ → REPLACED,
     * hành khách mới được thêm vào booking.
     */
    @Test
    void approve_appliesWholeBatchAndRecalculatesSlotsOnce() throws Exception {
        // Lô: A (ADULT, chiếm slot) → CHILD (chiếm slot) ⇒ net 0
        //      B (ADULT, chiếm slot) → INFANT (KHÔNG chiếm slot) ⇒ net -1 ⇒ trả lại 1 chỗ
        BookingPassengerChange change = pendingChangeWithItems();

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdAndStatusOrderByCreatedAtAsc(any(), any()))
                .thenAnswer(inv -> {
                    List<BookingPassenger> list = new ArrayList<>();
                    list.add(passengerA);
                    list.add(passengerB);
                    return list;
                });
        when(slotHoldRepository.findByBooking_Id(any())).thenReturn(List.of());

        service.approve(change, PROVIDER_ID, false);

        assertEquals(PassengerChangeStatus.APPROVED, change.getStatus());
        assertEquals(BookingPassengerStatus.REPLACED, passengerA.getStatus());
        assertEquals(BookingPassengerStatus.REPLACED, passengerB.getStatus());
        // 2 hành khách cũ → REPLACED + 2 hành khách mới được thêm.
        verify(passengerRepository, times(4)).save(any());
    }

    /**
     * Giảm giá ⇒ tạo ĐÚNG 1 RefundRequest cho tổng chênh lệch của cả lô,
     * và copy thông tin tài khoản ngân hàng sang.
     */
    @Test
    void approve_createsSingleRefundForWholeBatch() {
        BookingPassengerChange change = pendingChangeWithItems();
        change.setPriceDelta(new BigDecimal("-1000000"));
        change.setBankAccountNumber("0123456789");
        change.setBankAccountName("NGUYEN VAN A");
        change.setBankName("Vietcombank");

        var payment = com.journeygo.modules.payment.entity.Payment.builder()
                .id(500L)
                .status(com.journeygo.modules.payment.entity.enums.PaymentStatus.SUCCESS)
                .currency("VND")
                .build();
        when(paymentRepository.findByBooking_IdOrderByCreatedAtDesc(BOOKING_ID))
                .thenReturn(List.of(payment));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(500L)).thenReturn(List.of());
        when(refundRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdAndStatusOrderByCreatedAtAsc(any(), any()))
                .thenReturn(List.of(passengerA, passengerB));
        when(slotHoldRepository.findByBooking_Id(any())).thenReturn(List.of());

        service.approve(change, PROVIDER_ID, false);

        ArgumentCaptor<RefundRequest> captor = ArgumentCaptor.forClass(RefundRequest.class);
        verify(refundRepository, times(1)).save(captor.capture());
        RefundRequest refund = captor.getValue();
        assertEquals(0, refund.getProposedAmount().compareTo(new BigDecimal("1000000")));
        assertEquals("0123456789", refund.getBankAccountNumber());
        assertEquals("NGUYEN VAN A", refund.getBankAccountName());
        assertEquals("Vietcombank", refund.getBankName());
        // ⚠️ (WORKFLOW-02) Nội dung lý do phải nói RÕ việc gì đã xảy ra để Admin
        // đọc là hiểu ngay: đổi hành khách của tour nào, ai đã duyệt.
        assertTrue(refund.getReasonSummary().startsWith("Yêu cầu đổi hành khách tour "),
                "Lý do ngắn gọn phải nêu rõ tên tour: " + refund.getReasonSummary());

        // Chi tiết phải liệt kê từng hành khách bị thay + số tiền chênh lệch.
        assertTrue(refund.getReasonDetail().contains("Hoàn tiền do khách có yêu cầu thay đổi hành khách"),
                "Chi tiết lý do phải mở đầu bằng hoàn tiền do đổi hành khách: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().contains("Tran Thi A"),
                "Chi tiết lý do phải nêu hành khách cũ: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().contains("Nguyen Van New"),
                "Chi tiết lý do phải nêu hành khách mới: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().contains("Phần chênh lệch giá cần hoàn: 1.000.000 đ."),
                "Chi tiết lý do phải nêu số tiền cần hoàn: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().endsWith(
                        "Yêu cầu đã được đối tác duyệt, chờ quản trị viên duyệt hoàn tiền."),
                "Chi tiết lý do phải nêu rõ đã được đối tác duyệt: " + refund.getReasonDetail());
        // ⚠️ Mỗi phần phải nằm trên DÒNG RIÊNG (dùng \n, không phải \n\n) ⇒
        // frontend render `whitespace-pre-line` mới xuống dòng cho dễ đọc.
        assertTrue(refund.getReasonDetail().contains("\nKhách thay đổi:"),
                "Danh sách khách thay đổi phải xuống dòng: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().contains("\n• "),
                "Mỗi hành khách phải nằm trên dòng riêng có dấu đầu dòng: " + refund.getReasonDetail());
        assertTrue(refund.getReasonDetail().contains("\nPhần chênh lệch giá cần hoàn: "),
                "Số tiền chênh lệch phải xuống dòng: " + refund.getReasonDetail());
        assertFalse(refund.getReasonDetail().contains("\n\n"),
                "Không được để dòng trống xen giữa các phần: " + refund.getReasonDetail());
        assertEquals("PASSENGER_CHANGE", refund.getRefundSource());
    }

    /**
     * (BUG-FIN-02) Giao dịch thu tiền bị ghi đè trạng thái (race) nhưng hệ thống
     * ĐÃ ghi nhận doanh thu ⇒ vẫn phải tạo được yêu cầu hoàn (không bỏ qua âm thầm).
     */
    @Test
    void approve_createsRefundWhenPaymentStatusWasCorrupted() {
        BookingPassengerChange change = pendingChangeWithItems();
        change.setPriceDelta(new BigDecimal("-500000"));

        var corrupted = com.journeygo.modules.payment.entity.Payment.builder()
                .id(501L)
                .status(com.journeygo.modules.payment.entity.enums.PaymentStatus.SUPERSEDED)
                .currency("VND")
                .build();
        var revenue = com.journeygo.modules.providerrevenue.entity.ProviderRevenue.builder()
                .id(9L)
                .payment(corrupted)
                .build();
        when(paymentRepository.findByBooking_IdOrderByCreatedAtDesc(BOOKING_ID))
                .thenReturn(List.of(corrupted));
        when(providerRevenueRepository.findByBooking_Id(BOOKING_ID)).thenReturn(List.of(revenue));
        when(refundRepository.findByPayment_IdOrderByCreatedAtDesc(501L)).thenReturn(List.of());
        when(refundRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdAndStatusOrderByCreatedAtAsc(any(), any()))
                .thenReturn(List.of(passengerA, passengerB));
        when(slotHoldRepository.findByBooking_Id(any())).thenReturn(List.of());

        service.approve(change, PROVIDER_ID, false);

        ArgumentCaptor<RefundRequest> captor = ArgumentCaptor.forClass(RefundRequest.class);
        verify(refundRepository, times(1)).save(captor.capture());
        assertEquals(0, captor.getValue().getProposedAmount().compareTo(new BigDecimal("500000")));
    }

    /**
     * (BUG-FIN-02) KHÔNG tìm được giao dịch đã thu tiền ⇒ phải BÁO LỖI (rollback),
     * KHÔNG được im lặng bỏ qua (khách mất tiền, Admin không thấy yêu cầu).
     */
    @Test
    void approve_failsWhenNoPaidPaymentFound() {
        BookingPassengerChange change = pendingChangeWithItems();
        change.setPriceDelta(new BigDecimal("-500000"));

        when(paymentRepository.findByBooking_IdOrderByCreatedAtDesc(BOOKING_ID))
                .thenReturn(List.of());
        when(providerRevenueRepository.findByBooking_Id(BOOKING_ID)).thenReturn(List.of());

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdAndStatusOrderByCreatedAtAsc(any(), any()))
                .thenReturn(List.of(passengerA, passengerB));
        when(slotHoldRepository.findByBooking_Id(any())).thenReturn(List.of());

        AppException ex = assertThrows(AppException.class,
                () -> service.approve(change, PROVIDER_ID, false));
        assertEquals(ErrorCode.REFUND_PAYMENT_NOT_SUCCESS, ex.getErrorCode());
        verify(refundRepository, never()).save(any());
    }

    /**
     * Duyệt lô: lời mời đang PENDING của các hành khách cũ phải bị THU HỒI —
     * nếu không, người được mời vẫn xác nhận được và gia nhập đơn với thông tin cũ.
     */
    @Test
    void approve_revokesPendingInvitationsOfReplacedPassengers() {
        BookingPassengerChange change = pendingChangeWithItems();

        var invitation = com.journeygo.modules.booking.entity.BookingPassengerInvitation.builder()
                .id(900L)
                .booking(booking)
                .passenger(passengerA)
                .invitedBy(TOURIST_ID)
                .invitedEmail("guest@example.com")
                .invitationTokenHash("hash")
                .status(com.journeygo.modules.booking.entity.enums.InvitationStatus.PENDING)
                .expiresAt(java.time.Instant.now().plusSeconds(3600))
                .build();
        when(invitationRepository.findByPassenger_IdAndStatus(eq(PASSENGER_A), any()))
                .thenReturn(List.of(invitation));

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));
        when(passengerRepository.findByBooking_IdAndStatusOrderByCreatedAtAsc(any(), any()))
                .thenReturn(List.of(passengerA, passengerB));
        when(slotHoldRepository.findByBooking_Id(any())).thenReturn(List.of());

        service.approve(change, PROVIDER_ID, false);

        verify(invitationRepository).saveAll(any());
        assertEquals(com.journeygo.modules.booking.entity.enums.InvitationStatus.REVOKED,
                invitation.getStatus());
    }

    /**
     * (Hướng 1) Đối tác KHÔNG được duyệt yêu cầu làm TĂNG giá — kể cả khi dữ liệu
     * bị sửa ngoài luồng (import cũ, SQL tay).
     */
    @Test
    void approve_rejectsBatchWithPositiveTotalDelta() {
        BookingPassengerChange change = pendingChangeWithItems();
        change.setPriceDelta(new BigDecimal("500000"));

        when(bookingRepository.findByIdForUpdate(BOOKING_ID)).thenReturn(Optional.of(booking));

        AppException ex = assertThrows(AppException.class,
                () -> service.approve(change, PROVIDER_ID, true));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_PRICE_DIFF, ex.getErrorCode());
        verify(passengerRepository, never()).save(any());
    }

    // ── Hủy yêu cầu ──────────────────────────────────────────────────────────
    /**
     * Khách tự hủy yêu cầu còn PENDING ⇒ chuyển sang CANCELLED.
     */
    @Test
    void cancel_marksChangeAsCancelled() {
        BookingPassengerChange change = pendingChangeWithItems();
        when(bookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));

        PassengerChangeResponse res = service.cancel(booking, change, TOURIST_ID);

        assertEquals(PassengerChangeStatus.CANCELLED, res.status());
        verify(changeRepository).save(change);
    }

    /**
     * Yêu cầu đã xử lý ⇒ không hủy được.
     */
    @Test
    void cancel_rejectsNonPendingChange() {
        BookingPassengerChange change = pendingChangeWithItems();
        change.setStatus(PassengerChangeStatus.APPROVED);
        when(bookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));

        AppException ex = assertThrows(AppException.class,
                () -> service.cancel(booking, change, TOURIST_ID));
        assertEquals(ErrorCode.BOOKING_INVALID_STATUS_FOR_CANCEL, ex.getErrorCode());
    }

    /**
     * Không phải chủ đơn ⇒ không hủy được.
     */
    @Test
    void cancel_rejectsNonOwner() {
        BookingPassengerChange change = pendingChangeWithItems();
        when(bookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));

        AppException ex = assertThrows(AppException.class,
                () -> service.cancel(booking, change, 999L));
        assertEquals(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_OWNER, ex.getErrorCode());
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    /**
     * Lô 2 item: A → CHILD (500.000, chiếm slot), B → INFANT (0, không chiếm slot).
     */
    private BookingPassengerChange pendingChangeWithItems() {
        BookingPassengerChange change = BookingPassengerChange.builder()
                .booking(booking)
                .passenger(passengerA)
                .requestedBy(TOURIST_ID)
                .priceDelta(new BigDecimal("-1500000"))
                .reason("Đổi cho con")
                .status(PassengerChangeStatus.PENDING)
                .items(new ArrayList<>())
                .build();

        change.getItems().add(BookingPassengerChangeItem.builder()
                .change(change)
                .passenger(passengerA)
                .oldData("{\"fullName\":\"Tran Thi A\"}")
                .newData("{\"fullName\":\"Nguyen Van New\",\"birthDate\":\"2016-01-01\",\"gender\":\"MALE\","
                        + "\"email\":\"new@example.com\",\"guestType\":\"CHILD\",\"price\":500000,"
                        + "\"countsTowardSlot\":true}")
                .priceDelta(new BigDecimal("-500000"))
                .build());
        change.getItems().add(BookingPassengerChangeItem.builder()
                .change(change)
                .passenger(passengerB)
                .oldData("{\"fullName\":\"Tran Thi B\"}")
                .newData("{\"fullName\":\"Nguyen Van New 2\",\"birthDate\":\"2024-01-01\",\"gender\":\"MALE\","
                        + "\"email\":\"new2@example.com\",\"guestType\":\"INFANT\",\"price\":0,"
                        + "\"countsTowardSlot\":false}")
                .priceDelta(new BigDecimal("-1000000"))
                .build());
        return change;
    }
}
