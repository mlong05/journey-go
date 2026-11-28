import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:mobile/core/services/location_service.dart';

/// Tạo một `Position` với các giá trị mặc định hợp lý.
Position makePosition({
  double latitude = 21.0285,
  double longitude = 105.8542,
  bool isMocked = false,
}) {
  return Position(
    latitude: latitude,
    longitude: longitude,
    timestamp: DateTime(2026, 11, 28),
    accuracy: 5.0,
    altitude: 0.0,
    altitudeAccuracy: 0.0,
    heading: 0.0,
    headingAccuracy: 0.0,
    speed: 0.0,
    speedAccuracy: 0.0,
    isMocked: isMocked,
  );
}

void main() {
  group('MOB-01e — phát hiện vị trí giả lập (mock GPS)', () {
    test('isMockPosition trả về true khi hệ điều hành đánh dấu MOCK', () {
      expect(LocationService.isMockPosition(makePosition(isMocked: true)), isTrue);
    });

    test('isMockPosition trả về false với vị trí thật', () {
      expect(LocationService.isMockPosition(makePosition()), isFalse);
    });

    test('isUsablePosition loại bỏ vị trí MOCK', () {
      expect(LocationService.isUsablePosition(makePosition(isMocked: true)), isFalse);
    });

    test('isUsablePosition chấp nhận vị trí thật', () {
      expect(LocationService.isUsablePosition(makePosition()), isTrue);
    });

    test('isUsablePosition loại bỏ toạ độ (0,0) — vị trí không hợp lệ', () {
      final zero = makePosition(latitude: 0.0, longitude: 0.0);
      expect(LocationService.isUsablePosition(zero), isFalse);
    });

    test('toạ độ (0,0) nhưng KHÔNG mock vẫn bị loại', () {
      // (0,0) là vùng biển trống — thiết bị thường trả về khi chưa lấy được tọa độ.
      final zero = makePosition(latitude: 0.0, longitude: 0.0, isMocked: false);
      expect(LocationService.isMockPosition(zero), isFalse);
      expect(LocationService.isUsablePosition(zero), isFalse);
    });

    test('vị trí có tọa độ hợp lệ nhưng gần (0,0) vẫn được chấp nhận', () {
      // Chỉ (0,0) CHÍNH XÁC mới bị loại — không loại các vị trí gần gốc toạ độ.
      final nearZero = makePosition(latitude: 0.0001, longitude: 0.0001);
      expect(LocationService.isUsablePosition(nearZero), isTrue);
    });
  });

  group('LocationException', () {
    test('mặc định không cần mở cài đặt và không phải mock', () {
      const ex = LocationException('lỗi');
      expect(ex.needsSettings, isFalse);
      expect(ex.isMocked, isFalse);
      expect(ex.toString(), 'lỗi');
    });

    test('giữ cờ needsSettings và isMocked', () {
      const ex = LocationException('lỗi', needsSettings: true, isMocked: true);
      expect(ex.needsSettings, isTrue);
      expect(ex.isMocked, isTrue);
    });
  });
}
