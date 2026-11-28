/// Test cho [AuthService] và các model auth.
///
/// ── Vì sao cần test này? ──
/// App di động CHỈ dành cho du khách (TOURIST). Mọi luồng đăng nhập
/// (email, Google, refresh) đều phải chặn các vai trò khác (ADMIN / MODERATOR /
/// CONTENT_PROVIDER) — nếu không, một tài khoản quản trị có thể đăng nhập vào app
/// và dùng các API mà web đã chặn.
///
/// ⇒ Ba luồng đều phải: xoá sạch token cục bộ + ném LỘI CHUNG
/// [kInvalidAuthErrorMessage] (KHÔNG nói "bạn là admin") để không lộ vai trò.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/models/auth_models.dart';

void main() {
  group('isTouristRole — chỉ du khách mới được vào app', () {
    test('chấp nhận TOURIST / USER (kể cả dạng ROLE_*)', () {
      expect(isTouristRole('TOURIST'), isTrue);
      expect(isTouristRole('USER'), isTrue);
      expect(isTouristRole('ROLE_TOURIST'), isTrue);
      expect(isTouristRole('ROLE_USER'), isTrue);
    });

    test('không phân biệt hoa/thường và khoảng trắng', () {
      expect(isTouristRole('tourist'), isTrue);
      expect(isTouristRole('  Tourist  '), isTrue);
    });

    test('TỪ CHỐI các vai trò quản trị', () {
      expect(isTouristRole('ADMIN'), isFalse);
      expect(isTouristRole('CONTENT_MODERATOR'), isFalse);
      expect(isTouristRole('CONTENT_PROVIDER'), isFalse);
      expect(isTouristRole('ROLE_ADMIN'), isFalse);
    });

    test('role null / rỗng ⇒ từ chối', () {
      expect(isTouristRole(null), isFalse);
      expect(isTouristRole(''), isFalse);
      expect(isTouristRole('   '), isFalse);
    });
  });

  group('UserModel.fromJson', () {
    test('đọc đúng các trường cơ bản', () {
      final user = UserModel.fromJson({
        'id': 7,
        'email': 'a@example.com',
        'fullName': 'Nguyễn Văn A',
        'phone': '0900000000',
        'role': 'TOURIST',
      });

      expect(user.id, 7);
      expect(user.email, 'a@example.com');
      expect(user.fullName, 'Nguyễn Văn A');
      expect(user.phone, '0900000000');
      expect(user.role, 'TOURIST');
      expect(user.isTourist, isTrue);
    });

    test('role thiếu ⇒ mặc định USER (không làm hỏng phiên cũ)', () {
      final user = UserModel.fromJson({'id': 1, 'email': 'a@b.c'});
      expect(user.role, 'USER');
      expect(user.isTourist, isTrue);
    });

    test('chuẩn hoá ngôn ngữ: chỉ nhận vi/en/ja, còn lại ⇒ vi', () {
      expect(UserModel.fromJson({'id': 1, 'preferredLanguage': 'en'}).preferredLanguage, 'en');
      expect(UserModel.fromJson({'id': 1, 'preferredLanguage': 'ja'}).preferredLanguage, 'ja');
      expect(UserModel.fromJson({'id': 1, 'preferredLanguage': 'vi'}).preferredLanguage, 'vi');
      // Ngôn ngữ lạ ⇒ rơi về tiếng Việt (app chỉ hỗ trợ 3 ngôn ngữ).
      expect(UserModel.fromJson({'id': 1, 'preferredLanguage': 'fr'}).preferredLanguage, 'vi');
      expect(UserModel.fromJson({'id': 1}).preferredLanguage, 'vi');
    });

    test('id gửi dạng chuỗi vẫn được ép về int', () {
      expect(UserModel.fromJson({'id': '42'}).id, 42);
      expect(UserModel.fromJson({'id': 'abc'}).id, 0);
    });

    test('fullName thiếu ⇒ lấy email làm tên hiển thị', () {
      final user = UserModel.fromJson({'id': 1, 'email': 'a@example.com'});
      expect(user.fullName, 'a@example.com');
    });
  });

  group('AuthResponseModel.fromJson', () {
    test('đọc token + user từ envelope `data`', () {
      final res = AuthResponseModel.fromJson({
        'accessToken': 'AT-1',
        'refreshToken': 'RT-1',
        'user': {'id': 3, 'email': 'b@example.com', 'role': 'TOURIST'},
      });

      expect(res.accessToken, 'AT-1');
      expect(res.refreshToken, 'RT-1');
      expect(res.user.id, 3);
      expect(res.user.isTourist, isTrue);
    });

    test('refreshToken thiếu ⇒ chuỗi rỗng (KHÔNG null ⇒ không lỗi null-check)', () {
      final res = AuthResponseModel.fromJson({
        'accessToken': 'AT-1',
        'user': {'id': 3, 'email': 'b@example.com', 'role': 'TOURIST'},
      });
      expect(res.refreshToken, isNotNull);
      expect(res.refreshToken, isEmpty);
    });
  });

  group('AuthRoleException', () {
    test('mac dinh dung thong diep chung (khong lo vai tro)', () {
      final ex = AuthRoleException();
      expect(ex.message, kInvalidAuthErrorMessage);
      expect(ex.actualRole, isNull);
      expect(ex.toString(), kInvalidAuthErrorMessage);
    });
  });
}
