/// Test cho các helper cấu hình Google OAuth của [ApiConstants].
///
/// ── Vì sao cần test này? ──
/// Đăng nhập Google trên Android yêu cầu Web client ID (`serverClientId`) và
/// Android client ID phải thuộc CÙNG một Google Cloud project. Nếu lệch
/// project, SDK trả `DEVELOPER_ERROR` — một lỗi rất khó đoán vì mọi biến môi
/// trường đều "có giá trị hợp lệ" (vẫn là client ID đúng định dạng).
///
/// Vì vậy cần một hàm phân tích project number từ client ID để phát hiện sớm
/// cấu hình sai, thay vì để user gặp lỗi mù mờ lúc bấm nút đăng nhập.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/constants/api_constants.dart';

void main() {
  group('googleProjectNumber — trích project number từ client ID', () {
    test('lấy đúng phần số đầu tiên của client ID', () {
      expect(
        ApiConstants.googleProjectNumber(
          '345590364138-k3rltbqvcv9l7lo2o2i7imud68sh3m04.apps.googleusercontent.com',
        ),
        '345590364138',
      );
      expect(
        ApiConstants.googleProjectNumber(
          '490727174189-8dv7431hih3r0t9hi8971mar0oj8estv.apps.googleusercontent.com',
        ),
        '490727174189',
      );
    });

    test('bỏ khoảng trắng thừa ở hai đầu', () {
      expect(
        ApiConstants.googleProjectNumber(
          '  345590364138-k3rltbqvcv9l7lo2o2i7imud68sh3m04.apps.googleusercontent.com  ',
        ),
        '345590364138',
      );
    });

    test('null / rỗng ⇒ null (không xác định được)', () {
      expect(ApiConstants.googleProjectNumber(null), isNull);
      expect(ApiConstants.googleProjectNumber(''), isNull);
      expect(ApiConstants.googleProjectNumber('   '), isNull);
    });

    test('chuỗi không phải client ID ⇒ null', () {
      // Không có dấu '-'.
      expect(ApiConstants.googleProjectNumber('abc'), isNull);
      // Có dấu '-' nhưng phần trước không phải số.
      expect(
        ApiConstants.googleProjectNumber('your-google-client-id.apps.googleusercontent.com'),
        isNull,
      );
      // Dấu '-' ở đầu ⇒ không có project number.
      expect(
        ApiConstants.googleProjectNumber('-abc.apps.googleusercontent.com'),
        isNull,
      );
    });
  });

  group('googleClientsShareProject — phát hiện lệch project', () {
    test('trả về null khi thiếu cấu hình (không chặn app)', () {
      // Không set --dart-define và không nạp .env ⇒ cả hai client ID đều rỗng.
      expect(ApiConstants.googleClientsShareProject(), isNull);
    });

    test('cùng project ⇒ true', () {
      // Không thể mock static getter, nên test gián tiếp qua
      // googleProjectNumber: hai client cùng project cho cùng kết quả.
      const web = '345590364138-k3rltbqvcv9l7lo2o2i7imud68sh3m04.apps.googleusercontent.com';
      const android = '345590364138-v7h0bg5a62pa7kcuc6a9acbeig9a4kb3.apps.googleusercontent.com';

      expect(ApiConstants.googleProjectNumber(web), ApiConstants.googleProjectNumber(android));
      expect(ApiConstants.googleProjectNumber(web), isNotNull);
    });

    test('khác project ⇒ phát hiện được qua so sánh project number', () {
      const web = '345590364138-k3rltbqvcv9l7lo2o2i7imud68sh3m04.apps.googleusercontent.com';
      const android = '490727174189-8dv7431hih3r0t9hi8971mar0oj8estv.apps.googleusercontent.com';

      expect(
        ApiConstants.googleProjectNumber(web),
        isNot(ApiConstants.googleProjectNumber(android)),
      );
    });
  });
}
