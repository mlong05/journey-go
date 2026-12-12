import '../../l10n/locale_controller.dart';
import 'tour_model.dart';

int _asInt(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse(value?.toString() ?? '') ?? 0;
}

int? _asIntOrNull(dynamic value) {
  if (value == null) return null;
  if (value is num) return value.toInt();
  return int.tryParse(value.toString());
}

double? _asDoubleOrNull(dynamic value) {
  if (value == null) return null;
  if (value is num) return value.toDouble();
  return double.tryParse(value.toString());
}

/// Chuỗi đã bỏ khoảng trắng; rỗng thì null để giao diện ẩn mục tương ứng.
String? _text(dynamic value) {
  final s = value?.toString().trim() ?? '';
  return s.isEmpty ? null : s;
}

String? _url(dynamic value) {
  final s = value?.toString().trim() ?? '';
  return s.startsWith('http') ? s : null;
}

List<String> _texts(dynamic value) =>
    value is List ? value.map(_text).whereType<String>().toList() : const [];

List<String> _urls(dynamic value) =>
    value is List ? value.map(_url).whereType<String>().toList() : const [];

List<Map<String, dynamic>> _maps(dynamic value) =>
    value is List ? value.whereType<Map<String, dynamic>>().toList() : const [];

String? _refName(dynamic value) => value is Map ? _text(value['name']) : null;

int? _refId(dynamic value) => value is Map ? _asIntOrNull(value['id']) : null;

/// Một ngày trong lịch trình (dạng chữ).
class TourItineraryDay {
  final int dayNumber;
  final String? title;
  final String? mainActivity;
  final String? content;

  const TourItineraryDay({required this.dayNumber, this.title, this.mainActivity, this.content});

  factory TourItineraryDay.fromJson(Map<String, dynamic> json) => TourItineraryDay(
        dayNumber: _asInt(json['dayNumber']),
        title: _text(json['title']),
        mainActivity: _text(json['mainActivity']),
        content: _text(json['content']),
      );
}

/// Giá theo loại khách (chỉ để hiển thị).
class TourGuestPrice {
  final String guestType;
  final String label;
  final String ageRange;
  final double price;
  /// Miễn phí — đối tác đặt giá 0đ cho loại khách này.
  final bool alwaysFree;

  /// Loại khách này có chiếm 1 chỗ trong slot hay không (theo khai báo của đối tác).
  final bool countsTowardSlot;

  const TourGuestPrice({
    required this.guestType,
    required this.label,
    required this.ageRange,
    required this.price,
    required this.alwaysFree,
    this.countsTowardSlot = true,
  });

  factory TourGuestPrice.fromJson(Map<String, dynamic> json) => TourGuestPrice(
        guestType: json['guestType']?.toString() ?? '',
        label: json['label']?.toString() ?? '',
        ageRange: json['ageRange']?.toString() ?? '',
        price: _asDoubleOrNull(json['price']) ?? 0,
        alwaysFree: json['alwaysFree'] == true,
        countsTowardSlot: json['countsTowardSlot'] != false,
      );

  String get formattedPrice => alwaysFree ? appL10n.tourPriceFree : formatVndPrice(price);

  /// Nhãn loại khách: tiếng Việt giữ nhãn Admin đặt; ngôn ngữ khác dịch theo [guestType].
  String localizedLabel(AppLocalizations l10n) {
    if (l10n.localeName == 'vi' && label.isNotEmpty) return label;
    return switch (guestType) {
      'ADULT' => l10n.guestAdult,
      'CHILD' => l10n.guestChild,
      'TODDLER' => l10n.guestToddler,
      'INFANT' => l10n.guestInfant,
      _ => label,
    };
  }
}

/// Hiện vật tại điểm dừng.
class TourArtifact {
  final String name;
  final String? imageUrl;
  final String? shortDescription;
  final String? videoUrl;

  const TourArtifact({required this.name, this.imageUrl, this.shortDescription, this.videoUrl});

  factory TourArtifact.fromJson(Map<String, dynamic> json) => TourArtifact(
        name: json['name']?.toString() ?? '',
        imageUrl: _url(json['imageUrl']),
        shortDescription: _text(json['shortDescription']),
        videoUrl: _url(json['videoUrl']),
      );

  Map<String, dynamic> toJson() => {
        'name': name,
        if (imageUrl != null) 'imageUrl': imageUrl,
        if (shortDescription != null) 'shortDescription': shortDescription,
        if (videoUrl != null) 'videoUrl': videoUrl,
      };
}

/// Nội dung văn hoá của điểm dừng: `GET /journeys/{id}/destinations/{stopId}/culture`.
class CulturalTimelineItem {
  final String? period;
  final String? event;

  const CulturalTimelineItem({this.period, this.event});

  factory CulturalTimelineItem.fromJson(Map<String, dynamic> json) => CulturalTimelineItem(
        period: _text(json['period']),
        event: _text(json['event']),
      );

  Map<String, dynamic> toJson() => {
        if (period != null) 'period': period,
        if (event != null) 'event': event,
      };
}

class CulturalGlossaryItem {
  final String? term;
  final String? meaning;

  const CulturalGlossaryItem({this.term, this.meaning});

  factory CulturalGlossaryItem.fromJson(Map<String, dynamic> json) => CulturalGlossaryItem(
        term: _text(json['term']),
        meaning: _text(json['meaning']),
      );

  Map<String, dynamic> toJson() => {
        if (term != null) 'term': term,
        if (meaning != null) 'meaning': meaning,
      };
}

class StopCulture {
  final int stopId;
  final int sequenceOrder;
  final String name;
  final String? shortDescription;
  final String? imageUrl;
  final String? videoUrl;
  final String? culturalContent;
  final List<String> culturalImages;
  final List<TourArtifact> artifacts;
  final String? funFact;
  final List<CulturalTimelineItem> timeline;
  final List<CulturalGlossaryItem> glossary;

  const StopCulture({
    required this.stopId,
    required this.sequenceOrder,
    required this.name,
    this.shortDescription,
    this.imageUrl,
    this.videoUrl,
    this.culturalContent,
    this.culturalImages = const [],
    this.artifacts = const [],
    this.funFact,
    this.timeline = const [],
    this.glossary = const [],
  });

  factory StopCulture.fromJson(Map<String, dynamic> json) => StopCulture(
        stopId: _asInt(json['stopId']),
        sequenceOrder: _asInt(json['sequenceOrder']),
        name: json['name']?.toString() ?? '',
        shortDescription: _text(json['shortDescription']),
        imageUrl: _url(json['imageUrl']),
        videoUrl: _url(json['videoUrl']),
        culturalContent: _text(json['culturalContent']),
        culturalImages: _urls(json['culturalImages']),
        artifacts: _maps(json['artifacts']).map(TourArtifact.fromJson).toList(),
        funFact: _text(json['funFact']),
        timeline: _maps(json['timeline']).map(CulturalTimelineItem.fromJson).toList(),
        glossary: _maps(json['glossary']).map(CulturalGlossaryItem.fromJson).toList(),
      );

  Map<String, dynamic> toJson() => {
        'stopId': stopId,
        'sequenceOrder': sequenceOrder,
        'name': name,
        if (shortDescription != null) 'shortDescription': shortDescription,
        if (imageUrl != null) 'imageUrl': imageUrl,
        if (videoUrl != null) 'videoUrl': videoUrl,
        if (culturalContent != null) 'culturalContent': culturalContent,
        'culturalImages': culturalImages,
        'artifacts': [for (final a in artifacts) a.toJson()],
        if (funFact != null) 'funFact': funFact,
        'timeline': [for (final t in timeline) t.toJson()],
        'glossary': [for (final g in glossary) g.toJson()],
      };

  bool get isEmpty =>
      culturalContent == null &&
      culturalImages.isEmpty &&
      artifacts.isEmpty &&
      videoUrl == null &&
      funFact == null &&
      timeline.isEmpty &&
      glossary.isEmpty;
}

/// Hoạt động thực địa tại điểm dừng (tên, thời lượng, điểm).
class TourActivity {
  final String name;
  final int? durationSeconds;
  final int points;

  const TourActivity({required this.name, this.durationSeconds, this.points = 0});

  factory TourActivity.fromJson(Map<String, dynamic> json) => TourActivity(
        name: _text(json['activityName']) ?? appL10n.tdActivityFallback,
        durationSeconds: _asIntOrNull(json['durationSeconds']),
        points: _asInt(json['points']),
      );

  /// "5 phút", "1 phút 30 giây"; null nếu không đếm giờ.
  String? get formattedDuration {
    final s = durationSeconds;
    if (s == null || s <= 0) return null;
    final m = s ~/ 60;
    final r = s % 60;
    final l10n = appL10n;
    if (m == 0) return l10n.durationSeconds(r);
    return r == 0 ? l10n.durationMinutes(m) : l10n.durationMinutesSeconds(m, r);
  }
}

/// Điểm dừng của tour 5 bước (phần công khai, không có đáp án hay mã QR).
class TourStopModel {
  final int id;
  final int sequenceOrder;
  final String name;
  final String? shortDescription;
  final String? guestNote;
  final String? imageUrl;
  final String? videoUrl;
  final String? culturalContent;
  final List<String> culturalImages;
  final List<TourArtifact> artifacts;
  final int quizCount;
  final List<TourActivity> activities;
  final double? latitude;
  final double? longitude;
  final int maxPoints;

  /// Bán kính check-in trạm (mét) do đối tác nhập; null = chưa có vị trí.
  final int? checkInRadiusMeters;

  /// API công khai không trả nội dung văn hoá (chỉ mở sau check-in), chỉ báo trước số lượng.
  final bool hasCulturalStory;
  final int culturalImageCount;
  final int artifactCount;

  const TourStopModel({
    required this.id,
    required this.sequenceOrder,
    required this.name,
    this.shortDescription,
    this.guestNote,
    this.imageUrl,
    this.videoUrl,
    this.culturalContent,
    this.culturalImages = const [],
    this.artifacts = const [],
    this.quizCount = 0,
    this.activities = const [],
    this.latitude,
    this.longitude,
    this.maxPoints = 0,
    this.checkInRadiusMeters,
    this.hasCulturalStory = false,
    this.culturalImageCount = 0,
    this.artifactCount = 0,
  });

  factory TourStopModel.fromJson(Map<String, dynamic> json) => TourStopModel(
        id: _asInt(json['id']),
        sequenceOrder: _asInt(json['sequenceOrder']),
        name: json['name']?.toString() ?? '',
        shortDescription: _text(json['shortDescription']),
        guestNote: _text(json['guestNote']),
        imageUrl: _url(json['imageUrl']),
        videoUrl: _url(json['videoUrl']),
        culturalContent: _text(json['culturalContent']),
        culturalImages: _urls(json['culturalImages']),
        artifacts: _maps(json['artifacts']).map(TourArtifact.fromJson).toList(),
        quizCount: _asInt(json['quizCount']),
        activities: _maps(json['activities']).map(TourActivity.fromJson).toList(),
        latitude: _asDoubleOrNull(json['latitude']),
        longitude: _asDoubleOrNull(json['longitude']),
        maxPoints: _asInt(json['maxPoints']),
        checkInRadiusMeters: _asIntOrNull(json['checkInRadiusMeters']),
        hasCulturalStory: json['hasCulturalStory'] == true || _text(json['culturalContent']) != null,
        culturalImageCount: _asInt(json['culturalImageCount']),
        artifactCount: _asInt(json['artifactCount']),
      );

  bool get hasLocation => latitude != null && longitude != null;

  bool get hasCulture =>
      hasCulturalStory ||
      culturalImageCount > 0 ||
      artifactCount > 0 ||
      culturalContent != null ||
      culturalImages.isNotEmpty ||
      artifacts.isNotEmpty ||
      videoUrl != null;

  /// Số hiện vật / ảnh tư liệu (ưu tiên số đếm từ API công khai).
  int get artifactTotal => artifactCount > 0 ? artifactCount : artifacts.length;
  int get culturalImageTotal => culturalImageCount > 0 ? culturalImageCount : culturalImages.length;

  /// Số thử thách tại điểm: một câu đố (nếu có câu hỏi) + các hoạt động thực địa.
  int get challengeCount => (quizCount > 0 ? 1 : 0) + activities.length;

  /// Dùng lại bản đồ lộ trình sẵn có (vốn nhận danh sách điểm đến).
  TourDestinationModel toMapPoint() => TourDestinationModel(
        destinationId: id,
        sequenceOrder: sequenceOrder,
        name: name,
        address: shortDescription ?? '',
        latitude: latitude,
        longitude: longitude,
        coverImageUrl: imageUrl,
      );
}

/// Chi tiết tour cho du khách: `GET /tours/{id}/public-detail`.
class TourDetailModel {
  final int id;
  final String title;
  final bool wizardTour;
  final String? tourFormat;
  final int? durationMinutes;
  final int durationDays;
  final int? durationNights;
  final int? regionId;
  final String? regionName;
  final int? themeId;
  final String? themeName;
  final String? providerName;
  /// ID nhà tour — dùng để mở chat hỗ trợ trước khi mua tour.
  final int? providerId;
  /// ID hồ sơ đối tác (provider_profiles.id) — dùng để áp dụng voucher đúng phạm vi.
  /// KHÁC với [providerId] (đây là users.id).
  final int? providerProfileId;
  final String? description;
  final List<String> highlights;
  final List<String> images;
  final String? coverImageUrl;
  final List<TourItineraryDay> itinerary;
  final String? priceIncludes;
  final String? priceExcludes;
  final String? forceMajeure;
  final String? refundPolicy;
  final String? cancellationPolicy;
  final String? contactInfo;
  final double price;
  final List<TourGuestPrice> prices;
  final int? maxGuestsPerSlot;
  final List<DateTime> upcomingDepartureDates;
  /// Giờ khởi hành, địa điểm tập trung, giờ đón — chữ tự do, dùng chung cho mọi ngày khởi hành.
  final String? departureTime;
  final String? meetingPoint;
  final String? pickupInfo;
  final String? transportation;
  final List<TourStopModel> stops;
  final int taskCount;
  final int totalPoints;

  const TourDetailModel({
    required this.id,
    required this.title,
    required this.wizardTour,
    this.tourFormat,
    this.durationMinutes,
    this.durationDays = 0,
    this.durationNights,
    this.regionId,
    this.regionName,
    this.themeId,
    this.themeName,
    this.providerName,
    this.providerId,
    this.providerProfileId,
    this.description,
    this.highlights = const [],
    this.images = const [],
    this.coverImageUrl,
    this.itinerary = const [],
    this.priceIncludes,
    this.priceExcludes,
    this.forceMajeure,
    this.refundPolicy,
    this.cancellationPolicy,
    this.contactInfo,
    this.price = 0,
    this.prices = const [],
    this.maxGuestsPerSlot,
    this.upcomingDepartureDates = const [],
    this.departureTime,
    this.meetingPoint,
    this.pickupInfo,
    this.transportation,
    this.stops = const [],
    this.taskCount = 0,
    this.totalPoints = 0,
  });

  factory TourDetailModel.fromJson(Map<String, dynamic> json) {
    final stops = _maps(json['stops']).map(TourStopModel.fromJson).toList()
      ..sort((a, b) => a.sequenceOrder.compareTo(b.sequenceOrder));
    return TourDetailModel(
      id: _asInt(json['tourId']),
      title: json['title']?.toString() ?? '',
      wizardTour: json['wizardTour'] == true,
      tourFormat: _text(json['tourFormat']),
      durationMinutes: _asIntOrNull(json['durationMinutes']),
      durationDays: _asInt(json['durationDays']),
      durationNights: _asIntOrNull(json['durationNights']),
      regionId: _refId(json['region']),
      regionName: _refName(json['region']),
      themeId: _refId(json['theme']),
      themeName: _refName(json['theme']),
      providerName: _text(json['providerName']),
      providerId: json['providerId'] == null ? null : _asInt(json['providerId']),
      providerProfileId:
          json['providerProfileId'] == null ? null : _asInt(json['providerProfileId']),
      description: _text(json['description']),
      highlights: _texts(json['highlights']),
      images: _urls(json['images']),
      coverImageUrl: _url(json['coverImageUrl']),
      itinerary: _maps(json['itinerary']).map(TourItineraryDay.fromJson).toList(),
      priceIncludes: _text(json['priceIncludes']),
      priceExcludes: _text(json['priceExcludes']),
      forceMajeure: _text(json['forceMajeure']),
      refundPolicy: _text(json['refundPolicy']),
      cancellationPolicy: _text(json['cancellationPolicy']),
      contactInfo: _text(json['contactInfo']),
      price: _asDoubleOrNull(json['price']) ?? 0,
      prices: _maps(json['prices']).map(TourGuestPrice.fromJson).toList(),
      maxGuestsPerSlot: _asIntOrNull(json['maxGuestsPerSlot']),
      upcomingDepartureDates: (json['upcomingDepartureDates'] is List
              ? (json['upcomingDepartureDates'] as List)
              : const [])
          .map((d) => DateTime.tryParse(d.toString()))
          .whereType<DateTime>()
          .toList(),
      departureTime: _text(json['departureTime']),
      meetingPoint: _text(json['meetingPoint']),
      pickupInfo: _text(json['pickupInfo']),
      transportation: _text(json['transportation']),
      stops: stops,
      taskCount: _asInt(json['taskCount']),
      totalPoints: _asInt(json['totalPoints']),
    );
  }

  String get formattedDuration => formatTourDuration(
        format: tourFormat,
        minutes: durationMinutes,
        days: durationDays,
        nights: durationNights,
      );

  String get formattedPrice => formatVndPrice(price);

  bool get hasDepartureInfo =>
      departureTime != null || meetingPoint != null || pickupInfo != null || transportation != null;

  bool get hasPolicies =>
      priceIncludes != null ||
      priceExcludes != null ||
      cancellationPolicy != null ||
      refundPolicy != null ||
      forceMajeure != null;
}
