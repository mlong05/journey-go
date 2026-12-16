/// Màn Chi Tiết Đơn (Booking Detail) — Mobile.
///
/// Hiển thị đầy đủ thông tin đơn + lịch sử thanh toán + yêu cầu hoàn tiền.
///
/// ── Luật nghiệp vụ hiển thị ──
///  • Nút "Thanh toán" chỉ hiện khi booking còn `PENDING_PAYMENT` **và** còn trong hạn 10 phút.
///  • Thẻ "Hủy chuyến & hoàn tiền" (cuối trang, không nằm ở thanh đáy) chỉ hiện
///    khi booking đã `CONFIRMED`, có payment `SUCCESS`, chưa tới ngày khởi hành và
///    chưa có yêu cầu hoàn tiền nào.
///  • Nút "Hủy đơn" chỉ hiện khi `PENDING_PAYMENT` (giải phóng slot đã giữ).
library;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/constants/app_colors.dart';
import '../../core/constants/bank_list.dart';
import '../../l10n/locale_controller.dart';
import '../common/bright.dart';
import '../common/bank_picker.dart';
import '../../core/models/booking_model.dart';
import '../../core/models/passenger_change_model.dart';
import '../../core/models/refund_model.dart';
import '../../core/models/tour_detail_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/booking_service.dart';
import '../../core/services/payment_service.dart';
import '../../core/services/payment_sync_service.dart';
import '../../core/services/refund_service.dart';
import '../../core/services/token_storage.dart';
import '../../core/services/tour_service.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/navigation.dart';
import '../tours/booking_group_sheet.dart'
    show parseBirthDateInput, normalizeIdentityNumber, isValidIdentityNumber;
import '../tours/departure_info.dart';
import '../tours/tour_detail_opener.dart';
import '../tours/tour_reviews_widgets.dart';
import 'payment_screen.dart';
import 'refund_form_screen.dart';

class BookingDetailScreen extends StatefulWidget {
  final int bookingId;
  final BookingModel? booking;

  /// Bấm nút quay lại (góc trái) ⇒ quay thẳng về TRANG CHỦ thay vì màn trước đó.
  ///
  /// ⚠️ Dùng sau khi thanh toán xong: stack lúc đó là
  /// [Trang chủ → Chi tiết tour → Đặt tour → Checkout → Chi tiết đơn]
  /// ⇒ bấm quay lại sẽ quay về màn checkout/đặt tour — không mong muốn.
  final bool popToHomeOnBack;

  const BookingDetailScreen({
    super.key,
    required this.bookingId,
    this.booking,
    this.popToHomeOnBack = false,
  });

  @override
  State<BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<BookingDetailScreen> {
  final BookingService _bookingService = BookingService();
  final PaymentService _paymentService = PaymentService();
  final RefundService _refundService = RefundService();
  final PaymentSyncService _syncService = PaymentSyncService();

  BookingModel? _booking;
  List<PaymentModel> _payments = [];
  List<RefundModel> _refunds = [];

  /// Các yêu cầu đổi hành khách của đơn (lô 1..N hành khách).
  List<PassengerChangeModel> _changes = [];

  /// Bảng giá CỦA CHÍNH TOUR này theo loại khách — hiện trong dropdown chọn
  /// loại hành khách mới (khách cần biết giá trước khi gửi yêu cầu).
  List<TourGuestPrice> _tourPrices = [];

  /// Hành khách đang được chọn để đổi (lô) — id hành khách.
  final Set<int> _selectedForChange = <int>{};

  /// Dữ liệu hành khách mới, theo id hành khách cũ.
  final Map<int, _ChangeItemDraft> _changeDrafts = <int, _ChangeItemDraft>{};

  /// Lý do thay đổi (áp dụng cho cả lô).
  final TextEditingController _changeReasonCtrl = TextEditingController();

  /// Tài khoản ngân hàng nhận tiền hoàn (áp dụng cho cả lô).
  final TextEditingController _bankNumberCtrl = TextEditingController();
  final TextEditingController _bankOwnerCtrl = TextEditingController();

  /// Tên ngân hàng — chọn từ dropdown danh sách ngân hàng Việt Nam.
  String _bankName = '';

  /// Tên ngân hàng tự nhập — dùng khi chọn "Khác" trong dropdown.
  final TextEditingController _bankOtherCtrl = TextEditingController();

  /// Id người đang đăng nhập — dùng để biết mình có phải người đặt tour không.
  int? _myUserId;

  /// Email người đang đăng nhập — dùng để tìm hành khách của MÌNH trong đơn
  /// (người được mời chưa xác nhận ⇒ chỉ xem trước).
  String? _myUserEmail;

  bool _loading = true;
  bool _busy = false;
  String _error = '';

  /// Đang kiểm tra lại giao dịch nào (paymentId) — để disable nút tương ứng.
  final Set<int> _checking = <int>{};

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _changeReasonCtrl.dispose();
    _bankNumberCtrl.dispose();
    _bankOwnerCtrl.dispose();
    _bankOtherCtrl.dispose();
    for (final d in _changeDrafts.values) {
      d.nameCtrl.dispose();
      d.birthDateCtrl.dispose();
      d.emailCtrl.dispose();
      d.identityCtrl.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = '';
    });

    try {
      final myUser = await TokenStorage.getUser();
      if (!mounted) return;
      _myUserId = myUser?.id;
      _myUserEmail = myUser?.email;

      // ⚠️ LUÔN đọc booking từ server — KHÔNG dùng `widget.booking` (bản cache
      // truyền vào).
      //
      // ── Vì sao? ──
      // `widget.booking` là ẢNH CHỤP tại thời điểm màn được mở. Sau khi khách
      // thanh toán (hoặc admin duyệt hoàn tiền), trạng thái đã thay đổi trên
      // server nhưng bản cache vẫn là `PENDING_PAYMENT` ⇒ màn chi tiết hiện
      // "Chờ thanh toán" cho một đơn ĐÃ thanh toán thành công.
      //
      // ⇒ Luôn gọi API ⇒ trạng thái luôn khớp với server.
      final booking = await _bookingService.getBookingById(widget.bookingId);
      final payments = await _paymentService.getPaymentsByBooking(widget.bookingId);

      // Lấy yêu cầu hoàn tiền theo BOOKING (gộp mọi payment) — kèm nhật ký kiểm
      // toán đầy đủ để hiển thị lịch sử xử lý theo thứ tự thời gian.
      List<RefundModel> refunds = const [];
      try {
        refunds = await _refundService.getRefundsByBooking(widget.bookingId);
      } on ApiException {
        // Bỏ qua lỗi — không chặn việc hiển thị đơn.
      }

      // ⚠️ Yêu cầu đổi hành khách — lỗi ở đây KHÔNG được chặn việc xem đơn.
      List<PassengerChangeModel> changes = const [];
      try {
        changes = await _bookingService.getPassengerChanges(widget.bookingId);
      } on ApiException {
        // Bỏ qua lỗi.
      }

      // Bảng giá của tour (theo loại khách) — lỗi ở đây KHÔNG chặn việc xem đơn.
      List<TourGuestPrice> tourPrices = const [];
      try {
        final detail = await TourService().getPublicDetail(booking.tourId);
        tourPrices = detail.prices;
      } on ApiException {
        // Bỏ qua lỗi.
      }

      if (!mounted) return;
      setState(() {
        _booking = booking;
        _payments = payments;
        _refunds = refunds.where((r) => r.bookingId == widget.bookingId).toList();
        _changes = changes;
        _tourPrices = tourPrices;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = context.l10n.bdLoadFailed;
        _loading = false;
      });
    }
  }

  // ── Điều kiện hiển thị ────────────────────────────────────────────────────
  List<PaymentModel> get _successfulPayments =>
      _payments.where((p) => p.isSuccess).toList();

  PaymentModel? get _unrefundedDuplicatePayment {
    for (final p in _successfulPayments) {
      if (!p.duplicatePayment) continue;
      final alreadyRequested = _refunds.any(
        (r) => r.paymentId == p.id && (r.isInProgress || r.isRefunded),
      );
      if (!alreadyRequested) return p;
    }
    return null;
  }

  PaymentModel? get _successfulPayment {
    for (final p in _payments) {
      if (p.isSuccess) return p;
    }
    return null;
  }

  /// Đơn còn ở trạng thái ĐÃ MUA (`CONFIRMED`), không dính yêu cầu hoàn hủy tour
  /// và còn TRƯỚC ngày trải nghiệm (UTC+7).
  ///
  /// Đây là điều kiện bắt buộc để thao tác:
  ///   • Gửi lời mời tham gia tour
  ///   • Yêu cầu đổi hành khách
  ///   • Yêu cầu hoàn tiền
  bool _canModifyBeforeTrip(BookingModel booking) =>
      booking.isConfirmed && !_hasOpenRefund && booking.isTourLocked;

  /// Đã có yêu cầu hoàn tiền nào (chặn tạo yêu cầu mới) cho đơn này chưa.
  ///
  /// ⚠️ Mỗi giao dịch chỉ có tối đa MỘT yêu cầu hoàn tiền đang xử lý hoặc đã hoàn
  /// tất (backend cũng chặn) ⇒ sau khi gửi, KHÔNG hiển thị lại nút "Yêu cầu hoàn
  /// tiền" cho đơn đó.
  ///
  /// ⚠️ (BUG-REF-01) Yêu cầu hoàn do ĐỔI HÀNH KHÁCH chỉ hoàn phần chênh lệch giá,
  /// khách VẪN đi tour ⇒ KHÔNG chặn khách gửi yêu cầu hủy tour (hoàn toàn bộ).
  bool get _hasOpenRefund => _refunds.any((r) => r.revokesTourAccess);

  bool get _canRequestRefund {
    final booking = _booking;
    if (booking == null) return false;
    // ⚠️ BUG-BIZ-06: người được mời (chưa xác nhận) không được yêu cầu hoàn tiền.
    if (_isPreviewOnly) return false;
    if (_unrefundedDuplicatePayment != null) return true;
    if (!_canModifyBeforeTrip(booking)) return false;
    if (_successfulPayment == null) return false;
    return true;
  }

  // ── Hành động ────────────────────────────────────────────────────────────

  /// Kiểm tra lại kết quả một giao dịch đang "kẹt" (PENDING / PROCESSING).
  ///
  /// ── Vì sao cần? ──
  /// Giao dịch có thể kẹt ở PROCESSING dù khách ĐÃ thanh toán thành công, khi:
  /// IPN không tới (tunnel chết), app bị kill nên deep link không mở được, hoặc
  /// request gửi lên backend bị từ chối. Khi đó nút "Thanh toán" vẫn hiện và bấm
  /// vào sẽ báo "chưa xác minh được kết quả giao dịch trước".
  ///
  /// ⇒ Cho khách một nút "Kiểm tra lại" để tự đồng bộ lại trạng thái ngay tại chỗ,
  /// thay vì phải chờ tác vụ nền hoặc liên hệ hỗ trợ.
  Future<void> _recheckPayment(PaymentModel payment) async {
    if (_checking.contains(payment.id)) return;
    setState(() => _checking.add(payment.id));

    try {
      final result = await _syncService.sync(payment.id);
      if (!mounted) return;

      if (result.isSuccess) {
        await _load();
        if (!mounted) return;
        _showToast(
          context.l10n.bdPaymentConfirmedToast,
          icon: Icons.check_circle_rounded,
          color: AppCultureColors.heritageJade,
        );
        return;
      }

      // isFinal = đã có kết quả cuối nhưng KHÔNG thành công (thất bại / khách hủy).
      if (result.isFinal) {
        await _load();
        if (!mounted) return;
        // Giao dịch bị THAY THẾ ⇒ không phải lỗi — đơn đã được thanh toán bởi
        // giao dịch khác ⇒ hiện thông báo trung tính (không đỏ báo lỗi).
        final superseded = result.payment?.isSuperseded == true;
        _showToast(
          result.message.isNotEmpty
              ? result.message
              : superseded
                  ? context.l10n.paySuperseded
                  : context.l10n.bdTxnFailedConfirmed,
          icon: superseded
              ? Icons.swap_horiz_rounded
              : Icons.cancel_rounded,
          color: superseded
              ? AppCultureColors.textMuted
              : AppCultureColors.error,
        );
        return;
      }

      // Chưa xác minh được ⇒ vẫn còn thời gian thanh toán thì cho thử lại.
      _showToast(
        result.message.isNotEmpty
            ? result.message
            : context.l10n.bdUnverified,
        icon: Icons.info_rounded,
        color: AppCultureColors.warning,
      );
    } catch (_) {
      if (!mounted) return;
      _showToast(
        context.l10n.payStatusCheckFailed,
        icon: Icons.info_rounded,
        color: AppCultureColors.warning,
      );
    } finally {
      if (mounted) setState(() => _checking.remove(payment.id));
    }
  }

  /// Hiện thông báo nhỏ ở đáy màn hình.
  void _showToast(String message, {required IconData icon, required Color color}) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 4),
          backgroundColor: color,
          content: Row(
            children: [
              Icon(icon, size: 18, color: Colors.white),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  message,
                  style: const TextStyle(
                      color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      );
  }

  Future<void> _openPayment() async {
    final booking = _booking;
    if (booking == null) return;
    final result = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => PaymentScreen(bookingId: booking.id, booking: booking),
      ),
    );
    if (result == true) {
      _load();
    }
  }

  bool _hasBlockingRefundForPayment(PaymentModel p) => _refunds.any(
        (r) =>
            r.paymentId == p.id &&
            !r.isPassengerChange &&
            (r.isInProgress || r.isRefunded),
      );

  Future<void> _openRefundForm() async {
    final booking = _booking;
    final eligiblePayments = _successfulPayments.where((p) {
      if (_hasBlockingRefundForPayment(p)) return false;
      if (p.duplicatePayment) return true;
      if (booking != null && booking.isExpired) return true;
      return booking != null && _canModifyBeforeTrip(booking);
    }).toList();
    if (eligiblePayments.isEmpty) return;

    PaymentModel? payment;
    if (eligiblePayments.length == 1) {
      payment = eligiblePayments.first;
    } else {
      payment = await showDialog<PaymentModel>(
        context: context,
        builder: (ctx) => SimpleDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: const Text(
            'Chọn giao dịch cần hoàn tiền',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          children: eligiblePayments.map((p) {
            final label = p.txnRef?.isNotEmpty == true ? p.txnRef! : '#${p.id}';
            final tag = p.duplicatePayment ? ' (Thanh toán trùng)' : '';
            return SimpleDialogOption(
              onPressed: () => Navigator.of(ctx).pop(p),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Text(
                  '$label · ${p.formattedAmount}$tag',
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                ),
              ),
            );
          }).toList(),
        ),
      );
    }
    if (payment == null || !mounted) return;
    final selected = payment;
    final created = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => RefundFormScreen(
          paymentId: selected.id,
          booking: _booking,
          amount: selected.amount,
        ),
      ),
    );
    if (created == true) {
      _load();
    }
  }

  Future<void> _cancelBooking() async {
    final booking = _booking;
    if (booking == null) return;

    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) {
        final controller = TextEditingController();
        return AlertDialog(
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
          title: Text(
            ctx.l10n.bdCancelTitle,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                ctx.l10n.bdCancelMessage,
                style: const TextStyle(fontSize: 13, height: 1.4),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: controller,
                maxLines: 3,
                decoration: InputDecoration(
                  hintText: ctx.l10n.bdCancelReasonHint,
                  border: const OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: Text(ctx.l10n.bdKeepBooking),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
              style: FilledButton.styleFrom(
                backgroundColor: AppCultureColors.error,
              ),
              child: Text(ctx.l10n.coCancelBooking),
            ),
          ],
        );
      },
    );

    if (reason == null) return;

    setState(() => _busy = true);
    try {
      await _bookingService.cancelBooking(booking.id, reason: reason.isEmpty ? null : reason);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.l10n.bdCancelledToast),
          behavior: SnackBarBehavior.floating,
        ),
      );
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
          backgroundColor: AppCultureColors.error,
        ),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.l10n.bdCancelFailed),
          behavior: SnackBarBehavior.floating,
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !widget.popToHomeOnBack,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && widget.popToHomeOnBack) {
          returnToHome(context);
        }
      },
      child: Scaffold(
      backgroundColor: AppCultureColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded,
              size: 18, color: AppCultureColors.textDark),
          onPressed: () {
            if (widget.popToHomeOnBack) {
              // Sau khi thanh toán ⇒ quay thẳng về Trang chủ (không quay lại
              // màn đặt tour / checkout đã hoàn tất).
              returnToHome(context);
              return;
            }
            Navigator.of(context).pop(true);
          },
        ),
        title: Text(
          context.l10n.bdTitle,
          style: const TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w800,
            color: AppCultureColors.textDark,
          ),
        ),
      ),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(
                  color: AppCultureColors.heritageJade),
            )
          : _error.isNotEmpty && _booking == null
              ? _buildErrorState()
              : _buildContent(),
      bottomNavigationBar: _buildBottomBar(),
      ),
    );
  }

  Widget _buildErrorState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.error_outline_rounded,
                size: 46, color: AppCultureColors.error),
            const SizedBox(height: 12),
            Text(
              _error,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: AppCultureColors.textMuted),
            ),
            const SizedBox(height: 18),
            ElevatedButton.icon(
              onPressed: _load,
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: Text(context.l10n.commonRetry),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppCultureColors.heritageJade,
                foregroundColor: Colors.white,
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget? _buildBottomBar() {
    final booking = _booking;
    if (booking == null || _loading) return null;

    // ⚠️ BUG-BIZ-06: người được mời CHƯA xác nhận chỉ được XEM trước ⇒ không
    // cho thanh toán / hủy (backend sẽ trả 403).
    if (_isPreviewOnly) return null;

    final canPay = booking.isPendingPayment && booking.isPaymentWindowOpen;
    final canCancel = booking.isPendingPayment;

    // Thanh đáy chỉ dành cho đơn đang chờ thanh toán. "Yêu cầu hoàn tiền" nằm ở
    // thẻ cuối trang (_buildRefundEntryCard) — không nhắc hoàn tiền ngay sau khi
    // khách vừa thanh toán xong.
    if (!canPay && !canCancel) return null;

    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: AppCultureColors.border)),
        ),
        child: Row(
          children: [
            if (canCancel)
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _busy ? null : _cancelBooking,
                  icon: const Icon(Icons.close_rounded, size: 18),
                  label: Text(context.l10n.coCancelBooking),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppCultureColors.error,
                    side: const BorderSide(color: AppCultureColors.error),
                    minimumSize: const Size(0, 48),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                ),
              ),
            if (canCancel && canPay) const SizedBox(width: 10),
            if (canPay)
              Expanded(
                flex: 2,
                child: FilledButton.icon(
                  onPressed: _busy ? null : _openPayment,
                  icon: const Icon(Icons.account_balance_wallet_rounded, size: 19),
                  label: Text(
                    context.l10n.coPayAmount(booking.formattedTotal),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppCultureColors.heritageJade,
                    minimumSize: const Size(0, 48),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildContent() {
    final booking = _booking!;

    return RefreshIndicator(
      color: AppCultureColors.heritageJade,
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        _buildHeroHeader(booking),
        const SizedBox(height: 14),
        if (_isPreviewOnly) _buildPreviewNotice(),
        _buildStatusTimeline(booking),
        if (_showDepartureInfo(booking)) ...[
          const SizedBox(height: 14),
          _buildDepartureCard(booking),
        ],
        const SizedBox(height: 14),
        _buildPassengersCard(booking),
        if (_showPassengerChangeCard(booking)) ...[
          const SizedBox(height: 14),
          _buildPassengerChangeCard(booking),
        ],
        const SizedBox(height: 14),
        _buildOrderInfoCard(booking),
        const SizedBox(height: 14),
        _buildPaymentCard(),
        if (_canRequestRefund) ...[
          const SizedBox(height: 14),
          _buildRefundEntryCard(booking),
        ],
        if (_refunds.isNotEmpty) ...[
          const SizedBox(height: 14),
          _buildRefundStatusBanner(),
          const SizedBox(height: 14),
          _buildRefundCard(),
          const SizedBox(height: 14),
          _buildAuditHistoryCard(),
        ],
        if (!_hasOpenRefund &&
            (booking.isCompleted || (booking.isConfirmed && !booking.isExperienceExpired))) ...[
          const SizedBox(height: 14),
          BookingReviewCard(bookingId: booking.id),
        ],
      ],
      ),
    );
  }

  // ── Hero: mã đơn + trạng thái + tổng tiền ────────────────────────────────
  /// Thẻ hero sáng: nền trắng → ngọc nhạt, chữ màu mực, tổng tiền màu xanh ngọc đậm.
  Widget _buildHeroHeader(BookingModel booking) {
    final tone = _statusTone(booking);
    final l10n = context.l10n;
    const eyebrow = TextStyle(
      fontSize: 11.5,
      fontWeight: FontWeight.w700,
      letterSpacing: 1.0,
      color: AppCultureColors.textMuted,
    );

    return BrightHeroCard(
      tone: AppTone.jade,
      radius: 22,
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Text(l10n.bdEyebrowCode, style: eyebrow),
              _buildStatusBadge(booking),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            booking.bookingCode.isEmpty ? '#${booking.id}' : booking.bookingCode,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.4,
              color: AppCultureColors.textDark,
            ),
          ),
          const SizedBox(height: 14),
          Text(
            booking.tourTitle.isEmpty ? l10n.payTourFallback : booking.tourTitle,
            style: const TextStyle(
              fontSize: 17,
              height: 1.3,
              fontWeight: FontWeight.w800,
              color: AppCultureColors.textDark,
            ),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: AppCultureColors.surface,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppTone.jade.soft),
            ),
            child: Row(
              children: [
                const IconTile(icon: Icons.event_available_rounded, tone: AppTone.jade, size: 28),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    booking.formattedExperienceDate.isEmpty
                        ? l10n.bdNoExperienceDate
                        : l10n.tdExperienceDate(booking.formattedExperienceDate),
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l10n.bdEyebrowTotal, style: eyebrow),
              const SizedBox(height: 3),
              Text(
                booking.formattedTotal,
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: AppCultureColors.jadeDark,
                  letterSpacing: -0.3,
                ),
              ),
            ],
          ),
          if (tone.statusHint.isNotEmpty) ...[
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(tone.icon, size: 16, color: tone.fg),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    tone.statusHint,
                    style: const TextStyle(
                      fontSize: 12.5,
                      height: 1.4,
                      fontWeight: FontWeight.w500,
                      color: AppCultureColors.textMuted,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  // ── Timeline trạng thái ──────────────────────────────────────────────────
  Widget _buildStatusTimeline(BookingModel booking) {
    // ⚠️ Đơn đã hủy / hết hạn ⇒ các bước sau KHÔNG còn là "chờ" nữa mà là
    // "không thực hiện" (chỗ đã được trả lại) ⇒ hiện đúng sự thật.
    final closed = booking.isCancelled || booking.isExpired;
    final cancelled = booking.isCancelled;
    final l10n = context.l10n;

    final steps = <_StatusStep>[
      _StatusStep(
        l10n.bdStepBooked,
        booking.formattedCreatedAt.isEmpty
            ? l10n.bdStepBookedCreated
            : booking.formattedCreatedAt,
        done: true,
      ),
      _StatusStep(
        l10n.bdStepPayment,
        booking.paidAt != null ? booking.formattedPaidAt : l10n.bdStepNotPaid,
        done: booking.paidAt != null,
        active: booking.paidAt == null && booking.isPendingPayment,
      ),
      _StatusStep(
        l10n.bdStepConfirmed,
        booking.confirmedAt != null
            ? formatDateTimeVn(booking.confirmedAt)
            : closed
                // Đơn chưa từng được xác nhận ⇒ chỗ đã được trả lại.
                ? (cancelled ? l10n.mbBookingCancelled : l10n.mbBookingExpired)
                : l10n.statusPendingPayment,
        done: booking.confirmedAt != null,
        active: !closed && booking.paidAt != null && booking.confirmedAt == null,
      ),
      _StatusStep(
        l10n.bdStepCompleted,
        booking.completedAt != null
            ? formatDateTimeVn(booking.completedAt)
            : closed
                ? l10n.bdStepNotDone
                : l10n.bdStepNotExperienced,
        done: booking.completedAt != null,
        active: booking.isConfirmed,
      ),
    ];

    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(icon: Icons.timeline_rounded, text: l10n.bdProgressTitle),
          const SizedBox(height: 14),
          ...steps.asMap().entries.map((e) {
            final isLast = e.key == steps.length - 1;
            return _buildStatusStep(e.value, isLast);
          }),
          if (booking.isPendingPayment && booking.isPaymentWindowOpen) ...[
            const SizedBox(height: 4),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppCultureColors.rewardBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                children: [
                  const Icon(Icons.timer_outlined,
                      size: 16, color: AppCultureColors.rewardText),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l10n.bdCountdownHint(booking.countdownText),
                      style: const TextStyle(
                        fontSize: 12,
                        height: 1.35,
                        color: AppCultureColors.rewardText,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildStatusStep(_StatusStep step, bool isLast) {
    Color circleColor;
    if (step.done) {
      circleColor = AppCultureColors.heritageJade;
    } else if (step.active) {
      circleColor = AppCultureColors.warning;
    } else {
      circleColor = AppCultureColors.surfaceSubtle;
    }

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 26,
            child: Column(
              children: [
                Container(
                  width: 20,
                  height: 20,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: circleColor,
                    shape: BoxShape.circle,
                  ),
                  child: step.done
                      ? const Icon(Icons.check_rounded, size: 12, color: Colors.white)
                      : step.active
                          ? const SizedBox(
                              width: 8,
                              height: 8,
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  shape: BoxShape.circle,
                                ),
                              ),
                            )
                          : null,
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(vertical: 3),
                      color: step.done
                          ? AppCultureColors.jadeLight
                          : AppCultureColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    step.title,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: step.done || step.active
                          ? AppCultureColors.textDark
                          : AppCultureColors.textMuted,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    step.subtitle,
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppCultureColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ── Thông tin đơn ───────────────────────────────────────────────────────
  /// Thông tin khởi hành chỉ hữu ích khi đơn còn hiệu lực (đang giữ chỗ / đã xác nhận, chưa hoàn tiền, chưa quá ngày).
  ///
  /// ⚠️ (BUG-REF-01) Yêu cầu hoàn do ĐỔI HÀNH KHÁCH không làm mất hiệu lực đơn
  /// ⇒ đơn vẫn phải hiện thông tin giờ khởi hành / điểm tập trung / giờ đón.
  bool _showDepartureInfo(BookingModel booking) =>
      (booking.status == BookingStatus.confirmed || booking.status == BookingStatus.pendingPayment) &&
      !booking.isExperienceExpired &&
      !_refunds.any((r) => r.revokesTourAccess) &&
      DepartureInfoList.hasAny(
          booking.departureTime, booking.meetingPoint, booking.pickupInfo, booking.transportation);

  Widget _buildDepartureCard(BookingModel booking) {
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(icon: Icons.directions_bus_rounded, text: context.l10n.bdDepartureTitle),
          const SizedBox(height: 12),
          DepartureInfoList(
            departureTime: booking.departureTime,
            meetingPoint: booking.meetingPoint,
            pickupInfo: booking.pickupInfo,
            transportation: booking.transportation,
          ),
        ],
      ),
    );
  }

  Widget _buildOrderInfoCard(BookingModel booking) {
    final l10n = context.l10n;
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(icon: Icons.receipt_long_rounded, text: l10n.bdOrderInfoTitle),
          const SizedBox(height: 12),
          _buildInfoRow(
            l10n.bdRowCode,
            booking.bookingCode.isEmpty ? '#${booking.id}' : booking.bookingCode,
          ),
          _buildInfoRow(l10n.bdRowTour, booking.tourTitle.isEmpty ? '—' : booking.tourTitle),
          _buildInfoRow(l10n.payExperienceDate,
              booking.formattedExperienceDate.isEmpty
                  ? '—'
                  : booking.formattedExperienceDate),
          // Chỉ giữ mốc thời gian có ích theo trạng thái (giờ giao dịch chi tiết đã có ở
          // "Lịch sử thanh toán"; xác nhận diễn ra ngay khi thanh toán nên không lặp lại):
          //  • Chờ thanh toán: Đặt lúc + Hạn thanh toán
          //  • Đã thanh toán:  Thanh toán lúc (+ Hoàn thành)
          //  • Hủy / hết hạn:  Đặt lúc
          if (booking.isPaid && (booking.paidAt ?? booking.confirmedAt) != null)
            _buildInfoRow(l10n.bdRowPaidAt,
                formatDateTimeVn(booking.paidAt ?? booking.confirmedAt))
          else
            _buildInfoRow(l10n.bdRowBookedAt, booking.formattedCreatedAt),
          if (booking.isPendingPayment && booking.paymentDeadline != null)
            _buildInfoRow(l10n.bdRowDeadline,
                formatDateTimeVn(booking.paymentDeadline)),
          if (booking.completedAt != null)
            _buildInfoRow(
                l10n.bdStepCompleted, formatDateTimeVn(booking.completedAt)),
          if (booking.cancellationReason != null &&
              booking.cancellationReason!.isNotEmpty)
            _buildInfoRow(l10n.bdRowCancelReason, booking.cancellationReason!),
          if (booking.note != null && booking.note!.isNotEmpty)
            _buildInfoRow('Ghi chú cho đối tác', booking.note!),
          const SizedBox(height: 4),
          const Divider(height: 16, color: AppCultureColors.borderLight),
          if (booking.appliedVoucherCode != null &&
              booking.appliedVoucherCode!.isNotEmpty)
            _buildInfoRow('Mã voucher', booking.appliedVoucherCode!),
          if (booking.discountAmount > 0)
            _buildInfoRow(
              'Giảm giá voucher',
              '-${formatVndAmount(booking.discountAmount)}',
              valueColor: AppCultureColors.price,
            ),
          // ⚠️ (BUG-REF-01) Khách đổi hành khách (giảm giá) vẫn ĐI TOUR ⇒
          // `totalAmount` là số tiền đã chốt khi thanh toán, KHÔNG đổi. Số tiền
          // THỰC TRẢ = totalAmount − phần đã hoàn do đổi hành khách.
          if (booking.hasPassengerChangeRefund)
            _buildInfoRow(
              l10n.bdPassengerChangeRefund,
              '-${formatVndAmount(booking.passengerChangeRefundAmount)}',
              valueColor: AppCultureColors.price,
            ),
          _buildInfoRow(
            booking.hasPassengerChangeRefund
                ? l10n.bdNetAmountPaid
                : l10n.tdTotalPayment,
            formatVndAmount(booking.effectiveAmount),
            bold: true,
          ),
        ],
      ),
    );
  }

  // ── Hành khách trong nhóm + Mời tham gia ─────────────────────────────────

  /// Người đang xem có phải NGƯỜI ĐẶT TOUR (Booking Customer) không.
  ///
  /// ⚠️ Hành khách được mời KHÔNG được quyền gửi lời mời / quản lý nhóm.
  bool get _isBookingCustomer {
    final booking = _booking;
    if (booking == null) return false;
    final myId = _myUserId;
    if (myId != null && booking.touristId != null) return myId == booking.touristId;
    // Dự phòng: booking không có touristId ⇒ coi như người đặt khi chính họ đặt.
    return booking.passengers.any((p) => p.bookingCustomer);
  }

  /// ⚠️ BUG-BIZ-06: người được mời CHƯA xác nhận lời mời đang xem TRƯỚC ⇒ chỉ
  /// được XEM thông tin tour (read-only), KHÔNG thanh toán / hủy / hoàn tiền /
  /// chat (backend sẽ trả 403).
  ///
  /// <p>Sau khi ĐÃ xác nhận lời mời ⇒ hành khách đã tham gia ⇒ không còn ở
  /// chế độ xem trước.
  bool get _isPreviewOnly {
    final booking = _booking;
    if (booking == null || _isBookingCustomer) return false;
    final myEmail = (_myUserEmail ?? '').trim().toLowerCase();
    if (myEmail.isEmpty) return true;
    final mine = booking.passengers
        .where((p) => (p.email ?? '').trim().toLowerCase() == myEmail)
        .firstOrNull;
    if (mine == null) return true;
    return !mine.invitationAccepted;
  }

  /// Banner nhắc người được mời (chưa xác nhận) xác nhận lời mời.
  Widget _buildPreviewNotice() {
    final booking = _booking;
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFEDE9FE),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFC4B5FD)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.person_add_alt_1_rounded,
                  size: 18, color: Color(0xFF6D28D9)),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  context.l10n.invPreviewNotice,
                  style: const TextStyle(
                    fontSize: 12.5,
                    height: 1.4,
                    color: Color(0xFF4C1D95),
                  ),
                ),
              ),
            ],
          ),
          // ⚠️ BUG-BIZ-06: xem thông tin tour ở chế độ CHỈ XEM (không đặt tour được).
          if (booking != null) ...[
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () => openTourDetailScreen(
                context,
                tourId: booking.tourId,
                bookedBooking: booking,
              ),
              icon: const Icon(Icons.map_outlined, size: 18),
              label: Text(
                context.l10n.bdViewTourDetail,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF6D28D9),
                side: const BorderSide(color: Color(0xFFC4B5FD)),
                minimumSize: const Size.fromHeight(44),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Card "Hành khách trong nhóm" — hiển thị số người tham gia + nút "Mời tham gia".
  Widget _buildPassengersCard(BookingModel booking) {
    final passengers = booking.passengers;
    if (passengers.isEmpty) return const SizedBox.shrink();

    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _CardTitle(
                  icon: Icons.groups_rounded, text: context.l10n.bdPassengersTitle),
              const Spacer(),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  color: AppCultureColors.oceanLight,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  context.l10n.bdPeopleCount(passengers.length),
                  style: const TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.oceanDark,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            context.l10n.bdPassengersHint,
            style: const TextStyle(
                fontSize: 11.5, color: AppCultureColors.textMuted),
          ),
          const SizedBox(height: 12),
          for (var i = 0; i < passengers.length; i++) ...[
            _buildPassengerRow(booking, passengers[i]),
            if (i < passengers.length - 1)
              const Divider(height: 18, color: AppCultureColors.borderLight),
          ],
          if (_isBookingCustomer &&
              _canModifyBeforeTrip(booking) &&
              passengers.any((p) =>
                  p.emailRequired && (p.canBeInvited || p.invitationExpired)))
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppCultureColors.jadeLight.withValues(alpha: 0.55),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.mark_email_read_outlined,
                        size: 16, color: AppCultureColors.jadeDark),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        context.l10n.bdInviteHint,
                        style: const TextStyle(
                          fontSize: 11.5,
                          height: 1.4,
                          color: AppCultureColors.jadeDark,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildPassengerRow(BookingModel booking, BookingPassengerModel p) {
    final masked = !p.personalInfoVisible;
    // ⚠️ CHỈ NGƯỜI LỚN được mời (kể cả gửi lại lời mời đã hết hạn).
    // Trẻ em / Trẻ nhỏ / Em bé không tự tạo tài khoản được ⇒ không có tài
    // khoản để xác nhận lời mời ⇒ không hiện nút "Mời tham gia".
    final isInvitable = p.emailRequired;
    final canInvite = _isBookingCustomer &&
        _canModifyBeforeTrip(booking) &&
        isInvitable &&
        (p.canBeInvited || p.invitationExpired);

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: p.bookingCustomer
                ? AppCultureColors.jadeLight
                : AppCultureColors.surfaceSubtle,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(
            p.hasAccount
                ? Icons.verified_user_rounded
                : Icons.person_outline_rounded,
            size: 17,
            color: p.bookingCustomer
                ? AppCultureColors.jadeDark
                : AppCultureColors.textMuted,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Flexible(
                    child: Text(
                      p.fullName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                  ),
                  if (p.bookingCustomer) ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: AppCultureColors.jadeLight,
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        context.l10n.bdBookerTag,
                        style: const TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: AppCultureColors.jadeDark,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 3),
              Text(
                _passengerSubtitle(p, masked),
                style: const TextStyle(
                    fontSize: 11.5, color: AppCultureColors.textMuted),
              ),
              if (p.invitationLabel.isNotEmpty) ...[
                const SizedBox(height: 5),
                _invitationTag(p),
              ],
              if (canInvite) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _invitePassenger(booking, p),
                  icon: const Icon(Icons.mail_outline_rounded, size: 15),
                  label: Text(p.invitationExpired ? context.l10n.bdResendInvite : context.l10n.bdInvite),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppCultureColors.heritageJade,
                    side: const BorderSide(color: AppCultureColors.heritageJade),
                    minimumSize: const Size(0, 34),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    textStyle: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w700),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  // ── Yêu cầu đổi hành khách (lô 1..N) ──────────────────────────────────

  /// Chỉ hiện thẻ "Yêu cầu đổi hành khách" khi là người đặt tour VÀ
  /// (đơn còn được thao tác trước ngày trải nghiệm HOẶC đã có lịch sử đổi).
  bool _showPassengerChangeCard(BookingModel booking) {
    if (!_isBookingCustomer) return false;
    return _canModifyBeforeTrip(booking) || _changes.isNotEmpty;
  }

  /// Card "Yêu cầu đổi hành khách" — chọn nhiều hành khách, gửi 1 yêu cầu.
  Widget _buildPassengerChangeCard(BookingModel booking) {
    final passengers = booking.passengers
        .where((p) => p.isActive && !p.bookingCustomer)
        .toList();

    // Không phải người đặt ⇒ không được gửi yêu cầu thay đổi.
    if (!_isBookingCustomer) return const SizedBox.shrink();

    final canChange = _canModifyBeforeTrip(booking);
    if (!canChange && _changes.isEmpty) return const SizedBox.shrink();

    final l10n = context.l10n;
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(
              icon: Icons.swap_horiz_rounded, text: l10n.bdChangeTitle),
          if (canChange) ...[
            const SizedBox(height: 4),
            Text(
              l10n.bdChangeHint,
              style: const TextStyle(
                  fontSize: 11.5, height: 1.4, color: AppCultureColors.textMuted),
            ),
            const SizedBox(height: 12),
            if (passengers.isEmpty)
              Text(
                l10n.bdPassengersHint,
                style: const TextStyle(
                    fontSize: 12.5, color: AppCultureColors.textMuted),
              )
            else
              ...passengers.map((p) => _buildChangeSelectRow(p)),
            if (_selectedForChange.isNotEmpty) ...[
              const SizedBox(height: 12),
              _buildChangeBatchForm(),
            ],
          ],
          if (_changes.isNotEmpty) ...[
            if (canChange) ...[
              const SizedBox(height: 14),
              const Divider(color: AppCultureColors.borderLight),
            ],
            const SizedBox(height: 10),
            Text(
              l10n.bdChangeHistoryTitle,
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w800,
                color: AppCultureColors.textDark,
              ),
            ),
            const SizedBox(height: 8),
            ..._changes.map(_buildChangeHistoryRow),
          ],
        ],
      ),
    );
  }

  /// Hàng chọn/bỏ chọn một hành khách cho lô đổi.
  Widget _buildChangeSelectRow(BookingPassengerModel p) {
    final selected = _selectedForChange.contains(p.id);
    final l10n = context.l10n;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        children: [
          Expanded(
            child: Text(
              p.fullName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppCultureColors.textDark,
              ),
            ),
          ),
          const SizedBox(width: 8),
          OutlinedButton(
            onPressed: _busy ? null : () => _toggleChangeSelection(p.id),
            style: OutlinedButton.styleFrom(
              foregroundColor: selected
                  ? AppCultureColors.heritageJade
                  : AppCultureColors.textMuted,
              side: BorderSide(
                color: selected
                    ? AppCultureColors.heritageJade
                    : AppCultureColors.border,
              ),
              minimumSize: const Size(0, 32),
              padding: const EdgeInsets.symmetric(horizontal: 10),
              textStyle:
                  const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            child: Text(
              selected ? l10n.bdChangeUnselectBtn : l10n.bdChangeSelectBtn,
            ),
          ),
        ],
      ),
    );
  }

  /// Form nhập thông tin hành khách mới + tài khoản ngân hàng cho CẢ LÔ.
  Widget _buildChangeBatchForm() {
    final l10n = context.l10n;
    final ids = _selectedForChange.toList();
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppCultureColors.jadeLight.withValues(alpha: 0.45),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  l10n.bdChangeBatchTitle(ids.length),
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: AppCultureColors.textDark,
                  ),
                ),
              ),
              TextButton(
                onPressed: _busy ? null : _clearChangeSelection,
                child: Text(
                  l10n.bdChangeClearBtn,
                  style: const TextStyle(fontSize: 11.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          // ── Bảng giá CỦA TOUR này theo loại khách (khách biết giá trước khi gửi) ──
          if (_tourPrices.isNotEmpty) ...[
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppCultureColors.surface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppCultureColors.borderLight),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.bdChangeTourPricesTitle,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  const SizedBox(height: 6),
                  for (final p in _tourPrices)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              p.localizedLabel(l10n).isEmpty
                                  ? p.guestType
                                  : p.localizedLabel(l10n),
                              style: const TextStyle(
                                  fontSize: 11.5, color: AppCultureColors.textMuted),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          Text(
                            p.formattedPrice,
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: AppCultureColors.textDark,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
          for (final id in ids) ...[
            _buildChangeDraftFields(id),
            const SizedBox(height: 10),
          ],
          _field(_changeReasonCtrl, l10n.bdChangeReason, maxLines: 2),
          const SizedBox(height: 10),
          // ── Chính sách hoàn tiền khi đổi hành khách ──
          // Đổi sang loại rẻ hơn ⇒ phần chênh lệch được hoàn theo đúng luồng
          // hoàn tiền hiện tại (gốc = chênh lệch, mốc = lúc khách gửi yêu cầu).
          _buildChangeRefundPolicyCard(),
          const SizedBox(height: 10),
          Text(
            l10n.bdChangeBankTitle,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: AppCultureColors.textDark,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            l10n.bdChangeBankHint,
            style: const TextStyle(
                fontSize: 11, height: 1.35, color: AppCultureColors.textMuted),
          ),
          const SizedBox(height: 8),
          // ⚠️ Thứ tự: Tên ngân hàng (dropdown có tìm kiếm) → Số tài khoản → Tên chủ tài khoản.
          BankPicker(
            value: _bankName,
            onChanged: (v) => setState(() => _bankName = v),
            otherLabel: l10n.rfOtherBank,
            hintText: l10n.bdChangeBankBranch,
            ariaLabel: l10n.bdChangeBankBranch,
          ),
          const SizedBox(height: 8),
          // Ô nhập tự do chỉ hiện khi khách chọn "Khác" trong dropdown.
          if (_bankName == kOtherBankOption.value) ...[
            _field(_bankOtherCtrl, l10n.bdChangeBankBranch),
            const SizedBox(height: 8),
          ],
          _field(_bankNumberCtrl, l10n.bdChangeBankNumber),
          const SizedBox(height: 8),
          _field(_bankOwnerCtrl, l10n.bdChangeBankOwner),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: _busy ? null : () => _submitPassengerChangeBatch(booking: _booking),
              icon: const Icon(Icons.send_rounded, size: 16),
              label: Text(l10n.bdChangeSubmitBtn(ids.length)),
              style: FilledButton.styleFrom(
                backgroundColor: AppCultureColors.heritageJade,
                minimumSize: const Size(0, 42),
                textStyle:
                    const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Bảng CHÍNH SÁCH HOÀN TIỀN áp dụng khi đổi hành khách.
  ///
  /// ⚠️ (BUG-REF-01) Yêu cầu đổi hành khách luôn hoàn **100% phần chênh lệch** —
  /// KHÔNG áp bậc thời gian 80%/50%/0% (bậc đó dành cho khách HỦY tour; khách đổi
  /// hành khách vẫn đi tour, chỉ được giảm giá).
  ///
  /// ⚠️ Phải KHỚP với backend `RefundService.calculatePassengerChangeRefundAmount`
  /// (Java) và với `frontend/src/features/booking/components/PassengerChangeRefundPolicy.jsx` (web).
  Widget _buildChangeRefundPolicyCard() {
    final l10n = context.l10n;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppCultureColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l10n.bdChangeRefundPolicyTitle,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: AppCultureColors.textDark,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  l10n.bdChangeRefundPolicyFullLabel,
                  style: const TextStyle(
                      fontSize: 11.5, color: AppCultureColors.textMuted),
                ),
              ),
              Text(
                l10n.bdChangeRefundPolicyFullRate,
                style: const TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: AppCultureColors.textDark,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            l10n.bdChangeRefundPolicyHint,
            style: const TextStyle(
                fontSize: 11, height: 1.35, color: AppCultureColors.textMuted),
          ),
        ],
      ),
    );
  }

  /// Các trường nhập thông tin hành khách mới cho một hành khách cũ.
  Widget _buildChangeDraftFields(int passengerId) {
    final l10n = context.l10n;
    final draft = _changeDrafts[passengerId] ??= _ChangeItemDraft();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // ── Bước 1: CHỌN LOẠI HÀNH KHÁCH (quyết định có ô email hay không) ──
        Text(
          l10n.bdChangeNewGuestType,
          style: const TextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w700,
            color: AppCultureColors.textMuted,
          ),
        ),
        const SizedBox(height: 4),
        DropdownButtonFormField<String>(
          initialValue: draft.guestType.isEmpty ? null : draft.guestType,
          isExpanded: true,
          style: const TextStyle(fontSize: 13, color: AppCultureColors.textDark),
          decoration: InputDecoration(
            labelText: l10n.bdChangeNewGuestType,
            labelStyle: const TextStyle(fontSize: 12),
            isDense: true,
            contentPadding:
                const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          icon: const Icon(Icons.expand_more_rounded, size: 20),
          borderRadius: BorderRadius.circular(10),
          items: [
            for (final type in GuestType.order)
              DropdownMenuItem(
                value: type,
                child: Text(
                  '${GuestType.label(type)} · ${GuestType.ageRange(type)}${_priceSuffixOf(type)}',
                  style: const TextStyle(fontSize: 13),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: (v) => setState(() {
            draft.guestType = v ?? '';
            _recalcDraftAge(draft);
          }),
        ),
        const SizedBox(height: 10),
        // ── Bước 2: form nhập tương ứng với loại khách đã chọn ──
        if (draft.guestType.isNotEmpty) ...[
          Text(
            l10n.bdChangeNewName,
            style: const TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: AppCultureColors.textMuted,
            ),
          ),
          const SizedBox(height: 4),
          _field(draft.nameCtrl, l10n.bdChangeNewName),
          const SizedBox(height: 8),
          _birthDateField(draft, l10n.bdChangeNewBirthDate),
          if (draft.birthDateInvalid)
            Padding(
              padding: const EdgeInsets.only(top: 6, left: 2),
              child: Text(
                l10n.bdChangeBirthDateInvalid,
                style: const TextStyle(
                    fontSize: 11, fontWeight: FontWeight.w700, color: AppCultureColors.error),
              ),
            ),
          if (!draft.ageMatches)
            Padding(
              padding: const EdgeInsets.only(top: 6, left: 2),
              child: Text(
                l10n.bdChangeAgeMismatch(draft.typeLabel, draft.ageRange,
                    draft.ageAtExperience ?? 0),
                style: const TextStyle(
                    fontSize: 11, fontWeight: FontWeight.w700, color: AppCultureColors.error),
              ),
            ),
          const SizedBox(height: 8),
          DropdownButtonFormField<String>(
            initialValue: draft.gender,
            isExpanded: true,
            decoration: InputDecoration(
              labelText: 'Giới tính',
              filled: true,
              fillColor: AppCultureColors.surface,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: AppCultureColors.border),
              ),
            ),
            items: const [
              DropdownMenuItem(value: 'MALE', child: Text('Nam')),
              DropdownMenuItem(value: 'FEMALE', child: Text('Nữ')),
              DropdownMenuItem(value: 'OTHER', child: Text('Khác')),
            ],
            onChanged: (v) => setState(() => draft.gender = v ?? 'MALE'),
          ),
          // ⚠️ CHỈ người lớn mới có ô email và ô CCCD / Hộ chiếu (14+ bắt buộc, 12–13 không bắt buộc).
          if (draft.needsEmail) ...[
            const SizedBox(height: 8),
            _field(draft.emailCtrl, l10n.bdChangeNewEmail),
            const SizedBox(height: 8),
            _field(
              draft.identityCtrl,
              (draft.ageAtExperience == null || draft.ageAtExperience! >= 14)
                  ? 'Số CCCD / Hộ chiếu *'
                  : 'Số CCCD / Hộ chiếu (không bắt buộc cho khách 12–13 tuổi)',
            ),
          ],
        ],
      ],
    );
  }

  /// Tính lại tuổi (tại ngày trải nghiệm) từ ngày sinh trong bản nháp.
  ///
  /// ⚠️ Ô nhập lưu theo định dạng hiển thị `dd/MM/yyyy` ⇒ phải chuyển sang ISO
  /// trước khi tính tuổi.
  void _recalcDraftAge(_ChangeItemDraft draft) {
    final raw = draft.birthDateCtrl.text.trim();
    final iso = parseBirthDateInput(raw);
    final on = _booking?.experienceDate;
    if (raw.isEmpty) {
      draft.ageAtExperience = null;
      draft.birthDateInvalid = false;
      return;
    }
    if (iso.isEmpty || on == null) {
      draft.ageAtExperience = null;
      draft.birthDateInvalid = true;
      return;
    }
    final birth = DateTime.tryParse(iso);
    if (birth == null) {
      draft.ageAtExperience = null;
      draft.birthDateInvalid = true;
      return;
    }
    var age = on.year - birth.year;
    if (on.month < birth.month ||
        (on.month == birth.month && on.day < birth.day)) {
      age -= 1;
    }
    if (age < 0) {
      draft.ageAtExperience = null;
      draft.birthDateInvalid = true;
      return;
    }
    draft.ageAtExperience = age;
    draft.birthDateInvalid = false;
  }

  /// Hậu tố giá của một loại khách theo bảng giá CỦA TOUR (vd: " · 500.000đ").
  ///
  /// Trả về chuỗi rỗng nếu tour không bán loại khách đó.
  String _priceSuffixOf(String guestType) {
    final price = _tourPrices.where((p) => p.guestType == guestType).firstOrNull;
    if (price == null) return '';
    return ' · ${price.formattedPrice}';
  }

  /// Ô nhập NGÀY SINH — có bộ định dạng `dd/MM/yyyy` và tự tính lại tuổi khi đổi.
  Widget _birthDateField(_ChangeItemDraft draft, String label) {
    if (!draft.ageListenerAttached) {
      draft.ageListenerAttached = true;
      draft.birthDateCtrl.addListener(() {
        _recalcDraftAge(draft);
        if (mounted) setState(() {});
      });
    }
    return TextField(
      controller: draft.birthDateCtrl,
      keyboardType: TextInputType.number,
      inputFormatters: [
        FilteringTextInputFormatter.digitsOnly,
        _ChangeDateMaskFormatter(),
      ],
      style: const TextStyle(fontSize: 13),
      decoration: InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(fontSize: 12),
        isDense: true,
        hintText: 'dd/MM/yyyy',
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
        ),
      ),
    );
  }

  /// Một ô nhập có nhãn.
  Widget _field(TextEditingController controller, String label, {int maxLines = 1}) {
    return TextField(
      controller: controller,
      maxLines: maxLines,
      style: const TextStyle(fontSize: 13),
      decoration: InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(fontSize: 12),
        isDense: true,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
        ),
      ),
    );
  }

  /// Một dòng trong lịch sử yêu cầu thay đổi.
  Widget _buildChangeHistoryRow(PassengerChangeModel c) {
    final l10n = context.l10n;
    final (label, color, bg) = switch (c.status) {
      'APPROVED' => (
          l10n.bdChangeStatusApproved,
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight
        ),
      'REJECTED' => (
          l10n.bdChangeStatusRejected,
          AppCultureColors.error,
          AppCultureColors.errorLight
        ),
      'CANCELLED' => (
          l10n.bdChangeStatusCancelled,
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle
        ),
      _ => (
          l10n.bdChangeStatusPending,
          AppCultureColors.amberDark,
          AppCultureColors.rewardBg
        ),
    };

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppCultureColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  c.isBatch
                      ? l10n.bdChangeBatchLabel(c.items.length)
                      : (c.passengerName ?? l10n.bdPassengersTitle),
                  style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.textDark,
                  ),
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  label,
                  style: TextStyle(
                      fontSize: 10.5, fontWeight: FontWeight.w700, color: color),
                ),
              ),
            ],
          ),
          if (c.isBatch) ...[
            const SizedBox(height: 6),
            ...c.items.map(
              (it) => Padding(
                padding: const EdgeInsets.only(bottom: 3),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        it.passengerName ?? '',
                        style: const TextStyle(
                            fontSize: 11.5, color: AppCultureColors.textMuted),
                      ),
                    ),
                    if (it.priceDelta != 0)
                      Text(
                        '${it.priceDelta < 0 ? '-' : '+'}${formatVndAmount(it.priceDelta.abs())}',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: it.priceDelta < 0
                              ? AppCultureColors.jadeDark
                              : AppCultureColors.amberDark,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
          if (c.priceDelta != 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                l10n.bdChangePriceDelta(formatVndAmount(c.priceDelta)),
                style: const TextStyle(
                    fontSize: 11.5, color: AppCultureColors.textMuted),
              ),
            ),
          // ⚠️ (WORKFLOW-01) Đã duyệt đổi hành khách ≠ đã hoàn tiền.
          // Phần giảm giá tạo yêu cầu hoàn (PENDING_REVIEW) và CHỜ quản trị viên
          // duyệt ở /admin/refunds ⇒ chỉ khi Admin duyệt + xác minh mới "đã hoàn tiền".
          if (c.status == 'APPROVED' && c.priceDelta < 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                l10n.bdChangeRefundPendingHint,
                style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.amberDark),
              ),
            ),
          if (c.isPending && _isBookingCustomer)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                onPressed: _busy ? null : () => _cancelPassengerChange(c),
                icon: const Icon(Icons.block_rounded, size: 14),
                label: Text(l10n.bdChangeCancelBtn),
                style: TextButton.styleFrom(
                  foregroundColor: AppCultureColors.error,
                  textStyle:
                      const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                ),
              ),
            ),
        ],
      ),
    );
  }

  // ── Hành động yêu cầu đổi hành khách ────────────────────────────────────

  void _toggleChangeSelection(int passengerId) {
    setState(() {
      if (_selectedForChange.contains(passengerId)) {
        _selectedForChange.remove(passengerId);
        _changeDrafts.remove(passengerId);
      } else {
        _selectedForChange.add(passengerId);
        _changeDrafts[passengerId] = _ChangeItemDraft();
      }
    });
  }

  void _clearChangeSelection() {
    setState(() {
      _selectedForChange.clear();
      _changeDrafts.clear();
      _changeReasonCtrl.clear();
      _bankNumberCtrl.clear();
      _bankOwnerCtrl.clear();
      _bankOtherCtrl.clear();
      _bankName = '';
    });
  }

  /// Gửi yêu cầu đổi cả LÔ hành khách.
  ///
  /// ⚠️ Server luôn tính lại loại khách từ `birthDate` (không tin giá trị client).
  /// ⚠️ Server TỪ CHỐI nếu tổng chênh lệch giá > 0 (tăng giá).
  /// ⚠️ Nếu tổng chênh lệch giá < 0 ⇒ bắt buộc có số tài khoản + tên chủ tài khoản.
  Future<void> _submitPassengerChangeBatch({BookingModel? booking}) async {
    final b = booking ?? _booking;
    if (b == null) return;
    final l10n = context.l10n;

    if (_selectedForChange.isEmpty) {
      _toast(l10n.bdChangeNoSelection);
      return;
    }

    final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
    final seenIdentities = <String>{
      for (final p in b.passengers)
        if (p.isActive &&
            !_selectedForChange.contains(p.id) &&
            p.identityNumber != null &&
            p.identityNumber!.trim().isNotEmpty)
          normalizeIdentityNumber(p.identityNumber!),
    };
    final items = <PassengerChangeInput>[];
    for (final id in _selectedForChange) {
      final draft = _changeDrafts[id];
      if (draft == null || draft.guestType.isEmpty) {
        _toast(l10n.bdChangeMissingGuestType);
        return;
      }
      final name = draft.nameCtrl.text.trim();
      // ⚠️ Ô nhập dùng định dạng hiển thị `dd/MM/yyyy` ⇒ chuyển sang ISO trước khi gửi.
      final birth = parseBirthDateInput(draft.birthDateCtrl.text.trim());
      if (name.isEmpty) {
        _toast(l10n.bdChangeMissingName);
        return;
      }
      if (draft.birthDateCtrl.text.trim().isEmpty) {
        _toast(l10n.bdChangeMissingBirthDate);
        return;
      }
      if (draft.birthDateInvalid) {
        _toast(l10n.bdChangeBirthDateInvalid);
        return;
      }
      // ⚠️ Ngày sinh phải khớp khoảng tuổi của loại khách đã chọn.
      if (!draft.ageMatches) {
        _toast(l10n.bdChangeAgeMismatch(draft.typeLabel, draft.ageRange,
            draft.ageAtExperience ?? 0));
        return;
      }
      // ⚠️ Chỉ người lớn mới cần email (đúng định dạng).
      if (draft.needsEmail) {
        final emailTrim = draft.emailCtrl.text.trim();
        if (emailTrim.isEmpty) {
          _toast(l10n.bdChangeMissingEmail);
          return;
        }
        if (!emailRegex.hasMatch(emailTrim)) {
          _toast('Email hành khách mới không đúng định dạng');
          return;
        }
      }
      final idNum = draft.needsEmail ? normalizeIdentityNumber(draft.identityCtrl.text) : '';
      if (draft.needsEmail) {
        final idRequired = draft.ageAtExperience == null || draft.ageAtExperience! >= 14;
        if (idNum.isEmpty && idRequired) {
          _toast('Người lớn từ 14 tuổi trở lên bắt buộc nhập số CCCD (12 số) hoặc Hộ chiếu');
          return;
        }
        if (idNum.isNotEmpty && !isValidIdentityNumber(idNum)) {
          _toast('Số CCCD (12 chữ số) hoặc Hộ chiếu (6–20 ký tự chữ và số) không hợp lệ');
          return;
        }
        if (idNum.isNotEmpty && !seenIdentities.add(idNum)) {
          _toast('Số CCCD / Hộ chiếu "$idNum" bị trùng trong danh sách hành khách của đơn');
          return;
        }
      }
      items.add(PassengerChangeInput(
        passengerId: id,
        fullName: name,
        birthDate: birth,
        gender: draft.gender,
        email: draft.needsEmail ? draft.emailCtrl.text.trim() : null,
        guestType: draft.guestType,
        identityNumber: draft.needsEmail && idNum.isNotEmpty ? idNum : null,
      ));
    }

    setState(() => _busy = true);
    try {
      // ⚠️ "Khác" ⇒ gửi tên ngân hàng khách tự nhập (nếu có), ngược lại gửi "Khác".
      final bankName = _bankName == kOtherBankOption.value
          ? (_bankOtherCtrl.text.trim().isEmpty
              ? kOtherBankOption.value
              : _bankOtherCtrl.text.trim())
          : _bankName.trim();
      await _bookingService.requestPassengerChangeBatch(
        b.id,
        items: items,
        reason: _changeReasonCtrl.text.trim(),
        bankAccountNumber: _bankNumberCtrl.text.trim(),
        bankAccountName: _bankOwnerCtrl.text.trim(),
        bankName: bankName.isEmpty ? null : bankName,
      );
      if (!mounted) return;
      _clearChangeSelection();
      _load();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.bdChangeSent),
          behavior: SnackBarBehavior.floating,
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
          backgroundColor: AppCultureColors.error,
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Khách tự hủy yêu cầu thay đổi (chỉ khi còn PENDING).
  Future<void> _cancelPassengerChange(PassengerChangeModel c) async {
    final id = c.id;
    if (id == null) return;
    final l10n = context.l10n;
    setState(() => _busy = true);
    try {
      await _bookingService.cancelPassengerChange(widget.bookingId, id);
      if (!mounted) return;
      _load();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.bdChangeCancelled),
          behavior: SnackBarBehavior.floating,
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
          backgroundColor: AppCultureColors.error,
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), behavior: SnackBarBehavior.floating),
    );
  }

  String _passengerSubtitle(BookingPassengerModel p, bool masked) {
    final l10n = context.l10n;
    final parts = <String>[
      if (p.guestTypeLabel.isNotEmpty) p.guestTypeLabel,
      if (p.ageAtExperience != null) l10n.bdAge(p.ageAtExperience!),
    ];
    if (masked) {
      parts.add(l10n.bdInfoHidden);
    } else {
      if (p.identityNumber != null && p.identityNumber!.isNotEmpty) {
        parts.add('CCCD/HC: ${p.identityNumber!}');
      }
      if (p.email != null && p.email!.isNotEmpty) {
        parts.add(p.email!);
      } else if (p.emailRequired) {
        parts.add(l10n.bdNoEmail);
      }
    }
    return parts.join(' · ');
  }

  Widget _invitationTag(BookingPassengerModel p) {
    final (color, bg, icon) = switch (p.invitationStatus) {
      'ACCEPTED' => (
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight,
          Icons.check_circle_rounded
        ),
      'PENDING' => (
          AppCultureColors.oceanDark,
          AppCultureColors.oceanLight,
          Icons.schedule_rounded
        ),
      'EXPIRED' => (
          AppCultureColors.amberDark,
          AppCultureColors.rewardBg,
          Icons.timer_off_rounded
        ),
      _ => (
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle,
          Icons.block_rounded
        ),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 12, color: color),
          const SizedBox(width: 4),
          Text(
            p.invitationLabel,
            style: TextStyle(
                fontSize: 10.5, fontWeight: FontWeight.w700, color: color),
          ),
        ],
      ),
    );
  }

  /// Gửi lời mời tham gia tour cho một hành khách.
  Future<void> _invitePassenger(
      BookingModel booking, BookingPassengerModel passenger) async {
    var email = passenger.email ?? '';
    if (email.isEmpty) {
      final entered = await _askEmail();
      if (entered == null || entered.trim().isEmpty) return;
      email = entered.trim();
    }

    setState(() => _busy = true);
    try {
      await _bookingService.invitePassenger(
        booking.id,
        passenger.id,
        email: email,
      );
      if (!mounted) return;
      _load();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.l10n.bdInviteSent(email)),
          behavior: SnackBarBehavior.floating,
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
          backgroundColor: AppCultureColors.error,
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Hộp thoại nhập email cho hành khách chưa có email trong đơn.
  Future<String?> _askEmail() {
    final controller = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(ctx.l10n.bdInviteEmailTitle),
        content: TextField(
          controller: controller,
          autofocus: true,
          keyboardType: TextInputType.emailAddress,
          decoration: InputDecoration(
            labelText: 'Email',
            hintText: ctx.l10n.bdEmailExample,
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: Text(ctx.l10n.commonCancel)),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: Text(ctx.l10n.bdSendInvite),
          ),
        ],
      ),
    );
  }

  // ── Lịch sử thanh toán ──────────────────────────────────────────────────
  Widget _buildPaymentCard() {
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(
              icon: Icons.account_balance_wallet_rounded, text: context.l10n.bdPaymentHistory),
          const SizedBox(height: 12),
          if (_payments.isEmpty)
            Text(
              context.l10n.bdNoPayments,
              style: const TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted),
            )
          else
            ..._payments.map(_buildPaymentRow),
        ],
      ),
    );
  }

  // ── Lối vào "Hủy chuyến & hoàn tiền" ────────────────────────────────────
  /// Thẻ nhỏ cuối trang, thay cho nút to ở thanh đáy: khách cần thì cuộn xuống
  /// tìm, không bị nhắc hoàn tiền ngay sau khi vừa thanh toán.
  Widget _buildRefundEntryCard(BookingModel booking) {
    final date = booking.formattedExperienceDate;
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        onTap: _busy ? null : _openRefundForm,
        borderRadius: BorderRadius.circular(18),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppCultureColors.border),
          ),
          child: Row(
            children: [
              const Icon(Icons.assignment_return_outlined,
                  size: 20, color: AppCultureColors.textMuted),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.l10n.bdRefundEntryTitle,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      date.isEmpty
                          ? context.l10n.bdRefundEntryHint
                          : context.l10n.bdRefundEntryHintDate(date),
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppCultureColors.textMuted,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded,
                  size: 22, color: AppCultureColors.textMuted),
            ],
          ),
        ),
      ),
    );
  }

  // ── Yêu cầu hoàn tiền ───────────────────────────────────────────────────
  Widget _buildRefundCard() {
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(
              icon: Icons.assignment_return_outlined, text: context.l10n.bdRefundRequests),
          const SizedBox(height: 12),
          ..._refunds.map(_buildRefundRow),
        ],
      ),
    );
  }

  // ── Lịch sử xử lý hoàn tiền ─────────────────────────────────────────────

  /// Banner trạng thái hoàn tiền của đơn.
  ///
  /// Hiển thị ngay dưới tiến trình đơn để khách biết:
  ///  • đang trong quá trình hoàn tiền (chờ quản trị viên / VNPay / chuyển khoản)
  ///  • đã xử lý hoàn tiền xong
  Widget _buildRefundStatusBanner() {
    final state = summarizeRefundState(_refunds);
    if (state == RefundSummaryState.none) {
      // ⚠️ (BUG-REF-01) Đơn KHÔNG mất quyền đi tour (chỉ có yêu cầu hoàn chênh
      // lệch do đổi hành khách) ⇒ hiện banner riêng cho khách biết đang được
      // hoàn phần chênh lệch giá, vẫn tham gia tour bình thường.
      final passengerChange = _refunds.where((r) => r.isPassengerChange).toList();
      if (passengerChange.isEmpty) return const SizedBox.shrink();
      final pc = passengerChange.first;
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppCultureColors.jadeLight,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppCultureColors.jadeDark.withValues(alpha: 0.25)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.swap_horiz_rounded, size: 18, color: AppCultureColors.jadeDark),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.l10n.mbRefundPassengerChange,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: AppCultureColors.jadeDark,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    pc.statusLabel,
                    style: const TextStyle(
                      fontSize: 11.5,
                      height: 1.35,
                      color: AppCultureColors.jadeDark,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }

    final processing = state == RefundSummaryState.processing;
    // Chọn yêu cầu hoàn thu hồi quyền đi tour MỚI NHẤT (API trả theo thứ tự tăng dần ⇒ không lấy `.first`).
    final revoking = _refunds.where((r) => r.revokesTourAccess).toList();
    final pool = revoking.isNotEmpty ? revoking : _refunds;
    final latest = pool.reduce((a, b) {
      final at = a.createdAt;
      final bt = b.createdAt;
      if (at == null) return b;
      if (bt == null) return a;
      return bt.isAfter(at) ? b : a;
    });

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: processing ? AppCultureColors.rewardBg : AppCultureColors.jadeLight,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: processing
              ? AppCultureColors.rewardBorder
              : AppCultureColors.jadeDark.withValues(alpha: 0.25),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            processing ? Icons.pending_actions_rounded : Icons.verified_rounded,
            size: 18,
            color: processing ? AppCultureColors.rewardText : AppCultureColors.jadeDark,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  processing
                      ? context.l10n.tdRefundProcessingTitle
                      : context.l10n.tdRefundDoneTitle,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: processing
                        ? AppCultureColors.rewardText
                        : AppCultureColors.jadeDark,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  processing
                      ? context.l10n.bdRefundProcessingDetail(
                          latest.refundCode.isEmpty ? '#${latest.id}' : latest.refundCode)
                      : context.l10n.bdRefundDoneDetail(
                          latest.refundCode.isEmpty ? '#${latest.id}' : latest.refundCode, latest.statusLabel),
                  style: TextStyle(
                    fontSize: 11.5,
                    height: 1.35,
                    color: processing
                        ? AppCultureColors.rewardText
                        : AppCultureColors.jadeDark,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Card "Lịch sử xử lý" — hiển thị ĐẦY ĐỦ mọi bước xử lý của yêu cầu hoàn tiền.
  ///
  /// ⚠️ Thứ tự: CŨ NHẤT Ở TRÊN, MỚI NHẤT Ở DƯỚI (sắp xếp tăng dần theo thời
  /// gian). Mỗi bước admin thực hiện đều được GHI LẠI, không ghi đè bước cũ.
  Widget _buildAuditHistoryCard() {
    // Gom tất cả dòng nhật ký của mọi yêu cầu của đơn, sắp xếp tăng dần.
    final entries = <_AuditEntry>[];
    for (final refund in _refunds) {
      for (final log in refund.auditLogs) {
        entries.add(_AuditEntry(refund: refund, log: log));
      }
    }
    entries.sort((a, b) {
      final ta = a.log.createdAt;
      final tb = b.log.createdAt;
      if (ta == null && tb == null) return a.log.id.compareTo(b.log.id);
      if (ta == null) return 1;
      if (tb == null) return -1;
      final byTime = ta.compareTo(tb);
      return byTime != 0 ? byTime : a.log.id.compareTo(b.log.id);
    });

    if (entries.isEmpty) return const SizedBox.shrink();

    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardTitle(
              icon: Icons.history_rounded, text: context.l10n.bdAuditTitle),
          const SizedBox(height: 4),
          Text(
            context.l10n.bdAuditHint,
            style: const TextStyle(fontSize: 11.5, color: AppCultureColors.textMuted),
          ),
          const SizedBox(height: 14),
          ...entries.asMap().entries.map((e) {
            final isLast = e.key == entries.length - 1;
            return _buildAuditRow(e.value, isLast);
          }),
        ],
      ),
    );
  }

  Widget _buildAuditRow(_AuditEntry entry, bool isLast) {
    final log = entry.log;
    final tone = _auditTone(log.action);

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 26,
            child: Column(
              children: [
                Container(
                  width: 20,
                  height: 20,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: tone.bg,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(tone.icon, size: 11, color: tone.fg),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(vertical: 3),
                      color: AppCultureColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    tone.label,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  if (log.detail != null && log.detail!.isNotEmpty) ...[
                    const SizedBox(height: 3),
                    Text(
                      log.detail!,
                      style: const TextStyle(
                        fontSize: 11.5,
                        height: 1.35,
                        color: AppCultureColors.textMuted,
                      ),
                    ),
                  ],
                  if (log.amount > 0) ...[
                    const SizedBox(height: 3),
                    Text(
                      formatVndAmount(log.amount),
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: AppCultureColors.jadeDark,
                      ),
                    ),
                  ],
                  const SizedBox(height: 3),
                  Text(
                    '${entry.refund.refundCode.isEmpty ? context.l10n.bdRefundNumber(entry.refund.id) : entry.refund.refundCode}'
                    '${log.createdAt != null ? ' • ${formatDateTimeVn(log.createdAt)}' : ''}',
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: AppCultureColors.textLight,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Nhãn + màu cho một hành động trong nhật ký kiểm toán.
  _AuditTone _auditTone(String? action) {
    switch (action) {
      case 'CREATED':
        return _AuditTone(
          context.l10n.auditCreated,
          Icons.send_rounded,
          AppCultureColors.oceanDark,
          AppCultureColors.oceanLight,
        );
      case 'APPROVED':
        return _AuditTone(
          context.l10n.auditApproved,
          Icons.verified_rounded,
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight,
        );
      case 'REJECTED':
        return _AuditTone(
          context.l10n.auditRejected,
          Icons.do_not_disturb_rounded,
          AppCultureColors.error,
          AppCultureColors.lacquer50,
        );
      case 'CANCELLED':
        return _AuditTone(
          context.l10n.auditCancelled,
          Icons.cancel_rounded,
          AppCultureColors.error,
          AppCultureColors.lacquer50,
        );
      case 'VNPAY_REQUEST_SENT':
        return _AuditTone(
          context.l10n.auditVnpaySent,
          Icons.cloud_upload_rounded,
          AppCultureColors.rewardText,
          AppCultureColors.rewardBg,
        );
      case 'VNPAY_RESPONSE':
      case 'VNPAY_STATUS_UPDATED':
        return _AuditTone(
          context.l10n.auditVnpayResponse,
          Icons.cloud_sync_rounded,
          AppCultureColors.oceanDark,
          AppCultureColors.oceanLight,
        );
      case 'MANUAL_TRANSFER_RECORDED':
        return _AuditTone(
          context.l10n.auditManualRecorded,
          Icons.payments_rounded,
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight,
        );
      case 'MANUAL_TRANSFER_CONFIRMED':
        return _AuditTone(
          context.l10n.auditManualConfirmed,
          Icons.check_circle_rounded,
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight,
        );
      case 'STATUS_UPDATED':
        return _AuditTone(
          context.l10n.auditStatusUpdated,
          Icons.sync_rounded,
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle,
        );
      default:
        return _AuditTone(
          context.l10n.auditOther,
          Icons.info_rounded,
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle,
        );
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────────
  Widget _card({required Widget child}) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppCultureColors.border),
      ),
      child: child,
    );
  }

  /// Màu/nhãn/hint của trạng thái đơn.
  _StatusTone _statusTone(BookingModel booking) {
    if (booking.isConfirmed && booking.isExperienceExpired) {
      return _StatusTone(
        context.l10n.statusExpired,
        Icons.event_busy_rounded,
        AppCultureColors.textMuted,
        AppCultureColors.surfaceSubtle,
        context.l10n.tdExperienceExpired,
      );
    }
    switch (booking.status) {
      case 'CONFIRMED':
        return _StatusTone(
          context.l10n.statusConfirmed,
          Icons.check_circle_rounded,
          AppCultureColors.jadeDark,
          AppCultureColors.jadeLight,
          context.l10n.bdHintConfirmed,
        );
      case 'COMPLETED':
        return _StatusTone(
          context.l10n.statusCompleted,
          Icons.workspace_premium_rounded,
          AppCultureColors.oceanDark,
          AppCultureColors.oceanLight,
          context.l10n.bdHintCompleted,
        );
      case 'PENDING_PAYMENT':
        return _StatusTone(
          context.l10n.statusPendingPayment,
          Icons.schedule_rounded,
          AppCultureColors.rewardText,
          AppCultureColors.rewardBg,
          context.l10n.bdHintPending,
        );
      case 'CANCELLED':
        return _StatusTone(
          context.l10n.statusCancelled,
          Icons.cancel_rounded,
          AppCultureColors.error,
          AppCultureColors.lacquer50,
          context.l10n.bdHintCancelled,
        );
      case 'EXPIRED':
        return _StatusTone(
          context.l10n.statusExpired,
          Icons.timer_off_rounded,
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle,
          context.l10n.tdBookingExpiredMessage,
        );
      default:
        return _StatusTone(
          context.l10n.statusUnknown,
          Icons.help_outline_rounded,
          AppCultureColors.textMuted,
          AppCultureColors.surfaceSubtle,
          '',
        );
    }
  }

  Widget _buildStatusBadge(BookingModel booking) {
    final tone = _statusTone(booking);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: AppCultureColors.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: tone.fg.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(tone.icon, size: 13, color: tone.fg),
          const SizedBox(width: 5),
          Text(
            tone.label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: tone.fg,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInfoRow(String label, String value,
      {bool bold = false, Color? valueColor}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: TextStyle(
                fontSize: bold ? 14 : 12.5,
                fontWeight: bold ? FontWeight.w900 : FontWeight.w700,
                color: valueColor ??
                    (bold ? AppCultureColors.jadeDark : AppCultureColors.textDark),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentRow(PaymentModel payment) {
    final isSuccess = payment.isSuccess;
    final isStuck = payment.isProcessing;
    final isSuperseded = payment.isSuperseded;
    final isChecking = _checking.contains(payment.id);

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                isSuccess
                    ? Icons.check_circle_rounded
                    : payment.isFailed || payment.isCancelled
                        ? Icons.cancel_rounded
                        : isSuperseded
                            ? Icons.swap_horiz_rounded
                            : Icons.schedule_rounded,
                size: 17,
                color: isSuccess
                    ? AppCultureColors.heritageJade
                    : payment.isFailed || payment.isCancelled
                        ? AppCultureColors.error
                        : isSuperseded
                            ? AppCultureColors.textMuted
                            : AppCultureColors.warning,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.l10n.bdTransactionAt(formatDateTimeVn(payment.createdAt)),
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      payment.statusLabel,
                      style: const TextStyle(
                          fontSize: 11, color: AppCultureColors.textMuted),
                    ),
                    if (isSuperseded) ...[
                      const SizedBox(height: 2),
                      Text(
                        context.l10n.paySuperseded,
                        style: const TextStyle(
                            fontSize: 10.5,
                            color: AppCultureColors.textMuted,
                            height: 1.35),
                      ),
                    ],
                    if (isStuck) ...[
                      const SizedBox(height: 2),
                      Text(
                        context.l10n.bdStuckHint,
                        style: const TextStyle(
                            fontSize: 10.5,
                            color: AppCultureColors.textMuted,
                            height: 1.35),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    payment.formattedAmount,
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w800,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  if (isStuck)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: _buildRecheckButton(payment, isChecking),
                    ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }

  /// Nút "Kiểm tra lại" cho giao dịch đang kẹt — đồng bộ lại trạng thái từ backend.
  Widget _buildRecheckButton(PaymentModel payment, bool isChecking) {
    return InkWell(
      onTap: isChecking ? null : () => _recheckPayment(payment),
      borderRadius: BorderRadius.circular(9),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: AppCultureColors.heritageJade.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(9),
          border: Border.all(
            color: AppCultureColors.heritageJade.withValues(alpha: 0.35),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (isChecking)
              const SizedBox(
                width: 12,
                height: 12,
                child: CircularProgressIndicator(
                  strokeWidth: 1.8,
                  color: AppCultureColors.heritageJade,
                ),
              )
            else
              const Icon(
                Icons.refresh_rounded,
                size: 13,
                color: AppCultureColors.heritageJade,
              ),
            const SizedBox(width: 5),
            Text(
              isChecking ? context.l10n.bdChecking : context.l10n.payCheckAgain,
              style: const TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                color: AppCultureColors.heritageJade,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRefundRow(RefundModel refund) {
    final tone = _refundTone(refund);

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: tone.bg,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(tone.icon, size: 17, color: tone.fg),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  refund.refundCode.isEmpty
                      ? context.l10n.bdRefundNumber(refund.id)
                      : refund.refundCode,
                  style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.textDark,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  // ⚠️ Khách KHÔNG chọn nhóm lý do nữa ⇒ `declaredReason` có thể
                  // null khi Admin chưa duyệt ⇒ fallback sang lý do ngắn gọn.
                  //
                  // ⚠️ (BUG-REF-01) Yêu cầu do ĐỔI HÀNH KHÁCH ⇒ nhóm lý do là
                  // do HỆ THỐNG xác định (không phải lỗi của ai) ⇒ hiện nhãn
                  // riêng thay vì "Lỗi đối tác".
                  refund.isPassengerChange
                      ? '${refund.statusLabel} • ${context.l10n.mbRefundPassengerChange}'
                      : refund.approvedReasonName != null
                          ? '${refund.statusLabel} • ${refund.approvedReasonName}'
                          : refund.reasonSummary.isNotEmpty
                              ? '${refund.statusLabel} • ${refund.reasonSummary}'
                              : context.l10n.bdRefundAwaitingTriage(refund.statusLabel),
                  style: const TextStyle(
                      fontSize: 11, color: AppCultureColors.textMuted),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
          Text(
            // Chỉ hiển thị "Chờ phân loại" khi yêu cầu vẫn đang PENDING_REVIEW và chưa có số tiền.
            // Khi đã duyệt / đã hoàn với mức 0đ (bất khả kháng / hủy muộn <72h) ⇒ hiển thị rõ "0 đ (Không hoàn)".
            refund.displayAmount != null && refund.displayAmount! > 0
                ? refund.formattedEffectiveAmount
                : refund.isPending
                    ? context.l10n.bdAwaitingTriage
                    : (refund.isRefunded || refund.isApproved)
                        ? '0 đ (Không hoàn)'
                        : '0 đ',
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w800,
              color: refund.displayAmount != null && refund.displayAmount! > 0
                  ? AppCultureColors.textDark
                  : AppCultureColors.textMuted,
            ),
          ),
        ],
      ),
    );
  }

  /// Màu/nhãn/icon của trạng thái một yêu cầu hoàn tiền.
  _AuditTone _refundTone(RefundModel refund) {
    // ⚠️ (BUG-REF-01) Yêu cầu hoàn do ĐỔI HÀNH KHÁCH ⇒ nhãn riêng, tránh gộp
    // nhầm với yêu cầu hủy tour (khách vẫn đi tour, chỉ được hoàn chênh lệch).
    if (refund.isPassengerChange) {
      return _AuditTone(
        context.l10n.mbRefundPassengerChange,
        Icons.swap_horiz_rounded,
        AppCultureColors.heritageJade,
        AppCultureColors.jadeLight,
      );
    }
    if (refund.isRefunded) {
      return _AuditTone(
        context.l10n.refundToneRefunded,
        Icons.assignment_turned_in_rounded,
        AppCultureColors.heritageJade,
        AppCultureColors.jadeLight,
      );
    }
    if (refund.isRejected || refund.isFailed) {
      return _AuditTone(
        context.l10n.refundToneRejected,
        Icons.do_not_disturb_rounded,
        AppCultureColors.error,
        AppCultureColors.lacquer50,
      );
    }
    return _AuditTone(
        context.l10n.payStatusProcessing,
        Icons.pending_actions_rounded,
        AppCultureColors.warning,
        AppCultureColors.rewardBg,
      );
  }
}

// ── DTO nội bộ ─────────────────────────────────────────────────────────────

class _StatusStep {
  final String title;
  final String subtitle;
  final bool done;
  final bool active;

  const _StatusStep(this.title, this.subtitle, {this.done = false, this.active = false});
}

class _StatusTone {
  final String label;
  final IconData icon;
  final Color fg;
  final Color bg;
  final String statusHint;

  const _StatusTone(this.label, this.icon, this.fg, this.bg, this.statusHint);
}

/// Một dòng nhật ký kiểm toán kèm yêu cầu hoàn tiền tương ứng.
class _AuditEntry {
  final RefundModel refund;
  final RefundAuditLogModel log;

  const _AuditEntry({required this.refund, required this.log});
}

/// Nhãn + màu của một bước trong lịch sử xử lý.
class _AuditTone {
  final String label;
  final IconData icon;
  final Color fg;
  final Color bg;

  const _AuditTone(this.label, this.icon, this.fg, this.bg);
}

/// Tiêu đề card dùng chung.
class _CardTitle extends StatelessWidget {
  final IconData icon;
  final String text;

  const _CardTitle({required this.icon, required this.text});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, size: 16, color: AppCultureColors.heritageJade),
        const SizedBox(width: 8),
        Text(
          text,
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w800,
            color: AppCultureColors.textDark,
          ),
        ),
      ],
    );
  }
}

/// Bản nháp thông tin hành khách MỚI (một hành khách cũ trong lô đổi).
class _ChangeItemDraft {
  final TextEditingController nameCtrl = TextEditingController();
  final TextEditingController birthDateCtrl = TextEditingController();
  final TextEditingController emailCtrl = TextEditingController();
  final TextEditingController identityCtrl = TextEditingController();

  /// Giới tính hành khách mới (MALE | FEMALE | OTHER).
  String gender = 'MALE';

  /// Loại khách mới (ADULT | CHILD | TODDLER | INFANT) — rỗng nghĩa là chưa chọn.
  ///
  /// ⚠️ Chỉ người lớn mới có ô email; các loại khác không hiện ô email.
  String guestType = '';

  /// Tuổi tính tại ngày trải nghiệm (dùng để kiểm tra khớp với `guestType`).
  int? ageAtExperience;

  /// Ngày sinh không hợp lệ (chưa nhập đủ / ngày không tồn tại / sau ngày đi tour).
  bool birthDateInvalid = false;

  /// Ngày sinh có khớp khoảng tuổi của loại khách đã chọn không?
  ///
  /// Khớp với backend `GuestAgeResolver` + `GuestType.forAge`.
  bool get ageMatches {
    final type = guestType;
    if (type.isEmpty || ageAtExperience == null) return true;
    final age = ageAtExperience!;
    switch (type) {
      case 'ADULT':
        return age >= 12;
      case 'CHILD':
        return age >= 5 && age <= 11;
      case 'TODDLER':
        return age >= 2 && age <= 4;
      case 'INFANT':
        return age >= 0 && age <= 1;
      default:
        return true;
    }
  }

  /// Khoảng tuổi của loại khách (hiển thị kèm lỗi).
  String get ageRange => switch (guestType) {
        'ADULT' => appL10n.ageAdult,
        'CHILD' => appL10n.ageChild,
        'TODDLER' => appL10n.ageToddler,
        'INFANT' => appL10n.ageInfant,
        _ => '',
      };

  /// Nhãn loại khách.
  String get typeLabel => switch (guestType) {
        'ADULT' => appL10n.guestAdult,
        'CHILD' => appL10n.guestChild,
        'TODDLER' => appL10n.guestToddler,
        'INFANT' => appL10n.guestInfant,
        _ => '',
      };

  /// Cần email không (chỉ người lớn).
  bool get needsEmail => guestType == 'ADULT';

  /// Đã gắn listener tính lại tuổi cho ô ngày sinh hay chưa.
  bool ageListenerAttached = false;
}

/// Bộ định dạng ô nhập ngày sinh trong lô đổi — tự chèn dấu `/` theo mẫu `dd/MM/yyyy`.
///
/// ⚠️ Không mở lịch (date picker): người dùng gõ trực tiếp theo mẫu.
class _ChangeDateMaskFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    final limited = digits.length > 8 ? digits.substring(0, 8) : digits;

    final buffer = StringBuffer();
    for (var i = 0; i < limited.length; i++) {
      if (i == 2 || i == 4) buffer.write('/');
      buffer.write(limited[i]);
    }
    final text = buffer.toString();

    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}
