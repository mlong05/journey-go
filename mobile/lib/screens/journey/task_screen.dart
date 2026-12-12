import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show HapticFeedback;
import 'package:flutter_compass/flutter_compass.dart';
import 'package:geolocator/geolocator.dart' show Position;
import 'package:latlong2/latlong.dart' hide Path;
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/tour_journey_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/journey_service.dart';
import '../../core/services/location_service.dart';
import '../../core/services/experience_feedback.dart';
import '../../core/services/notification_alerts.dart';
import '../../core/services/route_service.dart';
import 'activity_timer_bubble.dart';
import 'activity_timer_store.dart';
import '../chat/ai_guide_chat_screen.dart';
import 'journey_widgets.dart';
import '../common/photo.dart';
import 'qr_scan_screen.dart';
import 'map_kit.dart' show MapRoundButton, MapAttributionText, formatDistance;
import 'navigation.dart' show formatDuration;
import 'reward_effects.dart';
import 'station_map.dart';
import 'hot_cold.dart';
import '../../l10n/locale_controller.dart';

/// `activity`: hoạt động thực địa của tour 5 bước — đếm ngược rồi quét QR tại điểm để mở câu hỏi.
enum _Phase { loading, intro, locked, activity, quiz, result, error }

/// Trong khoảng này tới trạm thì bỏ tuyến đường, chỉ còn la bàn + khoảng cách đường chim bay
/// (lối đi trong khuôn viên di tích hầu như không có trên bản đồ).
const int _compassRangeMeters = 250;

/// Đi lệch khỏi điểm xuất phát của tuyến quá mức này thì tìm lại đường.
const double _rerouteMeters = 60;

/// Xa hơn mức này thì gợi ý đi xe tới gần trạm thay vì báo thời gian đi bộ hàng giờ.
const int _walkableMeters = 2000;

/// Một nhiệm vụ tại điểm đến: giới thiệu, (dẫn đường tới trạm nếu cần vị trí), trả lời câu hỏi, kết quả.
///
/// Nhiệm vụ thường nộp cả bài một lần. Nhiệm vụ "tương tác ngoài thực tế" đi từng câu: mỗi câu gắn với
/// một địa điểm, phải đứng trong bán kính của trạm mới mở câu hỏi; sai một câu thì làm lại từ đầu.
/// Pop với giá trị `true` khi tiến độ có thay đổi để màn hành trình tải lại.
class TaskScreen extends StatefulWidget {
  final int journeyId;
  final int taskId;
  final String fallbackName;
  final String destinationName;
  final int? destinationId;

  const TaskScreen({
    super.key,
    required this.journeyId,
    required this.taskId,
    required this.fallbackName,
    required this.destinationName,
    this.destinationId,
  });

  @override
  State<TaskScreen> createState() => _TaskScreenState();
}

class _TaskScreenState extends State<TaskScreen> with WidgetsBindingObserver {
  final JourneyService _service = JourneyService();

  _Phase _phase = _Phase.loading;
  TaskContent? _content;
  TaskSubmitResult? _result;
  String? _error;
  String? _locationMessage;
  bool _locationNeedsSettings = false;
  bool _busy = false;
  bool _changed = false;

  double? _lat;
  double? _lng;
  bool _locatingIntro = false;
  String? _introLocationError;
  String?
  _qr; // mã QR đã quét để mở khóa câu hiện tại (nếu mở bằng QR thay vì GPS)

  // Theo dõi vị trí liên tục khi đang dẫn đường tới trạm (bước "locked").
  StreamSubscription<Position>? _positionSub;
  double? _heading; // hướng đang đi, null khi đứng yên
  StreamSubscription<CompassEvent>? _compassSub;
  double? _compassHeading; // hướng điện thoại đang quay, dùng khi đứng yên
  RouteModel? _walkRoute; // tuyến đi bộ khi còn xa trạm
  LatLng? _walkRouteOrigin;
  DateTime? _walkRouteAt;
  bool _walkRouteLoading = false;
  DateTime? _lastAutoCheck;
  bool _arrivedNotified = false;

  /// Mức "nóng – lạnh" lần đo gần nhất (rung khi lên mức nóng hơn).
  Warmth _warmth = Warmth.cold;
  final GlobalKey<StationMapState> _mapKey = GlobalKey<StationMapState>();
  bool _satellite = false;

  int _index = 0;
  final Map<int, int> _choices = {};
  final Map<int, TextEditingController> _texts = {};

  /// Câu xếp thứ tự: id các mục theo thứ tự du khách đang xếp.
  final Map<int, List<int>> _orders = {};

  /// Câu đoán số: giá trị đã chọn (chưa chạm thanh trượt thì chưa có).
  final Map<int, int> _numbers = {};

  /// Câu nối cột: questionId → { leftId (cột A): rightKey (cột B) }.
  final Map<int, Map<int, int>> _matches = {};

  /// Mục cột A đang chọn để nối sang cột B (null = chưa chọn).
  int? _selectedMatchLeft;

  /// Câu đố trả lời từng câu: kết quả câu vừa trả lời (đang hiện đáp án + giải thích), null = chưa trả lời.
  TaskSubmitResult? _reveal;

  /// Vừa trả lời sai nhưng vẫn còn lượt: giữ lại ở màn trả lời để thử lại ngay, hiện thông báo trừ lượt.
  TaskSubmitResult? _wrongRetryResult;

  /// Câu đố trả lời từng câu: các câu đã trả lời trong lần mở này (cho màn tổng kết "Xem lại đáp án").
  final List<QuestionReview> _answeredReviews = [];

  /// Câu đố trả lời từng câu: làm tiếp từ câu nào (0 = làm từ đầu) ⇒ màn tổng kết ghi chú các câu trước.
  int _resumedFrom = 0;

  /// Câu đố chấm theo từng câu (tour 5 bước): trả lời xong câu nào thấy ngay đáp án + giải thích câu đó.
  bool get _perQuestionMode =>
      _content != null && _task.perQuestionPoints && !_task.sequential && !_task.requiresLocation;

  // Câu đố văn hóa đếm ngược từng câu (20s / 30s / 40s), đồng bộ mốc giờ từ server.
  Timer? _questionTimer;
  DateTime? _questionEndsAt;
  int _questionTimeLimit = 20;
  bool _autoSubmittingTimeout = false;

  int get _questionSecondsLeft {
    final end = _questionEndsAt;
    if (end == null) return _questionTimeLimit;
    final ms = end.difference(DateTime.now()).inMilliseconds;
    return ms <= 0 ? 0 : (ms / 1000).ceil();
  }

  void _stopQuestionTimer() {
    _questionTimer?.cancel();
    _questionTimer = null;
  }

  Future<void> _beginQuestionTimer(TaskQuestion q) async {
    _stopQuestionTimer();
    if (!_perQuestionMode || _reveal != null) return;
    final limit = q.timeLimitSeconds ?? 20;
    final serverStart = _content?.questionStartedAt;
    final baseEnd = (serverStart != null && _index == (_content?.questionIndex ?? -1))
        ? serverStart.add(Duration(seconds: limit))
        : DateTime.now().add(Duration(seconds: limit));
    if (mounted) {
      setState(() {
        _questionTimeLimit = limit;
        _questionEndsAt = baseEnd;
      });
    }
    _questionTimer = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!mounted || _phase != _Phase.quiz || _reveal != null) {
        _stopQuestionTimer();
        return;
      }
      setState(() {});
      if (_questionSecondsLeft <= 0) {
        _onQuestionTimeout(q);
      }
    });
    try {
      final synced = await _service.startQuestion(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
        questionId: q.id,
      );
      if (!mounted || _phase != _Phase.quiz || _reveal != null) return;
      final serverLimit = synced.timeLimitSeconds > 0 ? synced.timeLimitSeconds : limit;
      final syncedEnd = synced.startedAt != null
          ? synced.startedAt!.add(Duration(seconds: serverLimit))
          : DateTime.now().add(Duration(seconds: serverLimit));
      setState(() {
        _questionTimeLimit = serverLimit;
        _questionEndsAt = syncedEnd;
      });
      if (_questionSecondsLeft <= 0) {
        _onQuestionTimeout(q);
      }
    } catch (_) {
      // Mất mạng tạm thời: giữ đồng hồ cục bộ, server vẫn kiểm tra khi nộp.
    }
  }

  Future<void> _onQuestionTimeout(TaskQuestion q) async {
    if (_autoSubmittingTimeout || _busy || _reveal != null) return;
    _stopQuestionTimer();
    _autoSubmittingTimeout = true;
    try {
      await _answerCurrent(q);
    } finally {
      _autoSubmittingTimeout = false;
    }
  }

  // Hoạt động thực địa: đếm ngược trước khi được quét QR.
  // Tính theo mốc kết thúc (không trừ dần từng giây) để ẩn app / thoát ra vào lại vẫn đúng giờ.
  Timer? _activityTimer;
  DateTime? _activityEndsAt;

  int get _secondsLeft {
    final end = _activityEndsAt;
    if (end == null) return 0;
    final ms = end.difference(DateTime.now()).inMilliseconds;
    return ms <= 0 ? 0 : (ms / 1000).ceil();
  }

  /// Đã đếm ngược xong (hoặc hoạt động không đếm giờ): được quét QR. Giữ nguyên khi làm lại câu hỏi.
  bool _activityDone = false;

  /// Hoạt động thực địa: đã check-in tại trạm (máy chủ xác nhận đang trong bán kính).
  /// Chỉ sau khi check-in mới được bắt đầu nhiệm vụ đếm ngược. Đổi sang trạm kế tiếp thì phải check-in lại.
  bool _checkedIn = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Đang ở màn nhiệm vụ này ⇒ ẩn bong bóng đồng hồ nổi của chính nó
    ActiveActivityTimer.instance.openTaskId.value = widget.taskId;
    _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // App ở nền thì timer có thể bị tạm dừng (iOS) hoặc chạy chậm (Android): quay lại thì tính lại ngay.
    if (state == AppLifecycleState.resumed && _phase == _Phase.activity && !_activityDone) {
      _tickActivity();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    final open = ActiveActivityTimer.instance.openTaskId;
    if (open.value == widget.taskId) open.value = null;
    _questionTimer?.cancel();
    _activityTimer?.cancel();
    _positionSub?.cancel();
    _compassSub?.cancel();
    for (final c in _texts.values) {
      c.dispose();
    }
    super.dispose();
  }

  TaskContent get _task => _content!;

  /// Bước dẫn đường có tọa độ trạm: bản đồ phủ kín màn hình, không có AppBar.
  bool get _fullScreenMap => _phase == _Phase.locked && _stationPoint != null;

  LatLng? get _stationPoint {
    final s = _content?.station;
    if (s == null || s.latitude == null || s.longitude == null) return null;
    return LatLng(s.latitude!, s.longitude!);
  }

  LatLng? get _userPoint =>
      (_lat != null && _lng != null) ? LatLng(_lat!, _lng!) : null;

  /// Khoảng cách tính ngay trên máy theo vị trí mới nhất (không chờ backend).
  int? get _liveDistance {
    final station = _stationPoint;
    final user = _userPoint;
    if (station == null || user == null) return null;
    return LocationService.distanceMeters(
      user.latitude,
      user.longitude,
      station.latitude,
      station.longitude,
    ).round();
  }

  /// Bật theo dõi vị trí khi đang ở bước dẫn đường, tắt ở mọi bước khác.
  void _syncTracking() {
    if (!mounted) return;
    if (_phase == _Phase.locked && _stationPoint != null) {
      _positionSub ??= LocationService.positionStream().listen(
        _onPosition,
        onError: (_) {
          // Mất tín hiệu tạm thời: giữ vị trí cuối, du khách vẫn bấm cập nhật được.
        },
      );
      // Máy không có cảm biến từ trường: events là null, chỉ dùng hướng GPS.
      _compassSub ??= FlutterCompass.events?.listen((e) {
        final h = e.heading;
        if (!mounted || h == null) return;
        final next = (h + 360) % 360;
        // Bỏ dao động nhỏ để mũi tên không rung
        final prev = _compassHeading;
        if (prev != null && ((next - prev + 540) % 360 - 180).abs() < 3) return;
        setState(() => _compassHeading = next);
      });
    } else {
      _positionSub?.cancel();
      _positionSub = null;
      _compassSub?.cancel();
      _compassSub = null;
      _heading = null;
      _compassHeading = null;
      _walkRoute = null;
      _walkRouteOrigin = null;
      _walkRouteAt = null;
    }
  }

  /// Hướng để xoay mũi tên: hướng đi theo GPS khi đang đi, la bàn khi đứng yên.
  double? get _effectiveHeading => _heading ?? _compassHeading;

  /// Còn xa trạm: tìm tuyến đi bộ (tìm lại khi đi lệch). Gần trạm: bỏ tuyến, chỉ dùng la bàn.
  Future<void> _refreshWalkRoute() async {
    final user = _userPoint;
    final station = _stationPoint;
    final distance = _liveDistance;
    if (user == null || station == null || distance == null) return;
    if (distance <= _compassRangeMeters || _walkRouteLoading) return;

    final origin = _walkRouteOrigin;
    final movedAway = origin == null ||
        LocationService.distanceMeters(origin.latitude, origin.longitude, user.latitude, user.longitude) >
            _rerouteMeters;
    final at = _walkRouteAt;
    final cooledDown = at == null || DateTime.now().difference(at) > const Duration(seconds: 20);
    if (!movedAway || !cooledDown) return;

    _walkRouteLoading = true;
    _walkRouteAt = DateTime.now();
    try {
      final route = await RouteService().direction(user, station, vehicle: RouteVehicle.walk);
      if (!mounted || _phase != _Phase.locked) return;
      setState(() {
        _walkRoute = route;
        _walkRouteOrigin = user;
      });
    } catch (_) {
      // Không tìm được đường (mất mạng, hết hạn mức): vẫn còn đường thẳng + mũi tên chỉ hướng.
    } finally {
      _walkRouteLoading = false;
    }
  }

  void _onPosition(Position p) {
    if (!mounted) return;
    setState(() {
      _lat = p.latitude;
      _lng = p.longitude;
      // Hướng do GPS tính chỉ đáng tin khi đang đi (trên ~0,7 m/s).
      _heading = (p.speed > 0.7 && p.heading >= 0) ? p.heading : null;
    });
    _refreshWalkRoute();
    // Vào trong bán kính: tự hỏi backend để mở câu hỏi (backend vẫn là nơi xác nhận).
    final distance = _liveDistance;
    final radius = _content?.station?.radiusMeters ?? 50;
    // Nóng – lạnh: lên mức nóng hơn thì rung mạnh dần (tới nơi rung 3 nhịp). Đi xa ra thì chỉ đổi màu,
    // không rung; ra xa hẳn (chừa sai số GPS) thì lần tới lại rung khi tới trạm.
    final warmth = warmthFor(distance, radius);
    if (warmth.index > _warmth.index && (warmth != Warmth.arrived || !_arrivedNotified)) {
      warmth.buzz();
    }
    _warmth = warmth;
    if (distance != null && distance <= radius && !_arrivedNotified) {
      _arrivedNotified = true;
    } else if (distance != null && distance > radius + 20) {
      _arrivedNotified = false;
    }
    final now = DateTime.now();
    final cooledDown =
        _lastAutoCheck == null ||
        now.difference(_lastAutoCheck!) > const Duration(seconds: 8);
    // Hoạt động bắt buộc QR không tự mở được bằng GPS: du khách bấm "Bắt đầu hoạt động".
    if (distance != null &&
        distance <= radius &&
        !_busy &&
        cooledDown &&
        _phase == _Phase.locked &&
        !(_content?.qrRequired ?? false)) {
      _lastAutoCheck = now;
      _locateAndOpen();
    }
  }

  Future<void> _openDirections() async {
    final station = _stationPoint;
    if (station == null) return;
    // Còn xa (trên ~2 km): chỉ đường xe máy thay vì đi bộ.
    final far = (_liveDistance ?? 0) > _walkableMeters;
    final uri = Uri.parse(
      'https://www.google.com/maps/dir/?api=1'
      '&destination=${station.latitude},${station.longitude}&travelmode=${far ? 'two-wheeler' : 'walking'}',
    );
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && mounted) _snack(appL10n.tkMapsFailed);
  }

  Future<void> _load() async {
    setState(() => _phase = _Phase.loading);
    try {
      var content = await _service.getTask(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
      );
      String? restoredQr;
      if (!content.isFinished && !content.unlocked && content.qrRequired) {
        final savedQr = await ActivityTimerStore.loadQr(
          journeyId: widget.journeyId,
          taskId: widget.taskId,
          questionIndex: content.questionIndex,
        );
        if (savedQr != null) {
          final unlockedContent = await _service.getTask(
            journeyId: widget.journeyId,
            taskId: widget.taskId,
            qrValue: savedQr,
          );
          if (unlockedContent.unlocked && !unlockedContent.isFinished) {
            content = unlockedContent;
            restoredQr = savedQr;
          } else {
            await ActivityTimerStore.clear(journeyId: widget.journeyId, taskId: widget.taskId);
          }
        }
      }
      final resumeAt = restoredQr == null ? await _restoreActivity(content) : null;
      if (!mounted) return;
      setState(() {
        _content = content;
        _error = null;
        _wrongRetryResult = null;
        if (restoredQr != null) {
          // Đã quét QR ở trạm này trước đó và còn lượt: mở thẳng màn câu hỏi, không bắt quét lại QR.
          _qr = restoredQr;
          _checkedIn = true;
          _activityDone = true;
          _phase = _Phase.quiz;
          _index = 0;
        } else if (resumeAt != null) {
          // Đang đếm dở (hoặc đã hết giờ nhưng chưa quét QR) ở trạm này: vào thẳng bước hoạt động,
          // không bắt check-in và đếm lại từ đầu.
          _phase = _Phase.activity;
          _checkedIn = true;
          _activityEndsAt = resumeAt;
          _activityDone = _secondsLeft == 0;
          // Đếm dở: hẹn lại thông báo (phòng khi lịch cũ đã bị huỷ lúc hệ thống dọn app).
          if (!_activityDone) _scheduleTimeUpReminder(resumeAt);
        } else {
          _phase = _Phase.intro;
        }
      });
      if (resumeAt != null) {
        _publishActivity(resumeAt);
        _runActivityTimer();
        ActiveActivityTimer.instance.refreshOverlayPermission();
      } else if (restoredQr == null) {
        _refreshIntroDistance();
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _phase = _Phase.error;
      });
    }
    _syncTracking();
  }

  /// Lấy vị trí hiện tại rồi hỏi lại backend: đứng đúng trạm thì mở câu hỏi, sai thì còn khoảng cách.
  Future<void> _locateAndOpen({String? qr}) async {
    setState(() {
      _busy = true;
      _locationMessage = null;
    });
    try {
      if (qr == null) {
        final position = await LocationService.currentPosition();
        _lat = position.latitude;
        _lng = position.longitude;
      }
      final content = await _service.getTask(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
        latitude: qr == null ? _lat : null,
        longitude: qr == null ? _lng : null,
        qrValue: qr,
      );
      if (!mounted) return;
      if (content.isFinished) _clearActivity();
      _qr = (qr != null && content.unlocked) ? qr : null;
      if (_qr != null && !content.isFinished) {
        await ActivityTimerStore.saveQr(
          journeyId: widget.journeyId,
          taskId: widget.taskId,
          questionIndex: content.questionIndex,
          qrValue: _qr!,
        );
      }
      if (qr != null && !content.unlocked && !content.isFinished) {
        _snack(content.qrRequired
            ? appL10n.tkQrMismatchActivity
            : appL10n.tkQrMismatchStop);
      }
      setState(() {
        _content = content;
        _phase = content.isFinished
            ? _Phase.intro
            : content.unlocked
                ? _Phase.quiz
                // Đã làm xong hoạt động mà QR sai: ở lại bước quét QR, không bắt đếm ngược lại.
                : (content.qrRequired && _activityDone ? _Phase.activity : _Phase.locked);
        _index = 0;
      });
    } on LocationException catch (e) {
      if (!mounted) return;
      setState(() {
        _locationMessage = e.message;
        _locationNeedsSettings = e.needsSettings;
        if (_phase == _Phase.intro) _phase = _Phase.locked;
      });
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
      _syncTracking();
    }
  }

  Future<void> _scanQr() async {
    final value = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => QrScanScreen(
          title: _task.qrRequired ? appL10n.tkQrConfirmTitle : appL10n.tkQrStopTitle,
          hint: _task.station != null
              ? appL10n.tkQrAtPlace(_task.station!.name)
              : appL10n.tkQrNextStop,
        ),
      ),
    );
    if (value != null && mounted) await _locateAndOpen(qr: value);
  }

  // ── Hoạt động thực địa (tour 5 bước) ───────────────────────────────────────

  /// Check-in tại trạm: lấy GPS hiện tại, gửi lên máy chủ và dùng khoảng cách MÁY CHỦ tính để xác nhận
  /// du khách đang trong bán kính trạm. Check-in xong mới mở khóa nút bắt đầu nhiệm vụ đếm ngược.
  Future<void> _checkIn() async {
    setState(() {
      _busy = true;
      _locationMessage = null;
    });
    try {
      final position = await LocationService.currentPosition();
      _lat = position.latitude;
      _lng = position.longitude;
      final content = await _service.getTask(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
        latitude: _lat,
        longitude: _lng,
      );
      if (!mounted) return;
      final radius = content.station?.radiusMeters ?? _task.station?.radiusMeters ?? 50;
      final distance = content.distanceMeters ?? _liveDistance;
      final inside = distance != null && distance <= radius;
      setState(() {
        _content = content;
        _checkedIn = inside;
      });
      if (inside) {
        ExperienceFeedback.instance.onCheckIn();
        showPointsBurst(context, text: appL10n.tkCheckedIn, icon: Icons.where_to_vote_rounded);
      } else {
        _snack(distance == null
            ? appL10n.tkNoLocation
            : appL10n.tkTooFarToCheckIn(formatDistance(distance), '$radius'));
      }
    } on LocationException catch (e) {
      if (!mounted) return;
      setState(() {
        _locationMessage = e.message;
        _locationNeedsSettings = e.needsSettings;
      });
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Bắt đầu hoạt động tại checkpoint: đồng bộ mốc `activityStartedAt` ở server, đếm ngược rồi mới quét QR.
  /// Chấp nhận GPS trong bán kính (sau `_checkIn`) HOẶC mã QR/mã chữ ngắn tại chỗ (dự phòng khi GPS trong nhà yếu).
  Future<void> _startActivity({String? qr}) async {
    var seconds = _task.durationSeconds ?? 0;
    DateTime? serverStart;
    if (qr != null || _lat != null || _lng != null) {
      setState(() => _busy = true);
      try {
        final started = await _service.startActivity(
          journeyId: widget.journeyId,
          taskId: widget.taskId,
          latitude: qr == null ? _lat : null,
          longitude: qr == null ? _lng : null,
          qrValue: qr,
        );
        serverStart = started.startedAt;
        if (started.durationSeconds > 0) seconds = started.durationSeconds;
      } on ApiException catch (e) {
        if (mounted) {
          setState(() => _busy = false);
          _snack(e.message);
        }
        return;
      } finally {
        if (mounted) setState(() => _busy = false);
      }
    }
    if (!mounted) return;
    _activityTimer?.cancel();
    final base = serverStart ?? DateTime.now();
    final endsAt = seconds > 0 ? base.add(Duration(seconds: seconds)) : null;
    setState(() {
      _checkedIn = true;
      _phase = _Phase.activity;
      _activityEndsAt = endsAt;
      _activityDone = endsAt == null || _secondsLeft == 0;
    });
    _syncTracking();
    if (endsAt == null) return;
    ActivityTimerStore.save(
      journeyId: widget.journeyId,
      taskId: widget.taskId,
      questionIndex: _task.questionIndex,
      endsAt: endsAt,
    );
    _publishActivity(endsAt);
    if (!_activityDone) _scheduleTimeUpReminder(endsAt);
    _runActivityTimer();
    ActiveActivityTimer.instance.askOverlayPermissionOnce(context);
  }

  /// Quét QR / nhập mã chữ ngắn tại điểm hoạt động để bắt đầu đếm ngược khi GPS trong nhà bị lệch.
  Future<void> _scanQrToStartActivity() async {
    final value = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => QrScanScreen(
          title: appL10n.tkQrFallbackStart,
          hint: _task.station != null
              ? appL10n.tkQrAtPlace(_task.station!.name)
              : appL10n.tkQrNextStop,
        ),
      ),
    );
    if (value != null && mounted) {
      await _startActivity(qr: value);
    }
  }

  /// Bỏ qua riêng một hoạt động thực địa tùy chọn (không kéo tụt cả trạm).
  Future<void> _skipOptionalActivity() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(appL10n.tkSkipActivityTitle),
        content: Text(appL10n.tkSkipActivityBody),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(appL10n.commonCancel)),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: Text(appL10n.tkSkipActivity)),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await _service.skipTask(journeyId: widget.journeyId, taskId: widget.taskId);
      if (!mounted) return;
      _clearActivity();
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Báo cho bong bóng đồng hồ nổi: rời màn này vẫn thấy thời gian còn lại, chạm để quay lại.
  void _publishActivity(DateTime endsAt) {
    final task = _content;
    ActiveActivityTimer.instance.start(ActiveActivity(
      journeyId: widget.journeyId,
      taskId: widget.taskId,
      destinationId: widget.destinationId,
      taskName: task?.name ?? widget.fallbackName,
      destinationName: task?.station?.name ?? widget.destinationName,
      endsAt: endsAt,
      totalSeconds: task?.durationSeconds ?? 0,
    ));
  }

  /// Id thông báo hẹn giờ của hoạt động này (cố định theo hành trình + nhiệm vụ, ổn định giữa các lần mở
  /// app ⇒ hẹn lại / huỷ đúng cái; `Object.hash` đổi theo từng lần chạy nên không dùng).
  int get _reminderId => NotificationAlerts.activityReminderId(widget.journeyId, widget.taskId);

  /// Hẹn thông báo hệ thống lúc hết giờ: du khách cất điện thoại đi tham quan vẫn được nhắc quay lại quét QR.
  void _scheduleTimeUpReminder(DateTime endsAt) {
    final task = _content;
    NotificationAlerts.instance.scheduleReminder(
      id: _reminderId,
      at: endsAt,
      title: appL10n.tkTimeUpTitle(task?.name ?? widget.fallbackName),
      body: appL10n.tkTimeUpBody(task?.station?.name ?? widget.destinationName),
      // Chạm vào thông báo ⇒ mở thẳng màn nhiệm vụ này để quét QR
      payload: NotificationAlerts.activityPayload(widget.journeyId, widget.taskId),
    );
  }

  /// Timer chỉ để vẽ lại màn hình; số giây còn lại luôn tính từ [_activityEndsAt].
  void _runActivityTimer() {
    _activityTimer?.cancel();
    _activityTimer = null;
    if (_activityDone || _activityEndsAt == null) return;
    _activityTimer = Timer.periodic(const Duration(milliseconds: 500), (_) => _tickActivity());
  }

  void _tickActivity() {
    if (!mounted) {
      _activityTimer?.cancel();
      return;
    }
    if (_activityDone) return;
    final finished = _secondsLeft == 0;
    setState(() {
      if (finished) _activityDone = true;
    });
    if (finished) {
      _activityTimer?.cancel();
      _activityTimer = null;
      // Âm thanh + rung lúc hết giờ do ActiveActivityTimer phát (thông báo "Hết giờ" có chuông) — KHÔNG huỷ
      // thông báo ở đây, nếu không thì đang mở màn này sẽ chỉ rung mà không có tiếng.
      ExperienceFeedback.instance.onComplete();
      showPointsBurst(context, text: appL10n.tkTimeUp, icon: Icons.alarm_on_rounded);
    }
  }

  /// Mốc kết thúc đã lưu của trạm hiện tại (nếu có) để tiếp tục đếm sau khi thoát ra vào lại.
  Future<DateTime?> _restoreActivity(TaskContent content) async {
    if (content.isFinished) {
      _clearActivity();
      return null;
    }
    if (!content.qrRequired || content.unlocked || (content.durationSeconds ?? 0) <= 0) return null;
    // Ưu tiên mốc server (đồng bộ khi đổi điện thoại hoặc xóa cache)
    if (content.activityStartedAt != null) {
      return content.activityStartedAt!.add(Duration(seconds: content.durationSeconds!));
    }
    final saved = await ActivityTimerStore.load(
      journeyId: widget.journeyId,
      taskId: widget.taskId,
      questionIndex: content.questionIndex,
    );
    if (saved == null) return null;
    // Đối tác rút ngắn thời lượng (vd. 30 phút → 1 phút) khi du khách đang đếm dở:
    // không bắt chờ hết mốc cũ, cắt theo thời lượng mới tính từ bây giờ.
    final latest = DateTime.now().add(Duration(seconds: content.durationSeconds!));
    if (!saved.isAfter(latest)) return saved;
    // ⚠️ Phải LƯU mốc đã cắt: không lưu thì lần mở sau lại cắt từ mốc cũ ⇒ đồng hồ luôn đếm lại từ đầu.
    await ActivityTimerStore.save(
      journeyId: widget.journeyId,
      taskId: widget.taskId,
      questionIndex: content.questionIndex,
      endsAt: latest,
    );
    return latest;
  }

  /// Bỏ trạng thái hoạt động (xong trạm / xong nhiệm vụ / sang trạm mới).
  void _clearActivity() {
    _activityTimer?.cancel();
    _activityTimer = null;
    NotificationAlerts.instance.cancelReminder(_reminderId);
    _activityEndsAt = null;
    _activityDone = false;
    ActivityTimerStore.clear(journeyId: widget.journeyId, taskId: widget.taskId);
    ActiveActivityTimer.instance.clear(journeyId: widget.journeyId, taskId: widget.taskId);
  }

  void _start() {
    if (_task.requiresLocation) {
      _locateAndOpen();
    } else {
      final count = _task.questions.length;
      final startIdx = _perQuestionMode && count > 0 ? _task.questionIndex.clamp(0, count - 1) : 0;
      setState(() {
        _phase = _Phase.quiz;
        _reveal = null;
        _answeredReviews.clear();
        // Câu đố trả lời từng câu: mở lại thì làm tiếp từ câu đang dở.
        _index = startIdx;
        _resumedFrom = startIdx;
      });
      if (_perQuestionMode && count > 0) {
        _beginQuestionTimer(_task.questions[startIdx]);
      }
    }
  }

  bool _isAnswered(TaskQuestion q) {
    if (q.isUnsupported) return false;
    if (q.isText) return _texts[q.id]?.text.trim().isNotEmpty ?? false;
    if (q.isOrdering) return q.options.length > 1; // thứ tự hiện tại cũng là một câu trả lời
    if (q.isNumber) return _numbers.containsKey(q.id);
    if (q.isMatching) return (_matches[q.id]?.length ?? 0) == q.options.length;
    return _choices.containsKey(q.id);
  }

  List<int> _orderOf(TaskQuestion q) => _orders[q.id] ?? [for (final o in q.options) o.id];

  AnswerDraft _draftFor(TaskQuestion q) {
    if (q.isText) return AnswerDraft(questionId: q.id, text: _texts[q.id]?.text.trim());
    if (q.isOrdering) return AnswerDraft(questionId: q.id, answerIds: _orderOf(q));
    if (q.isNumber) return AnswerDraft(questionId: q.id, numberValue: _numbers[q.id]);
    if (q.isMatching) {
      final map = _matches[q.id] ?? const {};
      return AnswerDraft(
        questionId: q.id,
        matches: [for (final e in map.entries) MatchPair(leftId: e.key, rightKey: e.value)],
      );
    }
    return AnswerDraft(questionId: q.id, answerId: _choices[q.id]);
  }

  void _clearAnswers() {
    _choices.clear();
    _orders.clear();
    _numbers.clear();
    _matches.clear();
    _selectedMatchLeft = null;
    for (final c in _texts.values) {
      c.clear();
    }
    _reveal = null;
    _wrongRetryResult = null;
  }

  /// Trả lời câu hiện tại (chế độ từng câu): dừng đồng hồ, hiện ngay đúng/sai + đáp án + giải thích.
  Future<void> _answerCurrent(TaskQuestion q) async {
    _stopQuestionTimer();
    setState(() => _busy = true);
    try {
      final result = await _service.answerQuestion(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
        answer: _draftFor(q),
      );
      if (!mounted) return;
      _changed = true;
      if (result.lastAnswerCorrect == true) {
        ExperienceFeedback.instance.onCorrect();
      } else {
        ExperienceFeedback.instance.onWrong();
      }
      setState(() {
        _reveal = result;
        _answeredReviews.addAll(result.review);
      });
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Sau khi xem đáp án: sang câu tiếp (và bắt đầu đồng hồ 20s/30s/40s mới), hoặc màn tổng kết.
  void _afterReveal() {
    final r = _reveal;
    if (r == null) return;
    if (!r.completed) {
      final nextIndex = _index + 1;
      setState(() {
        _reveal = null;
        _index = nextIndex;
      });
      if (_perQuestionMode && nextIndex < _task.questions.length) {
        _beginQuestionTimer(_task.questions[nextIndex]);
      }
      return;
    }
    setState(() {
      _result = TaskSubmitResult(
        status: r.status,
        pointsEarned: r.pointsEarned,
        attempts: r.attempts,
        maxAttempts: r.maxAttempts,
        attemptsRemaining: r.attemptsRemaining,
        totalQuestions: r.totalQuestions,
        correctCount: r.correctCount,
        questionIndex: r.questionIndex,
        lastAnswerCorrect: r.lastAnswerCorrect,
        review: List.of(_answeredReviews),
      );
      _reveal = null;
      _phase = _Phase.result;
    });
    if (r.pointsEarned > 0) showPointsBurst(context, text: appL10n.tkPlusPoints(r.pointsEarned));
  }

  TextEditingController _controllerFor(int questionId) =>
      _texts.putIfAbsent(questionId, () => TextEditingController());

  Future<void> _submit() async {
    final task = _task;
    setState(() {
      _busy = true;
      _wrongRetryResult = null;
    });
    try {
      double? lat = _lat;
      double? lng = _lng;
      if (task.requiresLocation && _qr == null) {
        // Làm mới vị trí ngay lúc nộp; nếu thất bại thì dùng tọa độ lúc mở khóa.
        try {
          final p = await LocationService.currentPosition();
          lat = p.latitude;
          lng = p.longitude;
        } on LocationException {
          // dùng tọa độ cũ
        }
      }
      final answers = [for (final q in task.questions) _draftFor(q)];
      final result = await _service.submitTask(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
        answers: answers,
        latitude: lat,
        longitude: lng,
        qrValue: _qr,
      );
      if (!mounted) return;
      _changed = true;
      final retryableWrong =
          !result.completed && !result.exhausted && result.lastAnswerCorrect != true;
      final jumpedBackStation = task.sequential && task.questionIndex > 0 && result.questionIndex == 0;
      if (retryableWrong && !jumpedBackStation) {
        // Trả lời sai nhưng còn lượt (và vẫn ở trạm hiện tại): giữ nguyên màn trả lời + trừ lượt ngay,
        // giữ nguyên mã QR đã quét để không bắt quét lại.
        ExperienceFeedback.instance.onWrong();
        setState(() {
          _content = task.withProgress(
            attempts: result.attempts,
            attemptsRemaining: result.attemptsRemaining,
            status: result.status,
          );
          _wrongRetryResult = result;
          _result = null;
          _phase = _Phase.quiz;
        });
        return;
      }

      // Xong trạm này (đúng) hoặc hết lượt: mốc đếm ngược và QR đã lưu không còn dùng nữa.
      final stationDone = result.completed || result.lastAnswerCorrect == true || result.exhausted;
      setState(() {
        _result = result;
        _wrongRetryResult = null;
        _phase = _Phase.result;
        if (stationDone) {
          _qr = null;
          _clearActivity();
        }
      });
      _syncTracking();
      if (result.completed) {
        // Câu đố chấm theo câu có thể nhận một phần (hoặc 0) điểm: hiện đúng số điểm nhận được.
        final earned = task.perQuestionPoints || result.pointsEarned > 0
            ? result.pointsEarned
            : task.pointsReward;
        if (earned > 0) {
          ExperienceFeedback.instance.onComplete();
          showPointsBurst(context, text: appL10n.tkPlusPoints(earned));
        } else {
          ExperienceFeedback.instance.onWrong();
        }
      } else if (result.lastAnswerCorrect == true) {
        ExperienceFeedback.instance.onCorrect();
        showPointsBurst(
          context,
          text: appL10n.tkLeg(result.questionIndex, result.totalQuestions),
          icon: Icons.check_circle_rounded,
        );
      } else {
        ExperienceFeedback.instance.onWrong();
      }
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _retry() async {
    _clearAnswers();
    _result = null;
    _index = 0;
    // Nếu còn giữ QR hợp lệ ở trạm hiện tại ⇒ mở thẳng màn câu hỏi, không bắt quét lại QR.
    if (_qr != null) {
      await _locateAndOpen(qr: _qr);
      return;
    }
    if ((_content?.qrRequired ?? false) && _activityDone) {
      setState(() => _phase = _Phase.activity);
      return;
    }
    await _load();
  }

  Future<void> _continueNextStation() async {
    _clearAnswers();
    _result = null;
    _qr = null;
    _checkedIn = false; // trạm mới: phải tới nơi và check-in lại
    await _locateAndOpen();
  }

  Future<void> _showClue() async {
    setState(() => _busy = true);
    try {
      final clue = await _service.getClue(
        journeyId: widget.journeyId,
        taskId: widget.taskId,
      );
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        backgroundColor: Colors.white,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
        builder: (ctx) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.lightbulb_rounded, color: AppCultureColors.gold),
                    const SizedBox(width: 8),
                    Text(
                      appL10n.tkClue,
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  clue.clue,
                  style: const TextStyle(
                    fontSize: 14.5,
                    height: 1.5,
                    color: AppCultureColors.textDark,
                  ),
                ),
                const SizedBox(height: 18),
                PrimaryButton(
                  label: appL10n.tkGotIt,
                  onPressed: () => Navigator.pop(ctx),
                ),
              ],
            ),
          ),
        ),
      );
    } on ApiException catch (e) {
      if (mounted) _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _snack(String text) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(text), behavior: SnackBarBehavior.floating),
    );
  }

  /// Thoát giữa chừng thì hỏi lại (tránh vuốt / bấm quay lại nhầm):
  /// - đang trả lời câu đố từng câu (tiến độ lưu theo từng câu trên máy chủ);
  /// - đang ở bước hoạt động thực địa (đang đếm ngược, hoặc hết giờ mà chưa quét QR).
  bool get _confirmBeforeExit => (_phase == _Phase.quiz && _perQuestionMode) || _phase == _Phase.activity;

  /// Rời màn nhiệm vụ; đang làm dở thì hỏi "Thoát nhiệm vụ?" trước.
  Future<void> _leave() async {
    if (_confirmBeforeExit) {
      final leave = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(appL10n.tkExitConfirmTitle),
          // Hoạt động thực địa: thời gian vẫn đếm (bong bóng / ô nổi / thông báo); câu đố: tiến độ đã lưu
          content: Text(_phase == _Phase.activity ? appL10n.tkExitActivityBody : appL10n.tkExitConfirmBody),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(appL10n.tkStay)),
            FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: Text(appL10n.tkExit)),
          ],
        ),
      );
      if (leave != true || !mounted) return;
    }
    // Xóa openTaskId ngay khi rời màn để bong bóng đếm ngược hiện tức thì (không chờ xong hiệu ứng đóng màn).
    final open = ActiveActivityTimer.instance.openTaskId;
    if (open.value == widget.taskId) open.value = null;
    Navigator.of(context).pop(_changed);
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      child: Scaffold(
        backgroundColor: AppCultureColors.background,
        appBar: _fullScreenMap
            ? null
            : AppBar(
                backgroundColor: Colors.white,
                elevation: 0,
                scrolledUnderElevation: 0,
                centerTitle: true,
                iconTheme: const IconThemeData(
                  color: AppCultureColors.textDark,
                ),
                leading: IconButton(
                  icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 18),
                  onPressed: _leave,
                ),
                title: Column(
                  children: [
                    Text(
                      _perQuestionMode
                          ? appL10n.seCulturalQuiz
                          : (_content?.qrRequired == true
                              ? appL10n.seFieldActivity
                              : (_content?.name ?? widget.fallbackName)),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                    Text(
                      widget.destinationName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 11.5,
                        color: AppCultureColors.textMuted,
                      ),
                    ),
                  ],
                ),
                actions: [
                  // Ẩn nút Gợi ý AI trong lúc đồng hồ Câu đố văn hóa đang đếm ngược (chống tra cứu giữa giờ).
                  if (!(_phase == _Phase.quiz && _perQuestionMode && _reveal == null))
                    TextButton.icon(
                      onPressed: () => AiGuideChatScreen.showSheet(
                        context,
                        destinationId: widget.destinationId,
                        destinationName: widget.destinationName,
                        taskId: widget.taskId,
                        taskName: _content?.name ?? widget.fallbackName,
                      ),
                      icon: const Icon(Icons.auto_awesome_rounded, size: 17, color: AppCultureColors.gold),
                      label: Text(
                        context.l10n.aiHintButton,
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppCultureColors.amberDark),
                      ),
                    ),
                ],
              ),
        body: AnimatedSwitcher(
          duration: const Duration(milliseconds: 250),
          child: KeyedSubtree(key: ValueKey(_phase), child: _buildPhase()),
        ),
      ),
    );
  }

  Widget _buildPhase() {
    switch (_phase) {
      case _Phase.loading:
        return const Center(
          child: CircularProgressIndicator(
            color: AppCultureColors.heritageJade,
          ),
        );
      case _Phase.error:
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(
                  Icons.error_outline_rounded,
                  size: 46,
                  color: AppCultureColors.warning,
                ),
                const SizedBox(height: 12),
                Text(
                  _error ?? appL10n.tkLoadFailed,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 16),
                OutlinedButton(onPressed: _load, child: Text(appL10n.commonRetry)),
              ],
            ),
          ),
        );
      case _Phase.intro:
        return _buildIntro();
      case _Phase.locked:
        return _buildLocked();
      case _Phase.activity:
        return _buildActivity();
      case _Phase.quiz:
        return _buildQuiz();
      case _Phase.result:
        return _buildResult();
    }
  }

  // ── Giới thiệu nhiệm vụ ─────────────────────────────────────────────────────

  /// Danh sách trạm để hiển thị chặng: ưu tiên danh sách đầy đủ, bản backend cũ chỉ có trạm hiện tại.
  List<TaskStation> get _stations {
    final task = _task;
    if (task.stations.isNotEmpty) return task.stations;
    return task.station == null ? const [] : [task.station!];
  }

  /// Vị trí một lần ở màn giới thiệu để biết đã đứng trong bán kính trạm hay chưa (không chặn giao diện).
  Future<void> _refreshIntroDistance() async {
    final task = _content;
    if (task == null ||
        !task.requiresLocation ||
        task.isFinished ||
        _stationPoint == null) {
      return;
    }
    setState(() => _locatingIntro = true);
    try {
      final p = await LocationService.currentPosition();
      if (!mounted) return;
      setState(() {
        _lat = p.latitude;
        _lng = p.longitude;
        _introLocationError = null;
      });
    } on LocationException catch (e) {
      if (mounted) setState(() => _introLocationError = e.message);
    } finally {
      if (mounted) setState(() => _locatingIntro = false);
    }
  }

  /// Ô "Đang làm dở": thanh tiến độ + "Đã trả lời 2/3 câu · đúng 2 · +20 điểm".
  Widget _buildInProgress(TaskContent task) {
    final answered = task.questionIndex;
    final total = task.totalQuestions;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppCultureColors.jadeTint,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppTone.jade.soft),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.history_rounded, size: 18, color: AppCultureColors.heritageJade),
              const SizedBox(width: 6),
              Text(
                appL10n.tkInProgressTitle,
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppCultureColors.heritageJade),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              for (var i = 0; i < total; i++) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(
                  child: Container(
                    height: 6,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(999),
                      color: i < answered ? AppCultureColors.heritageJade : Colors.white,
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 8),
          Text(
            appL10n.tkInProgressSummary(answered, total, task.correctCount ?? 0, task.pointsSoFar ?? 0),
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppCultureColors.textDark),
          ),
        ],
      ),
    );
  }

  Widget _buildIntro() {
    final task = _task;
    final stations = task.requiresLocation ? _stations : const <TaskStation>[];
    final radius = task.station?.radiusMeters ?? 50;
    final distance = _liveDistance;
    final atStation = distance != null && distance <= radius;
    // Cần đi tới trạm trước: nhiệm vụ theo vị trí, trạm hiện tại có tọa độ và chưa vào bán kính
    final needsTravel =
        task.requiresLocation && _stationPoint != null && !atStation;
    final showDescription =
        task.description.trim().length > 3 &&
        task.description.trim() != task.name.trim();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        SoftCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 52,
                height: 52,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: task.requiresLocation ? AppCultureColors.jadeTint : AppCultureColors.brassTint,
                  border: Border.all(color: task.requiresLocation ? AppTone.jade.soft : AppTone.brass.soft),
                ),
                child: Icon(
                  task.requiresLocation
                      ? Icons.explore_rounded
                      : Icons.quiz_rounded,
                  color: task.requiresLocation ? AppCultureColors.heritageJade : AppCultureColors.brass700,
                  size: 26,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      task.requiresLocation
                          ? appL10n.tkFieldMission
                          : appL10n.tkHeritageQuiz,
                      style: const TextStyle(
                        fontSize: 12,
                        letterSpacing: 0.2,
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.heritageJade,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      task.name,
                      style: const TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w700,
                        height: 1.2,
                      ),
                    ),
                    if (showDescription) ...[
                      const SizedBox(height: 6),
                      Text(
                        task.description,
                        style: const TextStyle(
                          fontSize: 13.5,
                          height: 1.5,
                          color: AppCultureColors.textMuted,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        // Câu đố đang làm dở (đã trả lời ≥ 1 câu): hiện tiến độ đã lưu để du khách biết sẽ làm tiếp
        if (task.isInProgressQuiz) ...[
          _buildInProgress(task),
          const SizedBox(height: 14),
        ],
        if (stations.isNotEmpty) ...[
          _buildStationList(task, stations, distance: distance, radius: radius),
          const SizedBox(height: 14),
        ],
        Row(
          children: [
            Expanded(
              child: _stat(
                Icons.help_outline_rounded,
                '${task.totalQuestions}',
                appL10n.tkQuestionsLabel,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _stat(
                Icons.stars_rounded,
                '+${task.pointsReward}',
                appL10n.tkBonusLabel,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _stat(
                Icons.replay_rounded,
                '${task.attemptsRemaining}/${task.maxAttempts}',
                appL10n.tkAttemptsLabel,
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        SoftCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                appL10n.tkRules,
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
              ),
              const SizedBox(height: 10),
              if (_perQuestionMode) ...[
                _rule(
                  Icons.stars_outlined,
                  appL10n.tkRulePerQuestionPoints,
                ),
                _rule(
                  Icons.bolt_rounded,
                  appL10n.tkRulePerQuestionOnce,
                ),
                _rule(
                  Icons.bookmark_added_outlined,
                  appL10n.tkRulePerQuestionResume,
                ),
              ] else ...[
                _rule(
                  Icons.check_circle_outline_rounded,
                  appL10n.tkRuleAllCorrect,
                ),
                if (task.requiresLocation) ...[
                  _rule(
                    Icons.place_outlined,
                    appL10n.tkRuleLocation,
                  ),
                  _rule(
                    Icons.refresh_rounded,
                    appL10n.tkRuleRestart,
                  ),
                ] else
                  _rule(
                    Icons.refresh_rounded,
                    appL10n.tkRuleRetry(task.maxAttempts),
                  ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 20),
        if (task.isCompleted)
          _banner(
            Icons.verified_rounded,
            appL10n.tkMissionDone,
            AppCultureColors.jadeLight,
            AppCultureColors.jadeDark,
          )
        else if (task.isFailed)
          _banner(
            Icons.block_rounded,
            appL10n.tkNoAttempts,
            AppCultureColors.lacquer100,
            AppCultureColors.error,
          )
        else
          Row(
            children: [
              Expanded(
                child: PrimaryButton(
                  label: needsTravel
                      ? appL10n.tkDirectionsToStop
                      : task.isInProgressQuiz
                          ? appL10n.tkContinueFromQuestion(task.questionIndex + 1)
                          : (task.attempts > 0
                                ? appL10n.tkRetryMission
                                : appL10n.tkStartMission),
                  icon: needsTravel
                      ? Icons.near_me_rounded
                      : Icons.play_arrow_rounded,
                  loading: _busy,
                  onPressed: _start,
                ),
              ),
              if (task.requiresLocation) ...[
                const SizedBox(width: 10),
                Tooltip(
                  message: appL10n.tkViewClue,
                  child: OutlinedButton(
                    onPressed: _busy ? null : _showClue,
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(56, 52),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      foregroundColor: AppCultureColors.amberDark,
                      side: const BorderSide(
                        color: AppCultureColors.rewardBorder,
                        width: 1.5,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.lightbulb_outline_rounded, size: 20),
                        SizedBox(width: 6),
                        Text(
                          appL10n.tkClue,
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (!task.isFinished && task.optional && !task.isSkipped) ...[
            const SizedBox(height: 10),
            Center(
              child: TextButton.icon(
                onPressed: _busy ? null : _skipOptionalActivity,
                icon: const Icon(Icons.skip_next_rounded, size: 18),
                label: Text(
                  appL10n.tkSkipActivity,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                style: TextButton.styleFrom(
                  foregroundColor: AppCultureColors.textMuted,
                ),
              ),
            ),
          ],
      ],
    );
  }

  /// Các chặng của nhiệm vụ thực địa: đã qua (✓), đang mở (kèm khoảng cách), chưa tới lượt (khóa).
  Widget _buildStationList(
    TaskContent task,
    List<TaskStation> stations, {
    required int? distance,
    required int radius,
  }) {
    final current = task.isCompleted ? stations.length : task.questionIndex;
    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                appL10n.tkStages,
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
              ),
              const Spacer(),
              Text(
                appL10n.tkStagesDone(current.clamp(0, stations.length), stations.length),
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: AppCultureColors.textMuted,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          for (var i = 0; i < stations.length; i++)
            _stationRow(
              index: i,
              station: stations[i],
              done: i < current,
              active: i == current && !task.isFinished,
              isLast: i == stations.length - 1,
              distance: distance,
              radius: radius,
            ),
        ],
      ),
    );
  }

  Widget _stationRow({
    required int index,
    required TaskStation station,
    required bool done,
    required bool active,
    required bool isLast,
    required int? distance,
    required int radius,
  }) {
    final arrived = active && distance != null && distance <= radius;
    final Color tone = done
        ? AppCultureColors.heritageJade
        : active
        ? (arrived ? AppCultureColors.heritageJade : AppCultureColors.oceanBlue)
        : AppCultureColors.textLight;

    late final String status;
    if (done) {
      status = appL10n.statusCompleted;
    } else if (!active) {
      status = appL10n.tkUnlockAfterStage(index);
    } else if (_locatingIntro && distance == null) {
      status = appL10n.tkLocating;
    } else if (distance == null) {
      status = _introLocationError ?? appL10n.tkNoPosition;
    } else if (arrived) {
      status = appL10n.tkArrivedReady;
    } else {
      status = appL10n.tkDistanceRadius(formatDistance(distance), '$radius');
    }

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 34,
            child: Column(
              children: [
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: done || active
                        ? tone
                        : AppCultureColors.surfaceSubtle,
                    border: active
                        ? Border.all(
                            color: tone.withValues(alpha: 0.3),
                            width: 4,
                          )
                        : null,
                  ),
                  alignment: Alignment.center,
                  child: done
                      ? const Icon(
                          Icons.check_rounded,
                          size: 16,
                          color: Colors.white,
                        )
                      : active
                      ? Text(
                          '${index + 1}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        )
                      : const Icon(
                          Icons.lock_rounded,
                          size: 14,
                          color: AppCultureColors.textLight,
                        ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(vertical: 3),
                      color: done
                          ? AppCultureColors.heritageJade
                          : AppCultureColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 14, top: 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    appL10n.tkStageAt(index + 1, station.name),
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: done || active
                          ? AppCultureColors.textDark
                          : AppCultureColors.textMuted,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    status,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      color: active ? tone : AppCultureColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (active && !arrived && _stationPoint != null)
            IconButton(
              tooltip: appL10n.tkRefreshDistance,
              onPressed: _locatingIntro ? null : _refreshIntroDistance,
              icon: _locatingIntro
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(
                      Icons.my_location_rounded,
                      size: 20,
                      color: AppCultureColors.oceanBlue,
                    ),
            ),
        ],
      ),
    );
  }

  Widget _stat(IconData icon, String value, String label) {
    return SoftCard(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
      child: Column(
        children: [
          Icon(icon, color: AppCultureColors.heritageJade, size: 22),
          const SizedBox(height: 6),
          Text(
            value,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
          ),
          Text(
            label,
            style: const TextStyle(
              fontSize: 11,
              color: AppCultureColors.textMuted,
            ),
          ),
        ],
      ),
    );
  }

  Widget _rule(IconData icon, String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: AppCultureColors.heritageJade),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 13,
                height: 1.45,
                color: AppCultureColors.textMuted,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _banner(
    IconData icon,
    String text,
    Color background,
    Color foreground,
  ) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Icon(icon, color: foreground),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: TextStyle(color: foreground, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }

  // ── Dẫn đường tới trạm (nhiệm vụ cần vị trí) ───────────────────────────────

  Widget _buildLocked() {
    final stationPoint = _stationPoint;
    if (stationPoint == null) return _buildLockedWithoutMap();

    final task = _task;
    final station = task.station!;
    final radius = station.radiusMeters ?? 50;
    final userPoint = _userPoint;
    final distance = _liveDistance ?? task.distanceMeters;
    final bearing = userPoint == null
        ? null
        : bearingBetween(userPoint, stationPoint);
    final arrived = distance != null && distance <= radius;
    final closeness = distance == null
        ? 0.0
        : (radius / (distance <= 0 ? 1 : distance)).clamp(0.0, 1.0);
    final topInset = MediaQuery.paddingOf(context).top;

    return Stack(
      children: [
        Positioned.fill(
          child: StationMap(
            key: _mapKey,
            station: stationPoint,
            stationName: station.name,
            radiusMeters: radius,
            user: userPoint,
            heading: _effectiveHeading,
            satellite: _satellite,
            route: distance != null && distance > _compassRangeMeters ? _walkRoute?.points : null,
            inside: arrived,
            // Vòng bán kính: xanh ngọc khi đã vào vùng, xanh dương khi đang đi tới.
            ringColor: arrived ? AppCultureColors.heritageJade : AppCultureColors.oceanBlue,
            fitPadding: EdgeInsets.fromLTRB(64, topInset + 120, 64, 360),
          ),
        ),

        // Thanh nhiệm vụ nổi phía trên
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                MapRoundButton(
                  icon: Icons.arrow_back_rounded,
                  tooltip: MaterialLocalizations.of(context).backButtonTooltip,
                  onPressed: () => Navigator.of(context).pop(_changed),
                ),
                const SizedBox(width: 10),
                Expanded(child: _navHeader(task)),
              ],
            ),
          ),
        ),

        // Nút điều khiển bản đồ
        Positioned(
          right: 12,
          top: topInset + 92,
          child: Column(
            children: [
              MapRoundButton(
                icon: Icons.center_focus_strong_rounded,
                tooltip: appL10n.tkShowBoth,
                onPressed: () => _mapKey.currentState?.fitAll(),
              ),
              const SizedBox(height: 10),
              MapRoundButton(
                icon: Icons.my_location_rounded,
                tooltip: appL10n.jsMyLocation,
                color: AppCultureColors.oceanBlue,
                onPressed: userPoint == null
                    ? _locateAndOpen
                    : () => _mapKey.currentState?.focusUser(),
              ),
              const SizedBox(height: 10),
              MapRoundButton(
                icon: _satellite
                    ? Icons.map_rounded
                    : Icons.satellite_alt_rounded,
                tooltip: _satellite ? appL10n.jsStreetMap : appL10n.jsSatellite,
                onPressed: () => setState(() => _satellite = !_satellite),
              ),
            ],
          ),
        ),

        // Bảng dẫn đường phía dưới
        Align(
          alignment: Alignment.bottomCenter,
          child: _navPanel(
            stationName: station.name,
            radius: radius,
            distance: distance,
            bearing: bearing,
            arrived: arrived,
            closeness: closeness,
          ),
        ),
      ],
    );
  }

  Widget _navHeader(TaskContent task) {
    final total = task.totalQuestions;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        boxShadow: const [
          BoxShadow(
            color: Colors.black26,
            blurRadius: 10,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  task.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.textDark,
                  ),
                ),
              ),
              if (total > 0)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: AppCultureColors.oceanLight,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    appL10n.tkStopOf(task.questionIndex + 1, total),
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: AppCultureColors.oceanDark,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 2),
          Text(
            widget.destinationName,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 12,
              color: AppCultureColors.textMuted,
            ),
          ),
          if (total > 0) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                for (var i = 0; i < total; i++)
                  Expanded(
                    child: Container(
                      height: 5,
                      margin: EdgeInsets.only(right: i == total - 1 ? 0 : 4),
                      decoration: BoxDecoration(
                        color: i < task.questionIndex
                            ? AppCultureColors.heritageJade
                            : i == task.questionIndex
                            ? AppCultureColors.oceanBlue
                            : AppCultureColors.surfaceSubtle,
                        borderRadius: BorderRadius.circular(3),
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

  Widget _navPanel({
    required String stationName,
    required int radius,
    required int? distance,
    required double? bearing,
    required bool arrived,
    required double closeness,
  }) {
    final task = _task;
    // Mũi tên: chỉ hướng tới trạm; khi đang đi thì tính so với hướng đang đi.
    // Hướng đang đi (GPS) khi di chuyển, hướng điện thoại (la bàn) khi đứng yên.
    final heading = _effectiveHeading;
    final arrowAngle = bearing == null
        ? 0.0
        : (bearing - (heading ?? 0)) * 3.141592653589793 / 180;
    final walkRoute = distance != null && distance > _compassRangeMeters ? _walkRoute : null;
    final directionText = bearing == null
        ? appL10n.tkLocatingYou
        : distance != null && distance > _walkableMeters
        ? appL10n.tkTooFarToWalk(walkRoute != null ? ' (~${formatDuration(walkRoute.durationSeconds)})' : '')
        : walkRoute != null
        ? appL10n.tkWalkRoute(formatDuration(walkRoute.durationSeconds))
        : heading != null
        ? appL10n.tkTurnHeading(turnHint(heading, bearing), compassLabel(bearing))
        : appL10n.tkHeadTo(compassLabel(bearing));

    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        boxShadow: [
          BoxShadow(
            color: Colors.black26,
            blurRadius: 16,
            offset: Offset(0, -2),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: AppCultureColors.border,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: arrived
                          ? AppCultureColors.jadeLight
                          : AppCultureColors.oceanLight,
                    ),
                    child: arrived
                        ? const Icon(
                            Icons.where_to_vote_rounded,
                            color: AppCultureColors.heritageJade,
                            size: 34,
                          )
                        : AnimatedRotation(
                            turns: arrowAngle / (2 * 3.141592653589793),
                            duration: const Duration(milliseconds: 400),
                            child: const Icon(
                              Icons.navigation_rounded,
                              color: AppCultureColors.oceanBlue,
                              size: 34,
                            ),
                          ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          arrived
                              ? appL10n.tkArrivedAtStop
                              : distance == null
                              ? '— m'
                              : formatDistance(distance),
                          style: TextStyle(
                            fontSize: arrived ? 22 : 30,
                            height: 1.1,
                            fontWeight: FontWeight.w700,
                            color: arrived
                                ? AppCultureColors.jadeDark
                                : AppCultureColors.oceanDark,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          arrived
                              ? (task.qrRequired
                                    ? (_checkedIn
                                          ? appL10n.tkCheckedInPressStart
                                          : appL10n.tkPressCheckIn)
                                    : _busy
                                        ? appL10n.tkOpeningQuestion
                                        : appL10n.tkQuestionAutoOpen)
                              : directionText,
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                            color: AppCultureColors.textDark,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              if (task.description.trim().isNotEmpty) ...[
                const SizedBox(height: 12),
                _missionTeaser(task),
              ],
              const SizedBox(height: 14),
              Row(
                children: [
                  const Icon(
                    Icons.flag_rounded,
                    size: 16,
                    color: AppCultureColors.heritageJade,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      stationName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                  ),
                  Text(
                    appL10n.tkRadius('$radius'),
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppCultureColors.textMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: TweenAnimationBuilder<double>(
                  tween: Tween(end: closeness),
                  duration: const Duration(milliseconds: 500),
                  curve: Curves.easeOutCubic,
                  builder: (_, v, _) => LinearProgressIndicator(
                    value: v,
                    minHeight: 8,
                    backgroundColor: AppCultureColors.surfaceSubtle,
                    color: arrived ? AppCultureColors.heritageJade : AppCultureColors.oceanBlue,
                  ),
                ),
              ),
              if (_locationMessage != null) ...[
                const SizedBox(height: 12),
                _banner(
                  Icons.location_off_rounded,
                  _locationMessage!,
                  AppCultureColors.brass100,
                  AppCultureColors.rewardText,
                ),
                if (_locationNeedsSettings)
                  TextButton(
                    onPressed: LocationService.openSettings,
                    child: Text(appL10n.tkOpenLocationSettings),
                  ),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: task.qrRequired
                        // Hoạt động thực địa: chỉ đường tới nơi → Check-in (máy chủ xác nhận trong bán kính)
                        // → mở khóa "Bắt đầu nhiệm vụ" (đếm ngược) → hết giờ quét QR để trả lời.
                        ? (_checkedIn
                            ? PrimaryButton(
                                label: _task.durationSeconds != null && _task.durationSeconds! > 0
                                    ? appL10n.tkStartMissionTimed(formatDuration(_task.durationSeconds!))
                                    : appL10n.tkStartMission,
                                icon: Icons.timer_outlined,
                                onPressed: _startActivity,
                              )
                            : PrimaryButton(
                                label: arrived
                                    ? appL10n.tkCheckInAtStop
                                    : distance == null
                                        ? appL10n.tkNotAtStop
                                        : appL10n.tkNotAtStopDistance(formatDistance(distance)),
                                icon: arrived ? Icons.where_to_vote_rounded : Icons.lock_outline_rounded,
                                loading: _busy,
                                onPressed: arrived ? _checkIn : null,
                              ))
                        : arrived
                        ? PrimaryButton(
                            label: appL10n.tkOpenQuestion,
                            icon: Icons.quiz_rounded,
                            loading: _busy,
                            onPressed: _locateAndOpen,
                          )
                        : PrimaryButton(
                            label: appL10n.tkQrStopTitle,
                            icon: Icons.qr_code_scanner_rounded,
                            loading: _busy,
                            onPressed: _scanQr,
                          ),
                  ),
                  const SizedBox(width: 10),
                  _squareAction(
                    icon: Icons.directions_rounded,
                    tooltip: appL10n.tkGoogleMaps,
                    onPressed: _openDirections,
                  ),
                ],
              ),
              if (task.qrRequired && !_checkedIn && !arrived) ...[
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _scanQrToStartActivity,
                    icon: const Icon(Icons.qr_code_scanner_rounded, size: 18),
                    label: Text(
                      appL10n.tkQrFallbackStart,
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppCultureColors.textDark,
                      side: const BorderSide(color: AppCultureColors.border, width: 1.4),
                      minimumSize: const Size(0, 44),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  Flexible(
                    child: TextButton.icon(
                      onPressed: _busy ? null : _showClue,
                      icon: const Icon(Icons.lightbulb_outline_rounded, size: 18),
                      label: Text(appL10n.tkClue, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                  ),
                  Flexible(
                    child: TextButton.icon(
                      onPressed: _busy ? null : _locateAndOpen,
                      icon: const Icon(Icons.refresh_rounded, size: 18),
                      label: Text(appL10n.tkCheckLocation, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                  ),
                ],
              ),
              MapAttributionText(satellite: _satellite),
            ],
          ),
        ),
      ),
    );
  }

  /// Lời dẫn nhiệm vụ ngay trên bảng dẫn đường (để du khách biết mình tới trạm để làm gì); chạm để đọc hết.
  Widget _missionTeaser(TaskContent task) {
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: () => showModalBottomSheet<void>(
        context: context,
        backgroundColor: Colors.white,
        showDragHandle: true,
        isScrollControlled: true,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
        builder: (ctx) => SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * 0.7),
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(task.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text(widget.destinationName, style: const TextStyle(color: AppCultureColors.textMuted)),
                  const SizedBox(height: 14),
                  Text(task.description, style: const TextStyle(fontSize: 14.5, height: 1.55)),
                ],
              ),
            ),
          ),
        ),
      ),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        decoration: BoxDecoration(
          color: AppCultureColors.rewardBg.withValues(alpha: 0.6),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppCultureColors.rewardBorder),
        ),
        child: Row(
          children: [
            const Icon(Icons.auto_stories_rounded, size: 18, color: AppCultureColors.amberDark),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                task.description,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12.5, height: 1.4, color: AppCultureColors.rewardText),
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: AppCultureColors.amberDark),
          ],
        ),
      ),
    );
  }

  Widget _squareAction({
    required IconData icon,
    required String tooltip,
    required VoidCallback onPressed,
  }) {
    return SizedBox(
      width: 52,
      height: 52,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          padding: EdgeInsets.zero,
          foregroundColor: AppCultureColors.oceanDark,
          side: const BorderSide(color: AppCultureColors.oceanBlue),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
        ),
        child: Tooltip(message: tooltip, child: Icon(icon)),
      ),
    );
  }

  /// Trạm chưa có tọa độ (chỉ mở bằng QR): giao diện thẻ, không có bản đồ.
  Widget _buildLockedWithoutMap() {
    final task = _task;
    final station = task.station;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        SoftCard(
          elevated: true,
          padding: const EdgeInsets.all(22),
          child: Column(
            children: [
              Container(
                width: 84,
                height: 84,
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  color: AppCultureColors.oceanLight,
                ),
                child: const Icon(
                  Icons.qr_code_2_rounded,
                  size: 44,
                  color: AppCultureColors.oceanBlue,
                ),
              ),
              const SizedBox(height: 14),
              Text(
                task.totalQuestions > 0
                    ? appL10n.tkStopOf(task.questionIndex + 1, task.totalQuestions)
                    : appL10n.tkNextStop,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppCultureColors.textMuted,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                station?.name ?? appL10n.tkNextPlace,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  height: 1.25,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                appL10n.tkFindQr,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13,
                  color: AppCultureColors.textMuted,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        if (task.qrRequired)
          PrimaryButton(
            label: appL10n.tkStartActivity,
            icon: Icons.play_arrow_rounded,
            onPressed: _startActivity,
          )
        else
          PrimaryButton(
            label: appL10n.tkQrStopTitle,
            icon: Icons.qr_code_scanner_rounded,
            loading: _busy,
            onPressed: _scanQr,
          ),
        const SizedBox(height: 6),
        Center(
          child: TextButton.icon(
            onPressed: _busy ? null : _showClue,
            icon: const Icon(Icons.lightbulb_outline_rounded, size: 18),
            label: Text(appL10n.tkViewClue),
          ),
        ),
      ],
    );
  }

  /// Bước hoạt động: đồng hồ đếm ngược lớn; hết giờ thì quét mã QR tại điểm để mở câu hỏi.
  Widget _buildActivity() {
    final task = _task;
    final total = task.durationSeconds ?? 0;
    final progress = total <= 0 ? 1.0 : 1 - _secondsLeft / total;
    final mm = (_secondsLeft ~/ 60).toString().padLeft(2, '0');
    final ss = (_secondsLeft % 60).toString().padLeft(2, '0');
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        SoftCard(
          elevated: true,
          padding: const EdgeInsets.all(22),
          child: Column(
            children: [
              Text(
                task.station?.name ?? task.name,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700, height: 1.25),
              ),
              const SizedBox(height: 6),
              Text(
                _activityDone
                    ? appL10n.tkActivityDone
                    : appL10n.tkActivityInProgress,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppCultureColors.textMuted),
              ),
              const SizedBox(height: 22),
              if (_activityDone)
                Container(
                  width: 132,
                  height: 132,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: AppCultureColors.heritageJade.withValues(alpha: 0.12),
                    border: Border.all(
                      color: AppCultureColors.heritageJade.withValues(alpha: 0.35),
                      width: 3,
                    ),
                  ),
                  child: const Icon(
                    Icons.check_rounded,
                    size: 64,
                    color: AppCultureColors.heritageJade,
                  ),
                )
              else
                SizedBox(
                  width: 190,
                  height: 190,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      CircularProgressIndicator(
                        value: progress.clamp(0.0, 1.0),
                        strokeWidth: 12,
                        strokeCap: StrokeCap.round,
                        backgroundColor: AppCultureColors.surfaceSubtle,
                        color: AppCultureColors.oceanBlue,
                      ),
                      Center(
                        child: Text(
                          '$mm:$ss',
                          style: const TextStyle(
                            fontSize: 44,
                            fontWeight: FontWeight.w800,
                            fontFeatures: [FontFeature.tabularFigures()],
                            color: AppCultureColors.textDark,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              if (task.pointsReward > 0) ...[
                const SizedBox(height: 18),
                InfoChip(
                  icon: Icons.stars_rounded,
                  text: appL10n.tkCorrectReward(task.pointsReward),
                  background: AppCultureColors.rewardBg,
                  foreground: AppCultureColors.rewardText,
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 18),
        PrimaryButton(
          label: appL10n.tkScanQrOnSite,
          icon: Icons.qr_code_scanner_rounded,
          loading: _busy,
          onPressed: _activityDone ? _scanQr : null,
        ),
        if (ActiveActivityTimer.isOverlaySupported && !_activityDone)
          ValueListenableBuilder<bool>(
            valueListenable: ActiveActivityTimer.instance.overlayPermissionGranted,
            builder: (context, granted, _) {
              if (granted) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.only(top: 14),
                child: SoftCard(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.picture_in_picture_alt_rounded,
                        size: 20,
                        color: AppCultureColors.oceanBlue,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          appL10n.ovEnableBanner,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                            color: AppCultureColors.textDark,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      TextButton(
                        onPressed: ActiveActivityTimer.instance.requestOverlayPermission,
                        style: TextButton.styleFrom(
                          foregroundColor: AppCultureColors.oceanBlue,
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        child: Text(
                          appL10n.ovEnableAction,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
      ],
    );
  }

  // ── Làm bài ──────────────────────────────────────────────────────────────────

  Widget _buildQuiz() {
    final task = _task;
    final questions = task.questions;
    if (questions.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            appL10n.tkNoQuestions,
            style: TextStyle(color: AppCultureColors.textMuted),
          ),
        ),
      );
    }
    final index = _index.clamp(0, questions.length - 1);
    final question = questions[index];
    final isLast = index == questions.length - 1;
    final answeredAll = questions.every(_isAnswered);
    final shownNumber = task.sequential ? task.questionIndex + 1 : index + 1;
    final shownTotal = task.sequential ? task.totalQuestions : questions.length;

    return Column(
      children: [
        Container(
          color: Colors.white,
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
          child: Column(
            children: [
              Row(
                children: [
                  Text(
                    appL10n.tkQuestionOf(shownNumber, shownTotal),
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13.5,
                    ),
                  ),
                  const Spacer(),
                  if (_perQuestionMode && _reveal == null) ...[
                    Builder(
                      builder: (_) {
                        final left = _questionSecondsLeft;
                        final urgent = left <= 5;
                        final warn = left <= 10 && !urgent;
                        final bg = urgent
                            ? AppCultureColors.lacquer100
                            : warn
                                ? AppCultureColors.brass100
                                : AppCultureColors.jadeLight;
                        final fg = urgent
                            ? AppCultureColors.error
                            : warn
                                ? AppCultureColors.amberDark
                                : AppCultureColors.jadeDark;
                        return AnimatedContainer(
                          duration: const Duration(milliseconds: 200),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(
                            color: bg,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.timer_outlined, size: 15, color: fg),
                              const SizedBox(width: 4),
                              Text(
                                left > 0 ? appL10n.tkSecondsLeft(left) : appL10n.tkTimeExpired,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                  fontFeatures: const [FontFeature.tabularFigures()],
                                  color: fg,
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                    const SizedBox(width: 8),
                  ],
                  InfoChip(
                    icon: Icons.stars_rounded,
                    text: _perQuestionMode
                        ? appL10n.seMaxPoints(task.pointsReward)
                        : appL10n.tkPlusPoints(task.pointsReward),
                    background: AppCultureColors.rewardBg,
                    foreground: AppCultureColors.rewardText,
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  for (var i = 0; i < shownTotal; i++)
                    Expanded(
                      child: Container(
                        height: 6,
                        margin: EdgeInsets.only(
                          right: i == shownTotal - 1 ? 0 : 5,
                        ),
                        decoration: BoxDecoration(
                          color: i < shownNumber
                              ? AppCultureColors.heritageJade
                              : AppCultureColors.surfaceSubtle,
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                    ),
                ],
              ),
              if (_perQuestionMode && _reveal == null && _questionTimeLimit > 0) ...[
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: (_questionSecondsLeft / _questionTimeLimit).clamp(0.0, 1.0),
                    minHeight: 4,
                    backgroundColor: AppCultureColors.surfaceSubtle,
                    valueColor: AlwaysStoppedAnimation<Color>(
                      _questionSecondsLeft <= 5
                          ? AppCultureColors.error
                          : _questionSecondsLeft <= 10
                              ? AppCultureColors.amberDark
                              : AppCultureColors.heritageJade,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 220),
            transitionBuilder: (child, anim) => FadeTransition(
              opacity: anim,
              child: SlideTransition(
                position: Tween(
                  begin: const Offset(0.06, 0),
                  end: Offset.zero,
                ).animate(anim),
                child: child,
              ),
            ),
            child: ListView(
              key: ValueKey(question.id),
              padding: const EdgeInsets.all(16),
              children: [
                if (task.sequential && !task.qrRequired && task.station != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.place_rounded,
                          size: 16,
                          color: AppCultureColors.heritageJade,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            appL10n.tkAtPlace(task.station!.name),
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: AppCultureColors.jadeDark,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                SoftCard(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (_perQuestionMode && shownTotal > 0 && task.pointsReward > 0) ...[
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                          decoration: BoxDecoration(
                            color: AppCultureColors.jadeLight,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            '${appL10n.tkQuestionOf(shownNumber, shownTotal)} · ${appL10n.tkPlusPoints((task.pointsReward / shownTotal).round())}',
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: AppCultureColors.jadeDark,
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                      ],
                      Text(
                        question.content,
                        style: const TextStyle(
                          fontSize: 18,
                          height: 1.4,
                          fontWeight: FontWeight.w700,
                          color: AppCultureColors.textDark,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                if (_wrongRetryResult != null) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: BoxDecoration(
                      color: AppCultureColors.amberLight,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: AppCultureColors.amberDark.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Padding(
                          padding: EdgeInsets.only(top: 1),
                          child: Icon(
                            Icons.error_outline_rounded,
                            size: 20,
                            color: AppCultureColors.amberDark,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      appL10n.tkIncorrect,
                                      style: const TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w800,
                                        color: AppCultureColors.amberDark,
                                      ),
                                    ),
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: Colors.white.withValues(alpha: 0.85),
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      appL10n.tkAttemptsLeft(_wrongRetryResult!.attemptsRemaining),
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w800,
                                        color: AppCultureColors.amberDark,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (task.totalQuestions > 1) ...[
                                const SizedBox(height: 4),
                                Text(
                                  appL10n.tkRetryInfo(
                                    _wrongRetryResult!.correctCount,
                                    _wrongRetryResult!.totalQuestions,
                                    _wrongRetryResult!.attemptsRemaining,
                                  ),
                                  style: const TextStyle(
                                    fontSize: 12.5,
                                    height: 1.35,
                                    color: AppCultureColors.textDark,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                ..._buildAnswerInput(question),
                if (_reveal != null) ...[
                  const SizedBox(height: 6),
                  _revealPanel(question, _reveal!),
                ],
              ],
            ),
          ),
        ),
        Container(
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(top: BorderSide(color: AppCultureColors.border)),
          ),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: SafeArea(
            top: false,
            child: Row(
              children: [
                if (!task.sequential && !_perQuestionMode && index > 0) ...[
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => setState(() => _index = index - 1),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(56, 52),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                    child: const Icon(Icons.arrow_back_rounded),
                  ),
                  const SizedBox(width: 10),
                ],
                if (_perQuestionMode)
                  Expanded(
                    child: PrimaryButton(
                      label: _reveal == null
                          ? appL10n.tkAnswer
                          : (_reveal!.completed ? appL10n.tkSeeResult : appL10n.tkNextQuestion),
                      icon: _reveal == null ? Icons.check_rounded : Icons.arrow_forward_rounded,
                      loading: _busy,
                      onPressed: _reveal == null
                          ? (_isAnswered(question) ? () => _answerCurrent(question) : null)
                          : _afterReveal,
                    ),
                  )
                else
                Expanded(
                  child: PrimaryButton(
                    label: task.sequential
                        ? appL10n.tkConfirmAnswer
                        : (isLast ? appL10n.tkSubmit : appL10n.tkNextQuestion),
                    icon: isLast || task.sequential
                        ? Icons.send_rounded
                        : Icons.arrow_forward_rounded,
                    loading: _busy,
                    onPressed: task.sequential
                        ? (_isAnswered(question) ? _submit : null)
                        : isLast
                        ? (answeredAll ? _submit : null)
                        : (_isAnswered(question)
                              ? () => setState(() => _index = index + 1)
                              : null),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// Đang hiện đáp án (chế độ từng câu) hoặc đang gửi: không cho đổi câu trả lời.
  bool get _answerLocked => _busy || _reveal != null;

  List<Widget> _buildAnswerInput(TaskQuestion q) {
    final review = _reveal?.review.where((r) => r.questionId == q.id).firstOrNull;
    if (q.isUnsupported) return [_unsupportedBox()];
    if (q.isText) return [_buildTextAnswer(q)];
    if (q.isImageChoice) return [_buildImageOptions(q, review)];
    if (q.isOrdering) return [_buildOrdering(q, review)];
    if (q.isNumber) return [_buildNumber(q, review)];
    if (q.isMatching) return [_buildMatching(q, review)];
    return _buildOptions(q, review: review);
  }

  static const _matchColors = [
    Color(0xFF0F766E), // teal
    Color(0xFF2563EB), // blue
    Color(0xFFD97706), // amber
    Color(0xFF9333EA), // purple
    Color(0xFFE11D48), // rose
  ];

  void _showZoomImage(String url, String caption) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black87,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.all(12),
        child: Stack(
          alignment: Alignment.center,
          children: [
            Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(16),
                    child: InteractiveViewer(
                      minScale: 1,
                      maxScale: 4,
                      child: Image.network(
                        url,
                        fit: BoxFit.contain,
                        errorBuilder: (_, _, _) => const SizedBox(
                          width: 240,
                          height: 180,
                          child: Center(child: Icon(Icons.broken_image_outlined, color: Colors.white54, size: 48)),
                        ),
                      ),
                    ),
                  ),
                ),
                if (caption.trim().isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(20)),
                    child: Text(
                      caption,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ],
            ),
            Positioned(
              top: 0,
              right: 0,
              child: IconButton(
                onPressed: () => Navigator.of(ctx).pop(),
                style: IconButton.styleFrom(backgroundColor: Colors.black54, foregroundColor: Colors.white),
                icon: const Icon(Icons.close_rounded),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMatching(TaskQuestion q, QuestionReview? review) {
    final current = _matches[q.id] ?? const <int, int>{};
    final hasAnyImage = q.options.any((o) => o.imageUrl != null);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          appL10n.tkMatchingHint,
          style: const TextStyle(fontSize: 13, height: 1.4, color: AppCultureColors.textMuted),
        ),
        if (hasAnyImage) ...[
          const SizedBox(height: 4),
          Row(
            children: [
              const Icon(Icons.zoom_in_rounded, size: 14, color: AppCultureColors.textMuted),
              const SizedBox(width: 4),
              Text(
                appL10n.tkMatchingTapZoom,
                style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted),
              ),
            ],
          ),
        ],
        const SizedBox(height: 10),
        _MatchingBoard(
          key: ValueKey('matching_${q.id}'),
          question: q,
          matches: current,
          selectedLeftId: _selectedMatchLeft,
          review: review,
          locked: _answerLocked,
          colors: _matchColors,
          colALabel: appL10n.tkMatchingColA,
          colBLabel: appL10n.tkMatchingColB,
          onSelectLeft: (id) => setState(() => _selectedMatchLeft = id),
          onUpdateMatches: (next, nextSelectedLeft) => setState(() {
            _matches[q.id] = next;
            _selectedMatchLeft = nextSelectedLeft;
          }),
          onZoomImage: _showZoomImage,
        ),
      ],
    );
  }

  /// Màu viền một lựa chọn: khi hiện đáp án, đáp án đúng xanh, lựa chọn sai đỏ.
  Color? _optionTone(int optionId, bool selected, QuestionReview? review) {
    if (review == null) return selected ? AppCultureColors.heritageJade : null;
    if (optionId == review.correctAnswerId) return AppCultureColors.heritageJade;
    return selected ? AppCultureColors.error : null;
  }

  List<Widget> _buildOptions(TaskQuestion question, {QuestionReview? review}) {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    final selected = _choices[question.id];
    return [
      for (var i = 0; i < question.options.length; i++)
        Builder(builder: (_) {
          final option = question.options[i];
          final isSel = selected == option.id;
          final tone = _optionTone(option.id, isSel, review);
          final showCheck = review != null ? option.id == review.correctAnswerId : isSel;
          final showCross = review != null && isSel && option.id != review.correctAnswerId;
          return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: InkWell(
            borderRadius: BorderRadius.circular(18),
            onTap: _answerLocked
                ? null
                : () => setState(
                    () => _choices[question.id] = option.id,
                  ),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: tone == null ? Colors.white : tone.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: tone ?? AppCultureColors.border,
                  width: tone != null ? 2 : 1,
                ),
              ),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: tone ?? AppCultureColors.surfaceSubtle,
                    ),
                    child: Center(
                      child: showCheck || showCross
                          ? Icon(
                              showCross ? Icons.close_rounded : Icons.check_rounded,
                              color: Colors.white,
                              size: 19,
                            )
                          : Text(
                              i < letters.length ? letters[i] : '${i + 1}',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                color: AppCultureColors.textMuted,
                              ),
                            ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      option.content,
                      style: const TextStyle(
                        fontSize: 15,
                        height: 1.35,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
        }),
    ];
  }

  Widget _unsupportedBox() {
    return SoftCard(
      padding: const EdgeInsets.all(18),
      child: Row(
        children: [
          const Icon(Icons.system_update_rounded, color: AppCultureColors.amberDark),
          const SizedBox(width: 10),
          Expanded(child: Text(appL10n.tkUnsupportedQuestion, style: const TextStyle(height: 1.4))),
        ],
      ),
    );
  }

  /// Câu chọn ảnh: lưới 2×2, chạm để chọn.
  Widget _buildImageOptions(TaskQuestion q, QuestionReview? review) {
    final selected = _choices[q.id];
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 0.9,
      children: [
        for (var i = 0; i < q.options.length; i++)
          Builder(builder: (_) {
            final o = q.options[i];
            final isSel = selected == o.id;
            final tone = _optionTone(o.id, isSel, review);
            final letter = String.fromCharCode(65 + i);
            final showCross = review != null && isSel && o.id != review.correctAnswerId;
            final showCheck = review != null ? o.id == review.correctAnswerId : isSel;
            return Semantics(
              button: true,
              selected: isSel,
              label: o.content.isNotEmpty ? o.content : appL10n.tkImageOption(letter),
              child: GestureDetector(
                onTap: _answerLocked ? null : () => setState(() => _choices[q.id] = o.id),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  clipBehavior: Clip.antiAlias,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: tone ?? AppCultureColors.border, width: tone != null ? 3 : 1),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Photo(url: o.imageUrl, width: 240),
                            Positioned(
                              top: 6,
                              left: 6,
                              child: Container(
                                width: 28,
                                height: 28,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: tone ?? Colors.white.withValues(alpha: 0.92),
                                ),
                                alignment: Alignment.center,
                                child: showCheck || showCross
                                    ? Icon(showCross ? Icons.close_rounded : Icons.check_rounded, size: 17, color: Colors.white)
                                    : Text(letter, style: const TextStyle(fontWeight: FontWeight.w800, color: AppCultureColors.textDark)),
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (o.content.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
                          child: Text(o.content, maxLines: 2, overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 12.5, height: 1.3)),
                        ),
                    ],
                  ),
                ),
              ),
            );
          }),
      ],
    );
  }

  /// Câu xếp thứ tự: kéo thả (giữ cả thẻ hoặc kéo tay nắm) để sắp xếp từ trên xuống.
  Widget _buildOrdering(TaskQuestion q, QuestionReview? review) {
    final order = _orderOf(q);
    final byId = {for (final o in q.options) o.id: o};
    final locked = _answerLocked;

    Widget tile(int i, int id) {
      final bool? ok = review == null || review.correctOrder.isEmpty
          ? null
          : i < review.correctOrder.length && review.correctOrder[i] == id;
      final color = ok == null ? AppCultureColors.border : (ok ? AppCultureColors.heritageJade : AppCultureColors.error);
      return Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.fromLTRB(12, 12, 6, 12),
        decoration: BoxDecoration(
          color: ok == null ? Colors.white : color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: color, width: ok == null ? 1 : 2),
        ),
        child: Row(
          children: [
            Container(
              width: 28,
              height: 28,
              alignment: Alignment.center,
              decoration: const BoxDecoration(shape: BoxShape.circle, color: AppCultureColors.surfaceSubtle),
              child: Text('${i + 1}', style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(byId[id]?.content ?? '', style: const TextStyle(fontSize: 15, height: 1.35)),
            ),
            if (ok != null)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: Icon(ok ? Icons.check_rounded : Icons.close_rounded, color: color),
              )
            else if (!locked)
              ReorderableDragStartListener(
                index: i,
                child: const Padding(
                  padding: EdgeInsets.all(8),
                  child: Icon(Icons.drag_indicator_rounded, color: AppCultureColors.textMuted),
                ),
              ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!locked)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Text(appL10n.tkOrderingHint, style: const TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted)),
          ),
        if (locked)
          Column(children: [for (var i = 0; i < order.length; i++) tile(i, order[i])])
        else
          ReorderableListView(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            buildDefaultDragHandles: false,
            onReorderItem: (from, to) {
              setState(() {
                final list = List.of(order);
                list.insert(to, list.removeAt(from));
                _orders[q.id] = list;
              });
              HapticFeedback.selectionClick();
            },
            children: [
              for (var i = 0; i < order.length; i++)
                ReorderableDelayedDragStartListener(key: ValueKey(order[i]), index: i, child: tile(i, order[i])),
            ],
          ),
      ],
    );
  }

  /// Câu đoán số: số lớn + thanh trượt + nút −/+ để chỉnh từng đơn vị.
  Widget _buildNumber(TaskQuestion q, QuestionReview? review) {
    final min = q.numberMin!;
    final max = q.numberMax!;
    final chosen = _numbers[q.id];
    final value = (chosen ?? ((min + max) / 2).round()).clamp(min, max);
    final locked = _answerLocked;
    void set(int v) {
      setState(() => _numbers[q.id] = v.clamp(min, max));
      HapticFeedback.selectionClick();
    }

    final toneColor = review == null
        ? AppCultureColors.heritageJade
        : (review.correct ? AppCultureColors.heritageJade : AppCultureColors.error);
    return SoftCard(
      padding: const EdgeInsets.fromLTRB(12, 20, 12, 14),
      child: Column(
        children: [
          Text(
            chosen == null ? appL10n.tkNumberNotChosen : '$value',
            style: TextStyle(
              fontSize: chosen == null ? 22 : 44,
              fontWeight: FontWeight.w800,
              color: chosen == null ? AppCultureColors.textMuted : toneColor,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              IconButton.filledTonal(
                tooltip: '−1',
                onPressed: locked ? null : () => set(value - 1),
                icon: const Icon(Icons.remove_rounded),
              ),
              Expanded(
                child: Slider(
                  value: value.toDouble(),
                  min: min.toDouble(),
                  max: max.toDouble(),
                  divisions: max - min,
                  label: '$value',
                  activeColor: toneColor,
                  onChanged: locked ? null : (v) => set(v.round()),
                ),
              ),
              IconButton.filledTonal(
                tooltip: '+1',
                onPressed: locked ? null : () => set(value + 1),
                icon: const Icon(Icons.add_rounded),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 52),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('$min', style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted)),
                Text('$max', style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted)),
              ],
            ),
          ),
          if (!locked) ...[
            const SizedBox(height: 8),
            Text(appL10n.tkNumberHint, style: const TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted)),
          ],
        ],
      ),
    );
  }

  /// Tên hiển thị của một lựa chọn (câu chọn ảnh không có chữ thì "Ảnh A").
  String? _optionLabel(TaskQuestion q, int? id) {
    if (id == null) return null;
    final o = q.options.where((o) => o.id == id).firstOrNull;
    if (o == null) return null;
    if (o.content.isNotEmpty) return o.content;
    return appL10n.tkImageOption(String.fromCharCode(65 + q.options.indexOf(o)));
  }

  String? _matchLabel(TaskQuestion q, int rightKey) =>
      q.matchOptions.where((m) => m.key == rightKey).firstOrNull?.content;

  String? _givenText(TaskQuestion q) {
    if (q.isText) return _texts[q.id]?.text.trim();
    if (q.isNumber) return _numbers[q.id]?.toString();
    if (q.isOrdering) {
      final names = [for (final id in _orderOf(q)) ?_optionLabel(q, id)];
      if (names.isEmpty) return null;
      return '\n${[for (var i = 0; i < names.length; i++) '${i + 1}. ${names[i]}'].join('\n')}';
    }
    if (q.isMatching) {
      final map = _matches[q.id] ?? const <int, int>{};
      final pairs = [
        for (final o in q.options)
          if (map.containsKey(o.id))
            '• ${_optionLabel(q, o.id) ?? ''}  →  ${_matchLabel(q, map[o.id]!) ?? ''}',
      ];
      return pairs.isEmpty ? null : '\n${pairs.join('\n')}';
    }
    return _optionLabel(q, _choices[q.id]);
  }

  String? _correctText(TaskQuestion q, QuestionReview r) {
    if (q.isText) return r.correctText;
    if (q.isNumber) return r.correctNumber?.toString();
    if (q.isOrdering) {
      final names = [for (final id in r.correctOrder) ?_optionLabel(q, id)];
      if (names.isEmpty) return null;
      return '\n${[for (var i = 0; i < names.length; i++) '${i + 1}. ${names[i]}'].join('\n')}';
    }
    if (q.isMatching) {
      final pairs = [
        for (final p in r.correctMatches)
          '• ${_optionLabel(q, p.leftId) ?? ''}  →  ${_matchLabel(q, p.rightKey) ?? ''}',
      ];
      return pairs.isEmpty ? null : '\n${pairs.join('\n')}';
    }
    return _optionLabel(q, r.correctAnswerId);
  }

  /// Danh sách từng bước ngắt dòng có đánh số thứ tự `1, 2, 3...` cho phần xem lại câu sắp xếp.
  Widget _orderingReviewSteps(
    TaskQuestion q,
    List<int> orderIds, {
    required Color textColor,
    required Color badgeBg,
    required Color badgeFg,
    bool bold = false,
  }) {
    final labels = [for (final id in orderIds) ?_optionLabel(q, id)];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < labels.length; i++)
          Padding(
            padding: EdgeInsets.only(bottom: i < labels.length - 1 ? 6 : 0),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 20,
                  height: 20,
                  margin: const EdgeInsets.only(top: 1),
                  decoration: BoxDecoration(
                    color: badgeBg,
                    shape: BoxShape.circle,
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    '${i + 1}',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: badgeFg,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    labels[i],
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.4,
                      fontWeight: bold ? FontWeight.w600 : FontWeight.w500,
                      color: textColor,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _explanationBox(String text) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: AppCultureColors.rewardBg, borderRadius: BorderRadius.circular(12)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.lightbulb_outline_rounded, size: 16, color: AppCultureColors.rewardText),
              const SizedBox(width: 4),
              Text(
                appL10n.tkReviewWhy,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppCultureColors.rewardText),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(text, style: const TextStyle(fontSize: 14, height: 1.5)),
        ],
      ),
    );
  }

  /// Khung hiện ngay sau khi trả lời một câu (chế độ từng câu): đúng/sai, đáp án đúng, giải thích.
  Widget _revealPanel(TaskQuestion q, TaskSubmitResult r) {
    final review = r.review.where((x) => x.questionId == q.id).firstOrNull;
    final ok = review?.correct ?? (r.lastAnswerCorrect == true);
    final tone = ok ? AppCultureColors.heritageJade : AppCultureColors.error;
    final correct = review == null || ok ? null : _correctText(q, review);
    final chosenNumber = _numbers[q.id];
    final diff = q.isNumber && review?.correctNumber != null && chosenNumber != null
        ? (chosenNumber - review!.correctNumber!).abs()
        : 0;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
      builder: (_, v, child) => Opacity(opacity: v, child: Transform.translate(offset: Offset(0, 16 * (1 - v)), child: child)),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: tone.withValues(alpha: 0.07),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: tone.withValues(alpha: 0.35)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(ok ? Icons.check_circle_rounded : Icons.cancel_rounded, color: tone, size: 24),
                const SizedBox(width: 8),
                Text(ok ? appL10n.tkRevealCorrect : appL10n.tkRevealWrong,
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: tone)),
                if (diff > 0) ...[
                  const Spacer(),
                  Text(appL10n.tkNumberOff(diff), style: const TextStyle(fontSize: 13, color: AppCultureColors.textMuted)),
                ],
              ],
            ),
            if (correct != null) ...[
              const SizedBox(height: 8),
              if (q.isOrdering && review != null && review.correctOrder.isNotEmpty) ...[
                Text(
                  '${appL10n.tkCorrectOrder}:',
                  style: const TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.heritageJade,
                  ),
                ),
                const SizedBox(height: 6),
                _orderingReviewSteps(
                  q,
                  review.correctOrder,
                  textColor: AppCultureColors.heritageJade,
                  badgeBg: AppCultureColors.heritageJade.withValues(alpha: 0.14),
                  badgeFg: AppCultureColors.heritageJade,
                  bold: true,
                ),
              ] else
                Text(
                  q.isMatching
                      ? '${appL10n.tkMatchingCorrectPairs}:$correct'
                      : appL10n.tkReviewCorrectAnswer(correct),
                  style: TextStyle(
                    fontSize: 13.5,
                    height: q.isMatching ? 1.55 : 1.4,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.heritageJade,
                  ),
                ),
            ],
            if (review?.explanation != null) ...[
              const SizedBox(height: 12),
              _explanationBox(review!.explanation!),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildTextAnswer(TaskQuestion question) {
    final left = _task.attemptsRemaining;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          controller: _controllerFor(question.id),
          onChanged: (_) => setState(() {}),
          enabled: !_answerLocked,
          minLines: 3,
          maxLines: 6,
          textCapitalization: TextCapitalization.sentences,
          style: const TextStyle(fontSize: 15, height: 1.4),
          decoration: InputDecoration(
            hintText: appL10n.tkAnswerHint,
            filled: true,
            fillColor: Colors.white,
            contentPadding: const EdgeInsets.all(16),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(18),
              borderSide: const BorderSide(color: AppCultureColors.border),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(18),
              borderSide: const BorderSide(color: AppCultureColors.border),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(18),
              borderSide: const BorderSide(
                color: AppCultureColors.heritageJade,
                width: 2,
              ),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(top: 1),
              child: Icon(Icons.info_outline_rounded, size: 14, color: AppCultureColors.textMuted),
            ),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                appL10n.tkTextAnswerTip,
                style: const TextStyle(fontSize: 12, height: 1.35, color: AppCultureColors.textMuted),
              ),
            ),
            if (left > 0) ...[
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: AppCultureColors.amberLight,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  appL10n.tkAttemptsLeft(left),
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: AppCultureColors.amberDark,
                  ),
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }

  // ── Kết quả ──────────────────────────────────────────────────────────────────

  Widget _buildResult() {
    final result = _result!;
    final task = _task;

    final bool success = result.completed;
    final bool stepCorrect = !success && result.lastAnswerCorrect == true;

    late final IconData icon;
    late final Color tone;
    late final String title;
    late final String body;

    if (success && task.perQuestionPoints) {
      // Câu đố chấm theo câu: luôn hoàn thành sau một lần nộp, điểm theo số câu đúng.
      final perfect = result.correctCount >= result.totalQuestions;
      icon = perfect ? Icons.emoji_events_rounded : Icons.fact_check_rounded;
      tone = result.correctCount > 0 ? AppCultureColors.heritageJade : AppCultureColors.amberDark;
      title = perfect ? appL10n.tkExcellent : (result.correctCount > 0 ? appL10n.tkCompleted : appL10n.tkSubmitted);
      body = appL10n.tkResultScore(result.correctCount, result.totalQuestions, task.name);
    } else if (success) {
      icon = Icons.emoji_events_rounded;
      tone = AppCultureColors.heritageJade;
      title = appL10n.tkExcellent;
      body = appL10n.tkMissionCompleted(task.name);
    } else if (stepCorrect) {
      icon = Icons.check_circle_rounded;
      tone = AppCultureColors.heritageJade;
      title = appL10n.tkCorrect;
      body = appL10n.tkCorrectSoFar(result.questionIndex, result.totalQuestions);
    } else {
      icon = Icons.lightbulb_outline_rounded;
      tone = AppCultureColors.amberDark;
      title = appL10n.tkIncorrect;
      body = result.exhausted
          ? appL10n.tkNoAttempts
          : appL10n.tkRetryInfo(result.correctCount, result.totalQuestions, result.attemptsRemaining);
    }

    final earned = task.perQuestionPoints || result.pointsEarned > 0
        ? result.pointsEarned
        : task.pointsReward;

    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const SizedBox(height: 24),
        Center(
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: 0.4, end: 1),
            duration: const Duration(milliseconds: 600),
            curve: Curves.elasticOut,
            builder: (_, v, child) => Transform.scale(scale: v, child: child),
            child: Container(
              width: 120,
              height: 120,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: tone.withValues(alpha: 0.12),
              ),
              child: Icon(icon, size: 64, color: tone),
            ),
          ),
        ),
        const SizedBox(height: 22),
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 10),
        Text(
          body,
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 14.5,
            height: 1.5,
            color: AppCultureColors.textMuted,
          ),
        ),
        if (success && earned > 0) ...[
          const SizedBox(height: 18),
          Center(
            child: InfoChip(
              icon: Icons.stars_rounded,
              text: appL10n.tkBonusPoints(earned),
              background: AppCultureColors.rewardBg,
              foreground: AppCultureColors.rewardText,
            ),
          ),
        ],
        if (result.review.isNotEmpty) ...[
          const SizedBox(height: 28),
          _reviewSection(result.review),
        ],
        const SizedBox(height: 32),
        if (stepCorrect) ...[
          PrimaryButton(
            label: appL10n.tkGoNextPlace,
            icon: Icons.near_me_rounded,
            loading: _busy,
            onPressed: _continueNextStation,
          ),
          const SizedBox(height: 10),
          OutlinedButton(
            onPressed: () => Navigator.of(context).pop(_changed),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
            child: Text(appL10n.tkBackToJourney),
          ),
        ] else if (!success && !result.exhausted) ...[
          PrimaryButton(
            label: appL10n.tkRetry,
            icon: Icons.replay_rounded,
            onPressed: _retry,
          ),
          const SizedBox(height: 10),
          OutlinedButton(
            onPressed: () => Navigator.of(context).pop(_changed),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(52),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
            child: Text(appL10n.tkBackToJourney),
          ),
        ] else
          PrimaryButton(
            label: appL10n.tkBackToJourney,
            icon: Icons.arrow_forward_rounded,
            onPressed: () => Navigator.of(context).pop(_changed),
          ),
      ],
    );
  }

  /// "Xem lại đáp án": từng câu đúng/sai, câu trả lời của khách, đáp án đúng và giải thích.
  Widget _reviewSection(List<QuestionReview> review) {
    final byId = {for (final q in _task.questions) q.id: q};
    final items = [
      for (final r in review)
        if (byId[r.questionId] != null) (r, byId[r.questionId]!),
    ];
    if (items.isEmpty) return const SizedBox.shrink();

    Widget card(int number, QuestionReview r, TaskQuestion q) {
      final tone = r.correct ? AppCultureColors.heritageJade : AppCultureColors.error;
      final given = _givenText(q);
      final correct = _correctText(q, r);
      return Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: tone.withValues(alpha: 0.35)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(r.correct ? Icons.check_circle_rounded : Icons.cancel_rounded, size: 20, color: tone),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '$number. ${q.content}',
                    style: const TextStyle(fontSize: 14.5, height: 1.4, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.only(left: 28),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (q.isOrdering && _orderOf(q).isNotEmpty) ...[
                    Text(
                      appL10n.tkReviewYourAnswer('').trimRight(),
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: r.correct ? tone : AppCultureColors.textMuted,
                      ),
                    ),
                    const SizedBox(height: 6),
                    _orderingReviewSteps(
                      q,
                      _orderOf(q),
                      textColor: r.correct ? tone : AppCultureColors.textMuted,
                      badgeBg: r.correct
                          ? tone.withValues(alpha: 0.14)
                          : AppCultureColors.surfaceSubtle,
                      badgeFg: r.correct ? tone : AppCultureColors.textMuted,
                      bold: r.correct,
                    ),
                  ] else
                    Text(
                      appL10n.tkReviewYourAnswer(
                        (given == null || given.isEmpty) ? appL10n.tkReviewNoAnswer : given,
                      ),
                      style: TextStyle(fontSize: 13, height: 1.45, color: r.correct ? tone : AppCultureColors.textMuted),
                    ),
                  if (!r.correct && correct != null) ...[
                    const SizedBox(height: 10),
                    if (q.isOrdering && r.correctOrder.isNotEmpty) ...[
                      Text(
                        appL10n.tkReviewCorrectAnswer('').trimRight(),
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: AppCultureColors.heritageJade,
                        ),
                      ),
                      const SizedBox(height: 6),
                      _orderingReviewSteps(
                        q,
                        r.correctOrder,
                        textColor: AppCultureColors.heritageJade,
                        badgeBg: AppCultureColors.heritageJade.withValues(alpha: 0.14),
                        badgeFg: AppCultureColors.heritageJade,
                        bold: true,
                      ),
                    ] else
                      Text(
                        appL10n.tkReviewCorrectAnswer(correct),
                        style: const TextStyle(
                          fontSize: 13,
                          height: 1.45,
                          fontWeight: FontWeight.w700,
                          color: AppCultureColors.heritageJade,
                        ),
                      ),
                  ],
                  if (r.explanation != null) ...[
                    const SizedBox(height: 10),
                    _explanationBox(r.explanation!),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(appL10n.tkReviewTitle, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        // Làm tiếp sau khi thoát giữa chừng: các câu trước không có trong lần mở này
        if (_resumedFrom > 0) ...[
          const SizedBox(height: 4),
          Text(
            appL10n.tkEarlierAnswered,
            style: const TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted),
          ),
        ],
        const SizedBox(height: 12),
        for (var i = 0; i < items.length; i++)
          card(_task.questions.indexOf(items[i].$2) + 1, items[i].$1, items[i].$2),
      ],
    );
  }
}

/// Bảng nối cột trực quan: Cột A (1, 2, 3...) ↔ Cột B (A, B, C...) với mũi tên cong Bézier,
/// hỗ trợ cả chạm để nối lẫn vuốt ngón tay kéo dây nối giữa hai cột.
class _MatchingBoard extends StatefulWidget {
  const _MatchingBoard({
    super.key,
    required this.question,
    required this.matches,
    required this.selectedLeftId,
    required this.review,
    required this.locked,
    required this.colors,
    required this.colALabel,
    required this.colBLabel,
    required this.onSelectLeft,
    required this.onUpdateMatches,
    required this.onZoomImage,
  });

  final TaskQuestion question;
  final Map<int, int> matches;
  final int? selectedLeftId;
  final QuestionReview? review;
  final bool locked;
  final List<Color> colors;
  final String colALabel;
  final String colBLabel;
  final ValueChanged<int?> onSelectLeft;
  final void Function(Map<int, int> next, int? nextSelectedLeft) onUpdateMatches;
  final void Function(String url, String caption) onZoomImage;

  @override
  State<_MatchingBoard> createState() => _MatchingBoardState();
}

class _MatchingBoardState extends State<_MatchingBoard> {
  final GlobalKey _boardKey = GlobalKey();
  late List<GlobalKey> _leftCardKeys;
  late List<GlobalKey> _rightCardKeys;
  late List<GlobalKey> _leftAnchorKeys;
  late List<GlobalKey> _rightAnchorKeys;

  Map<int, Offset> _leftAnchors = const {};
  Map<int, Offset> _rightAnchors = const {};

  // Trạng thái đang kéo ngón tay nối dây
  bool _draggingFromLeft = true;
  int? _dragSourceIdx;
  Offset? _dragCurrentLocal;
  int? _dragHoverTargetIdx;

  @override
  void initState() {
    super.initState();
    _initKeys();
    _scheduleMeasure();
  }

  @override
  void didUpdateWidget(covariant _MatchingBoard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.question.id != widget.question.id ||
        oldWidget.question.options.length != widget.question.options.length ||
        oldWidget.question.matchOptions.length != widget.question.matchOptions.length) {
      _initKeys();
      _dragSourceIdx = null;
      _dragCurrentLocal = null;
      _dragHoverTargetIdx = null;
    }
    _scheduleMeasure();
  }

  void _initKeys() {
    _leftCardKeys = List.generate(widget.question.options.length, (_) => GlobalKey());
    _rightCardKeys = List.generate(widget.question.matchOptions.length, (_) => GlobalKey());
    _leftAnchorKeys = List.generate(widget.question.options.length, (_) => GlobalKey());
    _rightAnchorKeys = List.generate(widget.question.matchOptions.length, (_) => GlobalKey());
  }

  void _scheduleMeasure() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _measureAnchors();
    });
  }

  void _measureAnchors() {
    final boardBox = _boardKey.currentContext?.findRenderObject() as RenderBox?;
    if (boardBox == null || !boardBox.hasSize) return;

    final nextLeft = <int, Offset>{};
    for (var i = 0; i < _leftAnchorKeys.length; i++) {
      final box = _leftAnchorKeys[i].currentContext?.findRenderObject() as RenderBox?;
      if (box != null && box.hasSize) {
        final global = box.localToGlobal(Offset(box.size.width / 2, box.size.height / 2));
        nextLeft[i] = boardBox.globalToLocal(global);
      }
    }

    final nextRight = <int, Offset>{};
    for (var i = 0; i < _rightAnchorKeys.length; i++) {
      final box = _rightAnchorKeys[i].currentContext?.findRenderObject() as RenderBox?;
      if (box != null && box.hasSize) {
        final global = box.localToGlobal(Offset(box.size.width / 2, box.size.height / 2));
        nextRight[i] = boardBox.globalToLocal(global);
      }
    }

    bool changed = nextLeft.length != _leftAnchors.length || nextRight.length != _rightAnchors.length;
    if (!changed) {
      for (final e in nextLeft.entries) {
        final prev = _leftAnchors[e.key];
        if (prev == null || (prev - e.value).distance > 0.5) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      for (final e in nextRight.entries) {
        final prev = _rightAnchors[e.key];
        if (prev == null || (prev - e.value).distance > 0.5) {
          changed = true;
          break;
        }
      }
    }

    if (changed && mounted) {
      setState(() {
        _leftAnchors = nextLeft;
        _rightAnchors = nextRight;
      });
    }
  }

  Offset? _globalToBoardLocal(Offset globalPos) {
    final boardBox = _boardKey.currentContext?.findRenderObject() as RenderBox?;
    if (boardBox == null || !boardBox.hasSize) return null;
    return boardBox.globalToLocal(globalPos);
  }

  int? _hitTestOppositeCard(Offset globalPos, {required bool targetIsRight}) {
    final keys = targetIsRight ? _rightCardKeys : _leftCardKeys;
    for (var i = 0; i < keys.length; i++) {
      final box = keys[i].currentContext?.findRenderObject() as RenderBox?;
      if (box == null || !box.hasSize) continue;
      final topLeft = box.localToGlobal(Offset.zero);
      final rect = Rect.fromLTWH(
        topLeft.dx - 10,
        topLeft.dy - 4,
        box.size.width + 20,
        box.size.height + 8,
      );
      if (rect.contains(globalPos)) return i;
    }
    return null;
  }

  void _startDrag({required bool fromLeft, required int sourceIdx, required Offset globalPos}) {
    if (widget.locked) return;
    _measureAnchors();
    final local = _globalToBoardLocal(globalPos);
    if (local == null) return;
    HapticFeedback.selectionClick();
    setState(() {
      _draggingFromLeft = fromLeft;
      _dragSourceIdx = sourceIdx;
      _dragCurrentLocal = local;
      _dragHoverTargetIdx = _hitTestOppositeCard(globalPos, targetIsRight: fromLeft);
    });
  }

  void _updateDrag(Offset globalPos) {
    if (_dragSourceIdx == null) return;
    final local = _globalToBoardLocal(globalPos);
    if (local == null) return;
    final hover = _hitTestOppositeCard(globalPos, targetIsRight: _draggingFromLeft);
    if (hover != _dragHoverTargetIdx && hover != null) {
      HapticFeedback.selectionClick();
    }
    setState(() {
      _dragCurrentLocal = local;
      _dragHoverTargetIdx = hover;
    });
  }

  void _endDrag() {
    final sourceIdx = _dragSourceIdx;
    final targetIdx = _dragHoverTargetIdx;
    final fromLeft = _draggingFromLeft;

    setState(() {
      _dragSourceIdx = null;
      _dragCurrentLocal = null;
      _dragHoverTargetIdx = null;
    });

    if (sourceIdx == null || targetIdx == null || widget.locked) return;

    final leftIdx = fromLeft ? sourceIdx : targetIdx;
    final rightIdx = fromLeft ? targetIdx : sourceIdx;
    if (leftIdx < 0 ||
        leftIdx >= widget.question.options.length ||
        rightIdx < 0 ||
        rightIdx >= widget.question.matchOptions.length) {
      return;
    }

    final leftId = widget.question.options[leftIdx].id;
    final rightKey = widget.question.matchOptions[rightIdx].key;
    final next = Map<int, int>.from(widget.matches);
    next.removeWhere((_, v) => v == rightKey);
    next[leftId] = rightKey;
    HapticFeedback.mediumImpact();
    widget.onUpdateMatches(next, null);
  }

  void _cancelDrag() {
    if (_dragSourceIdx == null) return;
    setState(() {
      _dragSourceIdx = null;
      _dragCurrentLocal = null;
      _dragHoverTargetIdx = null;
    });
  }

  void _tapLeft(int leftId) {
    if (widget.locked) return;
    HapticFeedback.selectionClick();
    widget.onSelectLeft(widget.selectedLeftId == leftId ? null : leftId);
  }

  void _tapRight(int rightKey) {
    if (widget.locked) return;
    HapticFeedback.selectionClick();
    final q = widget.question;
    final next = Map<int, int>.from(widget.matches);
    final leftId = widget.selectedLeftId;

    if (leftId != null) {
      if (next[leftId] == rightKey) {
        next.remove(leftId);
        widget.onUpdateMatches(next, leftId);
      } else {
        next.removeWhere((_, v) => v == rightKey);
        next[leftId] = rightKey;
        final nextUnpaired = q.options.where((o) => !next.containsKey(o.id)).firstOrNull;
        widget.onUpdateMatches(next, nextUnpaired?.id);
      }
    } else {
      final existingLeft = next.entries.where((e) => e.value == rightKey).firstOrNull?.key;
      if (existingLeft != null) {
        next.remove(existingLeft);
        widget.onUpdateMatches(next, existingLeft);
      } else {
        final firstUnpaired = q.options.where((o) => !next.containsKey(o.id)).firstOrNull;
        if (firstUnpaired != null) {
          next[firstUnpaired.id] = rightKey;
          final nextUnpaired = q.options.where((o) => !next.containsKey(o.id)).firstOrNull;
          widget.onUpdateMatches(next, nextUnpaired?.id);
        }
      }
    }
  }

  String _letterLabel(int idx) => String.fromCharCode(65 + (idx % 26));

  @override
  Widget build(BuildContext context) {
    final q = widget.question;
    final current = widget.matches;
    final expectedByLeft = widget.review == null
        ? const <int, int>{}
        : {for (final p in widget.review!.correctMatches) p.leftId: p.rightKey};

    final rightToLeftIdx = <int, int>{};
    final rightKeyToIdx = <int, int>{
      for (var i = 0; i < q.matchOptions.length; i++) q.matchOptions[i].key: i,
    };
    for (var i = 0; i < q.options.length; i++) {
      final rk = current[q.options[i].id];
      if (rk != null) rightToLeftIdx[rk] = i;
    }

    final selectedLeftIdx = widget.locked || widget.selectedLeftId == null
        ? -1
        : q.options.indexWhere((o) => o.id == widget.selectedLeftId);
    final Color? activePairColor =
        selectedLeftIdx >= 0 ? widget.colors[selectedLeftIdx % widget.colors.length] : null;

    // Xây danh sách đường nối đã ghép cho CustomPainter
    final lines = <_MatchLineData>[];
    for (var i = 0; i < q.options.length; i++) {
      final opt = q.options[i];
      final rk = current[opt.id];
      if (rk == null) continue;
      final rIdx = rightKeyToIdx[rk];
      if (rIdx == null) continue;
      final start = _leftAnchors[i];
      final end = _rightAnchors[rIdx];
      if (start == null || end == null) continue;
      final bool? pairOk = widget.review == null || expectedByLeft.isEmpty
          ? null
          : expectedByLeft[opt.id] == rk;
      final color = pairOk != null
          ? (pairOk ? AppCultureColors.heritageJade : AppCultureColors.error)
          : widget.colors[i % widget.colors.length];
      final isHighlighted =
          (_dragSourceIdx == null && selectedLeftIdx == i) ||
          (_dragSourceIdx != null &&
              ((_draggingFromLeft && _dragSourceIdx == i) ||
                  (!_draggingFromLeft && _dragSourceIdx == rIdx)));
      lines.add(_MatchLineData(
        start: start,
        end: end,
        color: color,
        highlighted: isHighlighted,
      ));
    }

    // Dây kéo trực tiếp theo ngón tay
    Offset? dragStart;
    Offset? dragEnd;
    Color? dragColor;
    if (_dragSourceIdx != null && _dragCurrentLocal != null) {
      if (_draggingFromLeft) {
        dragStart = _leftAnchors[_dragSourceIdx!];
        dragEnd = _dragHoverTargetIdx != null
            ? (_rightAnchors[_dragHoverTargetIdx!] ?? _dragCurrentLocal)
            : _dragCurrentLocal;
        dragColor = widget.colors[_dragSourceIdx! % widget.colors.length];
      } else {
        dragStart = _rightAnchors[_dragSourceIdx!];
        dragEnd = _dragHoverTargetIdx != null
            ? (_leftAnchors[_dragHoverTargetIdx!] ?? _dragCurrentLocal)
            : _dragCurrentLocal;
        final existingLeftIdx = rightToLeftIdx[q.matchOptions[_dragSourceIdx!].key];
        dragColor = existingLeftIdx != null
            ? widget.colors[existingLeftIdx % widget.colors.length]
            : AppCultureColors.heritageJade;
      }
    }

    final rowCount = q.options.length > q.matchOptions.length
        ? q.options.length
        : q.matchOptions.length;

    Widget buildAnchorDot({
      required GlobalKey anchorKey,
      required Color color,
      required bool filled,
      required bool fromLeft,
      required int idx,
    }) {
      return GestureDetector(
        behavior: HitTestBehavior.opaque,
        onPanStart: widget.locked
            ? null
            : (d) => _startDrag(fromLeft: fromLeft, sourceIdx: idx, globalPos: d.globalPosition),
        onPanUpdate: widget.locked ? null : (d) => _updateDrag(d.globalPosition),
        onPanEnd: widget.locked ? null : (_) => _endDrag(),
        onPanCancel: widget.locked ? null : _cancelDrag,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
          child: Container(
            key: anchorKey,
            width: 11,
            height: 11,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: filled ? color : Colors.white,
              border: Border.all(
                color: filled ? color : color.withValues(alpha: 0.7),
                width: 2,
              ),
            ),
          ),
        ),
      );
    }

    Widget buildLeftCard(int i) {
      final opt = q.options[i];
      final isSelected = widget.selectedLeftId == opt.id && !widget.locked;
      final isDragSource = _dragSourceIdx == i && _draggingFromLeft;
      final isDragTarget = _dragSourceIdx != null && !_draggingFromLeft && _dragHoverTargetIdx == i;
      final linkedRight = current[opt.id];
      final pairColor = widget.colors[i % widget.colors.length];
      final bool? pairOk = widget.review == null || expectedByLeft.isEmpty
          ? null
          : linkedRight != null && expectedByLeft[opt.id] == linkedRight;
      final isEmphasized = isSelected || isDragSource || isDragTarget;
      final Color borderColor = pairOk != null
          ? (pairOk ? AppCultureColors.heritageJade : AppCultureColors.error)
          : (isEmphasized || linkedRight != null)
              ? pairColor
              : AppCultureColors.border;
      final Color bgColor = pairOk != null
          ? borderColor.withValues(alpha: 0.08)
          : isEmphasized
              ? pairColor.withValues(alpha: 0.14)
              : linkedRight != null
                  ? pairColor.withValues(alpha: 0.07)
                  : Colors.white;

      return GestureDetector(
        key: _leftCardKeys[i],
        onHorizontalDragStart: widget.locked
            ? null
            : (d) => _startDrag(fromLeft: true, sourceIdx: i, globalPos: d.globalPosition),
        onHorizontalDragUpdate: widget.locked ? null : (d) => _updateDrag(d.globalPosition),
        onHorizontalDragEnd: widget.locked ? null : (_) => _endDrag(),
        onHorizontalDragCancel: widget.locked ? null : _cancelDrag,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: widget.locked ? null : () => _tapLeft(opt.id),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 140),
              padding: const EdgeInsets.fromLTRB(9, 10, 4, 10),
              decoration: BoxDecoration(
                color: bgColor,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: borderColor,
                  width: isEmphasized
                      ? 2.2
                      : (linkedRight != null || pairOk != null ? 1.6 : 1),
                ),
                boxShadow: isEmphasized
                    ? [
                        BoxShadow(
                          color: pairColor.withValues(alpha: 0.24),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ]
                    : null,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: pairOk != null
                          ? borderColor
                          : (linkedRight != null || isEmphasized
                              ? pairColor
                              : AppCultureColors.surfaceSubtle),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      '${i + 1}',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: (linkedRight != null || isEmphasized || pairOk != null)
                            ? Colors.white
                            : AppCultureColors.textMuted,
                      ),
                    ),
                  ),
                  if (opt.imageUrl != null && opt.content.isEmpty) ...[
                    const SizedBox(width: 7),
                    Expanded(
                      child: GestureDetector(
                        onTap: () => widget.onZoomImage(opt.imageUrl!, opt.content),
                        child: Stack(
                          children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(10),
                              child: Image.network(
                                opt.imageUrl!,
                                width: double.infinity,
                                height: 72,
                                fit: BoxFit.cover,
                                errorBuilder: (_, _, _) => Container(
                                  width: double.infinity,
                                  height: 72,
                                  color: AppCultureColors.surfaceSubtle,
                                  child: const Icon(Icons.image_not_supported_outlined, size: 22),
                                ),
                              ),
                            ),
                            Positioned(
                              right: 4,
                              bottom: 4,
                              child: Container(
                                padding: const EdgeInsets.all(3),
                                decoration: BoxDecoration(
                                  color: Colors.black54,
                                  borderRadius: BorderRadius.circular(5),
                                ),
                                child: const Icon(Icons.zoom_in_rounded, size: 12, color: Colors.white),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ] else if (opt.imageUrl != null) ...[
                    const SizedBox(width: 7),
                    GestureDetector(
                      onTap: () => widget.onZoomImage(opt.imageUrl!, opt.content),
                      child: Stack(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: Image.network(
                              opt.imageUrl!,
                              width: 40,
                              height: 40,
                              fit: BoxFit.cover,
                              errorBuilder: (_, _, _) => Container(
                                width: 40,
                                height: 40,
                                color: AppCultureColors.surfaceSubtle,
                                child: const Icon(Icons.image_not_supported_outlined, size: 16),
                              ),
                            ),
                          ),
                          Positioned(
                            right: 2,
                            bottom: 2,
                            child: Container(
                              padding: const EdgeInsets.all(2),
                              decoration: BoxDecoration(
                                color: Colors.black54,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: const Icon(Icons.zoom_in_rounded, size: 10, color: Colors.white),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (opt.content.isNotEmpty) ...[
                    const SizedBox(width: 7),
                    Expanded(
                      child: Text(
                        opt.content,
                        style: const TextStyle(
                          fontSize: 12.5,
                          height: 1.32,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 2),
                  buildAnchorDot(
                    anchorKey: _leftAnchorKeys[i],
                    color: pairOk != null ? borderColor : pairColor,
                    filled: linkedRight != null || isEmphasized || pairOk != null,
                    fromLeft: true,
                    idx: i,
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    Widget buildRightCard(int i) {
      final mo = q.matchOptions[i];
      final leftIdx = rightToLeftIdx[mo.key];
      final pairColor = leftIdx != null ? widget.colors[leftIdx % widget.colors.length] : null;
      final bool? pairOk = widget.review == null || expectedByLeft.isEmpty || leftIdx == null
          ? null
          : expectedByLeft[q.options[leftIdx].id] == mo.key;
      final isDragTarget = _dragSourceIdx != null && _draggingFromLeft && _dragHoverTargetIdx == i;
      final isDragSource = _dragSourceIdx == i && !_draggingFromLeft;
      final waitingForPick = pairColor == null && activePairColor != null && !widget.locked;
      final highlightColor = isDragTarget
          ? (dragColor ?? AppCultureColors.heritageJade)
          : pairColor;
      final Color borderColor = pairOk != null
          ? (pairOk ? AppCultureColors.heritageJade : AppCultureColors.error)
          : isDragTarget || isDragSource
              ? (highlightColor ?? AppCultureColors.heritageJade)
              : pairColor ??
                  (waitingForPick
                      ? activePairColor.withValues(alpha: 0.55)
                      : AppCultureColors.border);
      final Color bgColor = pairOk != null
          ? borderColor.withValues(alpha: 0.08)
          : isDragTarget || isDragSource
              ? borderColor.withValues(alpha: 0.14)
              : pairColor != null
                  ? pairColor.withValues(alpha: 0.07)
                  : waitingForPick
                      ? activePairColor.withValues(alpha: 0.04)
                      : Colors.white;
      final dotColor = pairOk != null
          ? borderColor
          : (highlightColor ??
              (waitingForPick ? activePairColor : AppCultureColors.textMuted));

      return GestureDetector(
        key: _rightCardKeys[i],
        onHorizontalDragStart: widget.locked
            ? null
            : (d) => _startDrag(fromLeft: false, sourceIdx: i, globalPos: d.globalPosition),
        onHorizontalDragUpdate: widget.locked ? null : (d) => _updateDrag(d.globalPosition),
        onHorizontalDragEnd: widget.locked ? null : (_) => _endDrag(),
        onHorizontalDragCancel: widget.locked ? null : _cancelDrag,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: widget.locked ? null : () => _tapRight(mo.key),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 140),
              padding: const EdgeInsets.fromLTRB(4, 10, 9, 10),
              decoration: BoxDecoration(
                color: bgColor,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: borderColor,
                  width: isDragTarget || isDragSource
                      ? 2.2
                      : (pairColor != null || pairOk != null
                          ? 1.6
                          : (waitingForPick ? 1.4 : 1)),
                ),
                boxShadow: isDragTarget
                    ? [
                        BoxShadow(
                          color: borderColor.withValues(alpha: 0.24),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ]
                    : null,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  buildAnchorDot(
                    anchorKey: _rightAnchorKeys[i],
                    color: dotColor,
                    filled: leftIdx != null || isDragTarget || isDragSource || pairOk != null,
                    fromLeft: false,
                    idx: i,
                  ),
                  const SizedBox(width: 2),
                  Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: pairOk != null
                          ? borderColor
                          : (leftIdx != null || isDragTarget
                              ? (highlightColor ?? AppCultureColors.heritageJade)
                              : AppCultureColors.surfaceSubtle),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      _letterLabel(i),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: (leftIdx != null || isDragTarget || pairOk != null)
                            ? Colors.white
                            : AppCultureColors.textMuted,
                      ),
                    ),
                  ),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      mo.content,
                      style: const TextStyle(
                        fontSize: 12.5,
                        height: 1.32,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    // Các chip tóm tắt cặp đã nối (vd: 1 → B, 2 → D) giúp đối chiếu nhanh
    final summaryChips = <Widget>[];
    for (var i = 0; i < q.options.length; i++) {
      final rk = current[q.options[i].id];
      if (rk == null) continue;
      final rIdx = rightKeyToIdx[rk];
      if (rIdx == null) continue;
      final bool? pairOk = widget.review == null || expectedByLeft.isEmpty
          ? null
          : expectedByLeft[q.options[i].id] == rk;
      final color = pairOk != null
          ? (pairOk ? AppCultureColors.heritageJade : AppCultureColors.error)
          : widget.colors[i % widget.colors.length];
      summaryChips.add(
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          decoration: BoxDecoration(
            color: color.withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(99),
            border: Border.all(color: color.withValues(alpha: 0.45)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '${i + 1}',
                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: color),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 3),
                child: Icon(Icons.arrow_forward_rounded, size: 12, color: color),
              ),
              Text(
                _letterLabel(rIdx),
                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: color),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                '${widget.colALabel} (1–${q.options.length})',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                  color: AppCultureColors.textMuted,
                ),
              ),
            ),
            const SizedBox(width: 28),
            Expanded(
              child: Text(
                '${widget.colBLabel} (A–${_letterLabel(q.matchOptions.isEmpty ? 0 : q.matchOptions.length - 1)})',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                  color: AppCultureColors.textMuted,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        NotificationListener<SizeChangedLayoutNotification>(
          onNotification: (_) {
            _scheduleMeasure();
            return false;
          },
          child: SizeChangedLayoutNotifier(
            child: Stack(
              key: _boardKey,
              clipBehavior: Clip.none,
              children: [
                Column(
                  children: [
                    for (var i = 0; i < rowCount; i++)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: IntrinsicHeight(
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Expanded(
                                child: i < q.options.length
                                    ? buildLeftCard(i)
                                    : const SizedBox.shrink(),
                              ),
                              const SizedBox(width: 28),
                              Expanded(
                                child: i < q.matchOptions.length
                                    ? buildRightCard(i)
                                    : const SizedBox.shrink(),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
                // Lớp mũi tên nối giữa 2 cột (không chặn thao tác chạm)
                Positioned.fill(
                  child: IgnorePointer(
                    child: CustomPaint(
                      painter: _MatchingLinesPainter(
                        lines: lines,
                        dragStart: dragStart,
                        dragEnd: dragEnd,
                        dragColor: dragColor,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (summaryChips.isNotEmpty) ...[
          const SizedBox(height: 4),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: summaryChips,
          ),
        ],
      ],
    );
  }
}

class _MatchLineData {
  const _MatchLineData({
    required this.start,
    required this.end,
    required this.color,
    required this.highlighted,
  });

  final Offset start;
  final Offset end;
  final Color color;
  final bool highlighted;
}

class _MatchingLinesPainter extends CustomPainter {
  const _MatchingLinesPainter({
    required this.lines,
    this.dragStart,
    this.dragEnd,
    this.dragColor,
  });

  final List<_MatchLineData> lines;
  final Offset? dragStart;
  final Offset? dragEnd;
  final Color? dragColor;

  @override
  void paint(Canvas canvas, Size size) {
    for (final line in lines) {
      _drawArrowCurve(
        canvas,
        start: line.start,
        end: line.end,
        color: line.color,
        strokeWidth: line.highlighted ? 3.2 : 2.3,
        arrowSize: line.highlighted ? 7.5 : 6.5,
      );
    }

    if (dragStart != null && dragEnd != null && dragColor != null) {
      _drawArrowCurve(
        canvas,
        start: dragStart!,
        end: dragEnd!,
        color: dragColor!,
        strokeWidth: 3.2,
        arrowSize: 8.0,
        isLiveDrag: true,
      );
    }
  }

  void _drawArrowCurve(
    Canvas canvas, {
    required Offset start,
    required Offset end,
    required Color color,
    required double strokeWidth,
    required double arrowSize,
    bool isLiveDrag = false,
  }) {
    final dx = (end.dx - start.dx).abs();
    final ctrlOffset = (dx * 0.45).clamp(18.0, 72.0);
    final dir = end.dx >= start.dx ? 1.0 : -1.0;

    final c1 = Offset(start.dx + ctrlOffset * dir, start.dy);
    final c2 = Offset(end.dx - ctrlOffset * dir, end.dy);

    final path = Path()
      ..moveTo(start.dx, start.dy)
      ..cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, end.dx, end.dy);

    // Viền trắng nhẹ phía sau giúp dễ nhìn khi nhiều dây cắt nhau
    final haloPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.88)
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth + 2.4
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(path, haloPaint);

    final linePaint = Paint()
      ..color = isLiveDrag ? color : color.withValues(alpha: 0.92)
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(path, linePaint);

    // Đầu mũi tên ở điểm kết thúc (hướng theo tiếp tuyến c2 → end)
    final tangent = end - c2;
    final angle = tangent.distance > 0.5
        ? math.atan2(tangent.dy, tangent.dx)
        : math.atan2(end.dy - start.dy, end.dx - start.dx);
    const spread = 0.48;
    final p1 = Offset(
      end.dx - arrowSize * math.cos(angle - spread),
      end.dy - arrowSize * math.sin(angle - spread),
    );
    final p2 = Offset(
      end.dx - arrowSize * math.cos(angle + spread),
      end.dy - arrowSize * math.sin(angle + spread),
    );

    final headPath = Path()
      ..moveTo(end.dx, end.dy)
      ..lineTo(p1.dx, p1.dy)
      ..lineTo(p2.dx, p2.dy)
      ..close();

    canvas.drawPath(headPath, Paint()..color = color..style = PaintingStyle.fill);
  }

  @override
  bool shouldRepaint(covariant _MatchingLinesPainter oldDelegate) {
    return oldDelegate.lines != lines ||
        oldDelegate.dragStart != dragStart ||
        oldDelegate.dragEnd != dragEnd ||
        oldDelegate.dragColor != dragColor;
  }
}
