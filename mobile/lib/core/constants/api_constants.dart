import 'dart:io' show Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_dotenv/flutter_dotenv.dart';

class ApiConstants {
  // Cổng mặc định của Spring Boot backend (chạy trực tiếp bằng mvnw / IntelliJ)
  static const int defaultPort = 8088;

  // Cổng nginx của bộ Docker Compose (`127.0.0.1:8080` → backend trong container)
  static const int dockerPort = 8080;

  /// Các địa chỉ backend local để dò khi `.env` không khai báo `API_BASE_URL`, theo thứ tự ưu tiên:
  /// backend chạy trực tiếp (8088 — cùng backend web dev `localhost:3000` đang dùng) rồi tới
  /// Docker Compose (8080); qua 10.0.2.2 (máy ảo Android) và 127.0.0.1 (web / desktop /
  /// điện thoại thật cắm USB + `adb reverse`).
  static List<String> localBaseUrls() {
    var isAndroid = false;
    try {
      isAndroid = !kIsWeb && Platform.isAndroid;
    } catch (_) {}
    return [
      for (final port in const [defaultPort, dockerPort]) ...[
        if (isAndroid) 'http://10.0.2.2:$port/api/v1',
        'http://127.0.0.1:$port/api/v1',
      ],
    ];
  }

  // Đường dẫn cơ sở mặc định tự động nhận diện theo môi trường
  //
  // ⚠️ ƯU TIÊN theo thứ tự:
  //   1. `API_BASE_URL` trong file `.env` (khuyến nghị — dùng cho bản build thật,
  //      VD: domain public `https://journeygo.id.vn/api/v1`).
  //   2. Fallback localhost/10.0.2.2 (chỉ dùng khi dev trên máy).
  static String getDefaultBaseUrl() {
    // 1) Env — luôn ưu tiên để cùng một bản build chạy được ở dev lẫn production.
    final fromEnv = dotenv.isInitialized
        ? dotenv.maybeGet('API_BASE_URL')?.trim()
        : null;
    if (fromEnv != null && fromEnv.isNotEmpty) return fromEnv;

    // 2) Fallback theo môi trường chạy (chỉ khi thiếu env).
    if (kIsWeb) {
      return 'http://localhost:$defaultPort/api/v1';
    }
    try {
      if (Platform.isAndroid) {
        // Android Emulator truy cập localhost của máy chủ host qua 10.0.2.2
        return 'http://10.0.2.2:$defaultPort/api/v1';
      }
    } catch (_) {}
    // iOS simulator / macOS / Windows / Linux
    return 'http://127.0.0.1:$defaultPort/api/v1';
  }

  // Endpoints Xác thực (Auth)
  static const String loginEndpoint = '/auth/login';
  static const String logoutEndpoint = '/auth/logout';
  static const String refreshEndpoint = '/auth/refresh';
  static const String registerEndpoint = '/auth/register';
  static const String meEndpoint = '/auth/me';
  static const String profileEndpoint = '/auth/profile';
  static const String destinationsEndpoint = '/destinations';

  // ── Endpoint Booking / Payment / Refund ───────────────────────────────────
  static const String bookingsEndpoint = '/bookings';
  static const String paymentsEndpoint = '/payments';
  static const String refundsEndpoint = '/refunds';
  static const String aiGuideEndpoint = '/ai-guide';

  /// Cấu hình Google OAuth2 của máy chủ (danh sách client id được chấp nhận).
  ///
  /// ⚠️ Vì sao cần? `serverClientId` của `google_sign_in` chính là `aud` của
  /// idToken. Nếu client ID này thuộc Google Cloud project KHÁC với project mà
  /// backend cấu hình, backend sẽ từ chối idToken (401) ⇒ đăng nhập Google
  /// không bao giờ thành công, dù mọi biến môi trường đều "có giá trị".
  /// Gọi endpoint này để kiểm tra TRƯỚC khi mở Google SDK ⇒ báo đúng nguyên nhân.
  static const String googleConfigEndpoint = '/auth/google/config';

  // Chu kỳ poll trạng thái thanh toán VNPay (milliseconds).
  static const int paymentPollIntervalMs = 2500;

  // Vai trò cho phép trên Mobile Tourist App.
  // Backend chỉ còn 4 role chính thức (ADMIN, CONTENT_MODERATOR, CONTENT_PROVIDER, TOURIST);
  // role 'USER' cũ đã bị gỡ trong đợt hợp nhất Role → Content Provider.
  static const String requiredRole = 'TOURIST';

  // Web Client ID: audience của idToken gửi lên backend (serverClientId của google_sign_in).
  // Cùng giá trị với NEXT_PUBLIC_GOOGLE_CLIENT_ID của frontend.
  static String get googleWebClientId {
    final fromEnv = dotenv.isInitialized ? dotenv.maybeGet('GOOGLE_WEB_CLIENT_ID') : null;
    if (fromEnv != null && fromEnv.isNotEmpty) return fromEnv;
    return const String.fromEnvironment('GOOGLE_WEB_CLIENT_ID');
  }

  // Google OAuth Client ID - ƯU TIÊN:
  //   1. File .env (khuyến nghị cho dev)
  //   2. --dart-define=GOOGLE_ANDROID_CLIENT_ID=... (CI/CD)
  //   3. Rỗng (sẽ báo lỗi rõ ràng khi khởi tạo GoogleAuthService)
  static String get googleAndroidClientId {
    // 1) Đọc từ .env (đã được dotenv.load() trong main.dart)
    final fromEnv = dotenv.isInitialized ? dotenv.maybeGet('GOOGLE_ANDROID_CLIENT_ID') : null;
    if (fromEnv != null && fromEnv.isNotEmpty) return fromEnv;

    // 2) Fallback: --dart-define khi build
    return const String.fromEnvironment('GOOGLE_ANDROID_CLIENT_ID');
  }

  /// Trích "project number" của một Google OAuth Client ID.
  ///
  /// Client ID có dạng `<project-number>-<random>.apps.googleusercontent.com`.
  /// Phần trước dấu `-` đầu tiên chính là số hiệu project Google Cloud.
  ///
  /// ⚠️ Vì sao quan trọng? Android client và Web client phải thuộc CÙNG một
  /// Google Cloud project. Nếu chúng khác project, `google_sign_in` trên Android
  /// trả về `DEVELOPER_ERROR` ("The request was blocked by the client") và
  /// không bao giờ trả idToken ⇒ đăng nhập Google trên mobile không hoạt động
  /// dù mọi biến môi trường đều "có giá trị".
  ///
  /// Hàm trả về `null` nếu chuỗi không đúng định dạng client ID.
  static String? googleProjectNumber(String? clientId) {
    if (clientId == null || clientId.isEmpty) return null;
    final trimmed = clientId.trim();
    final dashIndex = trimmed.indexOf('-');
    if (dashIndex <= 0) return null;
    final projectNumber = trimmed.substring(0, dashIndex);
    // Project number là chuỗi số.
    if (!RegExp(r'^\d+$').hasMatch(projectNumber)) return null;
    return projectNumber;
  }

  /// Kiểm tra Web client ID và Android client ID có cùng Google Cloud project không.
  ///
  /// Trả về `null` khi không xác định được (thiếu cấu hình hoặc sai định dạng) —
  /// khi đó KHÔNG chặn app, vì thiếu cấu hình đã được `GoogleAuthService.init()`
  /// báo lỗi riêng với thông điệp rõ ràng hơn.
  ///
  /// Trả về `true` khi chắc chắn CÙNG project.
  /// Trả về `false` khi chắc chắn KHÁC project ⇒ cấu hình sai, cần báo lỗi.
  static bool? googleClientsShareProject() {
    final webProject = googleProjectNumber(googleWebClientId);
    final androidProject = googleProjectNumber(googleAndroidClientId);
    if (webProject == null || androidProject == null) return null;
    return webProject == androidProject;
  }
}
