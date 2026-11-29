package com.journeygo.modules.auth.service;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;
import com.journeygo.modules.auth.dto.*;
import com.journeygo.modules.auth.entity.RefreshToken;
import com.journeygo.modules.auth.entity.enums.ClientType;
import com.journeygo.modules.user.entity.AuthProvider;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.entity.User;
import com.journeygo.modules.user.repository.UserRepository;
import com.journeygo.security.JwtTokenProvider;
import com.journeygo.security.oauth2.GoogleTokenVerifierService;
import com.journeygo.security.oauth2.GoogleUserInfo;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Date;
import java.util.Optional;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository userRepository;
    private final com.journeygo.modules.user.repository.RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtTokenProvider tokenProvider;
    private final RefreshTokenService refreshTokenService;
    private final TokenBlacklistService tokenBlacklistService;
    private final GoogleTokenVerifierService googleTokenVerifierService;
    /** Cấp & đổi mã một lần cho luồng OAuth2 (thay cho việc truyền JWT trên URL). */
    private final com.journeygo.security.oauth2.OAuth2AuthorizationCodeService oauth2AuthorizationCodeService;
    private final com.journeygo.modules.auth.repository.PasswordResetOtpRepository passwordResetOtpRepository;
    private final EmailService emailService;
    private final LoginRateLimiterService loginRateLimiterService;
    /** ⚠️ SECURITY (SESSION-01): quản lý phiên đăng nhập (1 tài khoản chỉ 1 phiên Web). */
    private final SessionService sessionService;
    /** Phát sự kiện "vừa đăng nhập/đăng ký" để các module khác phản ứng (VD: lời mời tour). */
    private final org.springframework.context.ApplicationEventPublisher eventPublisher;

    @org.springframework.beans.factory.annotation.Value("${app.mail.otp-expiration-minutes:10}")
    private int otpExpirationMinutes;

    /** ⚠️ SECURITY (1.2.3): tối đa số lần nhập SAI mã OTP trước khi vô hiệu hoá mã. */
    static final int MAX_OTP_ATTEMPTS = 5;
    /** ⚠️ SECURITY (1.2.3): tối đa số lần GỬI mã OTP cho 1 email trong 1 ngày. */
    static final int MAX_OTP_SENDS_PER_DAY = 5;
    /** ⚠️ SECURITY (1.2.3): cooldown tối thiểu (giây) giữa 2 lần gửi mã OTP. */
    static final long OTP_RESEND_COOLDOWN_SECONDS = 60L;

    /**
     * Role cho tài khoản tạo qua luồng public (đăng ký email / Google OAuth).
     *
     * <p>⚠️ SECURITY (P1-1 — chặn role escalation): client có thể tuỳ ý gửi
     * {@code role: "ADMIN"} / {@code "CONTENT_PROVIDER"} trong body. Nếu server tin
     * giá trị đó ⇒ bất kỳ ai cũng tự cấp được quyền quản trị / đối tác.
     *
     * <p>⇒ Luồng public CHỈ tạo tài khoản {@link Role#TOURIST}.
     * Muốn trở thành đối tác: gửi đơn tại {@code /api/v1/partner-applications} và chờ
     * Admin duyệt (xem {@code PartnerApplicationService.approve} — hàm duy nhất được
     * phép cấp role {@code CONTENT_PROVIDER}).
     *
     * <p>Tài khoản đối tác ĐÃ CÓ sẵn (được duyệt trước đây) không bị ảnh hưởng:
     * vai trò của họ nằm trong DB và chỉ được đổi bởi Admin / luồng duyệt đơn.
     */
    private Role resolvePublicRegistrationRole() {
        return roleRepository.findByName(Role.TOURIST)
                .orElseGet(() -> roleRepository.save(new Role(Role.TOURIST, "Khách du lịch")));
    }

    /**
     * ⚠️ SECURITY (BUG-SES-02): xác thực {@code clientType} cho phiên đăng nhập MỚI.
     *
     * <p>Chỉ chấp nhận {@code WEB} / {@code MOBILE}. {@code UNKNOWN} (thiếu / sai /
     * cố tình gửi) bị TỪ CHỐI ⇒ không thể lách chính sách "1 tài khoản chỉ 1 phiên Web".
     *
     * <p>KHÔNG dựa vào {@code User-Agent} vì client có thể giả mạo.
     */
    private ClientType requireValidClientType(String rawClientType) {
        if (!ClientType.isValidForNewSession(rawClientType)) {
            log.warn("[SESSION-02] Từ chối phiên đăng nhập mới: clientType không hợp lệ ({})",
                    rawClientType);
            throw new AppException(ErrorCode.INVALID_CLIENT_TYPE);
        }
        return ClientType.from(rawClientType);
    }

    @Transactional
    public AuthResponse login(LoginRequest request) {
        // Kiểm tra chống tấn công Brute-force đăng nhập bằng Redis
        loginRateLimiterService.checkLoginAllowed(request.email());

        try {
            Authentication authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(request.email(), request.password())
            );
            SecurityContextHolder.getContext().setAuthentication(authentication);
            // Đăng nhập thành công -> reset số lần thử sai
            loginRateLimiterService.resetAttempts(request.email());
        } catch (BadCredentialsException ex) {
            // Ghi nhận lần nhập sai mật khẩu vào Redis
            loginRateLimiterService.recordFailedAttempt(request.email());
            throw new AppException(ErrorCode.INVALID_CREDENTIALS);
        }

        User user = userRepository.findByEmail(request.email())
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        if (!user.isActive()) {
            throw new AppException(ErrorCode.UNAUTHORIZED, "Tài khoản của bạn đã bị vô hiệu hóa");
        }

        // ⚠️ SECURITY (SESSION-01): mở phiên Web mới ⇒ thu hồi các phiên Web cũ.
        // Phiên Mobile không bị ảnh hưởng.
        //
        // ⚠️ SECURITY (BUG-SES-02): client PHẢI khai báo nền tảng (WEB | MOBILE).
        // `UNKNOWN` bị từ chối ⇒ không thể cố tình lách chính sách "1 phiên Web".
        ClientType clientType = requireValidClientType(request.clientType());
        String sessionId = sessionService.startSession(user, clientType);
        if (sessionId != null) {
            userRepository.save(user);
        }

        String accessToken = tokenProvider.generateAccessToken(
                user.getEmail(), user.getId(), sessionId, clientType);
        RefreshToken refreshToken = refreshTokenService.createRefreshToken(user, clientType);

        // Báo cho các module khác biết user này vừa đăng nhập (VD: đưa lời mời tour
        // đã gửi tới email này vào trung tâm thông báo của app).
        eventPublisher.publishEvent(new com.journeygo.modules.auth.event.UserAuthenticatedEvent(
                user.getId(), user.getEmail()));

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken.getToken())
                .tokenType("Bearer")
                .expiresIn(tokenProvider.getAccessTokenExpirationMs())
                .user(UserResponse.fromEntity(user))
                .build();
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        if (userRepository.existsByEmail(request.email())) {
            throw new AppException(ErrorCode.USER_EXISTED);
        }

        // ⚠️ SECURITY (P1-1): KHÔNG tin `role` do client gửi lên.
        // Mọi tài khoản tạo qua luồng public (đăng ký / Google OAuth) đều là TOURIST.
        // Muốn trở thành đối tác (CONTENT_PROVIDER) phải đi qua luồng đơn đăng ký
        // `/partner-applications` và được Admin duyệt (PartnerApplicationService.approve).
        Role assignedRole = resolvePublicRegistrationRole();

        User user = User.builder()
                .email(request.email())
                .password(passwordEncoder.encode(request.password()))
                .fullName(request.fullName())
                .phone(request.phone())
                .role(assignedRole)
                .authProvider(AuthProvider.LOCAL)
                .active(true)
                .build();

        user = userRepository.save(user);

        // ⚠️ SECURITY (SESSION-01): đăng ký cũng tự cấp token ⇒ cũng phải tuân thủ
        // chính sách "1 tài khoản chỉ 1 phiên Web" (đăng nhập ở nơi khác ⇒ phiên cũ bị đá).
        //
        // ⚠️ SECURITY (BUG-SES-02): `clientType` phải là WEB | MOBILE.
        ClientType clientType = requireValidClientType(request.clientType());
        String sessionId = sessionService.startSession(user, clientType);
        if (sessionId != null) {
            userRepository.save(user);
        }

        String accessToken = tokenProvider.generateAccessToken(
                user.getEmail(), user.getId(), sessionId, clientType);
        RefreshToken refreshToken = refreshTokenService.createRefreshToken(user, clientType);

        // Báo cho các module khác biết user này vừa đăng ký (VD: lời mời tour gửi
        // tới chính email này sẽ hiện trong trung tâm thông báo của app).
        eventPublisher.publishEvent(new com.journeygo.modules.auth.event.UserAuthenticatedEvent(
                user.getId(), user.getEmail()));

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken.getToken())
                .tokenType("Bearer")
                .expiresIn(tokenProvider.getAccessTokenExpirationMs())
                .user(UserResponse.fromEntity(user))
                .build();
    }

    @Transactional
    public AuthResponse processGoogleAuth(GoogleAuthRequest request) {
        GoogleUserInfo googleUser = googleTokenVerifierService.verify(request.idToken());

        String email = googleUser.email().toLowerCase().trim();
        User user = userRepository.findByEmail(email).orElse(null);

        if (user == null) {
            // ⚠️ SECURITY (P1-1): KHÔNG tin `role` do client gửi lên — luồng public chỉ tạo TOURIST.
            Role assignedRole = resolvePublicRegistrationRole();
            String fullName = (googleUser.name() != null && !googleUser.name().isBlank())
                    ? googleUser.name()
                    : email.split("@")[0];

            user = User.builder()
                    .email(email)
                    .fullName(fullName)
                    .password(passwordEncoder.encode(UUID.randomUUID().toString()))
                    .role(assignedRole)
                    .authProvider(AuthProvider.GOOGLE)
                    .providerId(googleUser.sub())
                    .avatarUrl(googleUser.picture())
                    .active(true)
                    .build();

            user = userRepository.save(user);
            log.info("Tạo mới tài khoản thành công qua Google OAuth2: email={}, role={}", email, assignedRole.getName());
        } else {
            if (!user.isActive()) {
                throw new AppException(ErrorCode.UNAUTHORIZED, "Tài khoản của bạn đã bị vô hiệu hóa");
            }

            boolean modified = false;
            if (user.getAvatarUrl() == null && googleUser.picture() != null) {
                user.setAvatarUrl(googleUser.picture());
                modified = true;
            }
            if (user.getProviderId() == null && googleUser.sub() != null) {
                user.setProviderId(googleUser.sub());
                modified = true;
            }
            if (modified) {
                user = userRepository.save(user);
            }
        }

        // ⚠️ SECURITY (SESSION-01): mở phiên Web mới ⇒ thu hồi các phiên Web cũ.
        // (Đây chính là trường hợp user báo: đăng nhập Google ở 2 profile Chrome
        //  ⇒ phiên cũ phải bị đá, không được cùng lúc sử dụng.)
        ClientType clientType = requireValidClientType(request.clientType());
        String sessionId = sessionService.startSession(user, clientType);
        if (sessionId != null) {
            // Không reassign `user` từ save(): JPA trả về entity đã quản lý, nhưng
            // trong test save() có thể trả null ⇒ giữ nguyên tham chiếu ban đầu.
            userRepository.save(user);
        }

        String accessToken = tokenProvider.generateAccessToken(
                user.getEmail(), user.getId(), sessionId, clientType);
        RefreshToken refreshToken = refreshTokenService.createRefreshToken(user, clientType);

        // Báo cho các module khác biết user này vừa đăng nhập bằng Google
        // (VD: lời mời tour gửi tới chính email này).
        eventPublisher.publishEvent(new com.journeygo.modules.auth.event.UserAuthenticatedEvent(
                user.getId(), user.getEmail()));

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken.getToken())
                .tokenType("Bearer")
                .expiresIn(tokenProvider.getAccessTokenExpirationMs())
                .user(UserResponse.fromEntity(user))
                .build();
    }

    /**
     * Đổi mã OAuth2 một lần lấy access token + refresh token.
     *
     * <p>⚠️ SECURITY (SEC-02): sau khi đăng nhập OAuth2 thành công, backend KHÔNG còn
     * truyền JWT trên query string. Thay vào đó backend cấp một mã ngẫu nhiên ngắn hạn
     * ({@code ?code=...}) rồi client POST mã đó tại đây để nhận token — token không bao giờ
     * nằm trên URL (không rò rỉ qua lịch sử trình duyệt, {@code Referer}, log proxy).
     *
     * <p>Mã chỉ dùng được MỘT lần (server xoá ngay khi đổi) và tự hết hạn sau
     * {@code app.oauth2.authorization-code-ttl-seconds} giây.
     *
     * @param code mã đổi một lần.
     * @return token + thông tin người dùng.
     */
    @Transactional
    public AuthResponse exchangeOAuth2Code(OAuth2CodeExchangeRequest request) {
        Long userId = oauth2AuthorizationCodeService.consumeCode(request.code());
        if (userId == null) {
            throw new AppException(ErrorCode.INVALID_TOKEN,
                    "Mã đăng nhập không hợp lệ hoặc đã hết hạn, vui lòng đăng nhập lại");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AppException(ErrorCode.INVALID_TOKEN,
                        "Mã đăng nhập không hợp lệ hoặc đã hết hạn, vui lòng đăng nhập lại"));

        if (!user.isActive()) {
            throw new AppException(ErrorCode.UNAUTHORIZED, "Tài khoản đã bị vô hiệu hóa");
        }

        // ⚠️ SECURITY (SESSION-01): mở phiên Web mới ⇒ thu hồi các phiên Web cũ.
        //
        // ⚠️ SECURITY (BUG-SES-02): `clientType` phải là WEB | MOBILE.
        ClientType clientType = requireValidClientType(request.clientType());
        String sessionId = sessionService.startSession(user, clientType);
        if (sessionId != null) {
            // Không reassign `user` từ save(): giữ nguyên tham chiếu ban đầu.
            userRepository.save(user);
        }

        String accessToken = tokenProvider.generateAccessToken(
                user.getEmail(), user.getId(), sessionId, clientType);
        RefreshToken refreshToken = refreshTokenService.createRefreshToken(user, clientType);

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken.getToken())
                .tokenType("Bearer")
                .expiresIn(tokenProvider.getAccessTokenExpirationMs())
                .user(UserResponse.fromEntity(user))
                .build();
    }

    @Transactional
    public AuthResponse refreshToken(RefreshTokenRequest request) {
        RefreshToken token = refreshTokenService.findByToken(request.refreshToken());

        // ⚠️ SECURITY (SESSION-01): refresh token đã bị thu hồi ⇒ phiên cũ đã bị đá
        // (đăng nhập ở nơi khác) ⇒ KHÔNG cấp lại access token.
        // Phân biệt rõ "bị thu hồi" (đá phiên) với "hết hạn" để client hiển thị đúng thông báo.
        if (token.isRevoked()) {
            throw new AppException(ErrorCode.SESSION_REVOKED);
        }
        refreshTokenService.verifyExpiration(token);

        User user = token.getUser();
        if (!user.isActive()) {
            throw new AppException(ErrorCode.UNAUTHORIZED, "Tài khoản đã bị vô hiệu hóa");
        }

        String newAccessToken = tokenProvider.generateAccessToken(
                user.getEmail(), user.getId(), currentSessionIdFor(user, token),
                token.getClientType());

        return AuthResponse.builder()
                .accessToken(newAccessToken)
                .refreshToken(token.getToken())
                .tokenType("Bearer")
                .expiresIn(tokenProvider.getAccessTokenExpirationMs())
                .user(UserResponse.fromEntity(user))
                .build();
    }

    /**
     * ⚠️ SECURITY (SESSION-01): sessionId cần gắn vào access token mới khi refresh.
     *
     * <p>Chỉ áp dụng cho phiên WEB. Với phiên Mobile / token không rõ loại ⇒ null
     * (không áp dụng chính sách phiên, giữ nguyên hành vi cũ).
     */
    private String currentSessionIdFor(User user, RefreshToken refreshToken) {
        if (refreshToken.getClientType() != ClientType.WEB) {
            return null;
        }
        return user.getWebSessionId();
    }

    @Transactional
    public void logout(String accessToken, String refreshToken) {
        if (accessToken != null && !accessToken.isBlank()) {
            try {
                Date expiration = tokenProvider.getExpirationFromToken(accessToken);
                tokenBlacklistService.blacklistToken(accessToken, expiration.toInstant());
            } catch (Exception e) {
                log.warn("Không thể lấy hạn sử dụng token để blacklist: {}", e.getMessage());
            }
        }

        if (refreshToken != null && !refreshToken.isBlank()) {
            refreshTokenService.revokeToken(refreshToken);
        }

        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated() && !"anonymousUser".equals(authentication.getPrincipal())) {
            // ⚠️ SECURITY (SESSION-01): chỉ thu hồi PHIÊN WEB hiện tại.
            // Trước đây logout xoá TẤT CẢ refresh token của tài khoản ⇒ đăng xuất
            // trên web cũng làm mất phiên đăng nhập trên mobile (điều không mong muốn).
            //
            // ⚠️ SECURITY (BUG-SES-01): ĐĂNG XUẤT TỪ MOBILE KHÔNG ĐƯỢC ĐÁ PHIÊN WEB.
            // Trước đây mọi lần logout (kể cả từ app Mobile) đều xoá
            // `users.web_session_id` ⇒ người dùng đang mở Web trên laptop bị văng
            // đăng xuất chỉ vì họ bấm "Đăng xuất" trên app để đổi tài khoản.
            //
            // ⇒ Chỉ thu hồi phiên Web khi access token đang logout thuộc về phiên WEB:
            //   • claim `ct = MOBILE` ⇒ KHÔNG đụng tới phiên Web.
            //   • claim `ct = WEB` ⇒ thu hồi phiên Web hiện tại.
            //   • token cũ không có `ct` (legacy) ⇒ suy ra từ claim `sid`:
            //       - có `sid` khớp `users.web_session_id` ⇒ là phiên Web ⇒ thu hồi.
            //       - không có `sid` ⇒ coi như Mobile/legacy ⇒ KHÔNG đụng phiên Web.
            //   • `sid` lệch `users.web_session_id` ⇒ phiên Web đó đã bị thay thế
            //     ⇒ KHÔNG được thu hồi phiên Web ĐANG HOẠT ĐỘNG (tránh đá nhầm).
            final String tokenSessionId = extractSessionId(accessToken);
            final ClientType tokenClientType = extractClientType(accessToken);

            userRepository.findByEmail(authentication.getName())
                    .ifPresent(user -> {
                        if (!isWebSessionLogout(tokenClientType, tokenSessionId, user)) {
                            log.info("[SESSION-01] Đăng xuất từ client {} ⇒ KHÔNG thu hồi phiên Web",
                                    tokenClientType);
                            return;
                        }
                        sessionService.revokeCurrentWebSession(user);
                        userRepository.save(user);
                    });
        }

        SecurityContextHolder.clearContext();
    }

    /**
     * ⚠️ SECURITY (BUG-SES-01): request đăng xuất này có phải từ phiên WEB không?
     */
    private boolean isWebSessionLogout(ClientType tokenClientType, String tokenSessionId, User user) {
        if (tokenClientType == ClientType.MOBILE) {
            return false;
        }
        if (tokenClientType == ClientType.WEB) {
            return true;
        }
        // Token legacy: không có claim `ct`. Suy ra từ `sid`.
        if (tokenSessionId == null || tokenSessionId.isBlank()) {
            return false;
        }
        String currentSessionId = user.getWebSessionId();
        return currentSessionId != null && currentSessionId.equals(tokenSessionId);
    }

    /** Đọc claim `sid` an toàn (token có thể rỗng / hỏng). */
    private String extractSessionId(String accessToken) {
        if (accessToken == null || accessToken.isBlank()) {
            return null;
        }
        try {
            return tokenProvider.getSessionIdFromToken(accessToken);
        } catch (Exception e) {
            return null;
        }
    }

    /** Đọc claim `ct` an toàn (token có thể rỗng / hỏng). */
    private ClientType extractClientType(String accessToken) {
        if (accessToken == null || accessToken.isBlank()) {
            return ClientType.UNKNOWN;
        }
        try {
            return tokenProvider.getClientTypeFromToken(accessToken);
        } catch (Exception e) {
            return ClientType.UNKNOWN;
        }
    }

    @Transactional
    public void forgotPassword(ForgotPasswordRequest request) {
        String email = request.email().toLowerCase().trim();

        // ⚠️ SECURITY (1.2.3): rate limit + cooldown trước khi tạo/gửi mã mới.
        // Trước đây mỗi lần gọi đều tạo mã + gửi email ⇒ kẻ xấu spam email và
        // dùng chính endpoint này để dò xem email nào tồn tại (user enumeration).
        enforceOtpSendLimits(email);

        // ⚠️ SECURITY (1.2.3): trả LỒI GIỐNG NHAU cho cả 3 trường hợp
        // (email không tồn tại / tài khoản bị vô hiệu hoá / thành công) về MẶT THÔNG BÁO
        // ⇒ không thể dò email tồn tại qua endpoint này.
        //
        // ⚠️ SECURITY (BUG-SEC-01): TRƯỚC đây hàm ném `USER_NOT_EXISTED` (HTTP 404) khi
        // email không tồn tại ⇒ kẻ xấu dò email tồn tại bằng cách so sánh mã lỗi.
        // ⇒ Nay KHÔNG ném lỗi: trả về im lặng (HTTP 200 với thông báo chung chung) —
        // hành vi giống hệt trường hợp thành công.
        User user = userRepository.findByEmail(email).orElse(null);
        if (user == null || !user.isActive()) {
            log.warn("Yêu cầu khôi phục mật khẩu cho email không hợp lệ hoặc bị vô hiệu hoá: {}", email);
            // KHÔNG gửi email, KHÔNG tạo mã, KHÔNG ném lỗi ⇒ không lộ email tồn tại.
            return;
        }

        // Vô hiệu hoá các mã OTP CŨ chưa dùng (thay vì xoá hẳn) — cần giữ lịch sử
        // để đếm số lần gửi trong ngày (rate limit).
        passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc(email)
                .ifPresent(old -> {
                    old.setUsed(true);
                    passwordResetOtpRepository.save(old);
                });

        // Sinh mã OTP 6 chữ số ngẫu nhiên
        java.security.SecureRandom random = new java.security.SecureRandom();
        String otp = String.format("%06d", random.nextInt(1_000_000));

        com.journeygo.modules.auth.entity.PasswordResetOtp resetOtp = com.journeygo.modules.auth.entity.PasswordResetOtp.builder()
                .email(email)
                .otp(otp)
                .expiryDate(java.time.Instant.now().plus(otpExpirationMinutes, java.time.temporal.ChronoUnit.MINUTES))
                .used(false)
                .attemptCount(0)
                .lastSentAt(java.time.Instant.now())
                .build();

        passwordResetOtpRepository.save(resetOtp);

        // Gửi email chứa OTP
        emailService.sendPasswordResetOtp(email, user.getFullName(), otp, otpExpirationMinutes);
    }

    /**
     * ⚠️ SECURITY (1.2.3): áp dụng giới hạn gửi OTP.
     *
     * <ul>
     *   <li>Tối đa {@link #MAX_OTP_SENDS_PER_DAY} lần gửi / email / ngày.</li>
     *   <li>Cooldown tối thiểu {@link #OTP_RESEND_COOLDOWN_SECONDS} giây giữa 2 lần gửi.</li>
     * </ul>
     */
    private void enforceOtpSendLimits(String email) {
        java.time.Instant now = java.time.Instant.now();

        java.time.Instant dayStart = now.truncatedTo(java.time.temporal.ChronoUnit.DAYS);
        long sentToday = passwordResetOtpRepository.countByEmailAndCreatedAtBetween(email, dayStart, now);
        if (sentToday >= MAX_OTP_SENDS_PER_DAY) {
            log.warn("Chặn gửi OTP: {} đã yêu cầu {} lần trong ngày", email, sentToday);
            throw new AppException(ErrorCode.OTP_SEND_LIMIT_EXCEEDED,
                    "Bạn đã yêu cầu mã OTP quá " + MAX_OTP_SENDS_PER_DAY
                            + " lần trong ngày. Vui lòng thử lại sau");
        }

        passwordResetOtpRepository.findTopByEmailOrderByCreatedAtDesc(email).ifPresent(last -> {
            if (last.getLastSentAt() != null) {
                long elapsed = java.time.Duration.between(last.getLastSentAt(), now).getSeconds();
                if (elapsed < OTP_RESEND_COOLDOWN_SECONDS) {
                    long wait = OTP_RESEND_COOLDOWN_SECONDS - elapsed;
                    log.warn("Chặn gửi lại OTP quá sớm: {} (còn {} giây)", email, wait);
                    throw new AppException(ErrorCode.OTP_RESEND_COOLDOWN,
                            "Bạn vừa yêu cầu mã OTP. Vui lòng thử lại sau " + wait + " giây");
                }
            }
        });
    }

    /**
     * Xác thực mã OTP khôi phục mật khẩu.
     *
     * <p>⚠️ SECURITY (BUG-SEC-01): hàm này TRƯỚC đây chạy ở chế độ
     * {@code @Transactional(readOnly = true)} và tra cứu theo đúng cặp
     * {@code (email, otp)} ⇒ khi người dùng nhập SAI mã thì KHÔNG tìm thấy bản ghi
     * nào để đếm ⇒ {@code attemptCount} KHÔNG BAO GIỜ tăng ⇒ kẻ xấu thử vô hạn
     * số lần (6 chữ số ⇒ 1.000.000 khả năng / mã) mà mã KHÔNG BAO GIỜ bị khóa.
     *
     * <p>⇒ Nay dùng CHUNG cơ chế đếm/khóa với {@link #resetPassword(ResetPasswordRequest)}
     * ({@link #findActiveOtpForVerification(String, String)}): luôn lấy mã ACTIVE gần
     * nhất của email, tăng {@code attemptCount}; đạt {@link #MAX_OTP_ATTEMPTS} thì vô
     * hiệu hoá mã và bắt người dùng yêu cầu mã mới.
     *
     * <p>Phải là {@code @Transactional} (ghi được) — KHÔNG dùng {@code readOnly}.
     */
    @Transactional
    public boolean verifyOtp(VerifyOtpRequest request) {
        String email = request.email().toLowerCase().trim();
        String otp = request.otp().trim();

        // Dùng chung cơ chế đếm/khóa attemptCount với resetPassword ⇒ mã bị vô hiệu
        // hoá sau 5 lần nhập sai (chống brute-force).
        com.journeygo.modules.auth.entity.PasswordResetOtp resetOtp =
                findActiveOtpForVerification(email, otp);

        if (resetOtp.isExpired()) {
            throw new AppException(ErrorCode.OTP_EXPIRED);
        }

        return true;
    }

    @Transactional
    public void resetPassword(ResetPasswordRequest request) {
        if (!request.newPassword().equals(request.confirmPassword())) {
            throw new AppException(ErrorCode.PASSWORD_NOT_MATCH);
        }

        String email = request.email().toLowerCase().trim();
        String otp = request.otp().trim();

        com.journeygo.modules.auth.entity.PasswordResetOtp resetOtp = findActiveOtpForVerification(email, otp);

        if (resetOtp.isExpired()) {
            throw new AppException(ErrorCode.OTP_EXPIRED);
        }

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        if (user.getPassword() != null && passwordEncoder.matches(request.newPassword(), user.getPassword())) {
            throw new AppException(ErrorCode.SAME_OLD_PASSWORD);
        }

        user.setPassword(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);

        resetOtp.setUsed(true);
        passwordResetOtpRepository.save(resetOtp);

        // Hủy toàn bộ refresh token cũ để buộc đăng nhập lại
        refreshTokenService.revokeAllUserTokens(user);
        log.info("Đặt lại mật khẩu thành công cho tài khoản email: {}", email);
    }

    /**
     * ⚠️ SECURITY (1.2.3): tìm OTP đang active và đếm số lần nhập sai.
     *
     * <p>Trước đây chỉ tra cứu theo {@code (email, otp)} ⇒ nếu OTP sai thì KHÔNG
     * tìm thấy bản ghi nào để đếm ⇒ kẻ xấu có thể thử vô hạn số lần (6 chữ số
     * ⇒ 1.000.000 khả năng / mã).
     *
     * <p>⇒ Nay luôn lấy mã ACTIVE gần nhất của email (kể cả khi OTP nhập sai),
     * tăng {@code attemptCount}; đạt {@link #MAX_OTP_ATTEMPTS} thì vô hiệu hoá mã
     * và bắt người dùng yêu cầu mã mới.
     */
    private com.journeygo.modules.auth.entity.PasswordResetOtp findActiveOtpForVerification(String email, String otp) {
        Optional<com.journeygo.modules.auth.entity.PasswordResetOtp> active =
                passwordResetOtpRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc(email);

        if (active.isEmpty()) {
            throw new AppException(ErrorCode.INVALID_OTP);
        }
        com.journeygo.modules.auth.entity.PasswordResetOtp resetOtp = active.get();

        if (resetOtp.getOtp() != null && resetOtp.getOtp().equals(otp)) {
            return resetOtp;
        }

        // OTP sai ⇒ tăng bộ đếm thử.
        resetOtp.setAttemptCount(resetOtp.getAttemptCount() + 1);
        if (resetOtp.getAttemptCount() >= MAX_OTP_ATTEMPTS) {
            resetOtp.setUsed(true);
            passwordResetOtpRepository.save(resetOtp);
            log.warn("Vô hiệu hoá OTP cho {} sau {} lần nhập sai", email, resetOtp.getAttemptCount());
            throw new AppException(ErrorCode.OTP_ATTEMPT_LIMIT_EXCEEDED);
        }
        passwordResetOtpRepository.save(resetOtp);
        throw new AppException(ErrorCode.INVALID_OTP);
    }

    @Transactional
    public void changePassword(Long userId, ChangePasswordRequest request) {
        if (!request.newPassword().equals(request.confirmPassword())) {
            throw new AppException(ErrorCode.PASSWORD_NOT_MATCH);
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new AppException(ErrorCode.USER_NOT_EXISTED));

        // Nếu tài khoản có mật khẩu cũ (tài khoản LOCAL hoặc OAuth2 đã từng đặt password)
        if (user.getPassword() != null && !user.getPassword().isBlank()) {
            if (request.currentPassword() == null || request.currentPassword().isBlank()) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Vui lòng nhập mật khẩu hiện tại");
            }
            if (!passwordEncoder.matches(request.currentPassword(), user.getPassword())) {
                throw new AppException(ErrorCode.WRONG_CURRENT_PASSWORD);
            }
            if (passwordEncoder.matches(request.newPassword(), user.getPassword())) {
                throw new AppException(ErrorCode.SAME_OLD_PASSWORD);
            }
        }

        user.setPassword(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);

        refreshTokenService.revokeAllUserTokens(user);
        log.info("Người dùng id={} đổi mật khẩu thành công", userId);
    }
}
