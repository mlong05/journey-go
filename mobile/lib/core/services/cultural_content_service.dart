import '../models/cultural_content_model.dart';
import 'api_client.dart';
import '../../l10n/locale_controller.dart';

/// Nội dung văn hóa công khai (chỉ bài đã được kiểm duyệt).
///
/// ⚠️ SECURITY (BUG-SEC-02): nội dung đầy đủ (toàn văn + media) chỉ mở sau khi du khách
/// đã check-in tại điểm đến. Trước đó server chỉ trả phần giới thiệu (`locked = true`).
class CulturalContentService {
  static final CulturalContentService _instance = CulturalContentService._internal();
  factory CulturalContentService() => _instance;
  CulturalContentService._internal();

  /// GET /destinations/{id}/contents (đã sắp theo thứ tự)
  Future<List<CulturalContentModel>> getByDestination(int destinationId) async {
    final data = await ApiClient.request('GET', '/destinations/$destinationId/contents', auth: false);
    return ApiClient.asList(data).map(CulturalContentModel.fromJson).toList()
      ..sort((a, b) => a.sequenceOrder.compareTo(b.sequenceOrder));
  }

  /// GET /cultural-contents/{id}/preview: bản xem trước công khai (không lộ media).
  Future<CulturalContentModel> preview(int id) async {
    final data = await ApiClient.request('GET', '/cultural-contents/$id/preview', auth: false);
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.ccOpenFailed);
    }
    return CulturalContentModel.fromJson(data);
  }

  /// GET /cultural-contents/{id}/play: tăng lượt xem và trả nội dung mới nhất.
  ///
  /// ⚠️ SECURITY (BUG-SEC-02): cần đăng nhập + đã check-in tại điểm đến.
  /// Lỗi trả về ⇒ nội dung đang khoá (du khách chưa check-in).
  Future<CulturalContentModel> play(int id) async {
    final data = await ApiClient.request('GET', '/cultural-contents/$id/play');
    if (data is! Map<String, dynamic>) {
      throw ApiException(appL10n.ccOpenFailed);
    }
    return CulturalContentModel.fromJson(data);
  }
}
