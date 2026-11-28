/// Test cho [ApiClient] — tầng gọi REST của app.
///
/// ── Vì sao cần test này? ──
/// `ApiClient` giữ 3 đảm bảo bảo mật / ổn định then chốt:
///
///   1. **401 ⇒ refresh rồi retry ĐÚNG 1 LẦN.** Retry vô hạn sẽ tạo vòng lặp
///      refresh vô tận (vừa tốn pin vừa có thể khoá tài khoản do refresh token bị
///      xoay nhiều lần).
///
///   2. **Refresh thất bại ⇒ xoá phiên + báo hết phiên** (không phải lỗi chung).
///
///   3. **Nhiều request cùng gặp 401 ⇒ chỉ MỘT lần refresh** (các request còn lại
///      chờ chung kết quả) — tránh "đua" refresh làm invalidate lẫn nhau.
///
/// Các test chạy với HTTP server thật trên 127.0.0.1 nên đi qua đúng đường
/// `dart:io` → `http` → `ApiClient` như lúc chạy thật.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/services/api_client.dart';
import 'package:mobile/core/services/server_finder.dart';
import 'package:shared_preferences/shared_preferences.dart';

const MethodChannel _secureChannel =
    MethodChannel('plugins.it_nomads.com/flutter_secure_storage');

final Map<String, String> _secureStore = <String, String>{};

void main() {
  late HttpServer server;
  late String baseUrl;

  /// Các path server đã nhận (theo thứ tự, đã bỏ request dò máy chủ).
  final List<String> paths = <String>[];

  /// Hàng đợi status code cho từng path. Hết hàng ⇒ 200.
  final Map<String, List<int>> statusQueue = <String, List<int>>{};

  /// `data` trả về khi response thành công (áp dụng cho mọi path trừ khi có
  /// `dataByPath` riêng).
  Map<String, dynamic> successData = <String, dynamic>{'id': 7};

  /// `data` riêng cho từng path (ghi đè [successData]).
  final Map<String, Map<String, dynamic>> dataByPath =
      <String, Map<String, dynamic>>{};

  /// Message trả về khi response lỗi.
  String errorMessage = 'Tour đã hết chỗ';

  setUpAll(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues(<String, Object>{});

    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    baseUrl = 'http://127.0.0.1:${server.port}';
    dotenv.testLoad(fileInput: 'API_BASE_URL=$baseUrl');

    server.listen((request) async {
      final path = request.uri.path;
      // Bỏ qua request dò máy chủ của ServerFinder.
      if (path == '/destinations') {
        request.response
          ..statusCode = 200
          ..headers.contentType = ContentType.json
          ..write(jsonEncode({'code': 200, 'data': const <String, dynamic>{}}));
        await request.response.close();
        return;
      }

      paths.add(path);
      await utf8.decoder.bind(request).join(); // đọc hết body rồi bỏ

      final queue = statusQueue[path];
      final status = (queue != null && queue.isNotEmpty) ? queue.removeAt(0) : 200;

      request.response
        ..statusCode = status
        ..headers.contentType = ContentType.json
        ..write(jsonEncode({
          'code': status,
          'message': status == 200 ? 'OK' : errorMessage,
          'data': status == 200
              ? (dataByPath[path] ?? successData)
              : null,
        }));
      await request.response.close();
    });

    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_secureChannel, (call) async {
      final args = (call.arguments as Map?) ?? const {};
      switch (call.method) {
        case 'read':
          return _secureStore[args['key']];
        case 'write':
          _secureStore[args['key']] = args['value']?.toString() ?? '';
          return null;
        case 'delete':
          _secureStore.remove(args['key']);
          return null;
        case 'containsKey':
          return _secureStore.containsKey(args['key']);
        default:
          return null;
      }
    });
  });

  tearDownAll(() async {
    await server.close(force: true);
  });

  setUp(() {
    paths.clear();
    statusQueue.clear();
    dataByPath.clear();
    successData = <String, dynamic>{'id': 7};
    errorMessage = 'Tour đã hết chỗ';
    ServerFinder.reset();
    _secureStore['jg_mobile_access_token'] = 'AT-TEST';
    _secureStore['jg_mobile_refresh_token'] = 'RT-TEST';
    // ⚠️ flutter_test cài HttpOverrides GIẢ (chặn mạng) ⇒ phải bỏ ra.
    HttpOverrides.global = null;
  });

  tearDown(() {
    _secureStore.clear();
  });

  group('ApiClient.request — thành công', () {
    test('trả về trường `data` của envelope', () async {
      final data = await ApiClient.request('GET', '/tours/7');
      expect(data, isA<Map<String, dynamic>>());
      expect((data as Map)['id'], 7);
    });

    test('thiếu access token ⇒ ném ApiException 401, KHÔNG gọi mạng', () async {
      _secureStore.remove('jg_mobile_access_token');
      await expectLater(
        ApiClient.request('GET', '/tours/7'),
        throwsA(
          isA<ApiException>().having((e) => e.statusCode, 'statusCode', 401),
        ),
      );
      expect(paths, isEmpty);
    });
  });

  group('ApiClient.request — lỗi', () {
    test('ném ApiException kèm message của máy chủ + statusCode', () async {
      statusQueue['/fail'] = <int>[409];
      await expectLater(
        ApiClient.request('POST', '/fail'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.message, 'message', errorMessage)
              .having((e) => e.statusCode, 'statusCode', 409),
        ),
      );
    });
  });

  group('ApiClient — 401 ⇒ refresh rồi retry ĐÚNG 1 LẦN', () {
    /// Refresh trả về access token mới (mô phỏng backend xoay token).
    void givenRefreshReturnsNewToken() {
      dataByPath['/auth/refresh'] = <String, dynamic>{
        'accessToken': 'AT-NEW',
        'refreshToken': 'RT-NEW',
      };
    }

    test('refresh thành công ⇒ retry và trả về dữ liệu', () async {
      // Lần đầu 401; sau khi refresh thành công thì retry được 200.
      statusQueue['/protected'] = <int>[401, 200];
      statusQueue['/auth/refresh'] = <int>[200];
      givenRefreshReturnsNewToken();

      final data = await ApiClient.request('GET', '/protected');

      expect((data as Map)['id'], 7);
      // 3 request: 1 lần 401 + 1 lần refresh + 1 lần retry.
      expect(paths.where((p) => p == '/protected').length, 2);
      expect(paths.where((p) => p == '/auth/refresh').length, 1);
    });

    test('refresh trả về access token mới ⇒ token mới được dùng khi retry', () async {
      statusQueue['/protected'] = <int>[401, 200];
      statusQueue['/auth/refresh'] = <int>[200];
      givenRefreshReturnsNewToken();

      await ApiClient.request('GET', '/protected');

      // Token mới đã được lưu vào secure storage.
      expect(_secureStore['jg_mobile_access_token'], 'AT-NEW');
    });

    test('KHÔNG retry lần thứ hai khi request vẫn 401 sau refresh', () async {
      statusQueue['/protected'] = <int>[401, 401];
      statusQueue['/auth/refresh'] = <int>[200];
      givenRefreshReturnsNewToken();

      await expectLater(
        ApiClient.request('GET', '/protected'),
        throwsA(isA<ApiException>()),
      );

      // Chỉ 2 lần gọi /protected (1 lần đầu + 1 lần retry) ⇒ không retry vô hạn.
      expect(paths.where((p) => p == '/protected').length, 2);
    });

    test('refresh thất bại ⇒ xoá phiên và báo 401', () async {
      statusQueue['/protected'] = <int>[401];
      statusQueue['/auth/refresh'] = <int>[401];

      await expectLater(
        ApiClient.request('GET', '/protected'),
        throwsA(
          isA<ApiException>().having((e) => e.statusCode, 'statusCode', 401),
        ),
      );

      // ⚠️ `ApiClient` gọi `SessionExpiry.expire()` theo kiểu fire-and-forget
      // (`unawaited`) ⇒ phải chờ một nhịp cho việc xoá token hoàn tất.
      await Future<void>.delayed(const Duration(milliseconds: 200));

      // Phiên cũ bị xoá ⇒ không còn token để dùng lại.
      expect(_secureStore['jg_mobile_access_token'], isNull);
      expect(_secureStore['jg_mobile_refresh_token'], isNull);
    });

    test('nhiều request cùng gặp 401 ⇒ CHỈ MỘT lần refresh', () async {
      // Mọi request /protected đều 401 ⇒ cả 3 đều phải refresh.
      statusQueue['/protected'] = <int>[401, 401, 401, 401, 401, 401];
      statusQueue['/auth/refresh'] = <int>[200];
      givenRefreshReturnsNewToken();

      await Future.wait([
        ApiClient.request('GET', '/protected').catchError((Object _) => null),
        ApiClient.request('GET', '/protected').catchError((Object _) => null),
        ApiClient.request('GET', '/protected').catchError((Object _) => null),
      ]);

      // ⚠️ Chỉ MỘT lần refresh cho cả 3 request đồng thời.
      expect(paths.where((p) => p == '/auth/refresh').length, 1);
    });
  });

  group('ApiClient.asList', () {
    test('bóc danh sách từ mảng thuần và từ trang Spring', () {
      expect(ApiClient.asList(const []), isEmpty);
      expect(ApiClient.asList(null), isEmpty);

      final fromSpring = ApiClient.asList({
        'content': [
          {'id': 1},
          {'id': 2},
        ],
      });
      expect(fromSpring.length, 2);
      expect(fromSpring.first['id'], 1);
    });
  });

  group('ApiException', () {
    test('isUnauthorized chỉ đúng khi statusCode = 401', () {
      expect(const ApiException('x', statusCode: 401).isUnauthorized, isTrue);
      expect(const ApiException('x', statusCode: 403).isUnauthorized, isFalse);
      expect(const ApiException('x').isUnauthorized, isFalse);
    });
  });
}
