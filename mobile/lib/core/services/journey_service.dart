import '../models/tour_detail_model.dart' show StopCulture;
import '../models/tour_journey_model.dart';
import 'api_client.dart';
import '../../l10n/locale_controller.dart';

/// Gọi API chuyến đi thực tế: /journeys.
class JourneyService {
  static final JourneyService _instance = JourneyService._internal();
  factory JourneyService() => _instance;
  JourneyService._internal();

  /// POST /journeys. Nếu đã có hành trình đang đi của tour này, backend trả lại chính nó.
  ///
  /// ⚠️ [bookingId] là BẮT BUỘC (backend chặn `bookingId` rỗng): hành trình chỉ mở được
  /// từ một đơn đặt tour đã thanh toán — nếu không, du khách mở được hành trình
  /// của tour mình chưa mua.
  Future<TourJourney> start({required int tourId, required int bookingId}) async {
    final data = await ApiClient.request('POST', '/journeys', body: {
      'tourId': tourId,
      'bookingId': bookingId,
    });
    return _journey(data);
  }

  /// GET /journeys/my
  Future<List<TourJourney>> getMine() async {
    final data = await ApiClient.request('GET', '/journeys/my');
    return ApiClient.asList(data).map(TourJourney.fromJson).toList();
  }

  /// GET /journeys/{id}
  Future<TourJourney> getById(int id) async {
    final data = await ApiClient.request('GET', '/journeys/$id');
    return _journey(data);
  }

  /// POST /journeys/{id}/destinations/{destId}/check-in (GPS)
  Future<CheckInResult> checkInGps({
    required int journeyId,
    required int destinationId,
    required double latitude,
    required double longitude,
  }) async {
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/destinations/$destinationId/check-in',
      body: {'verificationMethod': 'GPS', 'latitude': latitude, 'longitude': longitude},
    );
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcCheckInInvalid);
    }
    return CheckInResult.fromJson(data);
  }

  /// POST /journeys/{id}/destinations/{destId}/check-in (QR)
  Future<CheckInResult> checkInQr({
    required int journeyId,
    required int destinationId,
    required String qrValue,
  }) async {
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/destinations/$destinationId/check-in',
      body: {'verificationMethod': 'QR', 'qrValue': qrValue},
    );
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcCheckInInvalid);
    }
    return CheckInResult.fromJson(data);
  }

  /// POST /journeys/{id}/destinations/{destId}/recover-checkin — Check-in bù (chỉ mở Quiz 70% điểm).
  Future<CheckInResult> recoverCheckIn({
    required int journeyId,
    required int destinationId,
    required String reason,
  }) async {
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/destinations/$destinationId/recover-checkin',
      body: {'reason': reason},
    );
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcCheckInInvalid);
    }
    return CheckInResult.fromJson(data);
  }

  /// GET /journeys/{id}/destinations/{stopId}/checkpoints: vùng check-in của trạm và vị trí các hoạt động
  /// thực địa (không kèm mã QR / đáp án). Backend chỉ trả khi đã check-in trạm.
  Future<StopCheckpoints> getCheckpoints({required int journeyId, required int destinationId}) async {
    final data = await ApiClient.request('GET', '/journeys/$journeyId/destinations/$destinationId/checkpoints');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcCheckpointInvalid);
    }
    return StopCheckpoints.fromJson(data);
  }

  /// GET /journeys/{id}/destinations/{stopId}/culture: nội dung văn hoá, backend chỉ trả khi đã check-in.
  Future<StopCulture> getCulture({required int journeyId, required int destinationId}) async {
    final data = await ApiClient.request('GET', '/journeys/$journeyId/destinations/$destinationId/culture');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcCultureInvalid);
    }
    return StopCulture.fromJson(data);
  }

  /// GET /journeys/{id}/tasks/{taskId}/questions. Gửi tọa độ để mở khóa nhiệm vụ cần vị trí.
  Future<TaskContent> getTask({
    required int journeyId,
    required int taskId,
    double? latitude,
    double? longitude,
    String? qrValue,
  }) async {
    // Backend ưu tiên qrValue nếu có; không thì dùng tọa độ.
    final query = (qrValue != null && qrValue.isNotEmpty)
        ? '?qrValue=${Uri.encodeQueryComponent(qrValue)}'
        : (latitude != null && longitude != null)
            ? '?latitude=$latitude&longitude=$longitude'
            : '';
    final data = await ApiClient.request('GET', '/journeys/$journeyId/tasks/$taskId/questions$query');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcTaskInvalid);
    }
    return TaskContent.fromJson(data);
  }

  /// GET /journeys/{id}/tasks/{taskId}/puzzle-clue
  Future<PuzzleClue> getClue({required int journeyId, required int taskId}) async {
    final data = await ApiClient.request('GET', '/journeys/$journeyId/tasks/$taskId/puzzle-clue');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcClueFailed);
    }
    return PuzzleClue.fromJson(data);
  }

  /// POST /journeys/{id}/tasks/{taskId}/submit
  Future<TaskSubmitResult> submitTask({
    required int journeyId,
    required int taskId,
    required List<AnswerDraft> answers,
    double? latitude,
    double? longitude,
    String? qrValue,
  }) async {
    final data = await ApiClient.request('POST', '/journeys/$journeyId/tasks/$taskId/submit', body: {
      'answers': answers.map((a) => a.toJson()).toList(),
      'latitude': ?latitude,
      'longitude': ?longitude,
      'qrValue': ?qrValue,
    });
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcSubmitInvalid);
    }
    return TaskSubmitResult.fromJson(data);
  }

  /// POST /journeys/{id}/tasks/{taskId}/questions/{questionId}/start — ghi mốc giờ server cho câu đố 20s/30s/40s.
  Future<({DateTime? startedAt, int timeLimitSeconds})> startQuestion({
    required int journeyId,
    required int taskId,
    required int questionId,
  }) async {
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/tasks/$taskId/questions/$questionId/start',
    );
    if (data is Map<String, dynamic>) {
      return (
        startedAt: DateTime.tryParse(data['questionStartedAt']?.toString() ?? '')?.toLocal(),
        timeLimitSeconds: (data['timeLimitSeconds'] is num)
            ? (data['timeLimitSeconds'] as num).toInt()
            : 20,
      );
    }
    return (startedAt: null, timeLimitSeconds: 20);
  }

  /// POST /journeys/{id}/tasks/{taskId}/start-activity — lưu mốc bắt đầu hoạt động thực địa ở server.
  Future<({DateTime? startedAt, int durationSeconds})> startActivity({
    required int journeyId,
    required int taskId,
    double? latitude,
    double? longitude,
    String? qrValue,
  }) async {
    final params = <String>[
      if (latitude != null && longitude != null) 'latitude=$latitude&longitude=$longitude',
      if (qrValue != null && qrValue.isNotEmpty) 'qrValue=${Uri.encodeQueryComponent(qrValue)}',
    ];
    final query = params.isEmpty ? '' : '?${params.join('&')}';
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/tasks/$taskId/start-activity$query',
    );
    if (data is Map<String, dynamic>) {
      return (
        startedAt: DateTime.tryParse(data['activityStartedAt']?.toString() ?? '')?.toLocal(),
        durationSeconds: (data['durationSeconds'] is num)
            ? (data['durationSeconds'] as num).toInt()
            : 0,
      );
    }
    return (startedAt: null, durationSeconds: 0);
  }

  /// POST /journeys/{id}/tasks/{taskId}/skip — bỏ qua riêng một hoạt động thực địa tùy chọn.
  Future<TaskSubmitResult> skipTask({required int journeyId, required int taskId}) async {
    final data = await ApiClient.request('POST', '/journeys/$journeyId/tasks/$taskId/skip');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcSubmitInvalid);
    }
    return TaskSubmitResult.fromJson(data);
  }

  /// Câu đố chấm theo từng câu: trả lời MỘT câu, nhận ngay đúng/sai + đáp án + giải thích (review).
  Future<TaskSubmitResult> answerQuestion({
    required int journeyId,
    required int taskId,
    required AnswerDraft answer,
    double? latitude,
    double? longitude,
    String? qrValue,
  }) async {
    final data = await ApiClient.request(
      'POST',
      '/journeys/$journeyId/tasks/$taskId/questions/${answer.questionId}/answer',
      body: {
        'answers': [answer.toJson()],
        'latitude': ?latitude,
        'longitude': ?longitude,
        'qrValue': ?qrValue,
      },
    );
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcSubmitInvalid);
    }
    return TaskSubmitResult.fromJson(data);
  }

  TourJourney _journey(dynamic data) {
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.jsvcJourneyInvalid);
    }
    return TourJourney.fromJson(data);
  }
}
