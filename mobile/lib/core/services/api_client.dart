import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'server_finder.dart';
import 'session_expiry.dart';
import 'token_storage.dart';
import '../../l10n/locale_controller.dart';

const _imageSubtypesByExtension = {
  'jpg': 'jpeg',
  'jpeg': 'jpeg',
  'png': 'png',
  'webp': 'webp',
  'gif': 'gif',
  'heic': 'heic',
  'heif': 'heif',
};

/// MultipartFile.fromPath không tự đoán loại tệp (mặc định application/octet-stream) nên backend
/// từ chối. Đoán theo đuôi tệp, nếu đường dẫn không có đuôi thì đọc chữ ký đầu tệp.
Future<MediaType> _imageMediaType(String filePath) async {
  final dot = filePath.lastIndexOf('.');
  final ext = dot >= 0 ? filePath.substring(dot + 1).toLowerCase() : '';
  final byExt = _imageSubtypesByExtension[ext];
  if (byExt != null) return MediaType('image', byExt);

  final file = await File(filePath).open();
  final head = await file.read(12);
  await file.close();
  bool startsWith(List<int> sig, [int offset = 0]) =>
      head.length >= offset + sig.length &&
      List.generate(sig.length, (i) => head[offset + i] == sig[i]).every((ok) => ok);
  if (startsWith([0x89, 0x50, 0x4E, 0x47])) return MediaType('image', 'png');
  if (startsWith([0x47, 0x49, 0x46])) return MediaType('image', 'gif');
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return MediaType('image', 'webp');
  }
  return MediaType('image', 'jpeg');
}

const _videoSubtypesByExtension = {
  'mp4': 'mp4',
  'm4v': 'mp4',
  'webm': 'webm',
  'mov': 'quicktime',
};

/// Đoán kiểu MIME cho video theo đuôi tệp — backend chỉ nhận mp4 / webm / mov.
Future<MediaType> _videoMediaType(String filePath) async {
  final dot = filePath.lastIndexOf('.');
  final ext = dot >= 0 ? filePath.substring(dot + 1).toLowerCase() : '';
  final subtype = _videoSubtypesByExtension[ext];
  if (subtype != null) {
    return subtype == 'quicktime'
        ? MediaType('video', 'quicktime')
        : MediaType('video', subtype);
  }
  return MediaType('video', 'mp4');
}

/// Lỗi gọi API, `message` đã là tiếng Việt để hiển thị trực tiếp cho người dùng.
class ApiException implements Exception {
  final String message;
  final String? code;
  final int? statusCode;

  const ApiException(this.message, {this.code, this.statusCode});

  bool get isUnauthorized => statusCode == 401;

  @override
  String toString() => message;
}

/// Gọi REST API của backend (đã gắn sẵn base URL và Bearer token), trả về trường `data`.
///
/// ── Xử lý 401 ──
/// Khi gặp 401, client tự gọi `POST /auth/refresh` một lần rồi retry request gốc.
/// Nếu refresh thất bại → ném `ApiException` 401 để UI đưa người dùng về màn đăng nhập.
/// Nhiều request cùng lúc gặp 401 sẽ chỉ refresh MỘT lần (các request còn lại chờ kết quả).
///
/// ⚠️ BUG-MOB-01: [refreshTokens] được tách thành hàm PUBLIC để các service khác
/// (gamification, realtime…) dùng lại đúng MỘT cơ chế refresh — trước đây mỗi
/// service tự xử lý 401 riêng và nhiều service KHÔNG refresh ⇒ mỗi lần gọi lại
/// báo "hết phiên" dù phiên còn hợp lệ.
class ApiClient {
  ApiClient._();

  static Future<bool>? _refreshing;

  /// Đảm bảo có access token hợp lệ, refresh nếu cần.
  ///
  /// ⚠️ BUG-MOB-01: trả về `true` KHI VÀ CHỈ KHI backend đã cấp token mới và
  /// token mới đã được lưu. Trước đây khi `TokenStorage.updateTokens` ném lỗi
  /// (secure storage lỗi) thì `ok` vẫn là `true` ⇒ client retry bằng access
  /// token CŨ (đã hết hạn) ⇒ 401 lặp lại ⇒ treo vòng lặp refresh.
  static Future<bool> refreshTokens() {
    // Nếu đã có một lần refresh đang chạy → chờ chính lần đó.
    if (_refreshing != null) return _refreshing!;

    final completer = Completer<bool>();
    _refreshing = completer.future;

    () async {
      var ok = false;
      try {
        final refreshToken = await TokenStorage.getRefreshToken();
        if (refreshToken != null && refreshToken.isNotEmpty) {
          final baseUrl = await TokenStorage.getBaseUrl();
          final res = await http
              .post(
                Uri.parse('$baseUrl/auth/refresh'),
                headers: {'Content-Type': 'application/json', 'Accept-Language': acceptLanguage},
                body: jsonEncode({'refreshToken': refreshToken}),
              )
              .timeout(const Duration(seconds: 15));

          if (res.statusCode == 200) {
            final decoded = jsonDecode(utf8.decode(res.bodyBytes));
            final data = (decoded is Map && decoded['data'] is Map)
                ? decoded['data'] as Map
                : null;
            final accessToken = data?['accessToken']?.toString();
            if (accessToken != null && accessToken.isNotEmpty) {
              // ⚠️ BUG-MOB-01: chỉ coi là thành công SAU KHI lưu token thành công.
              await TokenStorage.updateTokens(
                accessToken: accessToken,
                refreshToken: data?['refreshToken']?.toString(),
              );
              ok = true;
            }
          }
        }
      } catch (_) {
        ok = false;
      }

      _refreshing = null;
      if (!completer.isCompleted) completer.complete(ok);
    }();

    return completer.future;
  }

  /// Alias giữ tên cũ (nội bộ) cho các call site hiện có.
  static Future<bool> _ensureFreshToken() => refreshTokens();

  static Future<dynamic> request(
    String method,
    String path, {
    bool auth = true,
    Object? body,
    Duration timeout = const Duration(seconds: 15),
    bool isRetry = false,
    // 401 vốn hiểu là hết phiên; một số API dùng 401 cho sai mật khẩu nên giữ câu báo của máy chủ.
    bool keepUnauthorizedMessage = false,
    // Gửi body dạng form-urlencoded thay vì JSON.
    // ⚠️ BẮT BUỘC cho các endpoint backend khai báo `consumes = APPLICATION_FORM_URLENCODED_VALUE`:
    // nếu không set Content-Type, Spring trả 415 Unsupported Media Type và request bị từ chối.
    bool formEncoded = false,
  }) async {
    final baseUrl = await TokenStorage.getBaseUrl();
    final uri = Uri.parse('$baseUrl$path');
    final headers = <String, String>{'Accept': 'application/json', 'Accept-Language': acceptLanguage};

    if (auth) {
      final token = await TokenStorage.getAccessToken();
      if (token == null || token.isEmpty) {
        throw ApiException(
          SessionExpiry.message,
          statusCode: 401,
        );
      }
      headers['Authorization'] = 'Bearer $token';
    }

    try {
      final req = http.Request(method, uri)..headers.addAll(headers);
      if (formEncoded) {
        // Map<String, String> → application/x-www-form-urlencoded
        final fields = body is Map
            ? body.map((k, v) => MapEntry(k.toString(), v?.toString() ?? ''))
            : const <String, String>{};
        req.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        req.body = Uri(queryParameters: fields).query;
      } else if (body != null) {
        req.headers['Content-Type'] = 'application/json';
        req.body = jsonEncode(body);
      }
      final streamed = await req.send().timeout(timeout);
      final response = await http.Response.fromStream(streamed);
      final responseText = utf8.decode(response.bodyBytes);
      final dynamic decoded = responseText.isEmpty ? null : jsonDecode(responseText);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return decoded is Map ? decoded['data'] : decoded;
      }

      // 401 với câu báo riêng của máy chủ (VD. sai mật khẩu) → giữ nguyên câu báo,
      // KHÔNG refresh (refresh cũng không giúp được).
      if (response.statusCode == 401 && keepUnauthorizedMessage) {
        final message = decoded is Map ? decoded['message']?.toString() : null;
        if (message != null && message.isNotEmpty) {
          throw ApiException(message, statusCode: 401);
        }
      }

      // ── 401: thử refresh rồi retry đúng 1 lần ────────────────────────────
      if (response.statusCode == 401 && auth && !isRetry) {
        final refreshed = await _ensureFreshToken();
        if (refreshed) {
          return await ApiClient.request(
            method,
            path,
            auth: auth,
            body: body,
            timeout: timeout,
            isRetry: true,
            keepUnauthorizedMessage: keepUnauthorizedMessage,
            formEncoded: formEncoded,
          );
        }
        // Refresh thất bại ⇒ xóa phiên + mở màn đăng nhập đè lên màn hiện tại;
        // đăng nhập lại xong sẽ quay về đúng màn này (xem SessionExpiry).
        unawaited(SessionExpiry.expire());
        throw ApiException(SessionExpiry.message, statusCode: 401);
      }

      if (response.statusCode == 401) {
        throw ApiException(
          SessionExpiry.message,
          statusCode: 401,
        );
      }

      final map = decoded is Map ? decoded : const {};
      final serverMessage = map['message']?.toString();
      throw ApiException(
        (serverMessage != null && serverMessage.isNotEmpty)
            ? serverMessage
            : appL10n.apiRequestFailed('${response.statusCode}'),
        code: map['code']?.toString(),
        statusCode: response.statusCode,
      );
    } on TimeoutException {
      ServerFinder.markUnreachable();
      throw ApiException(appL10n.apiTimeout);
    } on SocketException {
      ServerFinder.markUnreachable();
      throw ApiException(
        appL10n.apiUnreachable,
      );
    } on FormatException {
      throw ApiException(appL10n.apiInvalidData);
    }
  }

  /// Tải một ảnh lên (POST /upload/image) và trả về đường dẫn https của ảnh.
  ///
  /// ⚠️ BUG-MOB-01: upload dùng `http.MultipartRequest` nên KHÔNG đi qua
  /// [request] ⇒ trước đây không có refresh+retry. Access token hết hạn giữa
  /// chừng ⇒ upload fail 401 ⇒ người dùng phải đăng nhập lại dù phiên còn hợp lệ.
  /// ⇒ Nay 401 sẽ refresh token rồi thử lại MỘT lần.
  static Future<String> uploadImage(
    String filePath, {
    String folder = 'journeygo/community',
    bool isRetry = false,
  }) async {
    final baseUrl = await TokenStorage.getBaseUrl();
    final token = await TokenStorage.getAccessToken();
    if (token == null || token.isEmpty) {
      throw ApiException(SessionExpiry.message, statusCode: 401);
    }
    try {
      final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/upload/image'))
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['Accept'] = 'application/json'
        ..headers['Accept-Language'] = acceptLanguage
        ..fields['folder'] = folder
        ..files.add(await http.MultipartFile.fromPath(
          'file',
          filePath,
          contentType: await _imageMediaType(filePath),
        ));
      final streamed = await request.send().timeout(const Duration(seconds: 60));
      final response = await http.Response.fromStream(streamed);
      final text = utf8.decode(response.bodyBytes);
      final dynamic decoded = text.isEmpty ? null : jsonDecode(text);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data = decoded is Map ? decoded['data'] : null;
        final url = data is Map ? data['url']?.toString() : null;
        if (url != null && url.isNotEmpty) return url;
        throw ApiException(appL10n.apiNoImageUrl);
      }
      // ── 401: refresh token rồi thử lại MỘT lần ──────────────────────────
      if (response.statusCode == 401 && !isRetry) {
        final refreshed = await refreshTokens();
        if (refreshed) {
          return await uploadImage(filePath, folder: folder, isRetry: true);
        }
        unawaited(SessionExpiry.expire());
        throw ApiException(SessionExpiry.message, statusCode: 401);
      }
      final message = decoded is Map ? decoded['message']?.toString() : null;
      throw ApiException(
        (message != null && message.isNotEmpty) ? message : appL10n.apiImageUploadFailed('${response.statusCode}'),
        statusCode: response.statusCode,
      );
    } on TimeoutException {
      throw ApiException(appL10n.apiImageTimeout);
    } on SocketException {
      throw ApiException(appL10n.apiUnreachable);
    } on FormatException {
      throw ApiException(appL10n.apiInvalidData);
    }
  }

  /// Tải một video lên (POST /upload/video) và trả về đường dẫn https của video.
  ///
  /// Dùng cho bằng chứng video của yêu cầu hoàn tiền.
  ///
  /// ⚠️ BUG-MOB-01: xem [uploadImage] — refresh + retry khi 401.
  static Future<String> uploadVideo(
    String filePath, {
    String folder = 'journeygo/refund-evidence',
    bool isRetry = false,
  }) async {
    final baseUrl = await TokenStorage.getBaseUrl();
    final token = await TokenStorage.getAccessToken();
    if (token == null || token.isEmpty) {
      throw ApiException(SessionExpiry.message, statusCode: 401);
    }
    try {
      final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/upload/video'))
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['Accept'] = 'application/json'
        ..headers['Accept-Language'] = acceptLanguage
        ..fields['folder'] = folder
        ..files.add(await http.MultipartFile.fromPath(
          'file',
          filePath,
          contentType: await _videoMediaType(filePath),
        ));
      final streamed = await request.send().timeout(const Duration(seconds: 180));
      final response = await http.Response.fromStream(streamed);
      final text = utf8.decode(response.bodyBytes);
      final dynamic decoded = text.isEmpty ? null : jsonDecode(text);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data = decoded is Map ? decoded['data'] : null;
        final url = data is Map ? data['url']?.toString() : null;
        if (url != null && url.isNotEmpty) return url;
        throw ApiException(appL10n.apiNoVideoUrl);
      }
      // ── 401: refresh token rồi thử lại MỘT lần ──────────────────────────
      if (response.statusCode == 401 && !isRetry) {
        final refreshed = await refreshTokens();
        if (refreshed) {
          return await uploadVideo(filePath, folder: folder, isRetry: true);
        }
        unawaited(SessionExpiry.expire());
        throw ApiException(SessionExpiry.message, statusCode: 401);
      }
      final message = decoded is Map ? decoded['message']?.toString() : null;
      throw ApiException(
        (message != null && message.isNotEmpty) ? message : appL10n.apiVideoUploadFailed('${response.statusCode}'),
        statusCode: response.statusCode,
      );
    } on TimeoutException {
      throw ApiException(appL10n.apiVideoTimeout);
    } on SocketException {
      throw ApiException(appL10n.apiUnreachable);
    } on FormatException {
      throw ApiException(appL10n.apiInvalidData);
    }
  }

  /// Bóc danh sách từ `data` dạng mảng thuần hoặc trang Spring (`content`).
  static List<Map<String, dynamic>> asList(dynamic data) {
    final list = data is Map && data['content'] is List
        ? data['content'] as List
        : (data is List ? data : const []);
    return list.whereType<Map<String, dynamic>>().toList();
  }

  /// Bóc metadata phân trang từ `data` dạng trang Spring.
  static Map<String, dynamic> asPageMeta(dynamic data) {
    if (data is Map) {
      return {
        'page': data['page'] ?? 0,
        'size': data['size'] ?? 0,
        'totalElements': data['totalElements'] ?? 0,
        'totalPages': data['totalPages'] ?? 0,
        'first': data['first'] ?? true,
        'last': data['last'] ?? true,
      };
    }
    return {
      'page': 0,
      'size': 0,
      'totalElements': 0,
      'totalPages': 0,
      'first': true,
      'last': true,
    };
  }
}

/// Kết quả của một lần gọi API có xử lý 401.
///
/// ⚠️ BUG-MOB-01: [onUnauthorized] cho phép service KHÁC dùng lại đúng cơ chế
/// "401 ⇒ refresh 1 lần ⇒ retry 1 lần" của [ApiClient] mà không phải viết lại.
class ApiCallOutcome<T> {
  final T? value;
  final int? statusCode;
  final bool unauthorized;

  const ApiCallOutcome.success(this.value)
      : statusCode = 200,
        unauthorized = false;

  const ApiCallOutcome.failure(this.statusCode)
      : value = null,
        unauthorized = statusCode == 401;

  const ApiCallOutcome.unauthorized()
      : value = null,
        statusCode = 401,
        unauthorized = true;
}
