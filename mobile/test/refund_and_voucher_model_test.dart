import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/models/gamification_model.dart';
import 'package:mobile/core/models/refund_model.dart';

void main() {
  RefundModel buildRefund({
    int id = 1,
    required String status,
    String? refundSource,
    String? approvedReason,
    num proposedAmount = 0,
    num approvedAmount = 0,
    num refundedAmount = 0,
    num? paymentAmount,
  }) {
    return RefundModel(
      id: id,
      refundCode: 'RF-$id',
      bookingId: 10,
      status: status,
      refundSource: refundSource,
      approvedReason: approvedReason,
      reasonSummary: 'Lý do test',
      reasonDetail: 'Mô tả chi tiết lý do hoàn tiền đủ dài.',
      proposedAmount: proposedAmount,
      approvedAmount: approvedAmount,
      refundedAmount: refundedAmount,
      paymentAmount: paymentAmount,
      rejectionReason: '',
    );
  }

  group('RefundModel — quyền truy cập tour & tổng hợp trạng thái', () {
    test('REJECTED / FAILED / CANCELLED KHÔNG thu hồi quyền đi tour', () {
      for (final st in const ['REJECTED', 'FAILED', 'CANCELLED']) {
        final r = buildRefund(status: st);
        expect(r.revokesTourAccess, isFalse);
        expect(summarizeRefundState([r]), RefundSummaryState.none);
      }
    });

    test('PASSENGER_CHANGE và DUPLICATE_PAYMENT KHÔNG thu hồi quyền đi tour', () {
      final pc = buildRefund(
        status: 'REFUNDED',
        refundSource: refundSourcePassengerChange,
        refundedAmount: 300000,
      );
      final dup = buildRefund(
        status: 'PENDING_REVIEW',
        refundSource: refundSourceDuplicatePayment,
        proposedAmount: 1000000,
      );
      expect(pc.revokesTourAccess, isFalse);
      expect(dup.revokesTourAccess, isFalse);
      expect(summarizeRefundState([pc, dup]), RefundSummaryState.none);
    });

    test('PENDING_REVIEW ⇒ processing, REFUNDED ⇒ resolved (hủy tour)', () {
      final pending = buildRefund(status: 'PENDING_REVIEW');
      final done = buildRefund(status: 'REFUNDED', refundedAmount: 800000);
      expect(pending.revokesTourAccess, isTrue);
      expect(done.revokesTourAccess, isTrue);
      expect(summarizeRefundState([pending]), RefundSummaryState.processing);
      expect(summarizeRefundState([done]), RefundSummaryState.resolved);
      expect(summarizeRefundState([done, pending]), RefundSummaryState.processing);
    });

    test('refundRate tính đúng 80% / 50% / 0% từ paymentAmount và 100% cho hoàn hệ thống/đổi khách', () {
      final tier80 = buildRefund(
        status: 'APPROVED',
        approvedReason: 'PERSONAL',
        approvedAmount: 800000,
        paymentAmount: 1000000,
      );
      expect(tier80.refundRatePercent, 80);

      final tier50 = buildRefund(
        status: 'APPROVED',
        approvedReason: 'PERSONAL',
        approvedAmount: 500000,
        paymentAmount: 1000000,
      );
      expect(tier50.refundRatePercent, 50);

      final tier0 = buildRefund(
        status: 'REFUNDED',
        approvedReason: 'PERSONAL',
        approvedAmount: 0,
        refundedAmount: 0,
        paymentAmount: 1000000,
      );
      expect(tier0.refundRatePercent, 0);

      final pc = buildRefund(
        status: 'REFUNDED',
        refundSource: refundSourcePassengerChange,
        refundedAmount: 400000,
      );
      expect(pc.refundRatePercent, 100);

      final lateNoCap = buildRefund(
        status: 'PENDING_REVIEW',
        refundSource: refundSourceLatePaymentNoCapacity,
        proposedAmount: 1000000,
      );
      expect(lateNoCap.refundRatePercent, 100);
    });
  });

  group('UserVoucherModel — hết hạn theo ngày lịch & partnerName', () {
    test('voucher hết hạn HÔM NAY vẫn còn hiệu lực (khớp LocalDate backend)', () {
      final now = DateTime.now();
      final todayIso =
          '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
      final voucher = UserVoucherModel.fromJson({
        'id': 1,
        'voucherTitle': 'Giảm 100k',
        'voucherCode': 'TEST100',
        'userVoucherCode': 'UV-TEST-100',
        'voucherScope': 'PARTNER',
        'partnerId': 9,
        'partnerName': 'Công ty Du lịch Hạ Long',
        'pointsSpent': 50,
        'status': 'AVAILABLE',
        'expiryDate': todayIso,
      });

      expect(voucher.isExpired, isFalse);
      expect(voucher.isUsable, isTrue);
      expect(voucher.partnerName, 'Công ty Du lịch Hạ Long');
    });

    test('voucher hết hạn HÔM QUA bị đánh dấu hết hạn', () {
      final yesterday = DateTime.now().subtract(const Duration(days: 1));
      final yIso =
          '${yesterday.year.toString().padLeft(4, '0')}-${yesterday.month.toString().padLeft(2, '0')}-${yesterday.day.toString().padLeft(2, '0')}';
      final voucher = UserVoucherModel.fromJson({
        'id': 2,
        'voucherTitle': 'Giảm 50k',
        'voucherCode': 'OLD50',
        'userVoucherCode': 'UV-OLD-50',
        'pointsSpent': 20,
        'status': 'AVAILABLE',
        'expiryDate': yIso,
      });

      expect(voucher.isExpired, isTrue);
      expect(voucher.isUsable, isFalse);
    });
  });
}
