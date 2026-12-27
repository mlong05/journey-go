package com.journeygo.common.exception;

import org.springframework.http.HttpStatus;

public enum ErrorCode {
    UNCATEGORIZED_EXCEPTION("Lỗi hệ thống không xác định", HttpStatus.INTERNAL_SERVER_ERROR),
    INVALID_KEY("Khóa không hợp lệ", HttpStatus.BAD_REQUEST),
    USER_EXISTED("Người dùng hoặc email đã tồn tại", HttpStatus.CONFLICT),
    USER_NOT_EXISTED("Người dùng không tồn tại", HttpStatus.NOT_FOUND),
    UNAUTHENTICATED("Chưa xác thực hoặc thông tin đăng nhập không chính xác", HttpStatus.UNAUTHORIZED),
    UNAUTHORIZED("Bạn không có quyền truy cập tài nguyên này", HttpStatus.FORBIDDEN),
    INVALID_CREDENTIALS("Email hoặc mật khẩu không chính xác", HttpStatus.UNAUTHORIZED),
    INVALID_TOKEN("Token không hợp lệ hoặc đã hết hạn", HttpStatus.UNAUTHORIZED),
    REFRESH_TOKEN_EXPIRED("Refresh token đã hết hạn, vui lòng đăng nhập lại", HttpStatus.UNAUTHORIZED),
    /**
     * ⚠️ SECURITY (SESSION-01): phiên đăng nhập đã bị thu hồi vì tài khoản được
     * đăng nhập ở nơi khác (chính sách 1 phiên Web / tài khoản).
     */
    SESSION_REVOKED("Phiên đăng nhập của bạn đã kết thúc vì tài khoản được đăng nhập ở nơi khác. Vui lòng đăng nhập lại.", HttpStatus.UNAUTHORIZED),
    /**
     * ⚠️ SECURITY (BUG-SES-02): client không khai báo {@code clientType} hợp lệ
     * (thiếu / sai / {@code UNKNOWN}) khi đăng nhập.
     *
     * <p>Chỉ chấp nhận {@code WEB} hoặc {@code MOBILE} — nếu cho phép {@code UNKNOWN}
     * thì client có thể cố tình lách chính sách "1 tài khoản chỉ 1 phiên Web".
     */
    INVALID_CLIENT_TYPE("Thiếu hoặc sai nền tảng client (clientType phải là WEB hoặc MOBILE). Vui lòng cập nhật ứng dụng rồi thử lại.", HttpStatus.BAD_REQUEST),
    REFRESH_TOKEN_NOT_FOUND("Refresh token không tồn tại trong hệ thống", HttpStatus.NOT_FOUND),
    VALIDATION_ERROR("Dữ liệu đầu vào không hợp lệ", HttpStatus.BAD_REQUEST),
    DESTINATION_NOT_FOUND("Điểm đến không tồn tại", HttpStatus.NOT_FOUND),
    DESTINATION_EXISTED("Điểm đến với tên và địa chỉ này đã tồn tại", HttpStatus.CONFLICT),
    DESTINATION_COORDINATE_EXISTED("Đã tồn tại điểm đến với tọa độ này", HttpStatus.CONFLICT),
    INVALID_OTP("Mã OTP không chính xác hoặc đã được sử dụng", HttpStatus.BAD_REQUEST),
    OTP_EXPIRED("Mã OTP đã hết hạn, vui lòng yêu cầu mã mới", HttpStatus.BAD_REQUEST),
    /** ⚠️ SECURITY (1.2.3): đã nhập sai OTP quá 5 lần ⇒ vô hiệu hoá mã, phải yêu cầu mã mới. */
    OTP_ATTEMPT_LIMIT_EXCEEDED("Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới", HttpStatus.TOO_MANY_REQUESTS),
    /** ⚠️ SECURITY (1.2.3): gửi OTP quá nhiều lần trong ngày ⇒ chặn, trả lời chung để không lộ email tồn tại. */
    OTP_SEND_LIMIT_EXCEEDED("Bạn đã yêu cầu mã OTP quá nhiều lần. Vui lòng thử lại sau", HttpStatus.TOO_MANY_REQUESTS),
    /** ⚠️ SECURITY (1.2.3): yêu cầu gửi lại OTP quá sớm (cooldown) ⇒ chặn. */
    OTP_RESEND_COOLDOWN("Bạn vừa yêu cầu mã OTP. Vui lòng thử lại sau", HttpStatus.TOO_MANY_REQUESTS),
    PASSWORD_NOT_MATCH("Mật khẩu xác nhận không trùng khớp", HttpStatus.BAD_REQUEST),
    // Sai mật khẩu hiện tại khi đổi mật khẩu: lỗi dữ liệu nhập (400), KHÔNG phải 401 —
    // 401 dành cho hết phiên để client tự làm mới token / đưa về màn đăng nhập.
    WRONG_CURRENT_PASSWORD("Mật khẩu hiện tại không chính xác", HttpStatus.BAD_REQUEST),
    SAME_OLD_PASSWORD("Mật khẩu mới không được trùng với mật khẩu hiện tại", HttpStatus.BAD_REQUEST),
    MAIL_SEND_FAILED("Gửi email thất bại, vui lòng kiểm tra lại cấu hình hoặc thử lại sau", HttpStatus.INTERNAL_SERVER_ERROR),
    LOGIN_RATE_LIMITED("Bạn đã nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 5 phút.", HttpStatus.TOO_MANY_REQUESTS),
    CANNOT_MODIFY_OWN_ROLE("Không thể tự thay đổi vai trò của chính mình", HttpStatus.BAD_REQUEST),
    CANNOT_DEACTIVATE_SELF("Không thể tự khóa tài khoản của chính mình", HttpStatus.BAD_REQUEST),
    REGION_NOT_FOUND("Khu vực không tồn tại", HttpStatus.NOT_FOUND),
    REGION_EXISTED("Khu vực đã tồn tại", HttpStatus.CONFLICT),
    THEME_NOT_FOUND("Chủ đề không tồn tại", HttpStatus.NOT_FOUND),
    THEME_EXISTED("Chủ đề đã tồn tại", HttpStatus.CONFLICT),
    CONTENT_NOT_FOUND("Nội dung văn hóa không tồn tại", HttpStatus.NOT_FOUND),
    /**
     * ⚠️ SECURITY (BUG-SEC-02): nội dung văn hóa đầy đủ (media + toàn văn) chỉ mở sau khi
     * du khách đã check-in tại điểm đến. Endpoint {@code /play} trả lỗi này cho khách
     * chưa check-in (hoặc khách vãng lai).
     */
    CONTENT_CHECK_IN_REQUIRED("Bạn cần check-in tại điểm đến để xem nội dung này", HttpStatus.FORBIDDEN),
    INVALID_DESTINATION_STATUS("Trạng thái điểm đến không hợp lệ cho thao tác này", HttpStatus.BAD_REQUEST),
    TOUR_NOT_FOUND("Tour không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_EXISTED("Tour với tên này đã tồn tại", HttpStatus.CONFLICT),
    TOUR_REJECTION_REASON_REQUIRED("Lý do từ chối không được để trống", HttpStatus.BAD_REQUEST),
    INVALID_TOUR_STATUS("Trạng thái tour không hợp lệ cho thao tác này", HttpStatus.BAD_REQUEST),
    TOUR_SUBMISSION_INVALID("Tour chưa đủ điều kiện gửi duyệt, vui lòng sửa các mục được chỉ ra", HttpStatus.BAD_REQUEST),
    TOUR_REVIEW_CRITERIA_REQUIRED("Vui lòng đánh giá đủ 5 tiêu chí kiểm duyệt", HttpStatus.BAD_REQUEST),
    TOUR_REVIEW_CRITERIA_NOT_MET("Tour cần đạt đủ 5/5 tiêu chí để được duyệt", HttpStatus.BAD_REQUEST),
    TOUR_REVIEW_NOTES_REQUIRED("Yêu cầu chỉnh sửa phải có ít nhất một ghi chú", HttpStatus.BAD_REQUEST),
    TOUR_SLOT_HAS_BOOKINGS("Không thể đóng ngày đã có booking", HttpStatus.CONFLICT),
    // BIZ-03 / Batch 1.5.1: không xóa / hạ tour khi còn đơn đặt đang hoạt động hoặc sắp diễn ra.
    TOUR_HAS_ACTIVE_BOOKINGS("Tour còn đơn đặt đang hoạt động hoặc sắp diễn ra — không thể xóa hoặc hạ tour", HttpStatus.CONFLICT),
    PROVIDER_NOT_APPROVED("Tài khoản đối tác chưa được Admin duyệt hoặc đang bị khóa", HttpStatus.FORBIDDEN),
    REWARD_SETTING_NOT_FOUND("Không tìm thấy cấu hình điểm thưởng", HttpStatus.NOT_FOUND),
    ROLE_NOT_FOUND("Vai trò không tồn tại trong hệ thống", HttpStatus.NOT_FOUND),
    ROLE_EXISTED("Vai trò này đã tồn tại trong hệ thống", HttpStatus.CONFLICT),
    CANNOT_DEACTIVATE_ADMIN("Không thể vô hiệu hóa tài khoản của quản trị viên khác", HttpStatus.FORBIDDEN),
    CONTENT_REVIEW_REASON_REQUIRED("Lý do từ chối nội dung không được để trống", HttpStatus.BAD_REQUEST),
    INVALID_CONTENT_REVIEW_STATUS("Trạng thái kiểm duyệt nội dung không hợp lệ cho thao tác này", HttpStatus.BAD_REQUEST),
    CLOUDINARY_NOT_CONFIGURED("Cloudinary chưa được cấu hình trên máy chủ", HttpStatus.SERVICE_UNAVAILABLE),
    INVALID_CLOUDINARY_ASSET("Ảnh Cloudinary không hợp lệ hoặc không thuộc tài khoản hiện tại", HttpStatus.BAD_REQUEST),
    GEOCODING_NOT_CONFIGURED("Dịch vụ bản đồ Goong chưa được cấu hình trên máy chủ", HttpStatus.SERVICE_UNAVAILABLE),
    GEOCODING_UNAVAILABLE("Không lấy được dữ liệu bản đồ từ Goong, vui lòng thử lại", HttpStatus.BAD_GATEWAY),

    // ── Booking ───────────────────────────────────────────────────────────────
    BOOKING_NOT_FOUND("Booking không tồn tại", HttpStatus.NOT_FOUND),
    BOOKING_TOUR_NOT_AVAILABLE("Tour chưa được xuất bản — không thể đặt", HttpStatus.BAD_REQUEST),
    BOOKING_INVALID_DATE("Ngày trải nghiệm không hợp lệ", HttpStatus.BAD_REQUEST),
    BOOKING_SLOT_NOT_FOUND("Chưa mở bán trải nghiệm cho ngày này", HttpStatus.BAD_REQUEST),
    BOOKING_SLOT_FULL("Trải nghiệm đã hết chỗ cho ngày này", HttpStatus.CONFLICT),
    // CON-02 / Batch 0.4.3: lịch khởi hành / đoàn ghép vừa thay đổi giữa lúc đọc và lúc
    // khoá ⇒ client thử lại (không phải lỗi nghiệp vụ thật).
    BOOKING_SLOT_RETRY("Lịch khởi hành vừa được cập nhật, vui lòng thử lại", HttpStatus.CONFLICT),
    BOOKING_NO_AVAILABLE_EXPERIENCE("Tour không có trải nghiệm khả dụch để đặt", HttpStatus.BAD_REQUEST),
    BOOKING_ALREADY_EXPIRED("Booking đã hết hạn thanh toán", HttpStatus.CONFLICT),
    BOOKING_CANNOT_CANCEL_PAID("Booking đã thanh toán — không thể hủy trực tiếp", HttpStatus.CONFLICT),
    BOOKING_INVALID_STATUS_FOR_CANCEL("Trạng thái Booking không cho phép hủy", HttpStatus.CONFLICT),
    BOOKING_TOUR_ALREADY_PURCHASED("Bạn đã mua tour này rồi — không thể đặt lại", HttpStatus.CONFLICT),
    BOOKING_PENDING_EXISTS("Bạn đang có đơn giữ chỗ chưa thanh toán cho tour này", HttpStatus.CONFLICT),
    // FIN-03: mỗi đơn đặt phải có ít nhất 1 người lớn (12+) và tổng tiền > 0.
    BOOKING_NO_ADULT_PASSENGER("Đơn đặt phải có ít nhất 1 hành khách người lớn (từ 12 tuổi trở lên)", HttpStatus.BAD_REQUEST),
    BOOKING_ZERO_TOTAL_AMOUNT("Tổng tiền đơn đặt phải lớn hơn 0 — vui lòng kiểm tra lại giá hoặc voucher", HttpStatus.BAD_REQUEST),

    // ── Payment ───────────────────────────────────────────────────────────────
    PAYMENT_NOT_FOUND("Giao dịch thanh toán không tồn tại", HttpStatus.NOT_FOUND),
    PAYMENT_NOT_RETRYABLE("Giao dịch trước chưa rõ kết quả — cần xác minh trước khi thử lại", HttpStatus.CONFLICT),
    PAYMENT_ALREADY_SUCCEEDED("Booking đã được thanh toán thành công", HttpStatus.CONFLICT),
    PAYMENT_AMOUNT_MISMATCH("Số tiền thanh toán không khớp với đơn hàng", HttpStatus.BAD_REQUEST),
    PAYMENT_INVALID_SIGNATURE("Chữ ký thanh toán không hợp lệ", HttpStatus.BAD_REQUEST),
    PAYMENT_NOT_CONFIRMED("Giao dịch thanh toán chưa được xác nhận thành công", HttpStatus.CONFLICT),

    // ── Refund ────────────────────────────────────────────────────────────────
    REFUND_NOT_FOUND("Yêu cầu hoàn tiền không tồn tại", HttpStatus.NOT_FOUND),
    REFUND_PAYMENT_NOT_SUCCESS("Chỉ được hoàn tiền cho giao dịch đã thanh toán thành công", HttpStatus.BAD_REQUEST),
    REFUND_WINDOW_EXPIRED("Đã quá thời hạn 24 giờ để gửi yêu cầu hoàn tiền", HttpStatus.BAD_REQUEST),
    REFUND_ALREADY_EXISTS("Giao dịch này đã có yêu cầu hoàn tiền đang xử lý hoặc đã hoàn tất", HttpStatus.CONFLICT),
    REFUND_EXCEEDS_PAYMENT_AMOUNT("Tổng số tiền hoàn vượt quá số tiền thanh toán", HttpStatus.BAD_REQUEST),
    REFUND_AMOUNT_MISMATCH("Số tiền hoàn không khớp chính sách theo nguyên nhân", HttpStatus.BAD_REQUEST),
    REFUND_INVALID_STATUS("Trạng thái yêu cầu hoàn tiền không cho phép thao tác này", HttpStatus.CONFLICT),
    REFUND_METHOD_NOT_ALLOWED("Chưa xác minh được trạng thái VNPay — không thể chuyển sang phương thức thủ công", HttpStatus.CONFLICT),
    REFUND_BANK_INFO_REQUIRED("Thiếu thông tin tài khoản nhận tiền cho chuyển khoản thủ công", HttpStatus.BAD_REQUEST),
    REFUND_TOUR_ALREADY_STARTED("Tour đã bắt đầu — không thể gửi yêu cầu hoàn tiền", HttpStatus.BAD_REQUEST),
    REFUND_NO_SHOW_WINDOW("Đã quá thời hạn 72 giờ trước ngày trải nghiệm, yêu cầu hoàn tiền không đủ điều kiện", HttpStatus.BAD_REQUEST),
    REFUND_REASON_GROUP_NOT_FOUND("Nhóm lý do hoàn tiền không tồn tại", HttpStatus.NOT_FOUND),
    REFUND_REASON_CODE_NOT_FOUND("Mã lý do hoàn tiền không tồn tại", HttpStatus.NOT_FOUND),
    REFUND_REASON_CODE_IN_USE("Mã lý do đã được dùng trong yêu cầu hoàn tiền nên không thể xóa", HttpStatus.CONFLICT),
    REFUND_REASON_CODE_REQUIRED("Vui lòng chọn lý do cụ thể trong nhóm lý do đã chọn", HttpStatus.BAD_REQUEST),
    REFUND_REASON_CODE_MISMATCH("Mã lý do không thuộc nhóm lý do đã chọn", HttpStatus.BAD_REQUEST),
    REFUND_EVIDENCE_REQUIRED("Lý do này yêu cầu đính kèm bằng chứng (ảnh hoặc video)", HttpStatus.BAD_REQUEST),

    // ── ProviderProfile / Revenue ─────────────────────────────────────────────────────
    PROVIDER_PROFILE_NOT_FOUND("Đối tác không tồn tại", HttpStatus.NOT_FOUND),
    PROVIDER_PROFILE_ALREADY_EXISTS("Người dùng này đã là đối tác", HttpStatus.CONFLICT),
    PROVIDER_REVENUE_NOT_FOUND("Bản ghi doanh thu không tồn tại", HttpStatus.NOT_FOUND),

    // ── Wallet / Settlement ───────────────────────────────────────────────────
    WALLET_NOT_FOUND("Ví của đối tác không tồn tại", HttpStatus.NOT_FOUND),
    WALLET_TRANSACTION_NOT_FOUND("Giao dịch ví không tồn tại", HttpStatus.NOT_FOUND),
    SETTLEMENT_NOT_FOUND("Đợt tất toán không tồn tại", HttpStatus.NOT_FOUND),
    SETTLEMENT_PERIOD_NOT_CLOSED("Chỉ tạo đợt tất toán cho kỳ doanh thu đã kết thúc", HttpStatus.BAD_REQUEST),
    SETTLEMENT_ALREADY_EXISTS("Đối tác đã có đợt tất toán cho kỳ doanh thu này", HttpStatus.CONFLICT),
    SETTLEMENT_ALREADY_APPROVED("Đợt tất toán đã được duyệt — không thể thao tác lại", HttpStatus.CONFLICT),
    SETTLEMENT_INVALID_STATUS("Trạng thái đợt tất toán không cho phép thao tác này", HttpStatus.CONFLICT),
    SETTLEMENT_NO_ELIGIBLE_REVENUE("Không có khoản doanh thu nào đủ điều kiện để tất toán", HttpStatus.BAD_REQUEST),
    SETTLEMENT_ELIGIBILITY_CHANGED("Điều kiện tất toán đã thay đổi — vui lòng cập nhật lại đợt tất toán", HttpStatus.CONFLICT),
    FINANCIAL_ADJUSTMENT_NOT_FOUND("Khoản điều chỉnh tài chính không tồn tại", HttpStatus.NOT_FOUND),
    WALLET_INSUFFICIENT_BALANCE("Số dư ví không đủ để thực hiện khoản khấu trừ", HttpStatus.CONFLICT),

    // ── Partner Application (Đăng ký đối tác) ───────────────────────────────────
    PARTNER_NOT_FOUND("Đối tác không tồn tại", HttpStatus.NOT_FOUND),
    PARTNER_ALREADY_EXISTS("Người dùng này đã là đối tác", HttpStatus.CONFLICT),
    PARTNER_REVENUE_NOT_FOUND("Bản ghi doanh thu không tồn tại", HttpStatus.NOT_FOUND),
    PARTNER_APPLICATION_NOT_FOUND("Đơn đăng ký đối tác không tồn tại", HttpStatus.NOT_FOUND),
    PARTNER_PROFILE_UPDATE_NOT_FOUND("Yêu cầu đổi thông tin đối tác không tồn tại", HttpStatus.NOT_FOUND),
    PARTNER_PROFILE_UPDATE_PENDING_EXISTS("Bạn đang có một yêu cầu thay đổi thông tin chờ được duyệt — không thể tạo yêu cầu mới", HttpStatus.CONFLICT),
    PARTNER_PROFILE_UPDATE_INVALID_STATUS("Trạng thái yêu cầu đổi thông tin không cho phép thao tác này", HttpStatus.BAD_REQUEST),
    PARTNER_PROFILE_UPDATE_REASON_REQUIRED("Lý do từ chối không được để trống", HttpStatus.BAD_REQUEST),
    PARTNER_PROFILE_UPDATE_NO_CHANGE("Không có thay đổi nào để gửi — vui lòng chỉnh sửa ít nhất một trường", HttpStatus.BAD_REQUEST),
    PARTNER_PROFILE_UPDATE_NO_PROFILE("Chưa tìm thấy hồ sơ đối tác đã được duyệt để thực hiện thay đổi thông tin", HttpStatus.NOT_FOUND),
    PARTNER_APPLICATION_ALREADY_EXISTS("Bạn đã có một đơn đăng ký đối tác đang được xử lý", HttpStatus.CONFLICT),
    PARTNER_APPLICATION_DUPLICATE("Đã tồn tại đơn đăng ký đối tác đang chờ duyệt cho email hoặc doanh nghiệp này", HttpStatus.CONFLICT),
    PARTNER_APPLICATION_INVALID_STATUS("Trạng thái đơn đăng ký không cho phép thao tác này", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_EMAIL_NOT_VERIFIED("Email chưa được xác minh — vui lòng xác thực OTP trước", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_INCOMPLETE("Hồ sơ đăng ký chưa đầy đủ, vui lòng bổ sung các trường còn thiếu", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_REJECTION_REASON_REQUIRED("Lý do từ chối không được để trống", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_LEGAL_REVIEW_PENDING("Hồ sơ chưa được kiểm duyệt viên xác minh giấy tờ hợp lệ — không thể phê duyệt", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_LEGAL_REVIEW_INVALID("Kiểm duyệt viên đã đánh dấu giấy tờ không hợp lệ — không thể phê duyệt, vui lòng gửi thông báo yêu cầu đối tác sửa lại", HttpStatus.BAD_REQUEST),
    PARTNER_LEGAL_REVIEW_REASON_REQUIRED("Vui lòng nhập lý do giấy tờ không hợp lệ để gửi cho quản trị viên", HttpStatus.BAD_REQUEST),
    PARTNER_APPLICATION_LEGAL_REVIEW_ALREADY_PROCESSED("Hồ sơ này đã được kiểm duyệt viên thẩm định — không thể chỉnh sửa kết quả", HttpStatus.CONFLICT),
    PARTNER_OTP_LIMIT_EXCEEDED("Bạn đã yêu cầu gửi mã xác thực quá 3 lần trong ngày. Vui lòng thử lại sau", HttpStatus.TOO_MANY_REQUESTS),
    PARTNER_OTP_ATTEMPT_LIMIT_EXCEEDED("Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng yêu cầu mã mới", HttpStatus.TOO_MANY_REQUESTS),
    PARTNER_OTP_INVALID("Mã xác thực không đúng hoặc đã hết hạn", HttpStatus.BAD_REQUEST),
    PARTNER_OTP_EXPIRED("Mã xác thực đã hết hạn, vui lòng yêu cầu mã mới", HttpStatus.BAD_REQUEST),

    // ── Commission Policy (Quản lý chính sách hoa hồng) ─────────────────────────
    COMMISSION_POLICY_NOT_FOUND("Chính sách hoa hồng không tồn tại", HttpStatus.NOT_FOUND),
    COMMISSION_POLICY_INVALID_RATE("Tỷ lệ hoa hồng phải lớn hơn 0% và nhỏ hơn 100%", HttpStatus.BAD_REQUEST),
    COMMISSION_POLICY_OVERLAPPING("Thời gian hiệu lực chồng lấn với một chính sách đang có hiệu lực", HttpStatus.CONFLICT),
    COMMISSION_POLICY_ALREADY_ACTIVE("Đã có một chính sách đang có hiệu lực tại thời điểm này", HttpStatus.CONFLICT),
    COMMISSION_POLICY_IMMUTABLE("Chính sách đã có hiệu lực không được chỉnh sửa trực tiếp — hãy tạo chính sách mới", HttpStatus.CONFLICT),
    COMMISSION_POLICY_NOT_CANCELLABLE("Chỉ có thể hủy chính sách chưa tới ngày hiệu lực", HttpStatus.CONFLICT),
    COMMISSION_POLICY_REASON_REQUIRED("Lý do thay đổi không được để trống", HttpStatus.BAD_REQUEST),

    // ── Notification ──────────────────────────────────────────────────────────
    NOTIFICATION_NOT_FOUND("Thông báo không tồn tại", HttpStatus.NOT_FOUND),

    // ── AI Virtual Guide ──────────────────────────────────────────────────────
    AI_SERVICE_UNAVAILABLE("Dịch vụ AI chưa sẵn sàng hoặc chưa được cấu hình API Key", HttpStatus.SERVICE_UNAVAILABLE),
    AI_EMBEDDING_FAILED("Không thể tính toán vector nhúng từ mô hình AI", HttpStatus.INTERNAL_SERVER_ERROR),
    AI_CHAT_FAILED("Xử lý hội thoại AI thất bại", HttpStatus.INTERNAL_SERVER_ERROR),
    AI_SESSION_NOT_FOUND("Phiên hội thoại AI không tồn tại", HttpStatus.NOT_FOUND),
    AI_DOCUMENT_NOT_FOUND("Tài liệu tri thức AI không tồn tại", HttpStatus.NOT_FOUND),
    AI_RATE_LIMITED("Bạn đang gửi quá nhiều câu hỏi cho AI. Vui lòng thử lại sau giây lát.", HttpStatus.TOO_MANY_REQUESTS),

    // ── Booking nhóm (Đặt - Thanh toán tour) ────────────────────────────────
    BOOKING_GUEST_TYPE_NOT_AVAILABLE("Tour hiện không bán vé cho loại khách này", HttpStatus.BAD_REQUEST),
    BOOKING_GUEST_TYPE_MISMATCH("Ngày sinh không khớp với loại hành khách đã chọn", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_BIRTHDATE_INVALID("Ngày sinh không hợp lệ", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_NOT_FOUND("Hành khách không tồn tại trong đơn đặt này", HttpStatus.NOT_FOUND),
    BOOKING_PASSENGER_EMAIL_REQUIRED("Hành khách người lớn bắt buộc phải có email", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_DUPLICATE_EMAIL("Trong nhóm đang có nhiều hành khách dùng cùng một email", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_CHANGE_NOT_FOUND("Yêu cầu thay đổi hành khách không tồn tại", HttpStatus.NOT_FOUND),
    BOOKING_PASSENGER_CHANGE_PENDING("Đang có một yêu cầu thay đổi hành khách chờ xử lý", HttpStatus.CONFLICT),
    BOOKING_PASSENGER_CHANGE_NOT_ALLOWED("Không thể thay đổi hành khách của booking đã hoàn thành trải nghiệm", HttpStatus.CONFLICT),
    BOOKING_PASSENGER_CHANGE_PRICE_DIFF("Chênh lệch giá chưa được xử lý — vui lòng điều chỉnh trước khi áp dụng", HttpStatus.CONFLICT),
    BOOKING_PASSENGER_CHANGE_GUEST_TYPE_MISMATCH("Ngày sinh không khớp với loại hành khách đã chọn", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_CHANGE_EMAIL_REQUIRED("Hành khách người lớn bắt buộc phải có email", HttpStatus.BAD_REQUEST),
    BOOKING_PASSENGER_CHANGE_NOT_OWNER("Chỉ người đặt tour mới được gửi yêu cầu thay đổi hành khách", HttpStatus.FORBIDDEN),
    BOOKING_INVITATION_NOT_FOUND("Lời mời không tồn tại", HttpStatus.NOT_FOUND),
    BOOKING_INVITATION_EXPIRED("Lời mời đã hết hạn — vui lòng yêu cầu gửi lại", HttpStatus.BAD_REQUEST),
    BOOKING_INVITATION_ALREADY_USED("Lời mời đã được sử dụng", HttpStatus.CONFLICT),
    BOOKING_INVITATION_EMAIL_MISMATCH("Bạn đang đăng nhập bằng email khác với email được mời", HttpStatus.BAD_REQUEST),
    BOOKING_INVITATION_NO_EMAIL("Hành khách này không có email nên không thể nhận lời mời", HttpStatus.BAD_REQUEST),
    BOOKING_INVITATION_ALREADY_PENDING("Hành khách này đang có một lời mời chờ xác nhận", HttpStatus.CONFLICT),
    BOOKING_MESSAGE_EMPTY("Nội dung tin nhắn không được để trống", HttpStatus.BAD_REQUEST),
    BOOKING_TOUR_LOCKED("Tour chỉ mở từ ngày trải nghiệm — chưa thể bắt đầu hành trình", HttpStatus.CONFLICT),
    BOOKING_EXPERIENCE_EXPIRED("Đã quá ngày trải nghiệm — không thể bắt đầu hành trình", HttpStatus.CONFLICT),
    BOOKING_ATTENDANCE_NOT_ALLOWED("Chỉ được điểm danh hành khách khi chuyến đi đang tiến hành", HttpStatus.CONFLICT),
    BOOKING_PASSENGER_NOT_ACTIVE("Chỉ được điểm danh cho hành khách đang hoạt động", HttpStatus.CONFLICT),
    PROVIDER_CHAT_CONVERSATION_NOT_FOUND("Cuộc trò chuyện không tồn tại", HttpStatus.NOT_FOUND),
    PROVIDER_CHAT_TARGET_REQUIRED("Cần chọn tour hoặc nhà tour để bắt đầu trò chuyện", HttpStatus.BAD_REQUEST),
    PROVIDER_CHAT_NO_PROVIDER("Tour này chưa có nhà tour liên hệ", HttpStatus.BAD_REQUEST),
    VOUCHER_NOT_FOUND("Mã voucher không tồn tại hoặc không thuộc về bạn", HttpStatus.NOT_FOUND),
    VOUCHER_ALREADY_USED("Voucher đã được sử dụng", HttpStatus.BAD_REQUEST),
    VOUCHER_EXPIRED("Voucher đã hết hạn sử dụng", HttpStatus.BAD_REQUEST),
    VOUCHER_INVALID("Voucher không hợp lệ cho đơn hàng này", HttpStatus.BAD_REQUEST),
    ACHIEVEMENT_NOT_FOUND("Thành tựu không tồn tại", HttpStatus.NOT_FOUND),
    ACHIEVEMENT_NOT_CLAIMABLE("Thành tựu chưa đủ điều kiện hoặc đã được nhận thưởng", HttpStatus.BAD_REQUEST),
    ACHIEVEMENT_CODE_EXISTED("Mã thành tựu này đã tồn tại trong hệ thống", HttpStatus.CONFLICT),

    // ── Tour Request (Tour theo nhu cầu) ────────────────────────────────────
    TOUR_REQUEST_NOT_FOUND("Yêu cầu tạo tour không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_REQUEST_ALREADY_ACCEPTED("Yêu cầu này đã được đối tác khác nhận", HttpStatus.CONFLICT),
    TOUR_REQUEST_INVALID_STATUS("Trạng thái yêu cầu tour không hợp lệ cho thao tác này", HttpStatus.BAD_REQUEST),
    TOUR_REQUEST_NOT_OWNER("Bạn không có quyền chỉnh sửa hoặc hủy yêu cầu này", HttpStatus.FORBIDDEN),
    TOUR_REQUEST_NOT_ACCEPTED_BY_YOU("Chỉ đối tác đã nhận yêu cầu mới có thể thao tác", HttpStatus.FORBIDDEN),
    TOUR_SPECIFIC_USER_NOT_FOUND("Không tìm thấy người dùng với email được chỉ định", HttpStatus.BAD_REQUEST),
    TOUR_SPECIFIC_USER_EMAIL_REQUIRED("Tour riêng bắt buộc phải có email người nhận hợp lệ", HttpStatus.BAD_REQUEST),
    TOUR_ACCESS_DENIED("Tour này là tour riêng, bạn không có quyền xem hoặc đặt mua", HttpStatus.FORBIDDEN),

    // ── Tour Merge B2B (Ghép tour 1-1) ────────────────────────────────────────
    TOUR_MERGE_NOT_FOUND("Yêu cầu ghép tour không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_MERGE_SAME_SLOT("Không thể ghép một suất khởi hành với chính nó", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_SLOT_NOT_OPEN("Suất khởi hành không ở trạng thái mở bán hoặc tour chưa được xuất bản", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_SLOT_ALREADY_IN_MERGE("Một trong hai suất khởi hành đã tham gia yêu cầu ghép khác", HttpStatus.CONFLICT),
    TOUR_MERGE_DATE_MISMATCH("Hai suất khởi hành phải có cùng ngày khởi hành", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_TIME_DIFF_EXCEEDED("Giờ khởi hành của hai tour chênh lệch vượt quá ngưỡng cho phép", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_PREFIX_MISMATCH("Lịch trình chặng đầu của hai tour không trùng khớp theo đúng thứ tự", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_CAPACITY_EXCEEDED("Tổng số khách đã đặt vượt quá sức chứa của phương tiện ghép", HttpStatus.CONFLICT),
    TOUR_MERGE_INVALID_STATUS("Trạng thái yêu cầu ghép tour không cho phép thao tác này", HttpStatus.CONFLICT),
    TOUR_MERGE_FORBIDDEN("Bạn không có quyền thực hiện thao tác trên yêu cầu ghép tour này", HttpStatus.FORBIDDEN),
    TOUR_MERGE_REJECT_REASON_REQUIRED("Vui lòng nhập lý do từ chối hoặc hủy ghép", HttpStatus.BAD_REQUEST),
    TOUR_MERGE_INVALID_PROVIDER("Thông tin đối tác tham gia ghép tour không hợp lệ", HttpStatus.BAD_REQUEST),

    // ── Verified Tour Reviews (Đánh giá xác thực từ du khách) ─────────────────
    TOUR_CUSTOMER_REVIEW_NOT_FOUND("Đánh giá tour không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_CUSTOMER_REVIEW_ALREADY_EXISTS("Bạn đã đánh giá chuyến đi này rồi", HttpStatus.CONFLICT),
    TOUR_CUSTOMER_REVIEW_NOT_ELIGIBLE("Bạn không phải chủ đơn hoặc hành khách hợp lệ của đơn đặt tour này", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_BOOKING_NOT_COMPLETED("Chỉ có thể đánh giá sau khi chuyến đi đã hoàn thành", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_BOOKING_REFUNDED("Đơn đặt tour đã yêu cầu hoàn tiền nên không thể đánh giá", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_SELF_FORBIDDEN("Không thể tự đánh giá tour do chính bạn tạo", HttpStatus.FORBIDDEN),
    TOUR_CUSTOMER_REVIEW_FORBIDDEN("Bạn không có quyền thao tác trên đánh giá này", HttpStatus.FORBIDDEN),
    TOUR_CUSTOMER_REVIEW_EDIT_WINDOW_EXPIRED("Đã quá thời hạn 7 ngày để chỉnh sửa đánh giá", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_HIDDEN("Đánh giá này đang bị ẩn bởi kiểm duyệt viên", HttpStatus.CONFLICT),
    TOUR_CUSTOMER_REVIEW_INVALID_IMAGES("Danh sách ảnh đính kèm không hợp lệ (tối đa 5 ảnh http/https)", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_HIDE_REASON_REQUIRED("Vui lòng nhập lý do khi ẩn đánh giá", HttpStatus.BAD_REQUEST),
    TOUR_CUSTOMER_REVIEW_SELF_MODERATION_FORBIDDEN("Không thể tự kiểm duyệt đánh giá thuộc tour của mình hoặc do chính mình viết", HttpStatus.FORBIDDEN),

    // ── Phản hồi của đối tác cần kiểm duyệt (E2c) ────────────────────────────
    TOUR_CUSTOMER_REVIEW_REPLY_NOT_FOUND("Phản hồi của đối tác không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_CUSTOMER_REVIEW_REPLY_ALREADY_PENDING("Phản hồi của bạn đang chờ kiểm duyệt — vui lòng đợi kết quả", HttpStatus.CONFLICT),
    TOUR_CUSTOMER_REVIEW_REPLY_ALREADY_HANDLED("Phản hồi này đã được xử lý", HttpStatus.CONFLICT),

    // ── Báo cáo đánh giá vi phạm (E2e / D1) ─────────────────────────────────
    TOUR_CUSTOMER_REVIEW_REPORT_DUPLICATED("Bạn đã báo cáo đánh giá này trước đó", HttpStatus.CONFLICT),
    TOUR_CUSTOMER_REVIEW_REPORT_SELF_FORBIDDEN("Không thể báo cáo đánh giá do chính bạn viết", HttpStatus.FORBIDDEN),
    TOUR_CUSTOMER_REVIEW_REPORT_NOT_FOUND("Báo cáo không tồn tại", HttpStatus.NOT_FOUND),
    TOUR_CUSTOMER_REVIEW_REPORT_ALREADY_HANDLED("Báo cáo này đã được xử lý", HttpStatus.CONFLICT);

    private final String message;
    private final HttpStatus httpStatus;

    ErrorCode(String message, HttpStatus httpStatus) {
        this.message = message;
        this.httpStatus = httpStatus;
    }

    /** Thông điệp tiếng Việt gốc (cũng là bản dự phòng khi thiếu bản dịch). */
    public String getMessage() {
        return message;
    }

    /** Thông điệp theo Accept-Language của request hiện tại (khoá {@code error.<TÊN_MÃ>} trong i18n/messages*.properties). */
    public String getLocalizedMessage() {
        return com.journeygo.common.i18n.Messages.getOrDefault("error." + name(), message);
    }

    public HttpStatus getHttpStatus() {
        return httpStatus;
    }
}
