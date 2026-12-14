package com.journeygo.modules.booking.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.common.service.EmailHtmlEscaper;
import com.journeygo.modules.auth.service.EmailService;
import com.journeygo.modules.booking.dto.response.InvitationResponse;
import com.journeygo.modules.booking.dto.response.PendingInvitationResponse;
import com.journeygo.modules.booking.entity.Booking;
import com.journeygo.modules.booking.entity.BookingPassenger;
import com.journeygo.modules.booking.entity.BookingPassengerInvitation;
import com.journeygo.modules.booking.entity.enums.BookingPassengerStatus;
import com.journeygo.modules.booking.entity.enums.InvitationStatus;
import com.journeygo.modules.booking.repository.BookingPassengerInvitationRepository;
import com.journeygo.modules.booking.repository.BookingPassengerRepository;
import com.journeygo.modules.booking.repository.BookingRepository;
import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

/**
 * Cơ chế Tour Invitation — mời hành khách tạo tài khoản riêng và tham gia tour.
 *
 * <p>Quy trình (theo tài liệu "Đặt - Thanh toán tour"):
 * <ol>
 *   <li>Người đặt chọn hành khách muốn mời và nhập email.</li>
 *   <li>Backend tạo Invitation Token (chỉ lưu SHA-256 hash).</li>
 *   <li>JourneyGo gửi email mời kèm liên kết tham gia.</li>
 *   <li>Người nhận mở liên kết: đã có tài khoản → đăng nhập; chưa có → đăng ký.</li>
 *   <li>Xác nhận tham gia ⇒ Passenger được liên kết với User.</li>
 * </ol>
 *
 * <p>Quy tắc nghiệp vụ:
 * <ol>
 *   <li>Chỉ Booking Customer được gửi lời mời.</li>
 *   <li>Chỉ mời Passenger có email.</li>
 *   <li>Email nhận lời mời phải trùng email Passenger.</li>
 *   <li>Một Passenger chỉ được liên kết với một User.</li>
 *   <li>Một User không được liên kết với nhiều Passenger trong cùng Booking.</li>
 *   <li>Mỗi lời mời chỉ được xác nhận một lần.</li>
 *   <li>Có thể gửi lại lời mời khi hết hạn.</li>
 *   <li>Booking bị hủy thì các lời mời chưa sử dụng bị vô hiệu hóa.</li>
 *   <li>Người được mời không có quyền sửa thông tin Booking hoặc thay đổi hành khách.</li>
 *   <li>Người đặt tour vẫn giữ quyền quản lý Booking.</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BookingInvitationService {

    /** Hạn lời mời: 24 giờ kể từ lúc tạo. */
    public static final Duration INVITATION_TTL = Duration.ofHours(24);

    private final BookingRepository bookingRepository;
    private final BookingPassengerRepository passengerRepository;
    private final BookingPassengerInvitationRepository invitationRepository;
    private final UserRepository userRepository;
    private final EmailService emailService;
    /**
     * (Batch 1.5.4) Bean RIÊNG để ghi trạng thái hết hạn của lời mời trong giao dịch
     * {@code REQUIRES_NEW} — vì luồng cha ném {@code AppException} làm rollback
     * transaction ngoài, ghi {@code EXPIRED} trong cùng transaction sẽ bị mất.
     */
    private final BookingInvitationExpiryMarker expiryMarker;

    @Value("${app.booking.invitation-app-url:journeygo://booking/invitations/accept}")
    private String appInvitationUrl;

    /**
     * Link WEB dự phòng cho lời mời (khi người dùng chưa cài app).
     *
     * <p>⚠️ BUG-BIZ-05: email cần CẢ HAI link — deep link mở app (ưu tiên) và link web
     * (dự phòng). Deep link bị lọc sai trước đây ⇒ nút bấm không hoạt động ⇒ người được
     * mời không xác nhận được lời mời.
     */
    @Value("${app.booking.invitation-web-url:}")
    private String webInvitationUrl;

    /**
     * Gốc của WEB du khách — dùng để dựng link WEB đầy đủ trong email mời.
     *
     * <p>⚠️ BUG-BIZ-06: email mời phải có 2 lựa chọn RÕ RÀNG:
     * <ol>
     *   <li><b>Web</b> — đăng nhập/đăng ký bằng email được mời rồi xác nhận lời mời.</li>
     *   <li><b>Mobile</b> — deep link mở app JourneyGo.</li>
     * </ol>
     * Trước đây {@code invitation-web-url} để trống ⇒ email CHỈ có nút mở app ⇒
     * người được mời không có đường đi trên web (nút "Mở app" bị mail client chặn).
     */
    @Value("${app.booking.invitation-web-base-url:http://localhost:3000}")
    private String webBaseUrl;

    // ── Gửi lời mời ───────────────────────────────────────────────────────────

    /**
     * Người đặt gửi lời mời cho một hành khách.
     *
     * @return lời mời vừa tạo (chưa bao gồm token thô — token chỉ gửi qua email)
     */
    @Transactional
    public InvitationResponse invite(Booking booking, Long passengerId, Long inviterUserId, String emailOverride) {
        // Khoá bi quan Booking để tránh tạo trùng lời mời khi bấm song song hoặc race với hủy/đổi hành khách.
        bookingRepository.findByIdForUpdate(booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        // Booking được controller nạp ngoài giao dịch ⇒ nạp lại kèm quan hệ để dựng nội dung email.
        Booking managedBooking = bookingRepository.findByIdWithRelations(booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        booking = managedBooking;

        if (!booking.isEditableBeforeExperience()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Chỉ có thể gửi lời mời tham gia tour khi đơn đã được xác nhận và trước ngày trải nghiệm");
        }

        BookingPassenger passenger = passengerRepository.findByIdAndBooking_Id(passengerId, booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_NOT_FOUND));

        if (passenger.isBookingCustomer()) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_NO_EMAIL,
                    "Người đặt tour đã có tài khoản — không cần gửi lời mời");
        }
        if (passenger.hasLinkedAccount()) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Hành khách này đã liên kết tài khoản — vui lòng gửi yêu cầu đổi hành khách nếu muốn thay đổi người tham gia");
        }
        if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Hành khách này không còn hiệu lực nên không thể mời");
        }
        // ⚠️ Chỉ NGƯỜI LỚN được mời tham gia tour. Trẻ em / Trẻ nhỏ / Em bé là
        // hành khách do người đặt khai báo, không tự đăng ký / đăng nhập được
        // ⇒ không có tài khoản để xác nhận lời mời ⇒ không gửi lời mời.
        if (passenger.getGuestType() != GuestType.ADULT) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_NO_EMAIL,
                    "Chỉ hành khách người lớn mới có thể được mời tham gia tour");
        }

        String email = (emailOverride != null && !emailOverride.isBlank())
                ? emailOverride.trim().toLowerCase(Locale.ROOT)
                : passenger.getEmail();

        if (email == null || email.isBlank()) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_NO_EMAIL);
        }
        if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_NO_EMAIL,
                    "Email được mời không đúng định dạng");
        }
        final String normalizedEmail = email;
        boolean emailUsedByOther = passengerRepository.findByBooking_IdOrderByCreatedAtAsc(booking.getId()).stream()
                .anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && !p.getId().equals(passenger.getId())
                        && p.getEmail() != null
                        && p.getEmail().trim().equalsIgnoreCase(normalizedEmail));
        if (emailUsedByOther) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_PENDING,
                    "Email này đã được sử dụng cho một hành khách khác trong đơn đặt tour");
        }

        // Lời mời đang chờ cho hành khách này → không tạo trùng.
        List<BookingPassengerInvitation> pending = invitationRepository
                .findByPassenger_IdAndStatus(passenger.getId(), InvitationStatus.PENDING);
        Instant now = Instant.now();
        for (BookingPassengerInvitation inv : pending) {
            if (inv.isUsable(now)) {
                throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_PENDING);
            }
            inv.markExpired();
        }

        // Token thô sinh ngẫu nhiên; chỉ lưu hash.
        BookingPassengerInvitation invitation =
                inviteInternal(booking, passenger, inviterUserId, email, now, true);

        log.info("Đã gửi lời mời booking={} passenger={} email={}", booking.getId(), passenger.getId(), email);
        return InvitationResponse.fromEntity(invitation, passenger, now);
    }

    /**
     * Tạo lời mời (token + email) cho một hành khách — dùng chung cho:
     * <ul>
     *   <li>{@link #invite} (người đặt bấm tay).</li>
     *   <li>{@link #autoInviteForNewBooking} (gửi tự động khi tạo đơn).</li>
     * </ul>
     *
     * @param throwOnEmailFailure true ⇒ ném {@code AppException} khi gửi email thất bại
     *                            (người đặt bấm tay cần biết lỗi);
     *                            false ⇒ chỉ log (gửi tự động, không làm hỏng đơn).
     */
    private BookingPassengerInvitation inviteInternal(Booking booking,
                                                      BookingPassenger passenger,
                                                      Long inviterUserId,
                                                      String email,
                                                      Instant now,
                                                      boolean throwOnEmailFailure) {
        String rawToken = java.util.UUID.randomUUID().toString()
                + "." + java.util.UUID.randomUUID().toString();
        String tokenHash = sha256(rawToken);

        BookingPassengerInvitation invitation = BookingPassengerInvitation.builder()
                .booking(booking)
                .passenger(passenger)
                .invitedBy(inviterUserId)
                .invitedEmail(email)
                .invitationTokenHash(tokenHash)
                .status(InvitationStatus.PENDING)
                .expiresAt(now.plus(INVITATION_TTL))
                .build();
        invitationRepository.save(invitation);

        // Gửi email. Nếu gửi thất bại ⇒ báo lỗi cho người dùng (và rollback lời mời),
        // tránh tình trạng UI hiện "Đã gửi lời mời" trong khi email không tới.
        boolean emailed = sendInvitationEmail(booking, passenger, email, rawToken);
        if (!emailed) {
            if (throwOnEmailFailure) {
                throw new AppException(ErrorCode.MAIL_SEND_FAILED,
                        "Không gửi được email lời mời tới " + email + " — vui lòng thử lại sau");
            }
            log.warn("[BookingInvitation] Không gửi được email lời mời tới {} (booking {})",
                    email, booking.getId());
        }
        return invitation;
    }

    // ── Tự động gửi lời mời khi tạo Booking ──────────────────────────────────

    /**
     * Tự động tạo + gửi lời mời cho các hành khách có email khi đơn vừa được đặt.
     *
     * <p>⚠️ BUG-BIZ-06: trước đây người đặt phải BẤM THỦ CÔNG "Gửi lời mời" ở trang chi
     * tiết đơn ⇒ dễ quên ⇒ người được mời không bao giờ nhận được email.
     * ⇒ Nay mỗi hành khách (không phải người đặt) có email sẽ tự nhận lời mời ngay.
     *
     * <p>Quy tắc:
     * <ol>
     *   <li>Chỉ hành khách {@code ACTIVE}, KHÔNG phải người đặt, và CÓ email.</li>
     *   <li>Không tạo trùng: nếu hành khách đang có lời mời {@code PENDING} còn hiệu lực ⇒ bỏ qua.</li>
     *   <li>Gửi email thất bại KHÔNG làm hỏng việc tạo đơn (chỉ ghi log cảnh báo).</li>
     * </ol>
     *
     * @param booking      đơn vừa tạo
     * @param inviterUserId người đặt (người gửi lời mời)
     * @return số lời mời đã tạo
     */
    @Transactional
    public int autoInviteForNewBooking(Booking booking, Long inviterUserId) {
        if (booking == null || booking.getId() == null) return 0;
        Instant now = Instant.now();
        int created = 0;

        List<BookingPassenger> passengers = passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId());
        for (BookingPassenger passenger : passengers) {
            if (passenger.isBookingCustomer()) continue;
            if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) continue;
            // ⚠️ Chỉ NGƯỜI LỚN được mời (xem {@link #invite}) — trẻ em / trẻ nhỏ /
            // em bé không tự tạo tài khoản được ⇒ không có email để gửi lời mời.
            if (passenger.getGuestType() != GuestType.ADULT) continue;
            String email = passenger.getEmail();
            if (email == null || email.isBlank()) continue;
            email = email.trim().toLowerCase(Locale.ROOT);

            // Đã có lời mời đang chờ và còn hiệu lực ⇒ không tạo trùng.
            boolean hasUsablePending = invitationRepository
                    .findByPassenger_IdAndStatus(passenger.getId(), InvitationStatus.PENDING)
                    .stream()
                    .anyMatch(inv -> inv.isUsable(now));
            if (hasUsablePending) continue;

            try {
                inviteInternal(booking, passenger, inviterUserId, email, now, false);
                created++;
            } catch (Exception ex) {
                // ⚠️ Lỗi gửi email KHÔNG được làm hỏng việc tạo đơn.
                log.warn("[BookingInvitation] Không gửi được lời mời tự động cho {} (booking {}): {}",
                        email, booking.getId(), ex.getMessage());
            }
        }
        if (created > 0) {
            log.info("[BookingInvitation] Đã tự động gửi {} lời mời cho booking {}", created, booking.getId());
        }
        return created;
    }

    // ── Xác nhận lời mời ──────────────────────────────────────────────────────

    /**
     * Người nhận lời mời xác nhận tham gia.
     *
     * <p>Kiểm tra theo bảng "Trường hợp khi nhận lời mời" trong tài liệu:
     * <ul>
     *   <li>Đã có tài khoản → đăng nhập, xác minh email rồi xác nhận.</li>
     *   <li>Chưa có tài khoản → đăng ký, xác minh email rồi xác nhận.</li>
     *   <li>Đang đăng nhập bằng email khác → yêu cầu chuyển sang tài khoản đúng email.</li>
     *   <li>Lời mời hết hạn → yêu cầu người đặt gửi lại.</li>
     *   <li>Lời mời đã dùng → không cho xác nhận lần nữa.</li>
     * </ul>
     */
    @Transactional
    public InvitationResponse accept(String rawToken, Long userId) {
        BookingPassengerInvitation invitation = invitationRepository
                .findByInvitationTokenHash(sha256(rawToken))
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_INVITATION_NOT_FOUND));

        Instant now = Instant.now();
        if (invitation.getStatus() == InvitationStatus.ACCEPTED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED);
        }
        if (invitation.getStatus() == InvitationStatus.REVOKED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời đã bị vô hiệu hóa — vui lòng liên hệ người đặt tour");
        }
        if (!invitation.isUsable(now)) {
            markExpiredInSeparateTransaction(invitation);
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời đã hết hạn — vui lòng yêu cầu người đặt tour gửi lại");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        // Email đang đăng nhập phải trùng email được mời.
        String userEmail = user.getEmail() == null ? "" : user.getEmail().toLowerCase(Locale.ROOT);
        if (!userEmail.equalsIgnoreCase(invitation.getInvitedEmail())) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EMAIL_MISMATCH,
                    "Bạn đang đăng nhập bằng email khác với email được mời ("
                            + invitation.getInvitedEmail() + ") — vui lòng dùng đúng tài khoản này");
        }

        // Khoá bi quan Booking trước khi kiểm tra lại lời mời & gắn tài khoản ⇒ chặn race với
        // hủy/hoàn tiền, đổi hành khách, hoặc 2 lời mời chấp nhận đồng thời cùng 1 user.
        Long bookingId = invitation.getBooking() != null ? invitation.getBooking().getId() : null;
        if (bookingId == null) {
            throw new AppException(ErrorCode.BOOKING_NOT_FOUND);
        }
        Booking booking = bookingRepository.findByIdForUpdate(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        invitation = invitationRepository.findById(invitation.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_INVITATION_NOT_FOUND));
        if (invitation.getStatus() == InvitationStatus.ACCEPTED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED);
        }
        if (invitation.getStatus() != InvitationStatus.PENDING) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời không còn hiệu lực — vui lòng liên hệ người đặt tour");
        }
        if (booking.getStatus() != com.journeygo.modules.booking.entity.enums.BookingStatus.CONFIRMED) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Đơn đặt tour chưa được thanh toán xác nhận hoặc đã bị hủy — không thể xác nhận lời mời");
        }
        // ⚠️ BUG-BIZ-06: nạp LẠI hành khách (không dùng lazy proxy của `invitation.getPassenger()`)
        BookingPassenger passenger = passengerRepository
                .findByIdAndBooking_Id(invitation.getPassenger().getId(), booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_NOT_FOUND));
        if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Hành khách này đã bị thay thế hoặc không còn hiệu lực");
        }
        if (passenger.hasLinkedAccount() && !userId.equals(passenger.getLinkedUserId())) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED,
                    "Hành khách này đã được liên kết với tài khoản khác");
        }

        // Một User không được liên kết với nhiều Passenger trong cùng Booking.
        // ⚠️ BUG-BIZ-03: bỏ qua hành khách đã bị thay (REPLACED) / thu hồi (REVOKED) —
        // họ không còn là hành khách của đơn này nên không tính là "đã liên kết".
        boolean alreadyInBooking = passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId()).stream()
                .anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && userId.equals(p.getLinkedUserId())
                        && !p.getId().equals(passenger.getId()));
        if (alreadyInBooking) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED,
                    "Tài khoản này đã được liên kết với một hành khách khác trong đơn đặt này");
        }

        passenger.setLinkedUserId(userId);
        passenger.setEmail(userEmail);
        passengerRepository.save(passenger);

        invitation.accept(userId, now);
        invitationRepository.save(invitation);

        log.info("Hành khách {} đã xác nhận lời mời booking={}", passenger.getId(), booking.getId());
        return InvitationResponse.fromEntity(invitation, passenger, now);
    }

    /** Xem thông tin lời mời mà chưa cần xác nhận (dùng để hiển thị màn "Bạn được mời"). */
    @Transactional(readOnly = true)
    public InvitationResponse preview(String rawToken) {
        BookingPassengerInvitation invitation = invitationRepository
                .findByInvitationTokenHash(sha256(rawToken))
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_INVITATION_NOT_FOUND));

        Instant now = Instant.now();
        Booking booking = invitation.getBooking();
        BookingPassenger passenger = invitation.getPassenger();

        return InvitationResponse.builder()
                .id(invitation.getId())
                .bookingId(booking != null ? booking.getId() : null)
                .passengerId(passenger.getId())
                .passengerName(passenger.getFullName())
                .invitedEmail(invitation.getInvitedEmail())
                .status(invitation.getStatus())
                .expiresAt(invitation.getExpiresAt())
                .acceptedAt(invitation.getAcceptedAt())
                .createdAt(invitation.getCreatedAt())
                .usable(invitation.isUsable(now))
                .build();
    }

    // ── Lời mời trong app (không cần deep link) ───────────────────────────────

    /**
     * Các lời mời ĐANG CHỜ mà người dùng hiện tại có thể xác nhận.
     *
     * <p>⚠️ Vì sao cần? Khi lời mời được gửi, người nhận có thể CHƯA có tài khoản
     * ⇒ không có user id ⇒ không tạo được notification cho họ. Khi họ đăng ký /
     * đăng nhập bằng đúng email được mời, ta tra cứu theo email để hiện lời mời
     * trong trung tâm thông báo của app.
     *
     * @param userId  người dùng đang đăng nhập
     * @param email   email của người dùng đang đăng nhập
     */
    @Transactional(readOnly = true)
    public List<PendingInvitationResponse> listPendingForUser(Long userId, String email) {
        if (email == null || email.isBlank()) return List.of();
        Instant now = Instant.now();
        List<BookingPassengerInvitation> invitations = invitationRepository
                .findByInvitedEmailAndStatus(email.trim(), InvitationStatus.PENDING);

        List<PendingInvitationResponse> result = new ArrayList<>();
        for (BookingPassengerInvitation inv : invitations) {
            if (!inv.isUsable(now)) continue; // đã hết hạn ⇒ không hiện
            Booking booking = inv.getBooking();
            if (booking == null || booking.getStatus() != com.journeygo.modules.booking.entity.enums.BookingStatus.CONFIRMED) {
                continue;
            }
            BookingPassenger passenger = inv.getPassenger();
            String inviterName = booking != null && booking.getTourist() != null
                    ? booking.getTourist().getFullName() : null;
            String tourTitle = booking != null && booking.getTour() != null
                    ? booking.getTour().getTitle() : null;
            result.add(PendingInvitationResponse.fromEntity(
                    inv, booking, passenger, inviterName, tourTitle, now));
        }
        return result;
    }

    /**
     * Xác nhận lời mời TRONG APP (theo id lời mời, không cần deep link/token).
     *
     * <p>Kiểm tra giống {@link #accept(String, Long)}: email đang đăng nhập phải
     * trùng email được mời; lời mời phải còn hiệu lực và chưa dùng.
     */
    @Transactional
    public InvitationResponse acceptById(Long invitationId, Long userId) {
        BookingPassengerInvitation invitation = invitationRepository.findById(invitationId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_INVITATION_NOT_FOUND));

        Instant now = Instant.now();
        if (invitation.getStatus() == InvitationStatus.ACCEPTED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED);
        }
        if (invitation.getStatus() == InvitationStatus.REVOKED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời đã bị vô hiệu hóa — vui lòng liên hệ người đặt tour");
        }
        if (!invitation.isUsable(now)) {
            markExpiredInSeparateTransaction(invitation);
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời đã hết hạn — vui lòng yêu cầu người đặt tour gửi lại");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        String userEmail = user.getEmail() == null ? "" : user.getEmail().toLowerCase(Locale.ROOT);
        if (!userEmail.equalsIgnoreCase(invitation.getInvitedEmail())) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EMAIL_MISMATCH,
                    "Bạn đang đăng nhập bằng email khác với email được mời ("
                            + invitation.getInvitedEmail() + ") — vui lòng dùng đúng tài khoản này");
        }

        // Khoá bi quan Booking trước khi kiểm tra lại lời mời & gắn tài khoản (giống `accept`).
        Long bookingId = invitation.getBooking() != null ? invitation.getBooking().getId() : null;
        if (bookingId == null) {
            throw new AppException(ErrorCode.BOOKING_NOT_FOUND);
        }
        Booking booking = bookingRepository.findByIdForUpdate(bookingId)
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_NOT_FOUND));
        invitation = invitationRepository.findById(invitation.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_INVITATION_NOT_FOUND));
        if (invitation.getStatus() == InvitationStatus.ACCEPTED) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED);
        }
        if (invitation.getStatus() != InvitationStatus.PENDING) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_EXPIRED,
                    "Lời mời không còn hiệu lực — vui lòng liên hệ người đặt tour");
        }
        if (booking.getStatus() != com.journeygo.modules.booking.entity.enums.BookingStatus.CONFIRMED) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Đơn đặt tour chưa được thanh toán xác nhận hoặc đã bị hủy — không thể xác nhận lời mời");
        }
        // ⚠️ BUG-BIZ-06: nạp LẠI hành khách (không dùng lazy proxy) ⇒ chắc chắn
        // `linkedUserId` được ghi xuống DB (xem giải thích ở `accept`).
        BookingPassenger passenger = passengerRepository
                .findByIdAndBooking_Id(invitation.getPassenger().getId(), booking.getId())
                .orElseThrow(() -> new AppException(ErrorCode.BOOKING_PASSENGER_NOT_FOUND));
        if (passenger.getStatus() != BookingPassengerStatus.ACTIVE) {
            throw new AppException(ErrorCode.BOOKING_PASSENGER_CHANGE_NOT_ALLOWED,
                    "Hành khách này đã bị thay thế hoặc không còn hiệu lực");
        }
        if (passenger.hasLinkedAccount() && !userId.equals(passenger.getLinkedUserId())) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED,
                    "Hành khách này đã được liên kết với tài khoản khác");
        }

        // Một User không được liên kết với nhiều Passenger trong cùng Booking.
        // ⚠️ BUG-BIZ-03: bỏ qua hành khách đã bị thay (REPLACED) / thu hồi (REVOKED).
        boolean alreadyInBooking = passengerRepository
                .findByBooking_IdOrderByCreatedAtAsc(booking.getId()).stream()
                .anyMatch(p -> p.getStatus() == BookingPassengerStatus.ACTIVE
                        && userId.equals(p.getLinkedUserId())
                        && !p.getId().equals(passenger.getId()));
        if (alreadyInBooking) {
            throw new AppException(ErrorCode.BOOKING_INVITATION_ALREADY_USED,
                    "Tài khoản này đã được liên kết với một hành khách khác trong đơn đặt này");
        }

        passenger.setLinkedUserId(userId);
        passenger.setEmail(userEmail);
        passengerRepository.save(passenger);

        invitation.accept(userId, now);
        invitationRepository.save(invitation);

        log.info("Hành khách {} đã xác nhận lời mời (in-app) booking={}", passenger.getId(), booking.getId());
        return InvitationResponse.fromEntity(invitation, passenger, now);
    }

    // ── Vô hiệu hóa ───────────────────────────────────────────────────────────
    /**
     * Danh sách lời mời của một Booking (mới nhất trước).
     *
     * <p>Dùng để dựng response chi tiết Booking ⇒ UI hiển thị trạng thái lời mời
     * cho từng hành khách (chưa gửi / đang chờ / đã xác nhận / hết hạn).
     */
    @Transactional(readOnly = true)
    public List<BookingPassengerInvitation> listInvitationsOfBooking(Long bookingId) {
        return invitationRepository.findByBooking_IdOrderByCreatedAtDesc(bookingId);
    }

    /** Vô hiệu hóa mọi lời mời đang chờ và gỡ liên kết hành khách được mời khi Booking bị hủy/hoàn tiền. */
    @Transactional
    public void revokeAllForBooking(Long bookingId) {
        List<BookingPassengerInvitation> pending = invitationRepository
                .findByBooking_IdAndStatus(bookingId, InvitationStatus.PENDING);
        for (BookingPassengerInvitation inv : pending) {
            inv.revoke();
        }
        if (!pending.isEmpty()) {
            invitationRepository.saveAll(pending);
            log.info("Đã vô hiệu hóa {} lời mời của booking {}", pending.size(), bookingId);
        }

        // Gỡ liên kết tài khoản của các hành khách được mời (không phải chủ đơn) để đơn đã hủy/hoàn
        // không còn dính trong danh sách chuyến đi của người được mời.
        List<BookingPassenger> passengers = passengerRepository.findByBooking_IdOrderByCreatedAtAsc(bookingId);
        List<BookingPassenger> toUnlink = new ArrayList<>();
        for (BookingPassenger p : passengers) {
            if (!p.isBookingCustomer() && p.getLinkedUserId() != null) {
                p.setLinkedUserId(null);
                toUnlink.add(p);
            }
        }
        if (!toUnlink.isEmpty()) {
            passengerRepository.saveAll(toUnlink);
            log.info("Đã gỡ liên kết {} hành khách được mời khỏi booking {}", toUnlink.size(), bookingId);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Người dùng có đang có lời mời CÒN HIỆU LỰC cho booking này không (chưa xác nhận)?
     *
     * <p>⚠️ BUG-BIZ-06: nút "Xem đơn" ở màn "Lời mời tham gia tour" phải xem được thông
     * tin tour TRƯỚC khi xác nhận (chỉ xem, không mua/thanh toán/hủy được).
     * ⇒ Người được mời (đúng email) được quyền XEM booking dưới dạng preview.
     *
     * @param bookingId id booking
     * @param email     email của người đang xem (so khớp không phân biệt hoa thường)
     * @return true nếu có lời mời {@code PENDING} còn hiệu lực cho email này
     */
    @Transactional(readOnly = true)
    public boolean hasUsablePendingInvitation(Long bookingId, String email) {
        if (bookingId == null || email == null || email.isBlank()) return false;
        Instant now = Instant.now();
        return invitationRepository.findByBooking_IdAndStatus(bookingId, InvitationStatus.PENDING)
                .stream()
                .anyMatch(inv -> inv.isUsable(now)
                        && email.trim().equalsIgnoreCase(inv.getInvitedEmail()));
    }

    /**
     * (Batch 1.5.4) Đánh dấu lời mời hết hạn trong giao dịch RIÊNG.
     *
     * <p>Method cha ném {@code AppException} ⇒ transaction ngoài bị rollback ⇒ nếu ghi
     * {@code EXPIRED} trong cùng transaction thì thay đổi bị mất. Bean
     * {@link BookingInvitationExpiryMarker} chạy với {@code REQUIRES_NEW} nên commit
     * độc lập.
     */
    private void markExpiredInSeparateTransaction(BookingPassengerInvitation invitation) {
        try {
            expiryMarker.markExpired(invitation.getId());
        } catch (Exception e) {
            log.warn("[BookingInvitation] Không thể ghi trạng thái EXPIRED cho lời mời {}: {}",
                    invitation.getId(), e.getMessage());
        }
    }

    /** SHA-256 hex của token thô. */
    public static String sha256(String raw) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Không hỗ trợ SHA-256", e);
        }
    }

    /** Gửi email mời tham gia tour. */
    private boolean sendInvitationEmail(Booking booking, BookingPassenger passenger, String email, String rawToken) {
        try {
            String tourTitle = booking.getTour() != null ? booking.getTour().getTitle() : "tour";
            String date = booking.getExperienceDate() == null ? "" : booking.getExperienceDate().toString();
            String encodedToken = java.net.URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
            // ⚠️ BUG-BIZ-05: deep link mở app (`journeygo://…`) — scheme custom phải được
            // whitelist, nếu không `escUrl` sẽ lọc thành "#" ⇒ nút bấm chết.
            String appLink = appInvitationUrl + "?token=" + encodedToken;

            // ⚠️ BUG-BIZ-06: link WEB phải được dựng từ GỐC web du khách
            // (`app.booking.invitation-web-base-url`) — không phụ thuộc cấu hình
            // `invitation-web-url` (mặc định rỗng ⇒ trước đây email không có link web).
            String webLink = buildWebInvitationLink(encodedToken);
            // Link đăng nhập/đăng ký với đúng email được mời (quay lại trang xác nhận).
            String webLoginLink = buildWebLoginLink(encodedToken, email);

            String html = """
                    <!DOCTYPE html>
                    <html lang="vi">
                    <head><meta charset="UTF-8"></head>
                    <body style="font-family:'Segoe UI',Tahoma,sans-serif;background:#f8fafc;padding:24px;">
                      <div style="max-width:580px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
                        <div style="background:linear-gradient(135deg,#0d9488,#0f766e);padding:28px;text-align:center;color:#fff;">
                          <h1 style="margin:0;font-size:22px;">JourneyGo</h1>
                          <p style="margin:6px 0 0;font-size:14px;opacity:.9;">Lời mời tham gia tour</p>
                        </div>
                        <div style="padding:28px;color:#334155;line-height:1.6;">
                          <p>Xin chào <strong>{{passengerName}}</strong>,</p>
                          <p><strong>{{inviterName}}</strong> đã mời bạn tham gia tour
                             <strong>{{tourTitle}}</strong> vào ngày <strong>{{experienceDate}}</strong>.</p>
                          <p>Để tham gia tour, bạn cần <strong>đăng nhập hoặc đăng ký</strong> bằng email
                             <strong>{{email}}</strong> rồi xác nhận lời mời. Chọn một trong hai cách bên dưới:</p>

                          <!-- ═══ LỰA CHỌN 1: WEB ═══ -->
                          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin:20px 0;">
                            <p style="margin:0 0 4px;font-size:15px;font-weight:800;color:#0f766e;">
                              ① Trên WEB (không cần cài app)
                            </p>
                            <p style="margin:0 0 14px;font-size:13px;color:#647488;">
                              Mở trình duyệt, đăng nhập hoặc đăng ký bằng email <strong>{{email}}</strong>,
                              sau đó bấm "Xác nhận tham gia".
                            </p>
                            <p style="text-align:center;margin:0 0 12px;">
                              <a href="{{webLoginLink}}" style="background:#0d9488;color:#fff;text-decoration:none;padding:12px 28px;border-radius:10px;font-weight:700;display:inline-block;">
                                Đăng nhập / Đăng ký trên web để xác nhận
                              </a>
                            </p>
                            <p style="text-align:center;margin:0;">
                              <a href="{{webLink}}" style="color:#0d9488;font-weight:600;font-size:13px;">
                                Đã đăng nhập? Mở thẳng trang xác nhận lời mời
                              </a>
                            </p>
                          </div>

                          <!-- ═══ LỰA CHỌN 2: MOBILE ═══ -->
                          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin:0 0 20px;">
                            <p style="margin:0 0 4px;font-size:15px;font-weight:800;color:#0f766e;">
                              ② Trên ứng dụng JourneyGo (điện thoại)
                            </p>
                            <p style="margin:0 0 14px;font-size:13px;color:#647488;">
                              Bấm nút bên dưới để mở app JourneyGo, đăng nhập hoặc đăng ký bằng email
                              <strong>{{email}}</strong> rồi xác nhận lời mời.
                            </p>
                            <p style="text-align:center;margin:0;">
                              <a href="{{appLink}}" style="background:#0f766e;color:#fff;text-decoration:none;padding:12px 28px;border-radius:10px;font-weight:700;display:inline-block;">
                                Mở app JourneyGo để xác nhận
                              </a>
                            </p>
                          </div>

                          <p style="font-size:12px;color:#647488;">Lời mời có hiệu lực trong 24 giờ.
                             Nếu bạn chưa cài ứng dụng, hãy dùng lựa chọn ① trên web, hoặc tải JourneyGo
                             trên CH Play / App Store rồi mở lại email này. Nếu bạn không phải người
                             được mời, hãy bỏ qua email này.</p>
                        </div>
                      </div>
                    </body>
                    </html>
                    """;

            String inviterName = booking.getTourist() != null ? booking.getTourist().getFullName() : "Người đặt tour";

            // ⚠️ SECURITY (1.2.2): escape HTML cho mọi giá trị do người dùng nhập;
            // link app dùng `escAppUrl` (whitelist scheme `journeygo`),
            // link web dùng `escUrl` (chỉ http/https — chặn javascript:).
            html = html.replace("{{passengerName}}", EmailHtmlEscaper.esc(passenger.getFullName()))
                    .replace("{{inviterName}}", EmailHtmlEscaper.esc(inviterName))
                    .replace("{{tourTitle}}", EmailHtmlEscaper.esc(tourTitle))
                    .replace("{{experienceDate}}", EmailHtmlEscaper.esc(date))
                    .replace("{{email}}", EmailHtmlEscaper.esc(email))
                    .replace("{{appLink}}",
                            EmailHtmlEscaper.escAppUrl(appLink, EmailHtmlEscaper.APP_SCHEMES))
                    .replace("{{webLink}}", EmailHtmlEscaper.escUrl(webLink))
                    .replace("{{webLoginLink}}", EmailHtmlEscaper.escUrl(webLoginLink));

            boolean sent = emailService.sendHtml(email, "Lời mời tham gia tour " + tourTitle, html);
            if (!sent) {
                log.error("Không gửi được email lời mời tới {} (SMTP không nhận)", email);
            }
            return sent;
        } catch (Exception ex) {
            log.error("Không gửi được email lời mời tới {}: {}", email, ex.getMessage(), ex);
            return false;
        }
    }

    /**
     * Dựng link WEB mở thẳng trang xác nhận lời mời: {@code {webBase}/invitations/{token}}.
     *
     * <p>Ưu tiên {@code app.booking.invitation-web-url} nếu được cấu hình (URL tuyệt đối),
     * ngược lại dựng từ {@code web-base-url}.
     */
    private String buildWebInvitationLink(String encodedToken) {
        String base = (webInvitationUrl != null && !webInvitationUrl.isBlank())
                ? webInvitationUrl.trim()
                : trimTrailingSlash(webBaseUrl) + "/invitations/" + encodedToken;
        if (base.contains("{token}")) {
            return base.replace("{token}", encodedToken);
        }
        if (base.contains("?")) {
            return base + "&token=" + encodedToken;
        }
        return base + "?token=" + encodedToken;
    }

    /**
     * Dựng link WEB đăng nhập/đăng ký với email được mời, quay lại trang xác nhận lời mời.
     *
     * <p>Trang đăng nhập đọc tham số {@code email} để điền sẵn ⇒ người được mời chỉ cần
     * nhập mật khẩu (hoặc đăng ký nếu chưa có tài khoản).
     */
    private String buildWebLoginLink(String encodedToken, String email) {
        String base = trimTrailingSlash(webBaseUrl);
        String encodedEmail = java.net.URLEncoder.encode(email == null ? "" : email, StandardCharsets.UTF_8);
        return base + "/login?email=" + encodedEmail
                + "&callbackUrl=" + java.net.URLEncoder.encode("/invitations/" + encodedToken, StandardCharsets.UTF_8);
    }

    /** Bỏ dấu "/" ở cuối (nếu có) để nối path cho đúng. */
    private static String trimTrailingSlash(String url) {
        if (url == null || url.isBlank()) return "http://localhost:3000";
        String trimmed = url.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed.isEmpty() ? "http://localhost:3000" : trimmed;
    }
}
