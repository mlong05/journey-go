import 'dart:async';
import 'package:geolocator/geolocator.dart';
import '../../l10n/locale_controller.dart';

/// Lỗi định vị với thông điệp tiếng Việt hiển thị trực tiếp cho du khách.
class LocationException implements Exception {
  final String message;

  /// true khi cần mở cài đặt hệ thống để cấp quyền / bật GPS.
  final bool needsSettings;

  /// true khi vị trí bị hệ điều hành báo là MOCK (giả lập).
  ///
  /// ⚠️ (MOB-01e) Dùng để hiện thông báo riêng cho người dùng thay vì báo chung
  /// chung "không xác định được vị trí" — vì mock GPS là lỗi CỦA HỌ (đang bật chế
  /// độ mô phỏng vị trí), không phải lỗi của thiết bị.
  final bool isMocked;

  const LocationException(
    this.message, {
    this.needsSettings = false,
    this.isMocked = false,
  });

  @override
  String toString() => message;
}

/// Lấy vị trí hiện tại, xin quyền khi cần.
class LocationService {
  LocationService._();

  /// Toạ độ (0,0) — vùng biển ở xích đảo Guinea. Dùng để phát hiện vị trí
  /// "không hợp lệ" (thiết bị chưa lấy được tọa độ thật).
  static const double invalidLatitude = 0.0;
  static const double invalidLongitude = 0.0;

  /// Vị trí có được hệ điều hành đánh dấu là MOCK (giả lập) không?
  ///
  /// ⚠️ (MOB-01e) `Position.isMocked` là `true` khi:
  ///  • Android: chế độ "Chọn vị trí giả lập" / ứng dụng mock location đang bật.
  ///  • iOS: Simulator (vị trí mô phỏng) — luôn `true` trên Simulator.
  ///
  /// ⇒ Dùng để CHẶN check-in giả mạo: du khách không được tự chọn tọa độ rồi
  /// nhận thưởng.
  static bool isMockPosition(Position position) => position.isMocked;

  /// Vị trí có hợp lệ không (không phải mock, không phải toạ độ 0,0)?
  static bool isUsablePosition(Position position) {
    if (position.isMocked) return false;
    if (position.latitude == invalidLatitude && position.longitude == invalidLongitude) {
      return false;
    }
    return true;
  }

  static Future<Position> currentPosition() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw LocationException(
        appL10n.locGpsOff,
        needsSettings: true,
      );
    }

    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied) {
      throw LocationException(appL10n.locPermissionNeeded);
    }
    if (permission == LocationPermission.deniedForever) {
      throw LocationException(
        appL10n.locPermissionBlocked,
        needsSettings: true,
      );
    }

    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      ).timeout(const Duration(seconds: 20));

      // ⚠️ (MOB-01e) Chặn vị trí MOCK ngay ở đây — đây là ranh giới duy nhất mọi
      // luồng check-in / nộp nhiệm vụ đều đi qua. Nếu ta chỉ kiểm tra ở tầng UI thì
      // một luồng gọi API trực tiếp vẫn bypass được ⇒ vẫn giả mạo được thưởng.
      if (isMockPosition(position)) {
        throw LocationException(
          appL10n.locMocked,
          isMocked: true,
        );
      }

      return position;
    } on TimeoutException {
      throw LocationException(appL10n.locUnknown);
    }
  }

  /// Vị trí hiện tại nếu đã được cấp quyền từ trước; không bật hộp thoại xin quyền.
  /// Trả về null khi GPS tắt, chưa có quyền hoặc không lấy được vị trí.
  ///
  /// ⚠️ (MOB-01e) Trả về `null` khi vị trí là MOCK — vị trí giả không được dùng
  /// để tính khoảng cách hay hiển thị trên bản đồ.
  static Future<Position?> positionIfPermitted() async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      final permission = await Geolocator.checkPermission();
      if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
        return null;
      }
      final position = await Geolocator.getLastKnownPosition() ??
          await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium),
          ).timeout(const Duration(seconds: 8));
      if (!isUsablePosition(position)) return null;
      return position;
    } catch (_) {
      return null;
    }
  }

  /// Theo dõi vị trí liên tục (gọi sau khi đã xin quyền qua [currentPosition]).
  /// Phát khi di chuyển từ 2 m trở lên, đủ mượt để dẫn đường đi bộ mà không tốn pin.
  ///
  /// ⚠️ (MOB-01e) Lọc bỏ vị trí MOCK — nếu không, người dùng bật mock location sẽ
  /// thấy con trỏ nhảy tới vị trí giả.
  static Stream<Position> positionStream() => Geolocator.getPositionStream(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 2),
      ).where((position) => isUsablePosition(position));

  static Future<void> openSettings() async {
    await Geolocator.openLocationSettings();
    await Geolocator.openAppSettings();
  }

  /// Khoảng cách (mét) giữa hai điểm.
  static double distanceMeters(double lat1, double lng1, double lat2, double lng2) =>
      Geolocator.distanceBetween(lat1, lng1, lat2, lng2);
}
