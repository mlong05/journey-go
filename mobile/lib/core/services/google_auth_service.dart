import 'dart:convert';

import 'package:flutter/services.dart' show PlatformException;
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;

import '../constants/api_constants.dart';
import 'token_storage.dart';
import '../../l10n/locale_controller.dart';

/// Dịch vụ Google Sign-In dùng cho Android (Mobile Tourist App).
/// API google_sign_in 6.x: dùng GoogleSignIn() trực tiếp + signIn().
class GoogleAuthService {
  GoogleAuthService._internal();

  static GoogleSignIn? _instance;

  /// Khởi tạo GoogleSignIn một lần duy nhất khi app start.
  /// Phải gọi hàm này trong main.dart trước khi dùng [signIn].
  static Future<void> init() async {
    if (_instance != null) return;
    // Android chỉ trả idToken khi có serverClientId (Web Client ID).
    final webClientId = ApiConstants.googleWebClientId;
    if (webClientId.isEmpty) {
      throw Exception(
        'GOOGLE_WEB_CLIENT_ID chưa được cấu hình.\n'
        'Điền vào mobile/.env hoặc chạy: flutter run --dart-define=GOOGLE_WEB_CLIENT_ID=<client_id>',
      );
    }

    // ⚠️ Chặn sớm cấu hình SAI: Web client ID và Android client ID phải
    // thuộc CÙNG một Google Cloud project. Nếu khác project, Android trả về
    // `DEVELOPER_ERROR` ("The request was blocked by the client") — lỗi rất khó
    // đoán vì mọi biến môi trường đều có giá trị hợp lệ. Báo lỗi ngay lúc
    // khởi động giúp phát hiện sai sót khi cấu hình, thay vì lúc user bấm đăng nhập.
    final shareProject = ApiConstants.googleClientsShareProject();
    if (shareProject == false) {
      throw Exception(
        'GOOGLE_WEB_CLIENT_ID và GOOGLE_ANDROID_CLIENT_ID đang thuộc 2 Google Cloud '
        'project KHÁC NHAU.\n'
        'Google yêu cầu cả hai client thuộc cùng một project, nếu không Android sẽ '
        'báo lỗi DEVELOPER_ERROR khi đăng nhập.\n'
        'Web     : ${ApiConstants.googleWebClientId}\n'
        'Android : ${ApiConstants.googleAndroidClientId}\n'
        'Hãy tạo Android client trong CÙNG project với Web client, rồi cập nhật '
        'mobile/.env (hoặc .env.example) cho đúng.',
      );
    }

    _instance = GoogleSignIn(
      serverClientId: webClientId,
      scopes: const ['email', 'profile', 'openid'],
    );
  }

  /// Mở Google Sign-In flow và trả về idToken để gửi lên backend.
  /// Backend Spring sẽ verify idToken này và cấp accessToken/refreshToken.
  static Future<String> signInAndGetIdToken() async {
    // Thử khởi tạo lại: nếu vẫn thiếu cấu hình, init() ném lỗi nêu đúng biến còn thiếu.
    await init();

    // ⚠️ Kiểm tra cấu hình với MÁY CHỦ trước khi mở Google SDK.
    //
    // `serverClientId` = `aud` của idToken. Nếu client ID này thuộc Google Cloud
    // project KHÁC với project backend cấu hình ⇒ backend từ chối idToken (401)
    // ⇒ đăng nhập Google luôn thất bại với thông báo chung chung. Kiểm tra ở đây
    // giúp báo ĐÚNG nguyên nhân ngay lần đầu bấm nút (thay vì sau nhiều lần thử).
    await verifyClientIdAcceptedByServer();

    final GoogleSignInAccount? account;
    try {
      account = await _instance!.signIn();
    } on PlatformException catch (e) {
      // ⚠️ `DEVELOPER_ERROR` (status 10) là lỗi CẤU HÌNH, không phải lỗi người dùng:
      //   • Web client ID (serverClientId) và Android client ID khác Google Cloud project.
      //   • Android client ID thiếu package name `com.journeygo.mobile` hoặc SHA-1 của keystore.
      // Thông báo gốc của Google rất khó hiểu ⇒ dịch sang tiếng Việt rõ ràng.
      if (e.code == 'sign_in_failed' &&
          (e.message?.contains('DEVELOPER_ERROR') ?? false)) {
        throw Exception(_developerErrorMessage());
      }
      rethrow;
    }
    if (account == null) {
      throw Exception(appL10n.googleCancelled);
    }
    final GoogleSignInAuthentication auth = await account.authentication;
    final String? idToken = auth.idToken;
    if (idToken == null || idToken.isEmpty) {
      throw Exception(appL10n.googleNoToken);
    }
    return idToken;
  }

  /// Thông báo tiếng Việt cho lỗi `DEVELOPER_ERROR` của Google Sign-In.
  static String _developerErrorMessage() {
    final web = ApiConstants.googleWebClientId;
    final android = ApiConstants.googleAndroidClientId;
    final buffer = StringBuffer()
      ..writeln('Không thể đăng nhập Google: cấu hình OAuth chưa đúng (DEVELOPER_ERROR).')
      ..writeln()
      ..writeln('Nguyên nhân thường gặp:')
      ..writeln(
        '1. Android client ID và Web client ID đang thuộc 2 Google Cloud project KHÁC NHAU.',
      )
      ..writeln('   Web     : $web')
      ..writeln('   Android : $android')
      ..writeln(
        '2. Android client ID chưa khai báo package name "com.journeygo.mobile",'
        ' hoặc thiếu SHA-1 của keystore đã ký.',
      )
      ..writeln(
        '3. Bản cài đặt đang chạy được ký bằng keystore KHÁC keystore đã đăng ký với Google.',
      );
    return buffer.toString();
  }

  /// Kiểm tra `serverClientId` (audience của idToken) có được MÁY CHỦ chấp nhận không.
  ///
  /// ⚠️ Vì sao cần bước này?
  /// Backend kiểm tra `aud`/`azp` của idToken phải khớp một client id của
  /// JourneyGo (chống đăng nhập giả danh bằng idToken của ứng dụng Google khác).
  /// Nếu app được build với client ID của Google Cloud project KHÁC (rất dễ xảy ra
  /// khi còn `.env` cũ trong lịch sử git), thì mọi lần đăng nhập đều bị từ chối (401)
  /// với thông báo chung chung ⇒ không ai đoán được là do SAI CẤU HÌNH.
  ///
  /// ⇒ Gọi `GET /auth/google/config` để lấy danh sách client id hợp lệ và so sánh.
  /// Nếu KHÔNG kết nối được máy chủ ⇒ BỎ QUA kiểm tra (không chặn người dùng),
  /// vì lỗi mạng không phải lỗi cấu hình.
  static Future<void> verifyClientIdAcceptedByServer() async {
    final webClientId = ApiConstants.googleWebClientId;
    if (webClientId.isEmpty) return; // init() đã báo lỗi thiếu cấu hình.

    List<String>? allowed;
    try {
      allowed = await _fetchAllowedClientIds();
    } catch (_) {
      // Không gọi được máy chủ ⇒ không kết luận được ⇒ bỏ qua (không chặn app).
      return;
    }

    if (allowed == null || allowed.isEmpty) return;
    if (allowed.contains(webClientId.trim())) return; // Khớp ⇒ cấu hình đúng.

    throw Exception(_clientIdMismatchMessage(webClientId, allowed));
  }

  /// Lấy danh sách client id mà máy chủ chấp nhận (null nếu không lấy được).
  static Future<List<String>?> _fetchAllowedClientIds() async {
    final baseUrl = await TokenStorage.getBaseUrl();
    final uri = Uri.parse('$baseUrl${ApiConstants.googleConfigEndpoint}');
    final response = await http
        .get(uri, headers: {'Accept': 'application/json'})
        .timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) return null;

    final decoded = jsonDecode(utf8.decode(response.bodyBytes));
    final dynamic data =
        (decoded is Map && decoded.containsKey('data')) ? decoded['data'] : decoded;
    if (data is! List) return null;
    return data.map((e) => e.toString()).toList();
  }

  /// Thông báo tiếng Việt khi client ID của app không khớp máy chủ.
  static String _clientIdMismatchMessage(String webClientId, List<String> allowed) {
    final buffer = StringBuffer()
      ..writeln('Không thể đăng nhập Google: app này đang dùng sai Google Client ID.')
      ..writeln()
      ..writeln('Máy chủ chỉ chấp nhận các client ID sau:')
      ..writeln('  • ${allowed.join('\n  • ')}')
      ..writeln()
      ..writeln('App đang dùng (GOOGLE_WEB_CLIENT_ID):')
      ..writeln('  • $webClientId')
      ..writeln()
      ..writeln(
        'Nguyên nhân: bản build này được tạo từ cấu hình .env cũ (Google Cloud '
        'project khác). Hãy cập nhật mobile/.env cho đúng rồi build lại app.',
      );
    return buffer.toString();
  }
}
