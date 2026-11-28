/// Test cho [JourneyService] — luồng hành trình thực địa (check-in, nhiệm vụ).
///
/// ── Vì sao cần test này? ──
/// Luồng check-in là nơi du khách "kiếm" điểm thưởng. Một vài quy tắc then chốt:
///
///   1. `start()` PHẢI gửi `bookingId` — hành trình chỉ mở được từ một đơn đặt
///      tour đã thanh toán. Thiếu `bookingId` ⇒ backend từ chối (chặn mở hành
///      trình của tour mình chưa mua).
///
///   2. Check-in GPS và check-in QR dùng CÙNG endpoint nhưng KHÁC tham số
///      `verificationMethod`. Gửi sai ⇒ backend không nhận ra phương thức.
///
///   3. `getTask()` ưu tiên `qrValue`; chỉ khi không có `qrValue` mới gửi toạ độ.
///      Gửi cả hai có thể khiến backend ưu tiên sai.
///
///   4. `submitTask()` / `answerQuestion()` phải OMIT (không gửi null) các
///      trường toạ độ / QR không dùng — Dart's null-aware `?` cho phép bỏ hẳn
///      khoá khỏi JSON.
///
/// Các test này chạy với một HTTP server thật trên localhost (127.0.0.1) nên
/// đi qua đúng đường `dart:io` → `http` → `ApiClient` như lúc chạy thật.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/services/api_client.dart';
import 'package:mobile/core/services/journey_service.dart';
import 'package:mobile/core/services/server_finder.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Một request mà server test đã nhận.
class _CapturedRequest {
  _CapturedRequest(this.method, this.path, this.query, this.body, this.headers);

  final String method;
  final String path;
  final Map<String, String> query;
  final Map<String, dynamic> body;
  final Map<String, String> headers;
}

/// Kênh method của `flutter_secure_storage` — cần mock để đọc/ghi token
/// trong môi trường test (không có Keychain thật).
const MethodChannel _secureChannel =
    MethodChannel('plugins.it_nomads.com/flutter_secure_storage');

/// Bản đồ key → value giả lập cho secure storage.
final Map<String, String> _secureStore = {};

void main() {
  late HttpServer server;
  late String baseUrl;

  /// Các request server đã nhận (theo thứ tự).
  final List<_CapturedRequest> captured = [];

  /// Response body trả về cho request tiếp theo.
  Map<String, dynamic> nextBody = const {};
  int nextStatus = 200;

  /// Khi true ⇒ server trả `data: null` (mô phỏng backend trả payload không hợp lệ).
  bool nextDataIsNull = false;

  setUpAll(() async {
    TestWidgetsFlutterBinding.ensureInitialized();

    // SharedPreferences cần mock trong môi trường test.
    SharedPreferences.setMockInitialValues(<String, Object>{});

    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    baseUrl = 'http://127.0.0.1:${server.port}';

    // ServerFinder đọc API_BASE_URL từ .env ⇒ trỏ về server test.
    dotenv.testLoad(fileInput: 'API_BASE_URL=$baseUrl');

    server.listen((request) async {
      final raw = await utf8.decoder.bind(request).join();
      Map<String, dynamic> body = const {};
      if (raw.isNotEmpty) {
        try {
          final decoded = jsonDecode(raw);
          if (decoded is Map<String, dynamic>) body = decoded;
        } catch (_) {
          // body không phải JSON ⇒ bỏ qua.
        }
      }
      final headers = <String, String>{};
      request.headers.forEach((name, values) {
        headers[name] = values.join(',');
      });
      // ⚠️ `ServerFinder` dò máy chủ bằng một request `GET /destinations?page=0&size=1`
      // ⇒ nó cũng đi qua server test. Ta KHÔNG ghi nhận request này để các
      // assertion về path/body không bị nhiễu.
      final isProbe = request.uri.path == '/destinations';
      if (!isProbe) {
        captured.add(
          _CapturedRequest(
            request.method,
            request.uri.path,
            request.uri.queryParameters,
            body,
            headers,
          ),
        );
      }

      request.response
        ..statusCode = nextStatus
        ..headers.contentType = ContentType.json
        ..write(jsonEncode({
          'code': nextStatus,
          'message': 'OK',
          'data': nextDataIsNull ? null : nextBody,
        }));
      await request.response.close();
    });

    // Mock secure storage bằng một bản đồ trong RAM.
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

    // Access token để ApiClient gắn header Bearer.
    _secureStore['jg_mobile_access_token'] = 'AT-TEST';
  });

  tearDownAll(() async {
    await server.close(force: true);
  });

  setUp(() {
    captured.clear();
    nextBody = const {};
    nextStatus = 200;
    nextDataIsNull = false;
    ServerFinder.reset();
    // Access token để ApiClient gắn header Bearer (bị xoá ở tearDown).
    _secureStore['jg_mobile_access_token'] = 'AT-TEST';
    // ⚠️ `flutter_test` cài một HttpOverrides GIẢ (mọi request trả 400 để chặn
    // mạng thật trong test). Ta BỎ nó ra để request đi tới server localhost thật
    // của bộ test — nếu không, mọi assertion về path/body sẽ sai.
    HttpOverrides.global = null;
  });

  tearDown(() {
    _secureStore.clear();
  });

  group('JourneyService.start', () {
    test('gửi tourId + bookingId (bookingId là BẮT BUỘC)', () async {
      nextBody = {
        'id': 1,
        'tourId': 10,
        'bookingId': 99,
        'tourName': 'Tour Ha Long',
        'status': 'IN_PROGRESS',
      };

      final journey = await JourneyService().start(tourId: 10, bookingId: 99);

      expect(captured.length, 1);
      expect(captured.first.method, 'POST');
      expect(captured.first.path, '/journeys');

      // ⚠️ Thiếu bookingId ⇒ backend từ chối ⇒ không mở được hành trình.
      expect(captured.first.body['tourId'], 10);
      expect(captured.first.body['bookingId'], 99);

      expect(journey.id, 1);
      expect(journey.tourId, 10);
    });

    test('gửi header Authorization khi đã có access token', () async {
      nextBody = {'id': 1, 'tourId': 10, 'bookingId': 99};
      await JourneyService().start(tourId: 10, bookingId: 99);

      expect(captured.first.headers['authorization'], 'Bearer AT-TEST');
    });

    test('response không phải Map ⇒ ném ApiException', () async {
      // `data` = null ⇒ không phải Map ⇒ lỗi.
      nextDataIsNull = true;
      await expectLater(
        JourneyService().start(tourId: 10, bookingId: 99),
        throwsA(isA<ApiException>()),
      );
    });
  });

  group('JourneyService.checkInGps / checkInQr', () {
    test('check-in GPS gửi verificationMethod = GPS + toạ độ', () async {
      nextBody = {'success': true, 'message': 'Check-in thanh cong'};

      final result = await JourneyService().checkInGps(
        journeyId: 1,
        destinationId: 5,
        latitude: 21.0285,
        longitude: 105.8542,
      );

      final sent = captured.first.body;
      expect(sent['verificationMethod'], 'GPS');
      expect(sent['latitude'], 21.0285);
      expect(sent['longitude'], 105.8542);
      expect(result.success, isTrue);
    });

    test('check-in QR gửi verificationMethod = QR + qrValue', () async {
      nextBody = {'success': true, 'message': 'OK'};

      await JourneyService().checkInQr(
        journeyId: 1,
        destinationId: 5,
        qrValue: 'JG-ABC-123',
      );

      final sent = captured.first.body;
      expect(sent['verificationMethod'], 'QR');
      expect(sent['qrValue'], 'JG-ABC-123');
      // Check-in QR KHÔNG gửi toạ độ.
      expect(sent.containsKey('latitude'), isFalse);
      expect(sent.containsKey('longitude'), isFalse);
    });

    test('cả hai phương thức dùng CÙNG endpoint', () async {
      nextBody = {'success': true};
      await JourneyService().checkInGps(
        journeyId: 1,
        destinationId: 5,
        latitude: 1,
        longitude: 2,
      );
      await JourneyService().checkInQr(
        journeyId: 1,
        destinationId: 5,
        qrValue: 'X',
      );

      expect(captured[0].path, captured[1].path);
      expect(captured[0].path, '/journeys/1/destinations/5/check-in');
    });

    test('response không phải Map ⇒ ném ApiException', () async {
      nextDataIsNull = true;
      await expectLater(
        JourneyService().checkInGps(
          journeyId: 1,
          destinationId: 5,
          latitude: 1,
          longitude: 2,
        ),
        throwsA(isA<ApiException>()),
      );
    });
  });

  group('JourneyService.getTask — uu tien qrValue', () {
    test('co qrValue ⇒ gui qrValue, KHONG gui toa do', () async {
      nextBody = {'id': 1, 'title': 'Nhiem vu'};

      await JourneyService().getTask(
        journeyId: 1,
        taskId: 2,
        qrValue: 'QR-1',
        latitude: 10,
        longitude: 20,
      );

      final q = captured.first.query;
      expect(q['qrValue'], 'QR-1');
      expect(q.containsKey('latitude'), isFalse);
      expect(q.containsKey('longitude'), isFalse);
    });

    test('khong co qrValue ⇒ gui toa do', () async {
      nextBody = {'id': 1, 'title': 'Nhiem vu'};

      await JourneyService().getTask(
        journeyId: 1,
        taskId: 2,
        latitude: 10,
        longitude: 20,
      );

      final q = captured.first.query;
      expect(q['latitude'], '10.0');
      expect(q['longitude'], '20.0');
      expect(q.containsKey('qrValue'), isFalse);
    });

    test('khong co gi ⇒ khong co query string', () async {
      nextBody = {'id': 1, 'title': 'Nhiem vu'};

      await JourneyService().getTask(journeyId: 1, taskId: 2);

      expect(captured.first.query, isEmpty);
    });
  });

  group('JourneyService.submitTask — bo khoa null', () {
    test('khong co toa do / QR ⇒ KHONG gui khoa do trong JSON', () async {
      nextBody = {'status': 'CORRECT', 'pointsEarned': 10};

      await JourneyService().submitTask(
        journeyId: 1,
        taskId: 2,
        answers: const [],
      );

      final sent = captured.first.body;
      expect(sent.containsKey('latitude'), isFalse);
      expect(sent.containsKey('longitude'), isFalse);
      expect(sent.containsKey('qrValue'), isFalse);
      expect(sent.containsKey('answers'), isTrue);
    });

    test('co toa do ⇒ gui khoa do', () async {
      nextBody = {'status': 'CORRECT'};

      await JourneyService().submitTask(
        journeyId: 1,
        taskId: 2,
        answers: const [],
        latitude: 10,
        longitude: 20,
      );

      final sent = captured.first.body;
      expect(sent['latitude'], 10.0);
      expect(sent['longitude'], 20.0);
    });
  });

  group('ApiClient.asList / asPageMeta', () {
    test('asList boc duoc ca mang thuan lan trang Spring', () {
      expect(ApiClient.asList(const []), isEmpty);
      expect(ApiClient.asList(null), isEmpty);
      expect(ApiClient.asList({'content': []}), isEmpty);

      final fromSpring = ApiClient.asList({
        'content': [
          {'id': 1},
          {'id': 2},
        ],
      });
      expect(fromSpring.length, 2);
      expect(fromSpring.first['id'], 1);

      final fromArray = ApiClient.asList([
        {'id': 3},
      ]);
      expect(fromArray.length, 1);
    });

    test('asPageMeta tra ve metadata mac dinh khi du lieu khong phai Map', () {
      final meta = ApiClient.asPageMeta(null);
      expect(meta['page'], 0);
      expect(meta['totalElements'], 0);
      expect(meta['first'], isTrue);
    });

    test('asPageMeta doc metadata that', () {
      final meta = ApiClient.asPageMeta({
        'page': 2,
        'size': 20,
        'totalElements': 55,
        'totalPages': 3,
        'first': false,
        'last': false,
      });
      expect(meta['page'], 2);
      expect(meta['totalElements'], 55);
      expect(meta['last'], isFalse);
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
