/// Sự kiện "danh sách đơn của tôi đã thay đổi".
///
/// ⚠️ BUG-BIZ-06: sau khi xác nhận lời mời tham gia tour, tour mới phải xuất hiện
/// NGAY ở tab "Chuyến đi" mà không cần đóng app / tải lại trang.
///
/// ⇒ Màn xác nhận lời mời bắn sự kiện này; tab "Chuyến đi" (`TripsTab`) lắng nghe
/// và tải lại dữ liệu.
///
/// Dùng chung cho web (`bookingEvents.js`) và mobile để hành vi giống nhau.
library;

import 'package:flutter/foundation.dart';

class BookingEvents {
  BookingEvents._();

  /// Bộ đếm sự kiện — tăng mỗi lần danh sách đơn thay đổi.
  static final ValueNotifier<int> bookingsChanged = ValueNotifier<int>(0);

  /// Báo "danh sách đơn đã thay đổi" ⇒ các màn đang lắng nghe sẽ tải lại.
  static void emitBookingsChanged() {
    bookingsChanged.value++;
  }
}
