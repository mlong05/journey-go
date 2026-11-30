import 'package:google_sign_in/google_sign_in.dart';
import '../constants/api_constants.dart';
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
    final GoogleSignInAccount? account = await _instance!.signIn();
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
}
