/// Model cho luồng "Yêu cầu đổi hành khách" theo LÔ (HEADER + ITEMS).
///
/// ── Quy ước ──
///  • Tiền VND là số nguyên — backend trả `BigDecimal` dạng JSON number.
///  • Một yêu cầu = 1 header (`PassengerChangeModel`) chứa 1..N item
///    (`PassengerChangeItemModel`).
///  • `priceDelta` của header = TỔNG chênh lệch giá của cả lô.
///    Âm = giảm giá (sẽ tạo yêu cầu hoàn tiền) — dương = tăng giá (server từ chối).
library;

/// Chi tiết một hành khách bị thay đổi trong lô.
class PassengerChangeItemModel {
  final int? id;

  /// ID hành khách bị thay thế.
  final int? passengerId;

  /// Họ tên hành khách bị thay thế.
  final String? passengerName;

  /// JSON hành khách trước / sau khi thay đổi.
  final String? oldData;
  final String? newData;

  /// Chênh lệch giá riêng của item này.
  final num priceDelta;

  const PassengerChangeItemModel({
    this.id,
    this.passengerId,
    this.passengerName,
    this.oldData,
    this.newData,
    this.priceDelta = 0,
  });

  factory PassengerChangeItemModel.fromJson(Map<String, dynamic> json) =>
      PassengerChangeItemModel(
        id: json['id'] == null ? null : _toNum(json['id']).toInt(),
        passengerId:
            json['passengerId'] == null ? null : _toNum(json['passengerId']).toInt(),
        passengerName: json['passengerName']?.toString(),
        oldData: json['oldData']?.toString(),
        newData: json['newData']?.toString(),
        priceDelta: _toNum(json['priceDelta']),
      );

  /// Họ tên hành khách MỚI (đọc từ JSON `newData`).
  String get newFullName {
    final raw = newData;
    if (raw == null || raw.isEmpty) return '';
    final match = RegExp(r'"fullName"\s*:\s*"([^"]*)"').firstMatch(raw);
    return match?.group(1) ?? '';
  }
}

/// Yêu cầu / biên bản thay đổi hành khách (1 lô).
class PassengerChangeModel {
  final int? id;
  final int? bookingId;

  /// ID hành khách đại diện (hành khách đầu tiên trong lô).
  final int? passengerId;
  final String? passengerName;

  /// Số lượng hành khách bị thay trong lô.
  final int passengerCount;

  /// Tổng chênh lệch giá của cả lô (âm = giảm giá).
  final num priceDelta;

  final String? reason;

  /// PENDING | APPROVED | REJECTED | CANCELLED.
  final String status;

  /// Thông tin tài khoản ngân hàng nhận tiền hoàn.
  final String? bankAccountNumber;
  final String? bankAccountName;
  final String? bankName;

  /// Chi tiết từng hành khách bị thay.
  final List<PassengerChangeItemModel> items;

  final DateTime? createdAt;
  final DateTime? processedAt;

  const PassengerChangeModel({
    this.id,
    this.bookingId,
    this.passengerId,
    this.passengerName,
    this.passengerCount = 1,
    this.priceDelta = 0,
    this.reason,
    this.status = 'PENDING',
    this.bankAccountNumber,
    this.bankAccountName,
    this.bankName,
    this.items = const [],
    this.createdAt,
    this.processedAt,
  });

  factory PassengerChangeModel.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'];
    final items = <PassengerChangeItemModel>[];
    if (rawItems is List) {
      for (final e in rawItems) {
        if (e is Map) {
          items.add(PassengerChangeItemModel.fromJson(
              Map<String, dynamic>.from(e)));
        }
      }
    }
    return PassengerChangeModel(
      id: json['id'] == null ? null : _toNum(json['id']).toInt(),
      bookingId:
          json['bookingId'] == null ? null : _toNum(json['bookingId']).toInt(),
      passengerId:
          json['passengerId'] == null ? null : _toNum(json['passengerId']).toInt(),
      passengerName: json['passengerName']?.toString(),
      passengerCount: json['passengerCount'] == null
          ? (items.isEmpty ? 1 : items.length)
          : _toNum(json['passengerCount']).toInt(),
      priceDelta: _toNum(json['priceDelta']),
      reason: json['reason']?.toString(),
      status: json['status']?.toString() ?? 'PENDING',
      bankAccountNumber: json['bankAccountNumber']?.toString(),
      bankAccountName: json['bankAccountName']?.toString(),
      bankName: json['bankName']?.toString(),
      items: items,
      createdAt: _toDate(json['createdAt']),
      processedAt: _toDate(json['processedAt']),
    );
  }

  bool get isPending => status == 'PENDING';
  bool get isCancelled => status == 'CANCELLED';
  bool get isApproved => status == 'APPROVED';
  bool get isRejected => status == 'REJECTED';

  /// Lô làm GIẢM giá ⇒ cần hoàn tiền.
  bool get hasRefund => priceDelta < 0;

  /// Đây có phải lô nhiều người không (để UI hiển thị khác đơn lẻ).
  bool get isBatch => items.length > 1;
}

num _toNum(Object? value) {
  if (value == null) return 0;
  if (value is num) return value;
  return num.tryParse(value.toString()) ?? 0;
}

DateTime? _toDate(Object? value) {
  if (value == null) return null;
  return DateTime.tryParse(value.toString());
}
