import 'package:flutter/material.dart';
import '../../core/constants/app_colors.dart';
import '../../l10n/locale_controller.dart';
import '../../core/models/booking_model.dart';
import '../../core/models/experience_model.dart';
import '../../core/models/refund_model.dart' show RefundSummaryState, summarizeRefundState;
import '../../core/models/tour_detail_model.dart';
import '../../core/models/tour_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/booking_service.dart';
import '../../core/services/refund_service.dart';
import '../../core/services/tour_availability_service.dart';
import '../../core/services/tour_service.dart';
import '../../core/services/token_storage.dart';
import '../../core/utils/formatters.dart' show formatLocalDateString;
import '../bookings/booking_checkout_screen.dart';
import '../bookings/pending_booking_prompt.dart';
import '../chat/provider_chat_screen.dart';
import '../journey/journey_screen.dart';
import 'tour_progress.dart';
import '../culture/cultural_stories.dart';
import '../rewards/rewards_widgets.dart' show buildRewardsAppBar;
import 'booking_group_sheet.dart';
import 'tour_detail_sections.dart';
import 'tour_reviews_widgets.dart';
import 'tour_route_map.dart';
import 'tour_style.dart';
import 'experience_date_calendar.dart';
import 'voucher_selection_sheet.dart';

/// Chi tiết tour: hành trình theo thứ tự điểm đến, trải nghiệm của từng điểm và giá trọn gói.
///
/// [bookedBooking] = booking đã mua của du khách (nếu có) ⇒ thanh đặt tour hiển thị
/// trạng thái "đã mua" + đếm ngược ngày trải nghiệm thay vì nút "Đặt tour"
/// (tránh đặt trùng tour đã mua).
class TourDetailScreen extends StatefulWidget {
  final TourModel tour;

  /// Booking đã mua (du khách đã thanh toán) — dùng để hiện trạng thái vé.
  final BookingModel? bookedBooking;

  const TourDetailScreen({super.key, required this.tour, this.bookedBooking});

  @override
  State<TourDetailScreen> createState() => _TourDetailScreenState();
}

class _TourDetailScreenState extends State<TourDetailScreen> {
  final TourService _service = TourService();
  final BookingService _bookingService = BookingService();
  final TourAvailabilityService _availabilityService = TourAvailabilityService();

  // Chặn bấm "Đặt tour" nhiều lần trong lúc đang tạo booking.
  bool _bookingInProgress = false;

  // Khóa từng thẻ chặng để chạm vào điểm trên bản đồ thì cuộn tới thẻ tương ứng.
  final Map<int, GlobalKey> _stopKeys = {};

  late TourModel _tour = widget.tour;

  /// Chi tiết công khai (mô tả, ảnh, lịch trình, điểm dừng...); null khi chưa tải được.
  TourDetailModel? _detail;
  String? _detailError;

  /// Tour 5 bước hiển thị theo dữ liệu chi tiết công khai thay cho danh sách điểm đến.
  bool get _isWizard => _detail?.wizardTour ?? _tour.wizardTour;

  // Trải nghiệm theo destinationId; null nghĩa là điểm đó tải lỗi.
  final Map<int, List<ExperienceModel>?> _experiences = {};
  bool _loading = true;

  /// Du khách đang đi dở hoặc đã đi xong tour này; null nếu chưa đi.
  TourProgress? _myProgress;

  /// Id người đang đăng nhập — dùng để biết mình có phải NGƯỜI ĐẶT đơn này
  /// không (người được mời ⇒ chỉ xem trước, không đặt tour được).
  int? _myUserId;

  /// Email người đang đăng nhập — dùng để tìm hành khách của MÌNH trong đơn
  /// (người được mời chưa xác nhận ⇒ chỉ xem trước).
  String? _myEmail;

  /// ⚠️ BUG-BIZ-06: ID các tour mà tôi đang được MỜI (chưa xác nhận lời mời).
  ///
  /// <p>Nguồn: API `/bookings/my-invitations` (lời mời đang chờ xác nhận của tôi).
  /// <p>Dùng để khoá nút "Đặt tour" kể cả khi màn chi tiết tour được mở KHÔNG
  /// từ đơn mời (điều hướng trong app không luôn mang theo đơn).
  final Set<int> _pendingInvitationTourIds = <int>{};

  /// Trạng thái hoàn tiền của booking đã mua (null = không có booking, hoặc
  /// tải lỗi ⇒ coi như chưa có hoàn tiền).
  ///
  /// ⚠️ Dùng để ẨN thanh "Bạn đã mua tour này / Còn N ngày nữa lên đường" khi
  /// đơn đang hoàn tiền hoặc đã xử lý xong — đơn đó không còn hiệu lực trải
  /// nghiệm nên không được hiện đếm ngày.
  RefundSummaryState? _bookedRefundState;

  /// Booking đã mua có dính vào hoàn tiền không (đang xử lý HOẶC đã xử lý).
  bool get _bookedHasRefund =>
      _bookedRefundState != null &&
      _bookedRefundState != RefundSummaryState.none;

  /// Đã mua tour bằng đơn còn hiệu lực (không hủy/hết hạn, không hoàn tiền)
  /// ⇒ trang chi tiết ẩn bảng giá + các ngày khởi hành. Đơn đã hủy/hoàn tiền
  /// vẫn thấy giá & lịch để có thể mua lại.
  bool get _ownsActiveBooking {
    final booked = widget.bookedBooking;
    return booked != null && !_isClosedBooking(booked) && !_bookedHasRefund;
  }

  /// ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận lời mời) mở màn chi tiết tour
  /// từ đơn mời ⇒ chỉ được XEM, KHÔNG có nút "Đặt tour".
  ///
  /// <p>Cách nhận biết: đơn được mở KHÔNG phải do chính mình đặt (mình không
  /// phải người đặt) ⇒ đó là hành khách được mời.
  bool get _isInvitedPassenger {
    final booked = widget.bookedBooking;
    if (booked == null) return false;
    // Mình là người đặt ⇒ không phải chế độ xem trước.
    final myId = _myUserId;
    if (myId != null && booked.touristId != null) return myId != booked.touristId;
    // Dự phòng: không có touristId ⇒ coi như người đặt khi chính họ đặt.
    return !booked.passengers.any((p) => p.bookingCustomer);
  }

  /// Lời mời của tôi (hành khách được mời) vẫn CHƯA được xác nhận.
  ///
  /// <p>Sau khi xác nhận ⇒ hành khách đã tham gia ⇒ hiện thẻ vé / bắt đầu trải
  /// nghiệm như bình thường, không còn ở chế độ "xem trước".
  bool get _isPendingInvitee {
    // ⚠️ BUG-BIZ-06: nguồn quyết định ĐÁNG TIN CẬY là danh sách lời mời đang
    // chờ xác nhận của tôi (API `/bookings/my-invitations`) — KHÔNG phụ thuộc
    // việc màn chi tiết tour có được mở từ đơn mời hay không (điều hướng
    // trong app không luôn mang theo đơn ⇒ trước đây hiện nhầm nút "Đặt tour").
    if (_hasPendingInvitationForTour) return true;
    if (!_isInvitedPassenger) return false;
    final myEmail = _myEmail?.trim().toLowerCase();
    if (myEmail == null || myEmail.isEmpty) return true;
    final mine = widget.bookedBooking?.passengers
        .where((p) => (p.email ?? '').trim().toLowerCase() == myEmail)
        .firstOrNull;
    // Không tìm thấy hành khách của mình ⇒ coi như chưa xác nhận (chỉ xem).
    if (mine == null) return true;
    return !mine.invitationAccepted;
  }

  /// Tôi có đang được mời (chưa xác nhận) tham gia CHÍNH tour này không?
  ///
  /// <p>Nguồn: API `/bookings/my-invitations` (lời mời đang chờ xác nhận của tôi).
  bool get _hasPendingInvitationForTour {
    return _pendingInvitationTourIds.contains(widget.tour.id);
  }

  // ── Chọn ngày trải nghiệm còn chỗ ────────────────────────────────────────
  List<TourAvailableDate> _availableDates = [];
  String? _selectedDate;
  bool _loadingDates = false;

  /// Đơn đang giữ chỗ (chờ thanh toán, còn hạn) của du khách cho tour này.
  BookingModel? _pendingBooking;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    _loadMyUser();
    _loadMyProgress();
    _loadBookedRefund();
    _loadPending();
    _loadPendingInvitations();

    // Làm mới thông tin tour (giá có thể đã đổi), nếu lỗi thì dùng bản từ danh sách.
    final detailFuture = _loadDetail();
    try {
      _tour = await _service.getTourById(widget.tour.id);
    } on ApiException {
      // giữ dữ liệu đã có
    }
    await detailFuture;

    // Tour 5 bước không có điểm đến chung nên không cần tải trải nghiệm theo điểm đến.
    final entries = _isWizard
        ? const <MapEntry<int, List<ExperienceModel>?>>[]
        : await Future.wait(
      _tour.destinations.map((d) async {
        try {
          final list = await _service.getDestinationExperiences(
            d.destinationId,
          );
          return MapEntry<int, List<ExperienceModel>?>(d.destinationId, list);
        } on ApiException {
          return MapEntry<int, List<ExperienceModel>?>(d.destinationId, null);
        }
      }),
    );

    if (!mounted) return;
    setState(() {
      _experiences
        ..clear()
        ..addEntries(entries);
      _loading = false;
    });

    _loadAvailableDates();
  }

  Future<void> _loadDetail() async {
    try {
      final detail = await _service.getPublicDetail(widget.tour.id);
      _detail = detail;
      _detailError = null;
    } on ApiException catch (e) {
      _detailError = e.message;
    }
  }

  /// Tải các ngày còn chỗ (mọi experience của tour đều phải còn slot).
  Future<void> _loadAvailableDates() async {
    if (!mounted) return;
    setState(() => _loadingDates = true);
    try {
      final dates = await _availabilityService.getTourAvailableDates(_tour.id);
      if (!mounted) return;
      setState(() {
        _availableDates = dates;
        // Giữ lựa chọn của khách nếu ngày đó vẫn còn chỗ;
        // nếu không còn thì mặc định chọn ngày đầu tiên còn chỗ.
        final bookable = dates.where((d) => d.available).toList(growable: false);
        final stillAvailable =
            _selectedDate != null && bookable.any((d) => d.date == _selectedDate);
        _selectedDate = stillAvailable
            ? _selectedDate
            : (bookable.isEmpty ? null : bookable.first.date);
        _loadingDates = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _availableDates = [];
        _loadingDates = false;
      });
    }
  }

  Future<void> _loadMyProgress() async {
    final byTour = await TourProgress.load();
    if (mounted) setState(() => _myProgress = byTour[widget.tour.id]);
  }

  /// Nạp id + email người đang đăng nhập — dùng để phân biệt "tôi đặt tour" với
  /// "tôi được mời tham gia" (chế độ chỉ xem trước).
  Future<void> _loadMyUser() async {
    final user = await TokenStorage.getUser();
    if (mounted) {
      setState(() {
        _myUserId = user?.id;
        _myEmail = user?.email;
      });
    }
  }

  /// ⚠️ BUG-BIZ-06: nạp các tour mà tôi đang được MỜI (chưa xác nhận lời mời).
  ///
  /// <p>Nguồn: API `/bookings/my-invitations`. Dùng để khoá nút "Đặt tour" kể cả
  /// khi màn chi tiết tour được mở KHÔNG từ đơn mời (điều hướng trong app
  /// không luôn mang theo đơn ⇒ trước đây hiện nhầm nút "Đặt tour").
  Future<void> _loadPendingInvitations() async {
    try {
      final invitations = await BookingService().getMyPendingInvitations();
      if (!mounted) return;
      final ids = <int>{};
      for (final inv in invitations) {
        final tourId = inv['tourId'];
        final status = inv['status'];
        final usable = inv['usable'];
        if (tourId == null) continue;
        if (status != 'PENDING' || usable == false) continue;
        final parsed = tourId is int ? tourId : int.tryParse('$tourId');
        if (parsed != null) ids.add(parsed);
      }
      setState(() => _pendingInvitationTourIds
        ..clear()
        ..addAll(ids));
    } catch (_) {
      // Lỗi tải ⇒ không khoá (giữ hành vi cũ).
    }
  }

  /// Tải trạng thái hoàn tiền của booking đã mua (nếu có) — để ẩn thanh
  /// "Bạn đã mua tour này" khi đơn đang/đã hoàn tiền.
  Future<void> _loadBookedRefund() async {
    final bookingId = widget.bookedBooking?.id;
    if (bookingId == null) return;
    try {
      final refunds = await RefundService().getRefundsByBooking(bookingId);
      if (!mounted) return;
      setState(() => _bookedRefundState = summarizeRefundState(refunds));
    } catch (_) {
      // Lỗi tải ⇒ coi như không có hoàn tiền (giữ hành vi cũ).
    }
  }

  /// Nhãn ngày trải nghiệm đang chọn (VD "20/11/2026") — null nếu chưa chọn.
  String? get selectedDateLabel {
    final date = _selectedDate;
    if (date == null || date.isEmpty) return null;
    final formatted = formatLocalDateString(date);
    return formatted.isEmpty ? null : formatted;
  }

  Future<void> _continueJourney(TourProgress progress) async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => JourneyScreen(journeyId: progress.journey.id)),
    );
    _loadMyProgress();
  }

  void _scrollToStop(TourDestinationModel d) {
    final ctx = _stopKeys[d.destinationId]?.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(
        ctx,
        duration: const Duration(milliseconds: 400),
        curve: Curves.easeOutCubic,
      );
    }
  }

  /// Chọn ngày, tạo booking (giữ chỗ 10 phút) rồi sang màn thanh toán.
  ///
  /// Dùng LỊCH THÁNG dùng chung (`ExperienceDateCalendar`) — mỗi ô hiện số slot
  /// còn lại, chỉ ngày còn chỗ mới bấm được.
  /// Nếu API lỗi / không trả về ngày nào ⇒ KHÔNG fallback sang `showDatePicker`
  /// (lịch thuần cho phép chọn ngày không có slot ⇒ backend từ chối với lỗi khó hiểu).
  /// ⇒ Khi không có ngày nào, ta báo rõ ràng cho khách và KHÔNG tạo booking.
  Future<void> _onBook() async {
    if (_bookingInProgress) return;

    // 0) Đang có đơn giữ chỗ cho tour này ⇒ hỏi tiếp tục đơn cũ hay hủy để đặt lại
    //    (không tạo đơn thứ hai — backend cũng chặn).
    await _loadPending();
    if (!mounted) return;
    final pending = _pendingBooking;
    if (pending != null) {
      final choice = await showPendingBookingDialog(context, pending);
      if (!mounted || choice == null) return;
      if (choice == PendingBookingChoice.resume) {
        await _resumePending(pending);
        return;
      }
      if (!await _cancelPending(pending) || !mounted) return;
    }

    // 1) Chọn ngày trải nghiệm còn chỗ.
    final bookedDate = await _pickExperienceDate();
    if (bookedDate == null || !mounted) return;

    // 2) Nhập thông tin hành khách (người đặt + nhóm đi kèm).
    //    Form này dùng chung cho tour luồng 5 bước và tour luồng cũ — cả hai đều
    //    đặt tour theo "người đặt + danh sách hành khách" theo tài liệu.
    final detail = _detail;
    final accountEmail = await _accountEmail();
    if (!mounted) return;
    final group = await showBookingGroupSheet(
      context: context,
      detail: detail ??
          TourDetailModel(
            id: _tour.id,
            title: _tour.title,
            wizardTour: _isWizard,
            price: _tour.price,
          ),
      experienceDate: bookedDate,
      remainingSlots: _remainingFor(bookedDate),
      accountEmail: accountEmail,
    );
    if (group == null || !mounted) return;

    // 2.5) Chọn voucher giảm giá (tùy chọn).
    // ⚠️ Phân biệt rõ:
    //   • `voucherResult == null` (vuốt đóng / bấm Back) ⇒ HỦY thao tác, KHÔNG tự tạo đơn!
    //   • `voucherResult.skipped == true` (bấm "Bỏ qua") ⇒ tiếp tục không dùng voucher.
    String? voucherCode;
    VoucherSelectionResult? voucherResult;
    try {
      final partnerId =
          detail?.providerProfileId ?? _tour.providerProfileId ?? _tour.providerId;
      voucherResult = await showVoucherSelectionSheet(
        context: context,
        tourPrice: group.total > 0 ? group.total : _tour.price,
        partnerId: partnerId,
      );
    } catch (_) {
      // Lỗi khi mở bottom sheet ⇒ cho phép tiếp tục bước xác nhận không voucher.
      voucherResult = const VoucherSelectionResult.skip();
    }
    if (!mounted || voucherResult == null) return;
    if (!voucherResult.skipped && voucherResult.userVoucherCode.isNotEmpty) {
      voucherCode = voucherResult.userVoucherCode;
    }

    // 2.8) Xác nhận lại thông tin đơn trước khi tạo booking giữ chỗ 10 phút.
    final selectedVoucher = voucherResult;
    final originalPrice = group.total > 0 ? group.total : _tour.price;
    final discountAmount = selectedVoucher.skipped ? 0 : selectedVoucher.discountAmount;
    final finalPrice =
        (originalPrice - discountAmount).clamp(0, double.infinity);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        var idAgreed = false;
        return StatefulBuilder(
          builder: (ctx, setDialogState) => AlertDialog(
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
            title: const Text(
              'Xác nhận đặt tour',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _tour.title,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text('Ngày đi: ${formatLocalDateString(bookedDate)}',
                      style: const TextStyle(fontSize: 13)),
                  Text('Số hành khách: ${group.passengers.length} người',
                      style: const TextStyle(fontSize: 13)),
                  if (voucherCode != null) ...[
                    const SizedBox(height: 4),
                    Text(
                      'Voucher: $voucherCode (${selectedVoucher.discountLabel})',
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppCultureColors.jadeDark,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                  const SizedBox(height: 6),
                  Text(
                    'Tổng thanh toán: ${formatVndPrice(finalPrice.toDouble())}',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: AppCultureColors.jadeDark,
                    ),
                  ),
                  const SizedBox(height: 12),
                  InkWell(
                    onTap: () => setDialogState(() => idAgreed = !idAgreed),
                    borderRadius: BorderRadius.circular(10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Checkbox(
                          value: idAgreed,
                          activeColor: AppCultureColors.heritageJade,
                          onChanged: (v) =>
                              setDialogState(() => idAgreed = v ?? false),
                        ),
                        const Expanded(
                          child: Padding(
                            padding: EdgeInsets.only(top: 10),
                            child: Text(
                              'Tôi xác nhận thông tin hành khách (họ tên, ngày sinh, số CCCD/Hộ chiếu) là chính xác để đối chiếu khi khởi hành.',
                              style: TextStyle(fontSize: 12, height: 1.35),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('Quay lại'),
              ),
              FilledButton(
                onPressed: idAgreed ? () => Navigator.of(ctx).pop(true) : null,
                style: FilledButton.styleFrom(
                  backgroundColor: AppCultureColors.heritageJade,
                ),
                child: const Text('Tạo đơn & Thanh toán'),
              ),
            ],
          ),
        );
      },
    );
    if (confirmed != true || !mounted) return;

    // 3) Tạo booking thật (giữ chỗ 10 phút) rồi sang màn thanh toán VNPay.
    setState(() => _bookingInProgress = true);
    try {
      final booking = await _bookingService.createBooking(
        tourId: _tour.id,
        experienceDate: bookedDate,
        passengers: group.passengers,
        voucherCode: voucherCode,
      );
      if (!mounted) return;
      // Thoát giữa chừng thì đơn vẫn giữ chỗ: thanh nhắc trên trang này đưa khách về đúng đơn.
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => BookingCheckoutScreen(bookingId: booking.id),
        ),
      );
      _loadPending();
    } on ApiException catch (e) {
      if (!mounted) return;
      // 409 có thể là "đang có đơn giữ chỗ cho tour này" (đặt từ thiết bị khác / trang khác).
      if (e.statusCode == 409) {
        await _loadPending();
        final pending = _pendingBooking;
        if (pending != null && mounted) {
          final choice = await showPendingBookingDialog(context, pending);
          if (!mounted) return;
          if (choice == PendingBookingChoice.resume) {
            await _resumePending(pending);
          } else if (choice == PendingBookingChoice.cancelAndRebook && await _cancelPending(pending)) {
            if (!mounted) return;
            _snack(context.l10n.tdCancelledOldBooking);
          }
          return;
        }
      }
      _snack(e.message);
      // Lỗi hết chỗ / ngày không mở bán ⇒ tải lại lịch để khách chọn ngày khác.
      _loadAvailableDates();
    } finally {
      if (mounted) setState(() => _bookingInProgress = false);
    }
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), behavior: SnackBarBehavior.floating),
    );
  }

  /// Tải đơn đang giữ chỗ của tour này (chỉ khi đã đăng nhập; lỗi thì coi như không có).
  Future<void> _loadPending() async {
    if (!await TokenStorage.hasValidSession()) return;
    try {
      final list = await _bookingService.getMyPending(tourId: widget.tour.id);
      if (mounted) setState(() => _pendingBooking = list.firstOrNull);
    } catch (_) {
      // Không tải được thì giữ hành vi cũ (nút Đặt tour bình thường).
    }
  }

  /// Mở lại màn thanh toán của đơn đang giữ chỗ — đồng hồ chạy tiếp theo hạn của server.
  Future<void> _resumePending(BookingModel booking) async {
    await openPendingBooking(context, booking);
    _loadPending();
  }

  /// Hủy đơn đang giữ chỗ (trả chỗ ngay). true = hủy thành công.
  Future<bool> _cancelPending(BookingModel booking) async {
    try {
      await _bookingService.cancelBooking(booking.id, reason: 'Khách hủy để đặt lại');
      if (mounted) setState(() => _pendingBooking = null);
      _loadAvailableDates();
      return true;
    } on ApiException catch (e) {
      _snack(e.message);
      await _loadPending();
      return false;
    }
  }

  /// Mở màn chat với nhà tour — dùng TRƯỚC khi mua tour.
  ///
  /// Chat gắn với tài khoản du khách ⇒ cần đăng nhập trước. Nếu chưa đăng nhập
  /// thì báo rõ để khách biết (không tự mở form đăng nhập giữa lúc xem tour).
  Future<void> _openProviderChat(TourDetailModel detail) async {
    final providerName = detail.providerName ?? _tour.providerName;
    if (providerName == null || providerName.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.l10n.tdNoProvider),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    if (!await TokenStorage.hasValidSession()) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.l10n.tdLoginToChat),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ProviderChatScreen(
          tourId: _tour.id,
          providerId: detail.providerId ?? _tour.providerId,
          providerName: providerName,
          tourTitle: _tour.title,
        ),
      ),
    );
  }

  /// Số chỗ còn của một ngày (null nếu ngày không mở bán).
  int? _remainingFor(String date) {
    for (final d in _availableDates) {
      if (d.date == date) return d.remaining;
    }
    return null;
  }

  /// Email tài khoản hiện tại — dùng làm email của hành khách đầu tiên (người đặt).
  Future<String> _accountEmail() async {
    try {
      final profile = await ApiClient.request('GET', '/auth/me');
      final map = profile is Map ? profile : const {};
      final email = map['email']?.toString().trim();
      return (email != null && email.isNotEmpty) ? email : '';
    } catch (_) {
      return '';
    }
  }

  /// Trả về ngày trải nghiệm đã chọn (chuỗi `YYYY-MM-DD`), null nếu khách hủy.
  ///
  /// Mở bottom sheet chứa LỊCH THÁNG (dùng chung `ExperienceDateCalendar`):
  /// mỗi ô hiện số slot còn lại, chỉ ngày còn chỗ mới bấm được.
  /// Không có ngày nào ⇒ hiện thông báo và trả về null (không tạo booking sai).
  Future<String?> _pickExperienceDate() async {
    final bookable = _availableDates.where((d) => d.available).toList(growable: false);
    if (bookable.isEmpty) {
      if (!mounted) return null;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            _loadingDates
                ? context.l10n.tdDatesLoading
                : context.l10n.tdNoDates,
          ),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return null;
    }

    // Mặc định chọn ngày đầu tiên còn chỗ nếu chưa có lựa chọn nào.
    // Luôn non-null: nếu lựa chọn hiện tại không còn trong danh sách còn chỗ
    // ⇒ dùng ngày đầu tiên còn chỗ.
    final String initial = bookable.any((d) => d.date == _selectedDate)
        ? _selectedDate!
        : bookable.first.date;

    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      backgroundColor: AppCultureColors.surface,
      isScrollControlled: true,
      builder: (ctx) => _buildDateSheet(ctx, initial),
    );
    if (picked != null && mounted) {
      setState(() => _selectedDate = picked);
    }
    return picked;
  }

  /// Bottom sheet chứa lịch tháng chọn ngày còn chỗ.
  ///
  /// ⚠️ Bấm vào ô ngày CHỈ chọn (tô đậm ô đang chọn) — KHÔNG đóng sheet và
  /// KHÔNG tạo booking. Muốn đi tiếp, khách phải bấm nút "Xác nhận chọn ngày"
  /// ở đáy sheet. Nhờ vậy khách tự do xem lịch, bấm nhiều ngày để so sánh
  /// số chỗ còn lại rồi mới chốt.
  Widget _buildDateSheet(
    BuildContext ctx,
    String initialDate,
  ) {
    // Ngày đang chọn trong sheet — nằm trong sheet để bấm ngày không đóng sheet.
    String? tempSelected = initialDate;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: StatefulBuilder(
          builder: (ctx, setSheetState) {
            final l10n = ctx.l10n;
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.tdPickDateTitle,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: AppCultureColors.textDark,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  l10n.tdPickDateHint,
                  style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted),
                ),
                const SizedBox(height: 14),
                Flexible(
                  child: SingleChildScrollView(
                    child: ExperienceDateCalendar(
                      dates: _availableDates,
                      selectedDate: tempSelected,
                      loading: _loadingDates,
                      // Chỉ cập nhật lựa chọn trong sheet, KHÔNG pop.
                      onDateSelected: (date) =>
                          setSheetState(() => tempSelected = date),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                // Ngày đang chọn — để khách biết mình đã chọn ngày nào.
                Row(
                  children: [
                    const Icon(
                      Icons.event_available_rounded,
                      size: 16,
                      color: AppCultureColors.oceanBlue,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        tempSelected == null
                            ? l10n.tdNoDateSelected
                            : l10n.tdDateSelected(formatLocalDateString(tempSelected)),
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: AppCultureColors.textDark,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                // Nút xác nhận — mới đóng sheet và đi tiếp sang bước đặt tour.
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: tempSelected == null
                        ? null
                        : () => Navigator.of(ctx).pop(tempSelected),
                    icon: const Icon(Icons.check_rounded, size: 18),
                    label: Text(
                      l10n.tdConfirmDate,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppCultureColors.heritageJade,
                      minimumSize: const Size.fromHeight(48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // Tour 5 bước đã tải xong: ảnh tràn viền tự có thanh tiêu đề + nút quay lại riêng.
    final immersive = _isWizard && _detail != null;
    final l10n = context.l10n;
    return Scaffold(
      backgroundColor: AppCultureColors.background,
      appBar: immersive ? null : buildRewardsAppBar(context, l10n.tdTitle),
      body: RefreshIndicator(
        color: AppCultureColors.heritageJade,
        edgeOffset: immersive ? MediaQuery.paddingOf(context).top + kToolbarHeight : 0,
        onRefresh: _load,
        child: _isWizard ? _buildWizardBody() : ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          children: [
            _buildHeader(),
            if (_tour.providerName != null) ...[
              const SizedBox(height: 12),
              _ProviderChatRow(
                providerName: _tour.providerName!,
                onTap: () => _openProviderChat(
                  _detail ??
                      TourDetailModel(
                        id: _tour.id,
                        title: _tour.title,
                        wizardTour: _isWizard,
                        price: _tour.price,
                        providerName: _tour.providerName,
                        providerId: _tour.providerId,
                      ),
                ),
              ),
            ],
            if (_tour.destinations.any((d) => d.hasLocation)) ...[
              const SizedBox(height: 22),
              _buildSectionTitle(l10n.tdRouteMap),
              const SizedBox(height: 12),
              TourRouteMap(
                destinations: _tour.destinations,
                onTapStop: _scrollToStop,
              ),
            ],
            const SizedBox(height: 22),
            _buildSectionTitle(l10n.tdLegs),
            const SizedBox(height: 12),
            if (_tour.destinations.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: Text(
                    l10n.tdNoDestinations,
                    style: const TextStyle(color: AppCultureColors.textMuted),
                  ),
                ),
              )
            else
              ..._tour.destinations.asMap().entries.map(
                (e) => _buildDestinationStep(
                  e.value,
                  isLast: e.key == _tour.destinations.length - 1,
                ),
              ),
            const SizedBox(height: 22),
            TourReviewsSection(tourId: _tour.id),
          ],
        ),
      ),
      bottomNavigationBar: _buildBookBar(),
    );
  }

  /// Tour 5 bước: thân trang dựng từ chi tiết công khai.
  Widget _buildWizardBody() {
    final detail = _detail;
    if (detail != null) {
      // Thân trang tự cuộn (CustomScrollView: ảnh đầu trang + thanh tab dính)
      return TourWizardDetailBody(
        detail: detail,
        onChatProvider: () => _openProviderChat(detail),
        owned: _ownsActiveBooking,
      );
    }
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: [
        _buildHeader(),
        const SizedBox(height: 32),
        if (_loading)
          const Center(child: CircularProgressIndicator(strokeWidth: 2.4))
        else
          Column(
            children: [
              const Icon(Icons.cloud_off_rounded, size: 36, color: AppCultureColors.textLight),
              const SizedBox(height: 8),
              Text(
                _detailError ?? context.l10n.tdLoadFailed,
                textAlign: TextAlign.center,
                style: const TextStyle(color: AppCultureColors.textMuted),
              ),
              TextButton(onPressed: _load, child: Text(context.l10n.commonRetry)),
            ],
          ),
      ],
    );
  }

  Widget _buildSectionTitle(String text) {
    return Row(
      children: [
        Container(
          width: 4,
          height: 16,
          decoration: BoxDecoration(
            color: AppCultureColors.heritageJade,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          text,
          style: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.2,
            color: AppCultureColors.textDark,
          ),
        ),
      ],
    );
  }

  Widget _buildHeader() {
    final style = TourStyle.of(_tour.tourType);
    final hasCover = _tour.coverImageUrl != null;
    return TourCover(
      imageUrl: _tour.coverImageUrl,
      colors: style.colors,
      padding: const EdgeInsets.all(18),
      borderRadius: BorderRadius.circular(24),
      child: Stack(
        children: [
          if (!hasCover)
            Positioned(
              right: -10,
              bottom: -18,
              child: Icon(
                style.icon,
                size: 110,
                color: Colors.white.withValues(alpha: 0.14),
              ),
            ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  TourChip(
                    icon: style.icon,
                    label: _tour.typeLabel,
                    dark: true,
                  ),
                  TourChip(
                    icon: Icons.schedule_rounded,
                    label: _tour.formattedDuration,
                    dark: true,
                  ),
                  TourChip(
                    icon: Icons.place_rounded,
                    label: context.l10n.tdDestinationCount(_tour.destinationCount),
                    dark: true,
                  ),
                ],
              ),
              // Có ảnh bìa: đẩy tiêu đề xuống để lộ phần ảnh phía trên
              SizedBox(height: hasCover ? 96 : 14),
              Text(
                _tour.title,
                style: const TextStyle(
                  fontSize: 22,
                  height: 1.25,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  const Icon(Icons.verified_rounded, size: 15, color: AppCultureColors.onDarkMuted),
                  const SizedBox(width: 5),
                  Text(
                    context.l10n.tdVerified,
                    style: const TextStyle(fontSize: 12.5, color: AppCultureColors.onDarkMuted),
                  ),
                ],
              ),
              if (_tour.hasRewards) ...[
                const SizedBox(height: 14),
                TourRewardStrip(
                  taskCount: _tour.taskCount,
                  points: _tour.totalTaskPoints,
                  badgeCount: _tour.badgeCount,
                  onDark: true,
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  /// Một chặng của hành trình dạng "bản đồ màn chơi": nút tròn đánh số nối bằng đường nét đứt.
  Widget _buildDestinationStep(TourDestinationModel d, {required bool isLast}) {
    final experiences = _experiences[d.destinationId];
    final key = _stopKeys.putIfAbsent(d.destinationId, GlobalKey.new);
    return IntrinsicHeight(
      key: key,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 52,
            child: Column(
              children: [
                _QuestNode(number: d.sequenceOrder, isFinal: isLast),
                if (!isLast)
                  const Expanded(
                    child: CustomPaint(
                      painter: _DashedPathPainter(),
                      child: SizedBox(width: 4),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 20),
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: AppCultureColors.border),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.03),
                      blurRadius: 10,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (d.coverImageUrl != null) ...[
                      ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: AspectRatio(
                          aspectRatio: 16 / 9,
                          child: Image.network(
                            d.coverImageUrl!,
                            fit: BoxFit.cover,
                            errorBuilder: (_, _, _) => Container(
                              color: AppCultureColors.surfaceSubtle,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    Text(
                      isLast && _tour.destinations.length > 1
                          ? context.l10n.tdFinalLeg
                          : context.l10n.tdLeg(d.sequenceOrder),
                      style: TextStyle(
                        fontSize: 10.5,
                        letterSpacing: 0.2,
                        fontWeight: FontWeight.w700,
                        color: isLast
                            ? AppCultureColors.amberDark
                            : AppCultureColors.heritageJade,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      d.name,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                    if (d.address.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Padding(
                            padding: EdgeInsets.only(top: 2),
                            child: Icon(
                              Icons.place_outlined,
                              size: 13,
                              color: AppCultureColors.textLight,
                            ),
                          ),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              d.address,
                              style: const TextStyle(
                                fontSize: 12,
                                height: 1.35,
                                color: AppCultureColors.textMuted,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 12),
                    // Câu chuyện văn hóa đặt lên đầu: đoạn mở đầu hiện sẵn, nội dung đầy đủ mở khóa khi check-in
                    CulturalStoriesSection(
                      destinationId: d.destinationId,
                      showTeaser: true,
                      hideWhenEmpty: true,
                    ),
                    const SizedBox(height: 8),
                    ..._buildExperienceRows(experiences),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        const Icon(
                          Icons.military_tech_rounded,
                          size: 16,
                          color: AppCultureColors.indigo500,
                        ),
                        const SizedBox(width: 5),
                        Expanded(
                          child: Text(
                            context.l10n.tdCheckInBadgeHint,
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: AppCultureColors.indigo600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _buildExperienceRows(List<ExperienceModel>? experiences) {
    if (_loading) {
      return [
        for (var i = 0; i < 2; i++)
          Container(
            height: 38,
            margin: const EdgeInsets.only(bottom: 8),
            decoration: BoxDecoration(
              color: AppCultureColors.surfaceSubtle,
              borderRadius: BorderRadius.circular(10),
            ),
          ),
      ];
    }
    if (experiences == null) {
      return [
        Text(
          context.l10n.tdExperiencesError,
          style: const TextStyle(fontSize: 12, color: AppCultureColors.error),
        ),
      ];
    }
    if (experiences.isEmpty) {
      return [
        Text(
          context.l10n.tdNoExperiences,
          style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted),
        ),
      ];
    }
    return experiences.map(_buildExperienceRow).toList();
  }

  /// Trải nghiệm tại chặng: tên, thời lượng, số nhiệm vụ và trạm (giá đã gộp ở thanh đặt tour).
  Widget _buildExperienceRow(ExperienceModel e) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: AppCultureColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: AppCultureColors.jadeLight,
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.auto_awesome_rounded,
              size: 18,
              color: AppCultureColors.heritageJade,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  e.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.textDark,
                  ),
                ),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 10,
                  runSpacing: 2,
                  children: [
                    _miniStat(Icons.schedule_rounded, e.formattedDuration),
                    if (e.taskCount > 0)
                      _miniStat(Icons.flag_rounded, context.l10n.tourTaskCount(e.taskCount)),
                    if (e.checkInPointCount > 0)
                      _miniStat(
                        Icons.qr_code_2_rounded,
                        context.l10n.tourCheckpointCount(e.checkInPointCount),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _miniStat(IconData icon, String text) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 13, color: AppCultureColors.textMuted),
      const SizedBox(width: 3),
      Text(
        text,
        style: const TextStyle(
          fontSize: 11.5,
          color: AppCultureColors.textMuted,
        ),
      ),
    ],
  );

  Widget _buildBookBar() {
    final progress = _myProgress;
    final active = progress?.inProgress ?? false;
    final booked = widget.bookedBooking;

    // ⚠️ BUG-BIZ-06: người được MỜI (chưa xác nhận lời mời) xem màn chi tiết
    // tour từ đơn mời ⇒ CHỈ XEM, KHÔNG có nút "Đặt tour".
    if (_isPendingInvitee && !active) {
      return _buildPreviewOnlyBar();
    }

    // ⚠️ Đơn đang hoàn tiền / đã xử lý hoàn tiền xong ⇒ KHÔNG hiện thanh
    // "Bạn đã mua tour này / Còn N ngày nữa lên đường" (đơn đó không còn hiệu
    // lực trải nghiệm, đếm ngày là thông tin sai). Thay bằng thông báo trạng
    // thái hoàn tiền cho khách.
    if (booked != null && !active && _bookedHasRefund) {
      return _buildRefundNoticeBar(booked);
    }

    // ⚠️ Đơn đã HỦY / HẾT HẠN ⇒ chỗ đã được giải phóng, KHÔNG còn quyền trải
    // nghiệm ⇒ KHÔNG hiện "Bạn đã mua tour này" (gây hiểu nhầm) và KHÔNG cho
    // bấm "Bắt đầu trải nghiệm" (backend sẽ từ chối với lỗi khó hiểu).
    if (booked != null && !active && _isClosedBooking(booked)) {
      return _buildClosedBookingBar(booked);
    }

    // Đã mua tour ⇒ hiện vé (không cho đặt lại ⇒ tránh mua trùng).
    if (booked != null && !active) {
      // Qua thời gian tour mà chưa từng bắt đầu ⇒ không bắt đầu được nữa (backend cũng chặn).
      // Đã có hành trình (đi xong) thì vẫn cho mở lại để xem.
      final expired = booked.isExperienceExpired && progress == null;
      return SafeArea(
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(top: BorderSide(color: AppCultureColors.border)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Container(
                    width: 42,
                    height: 42,
                    decoration: const BoxDecoration(
                      shape: BoxShape.circle,
                      color: AppCultureColors.jadeLight,
                    ),
                    child: const Icon(
                      Icons.confirmation_number_rounded,
                      size: 20,
                      color: AppCultureColors.heritageJade,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          context.l10n.tdOwned,
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                            color: AppCultureColors.textDark,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          booked.isTourLocked
                              ? context.l10n.tdDaysUntilStart(booked.daysUntilStart)
                              : expired
                                  ? context.l10n.tdExperienceWindow(booked.experienceWindowLabel)
                                  : context.l10n.tdExperienceDate(formatLocalDateString(booked.experienceDate?.toIso8601String())),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppCultureColors.textMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              if (!booked.isTourLocked && expired) ...[
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  height: 46,
                  child: FilledButton.icon(
                    onPressed: null,
                    icon: const Icon(Icons.event_busy_rounded, size: 18),
                    label: Text(
                      context.l10n.tdExperienceExpired,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    style: FilledButton.styleFrom(
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                  ),
                ),
              ],
              if (!booked.isTourLocked && !expired) ...[
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  height: 46,
                  child: FilledButton.icon(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => JourneyScreen(
                          tourId: booked.tourId,
                          bookingId: booked.id,
                        ),
                      ),
                    ),
                    icon: const Icon(Icons.explore_rounded, size: 18),
                    label: Text(
                      context.l10n.tdStartExperience,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppCultureColors.heritageJade,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      );
    }

    return Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        boxShadow: [BoxShadow(color: Color(0x140F172A), blurRadius: 20, offset: Offset(0, -6))],
      ),
      child: SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(18, 14, 16, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (progress != null) ...[
              TourProgressBadge(progress: progress),
              const SizedBox(height: 10),
            ],
            // Đơn đang giữ chỗ cho tour này (khách đã thoát màn thanh toán): đưa về đúng đơn cũ.
            if (_pendingBooking != null && !active) ...[
              PendingBookingBanner(
                key: ValueKey('pending-${_pendingBooking!.id}'),
                booking: _pendingBooking!,
                onTap: () => _resumePending(_pendingBooking!),
                onExpired: () {
                  if (mounted) setState(() => _pendingBooking = null);
                },
              ),
              const SizedBox(height: 10),
            ],
            // Đang đi dở thì giá không còn quan trọng: nút tiếp tục chiếm cả hàng
            if (active)
              SizedBox(
                width: double.infinity,
                height: 50,
                child: FilledButton.icon(
                  onPressed: () => _continueJourney(progress!),
                  icon: const Icon(Icons.navigation_rounded, size: 19),
                  label: Text(context.l10n.tdContinueJourney, style: const TextStyle(fontWeight: FontWeight.w700)),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppCultureColors.oceanBlue,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                ),
              )
            else
            Row(
              children: [
                Expanded(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        // Tour 5 bước: giá hiển thị là giá người lớn, giá theo loại khách nằm ở bảng giá.
                        _isWizard ? context.l10n.tdPriceFromAdult : context.l10n.tdTotalPayment,
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppCultureColors.textMuted,
                        ),
                      ),
                      Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(text: _tour.formattedPrice),
                            if (_isWizard)
                              TextSpan(
                                text: context.l10n.tdPerGuest,
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                  color: AppCultureColors.textMuted,
                                ),
                              ),
                          ],
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: AppCultureColors.price,
                        ),
                      ),
                      // Ngày trải nghiệm đang chọn — hiển thị rõ để khách không
                      // phải mở lại lịch để biết mình đã chọn ngày nào.
                      if (selectedDateLabel != null) ...[
                        const SizedBox(height: 3),
                        Row(
                          children: [
                            const Icon(
                              Icons.event_available_rounded,
                              size: 13,
                              color: AppCultureColors.oceanBlue,
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                selectedDateLabel!,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                  color: AppCultureColors.oceanBlue,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton.icon(
                  onPressed: _bookingInProgress
                      ? null
                      : _pendingBooking != null
                          ? () => _resumePending(_pendingBooking!)
                          : _onBook,
                  icon: Icon(
                    _pendingBooking != null
                        ? Icons.payments_outlined
                        : progress != null
                            ? Icons.replay_rounded
                            : Icons.confirmation_number_outlined,
                    size: 19,
                  ),
                  label: Text(
                    _bookingInProgress
                        ? context.l10n.tdHolding
                        : _pendingBooking != null
                            ? context.l10n.tdContinuePayment
                            : progress != null
                                ? context.l10n.tdBookAgain
                                : context.l10n.tdBookNow,
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5),
                  ),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppCultureColors.heritageJade,
                    minimumSize: const Size(156, 52),
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    shape: const StadiumBorder(),
                    elevation: 0,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
      ),
    );
  }

  /// ⚠️ BUG-BIZ-06: thanh CHỈ XEM cho người được MỜI (chưa xác nhận lời mời).
  ///
  /// <p>Thay cho nút "Đặt tour": chỉ nhắc xác nhận lời mời, KHÔNG cho đặt tour.
  Widget _buildPreviewOnlyBar() {
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: AppCultureColors.border)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.lock_outline_rounded,
                    size: 18, color: Color(0xFF6D28D9)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    context.l10n.tdPreviewOnlyTitle,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF4C1D95),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              context.l10n.tdPreviewOnlyDesc,
              style: const TextStyle(
                fontSize: 12,
                height: 1.4,
                color: AppCultureColors.textMuted,
              ),
            ),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: null,
              icon: const Icon(Icons.visibility_outlined, size: 18),
              label: Text(
                context.l10n.tdPreviewOnlyButton,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFF6D28D9),
                minimumSize: const Size.fromHeight(48),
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

  /// Thanh thông báo cho đơn đang/đã hoàn tiền.
  ///
  /// ⚠️ Thay thế thanh "Bạn đã mua tour này / Còn N ngày nữa lên đường" — đơn đã
  /// dính hoàn tiền thì không còn hiệu lực trải nghiệm, đếm ngày là thông tin sai.
  Widget _buildRefundNoticeBar(BookingModel booked) {    final processing = _bookedRefundState == RefundSummaryState.processing;
    final color =
        processing ? AppCultureColors.rewardText : AppCultureColors.oceanBlue;
    final bg =
        processing ? AppCultureColors.rewardBg : AppCultureColors.oceanLight;

    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: AppCultureColors.border)),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(shape: BoxShape.circle, color: bg),
              child: Icon(
                processing
                    ? Icons.pending_actions_rounded
                    : Icons.verified_rounded,
                size: 20,
                color: color,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    processing
                        ? context.l10n.tdRefundProcessingTitle
                        : context.l10n.tdRefundDoneTitle,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    processing
                        ? context.l10n.tdRefundProcessingMessage
                        : context.l10n.tdRefundDoneMessage,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppCultureColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Đơn đã hủy / hết hạn ⇒ không còn quyền trải nghiệm.
  ///
  /// ⚠️ Gồm cả `PENDING_PAYMENT` đã quá hạn 10 phút — hạn thanh toán hết thì
  /// chỗ sẽ được trả lại cho khách khác ⇒ không được xem là "đã mua".
  bool _isClosedBooking(BookingModel b) =>
      b.isCancelled ||
      b.isExpired ||
      (b.isPendingPayment && !b.isPaymentWindowOpen);

  /// Thanh thông báo cho đơn đã hủy / hết hạn.
  Widget _buildClosedBookingBar(BookingModel booked) {
    final cancelled = booked.isCancelled;

    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: AppCultureColors.border)),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: AppCultureColors.lacquer50,
              ),
              child: Icon(
                cancelled ? Icons.cancel_rounded : Icons.timer_off_rounded,
                size: 20,
                color: AppCultureColors.error,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    cancelled ? context.l10n.tdBookingCancelledTitle : context.l10n.tdBookingExpiredTitle,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: AppCultureColors.textDark,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    cancelled
                        ? context.l10n.tdBookingCancelledMessage
                        : context.l10n.tdBookingExpiredMessage,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppCultureColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Hàng "Chat với bên `Tên đối tác`" cho tour luồng cũ (không có thân trang 5 bước).
class _ProviderChatRow extends StatelessWidget {
  final String providerName;
  final VoidCallback onTap;

  const _ProviderChatRow({required this.providerName, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppCultureColors.oceanLight,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          child: Row(
            children: [
              const Icon(
                Icons.chat_rounded,
                size: 18,
                color: AppCultureColors.oceanDark,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  context.l10n.tdChatWithProvider(providerName),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.oceanDark,
                  ),
                ),
              ),
              const Icon(
                Icons.chevron_right_rounded,
                size: 18,
                color: AppCultureColors.oceanBlue,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Nút tròn của một chặng; chặng cuối là cờ đích màu vàng.
class _QuestNode extends StatelessWidget {
  final int number;
  final bool isFinal;

  const _QuestNode({required this.number, required this.isFinal});

  @override
  Widget build(BuildContext context) {
    final colors = isFinal
        ? const [AppCultureColors.brass400, AppCultureColors.brass600]
        : const [
            AppCultureColors.jadeGradientStart,
            AppCultureColors.jadeGradientEnd,
          ];
    return Container(
      width: 46,
      height: 46,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: colors.last.withValues(alpha: 0.18),
      ),
      child: Container(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            colors: colors,
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          border: Border.all(color: Colors.white, width: 2),
          boxShadow: [
            BoxShadow(
              color: colors.last.withValues(alpha: 0.35),
              blurRadius: 8,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        alignment: Alignment.center,
        child: isFinal
            ? const Icon(Icons.flag_rounded, color: Colors.white, size: 18)
            : Text(
                '$number',
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
      ),
    );
  }
}

/// Đường nét đứt dọc nối các chặng.
class _DashedPathPainter extends CustomPainter {
  const _DashedPathPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppCultureColors.heritageJade.withValues(alpha: 0.45)
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round;
    final x = size.width / 2;
    for (double y = 6; y < size.height - 4; y += 12) {
      canvas.drawLine(
        Offset(x, y),
        Offset(x, (y + 6).clamp(0, size.height)),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
