/// Màn Lịch Sử Hoàn Tiền (Refund History) — Mobile.
///
/// Nguồn dữ liệu: `GET /refunds/my` — danh sách yêu cầu hoàn tiền của người dùng.
///
/// Hiển thị vòng đời đầy đủ của mỗi yêu cầu:
///   PENDING → APPROVED → REFUND_PROCESSING → REFUNDED
///           ↘ REJECTED / MANUAL_TRANSFER_PENDING / FAILED
library;

import 'package:flutter/material.dart';

import '../../core/constants/app_colors.dart';
import '../../core/models/refund_model.dart';
import '../../core/models/refund_reason_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/refund_reason_config_service.dart';
import '../../core/services/refund_service.dart';
import '../common/inline_video.dart';
import '../../l10n/locale_controller.dart';

class RefundHistoryScreen extends StatefulWidget {
  const RefundHistoryScreen({super.key});

  @override
  State<RefundHistoryScreen> createState() => _RefundHistoryScreenState();
}

class _RefundHistoryScreenState extends State<RefundHistoryScreen> {
  final RefundService _service = RefundService();
  final RefundReasonConfigService _configService = RefundReasonConfigService();

  List<RefundModel> _refunds = [];
  bool _loading = true;
  String _error = '';
  String _filter = 'ALL';

  /// Nhóm lý do do Admin cấu hình — dùng để tra tên tiếng Việt của mã lý do.
  ///
  /// Map `mã lý do` → tên tiếng Việt để hiển thị.
  Map<String, String> _codeNames = {};

  /// Map `mã nhóm` → nhóm lý do.
  Map<String, RefundReasonGroupModel> _groupsByCode = {};

  static const List<String> _filters = [
    'ALL',
    'PENDING_REVIEW',
    'APPROVED',
    'REFUNDED',
    'REJECTED',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = '';
    });

    try {
      final list = await _service.getMyRefunds(page: 0, size: 50);
      final groups = await _configService.getActiveGroups();
      if (!mounted) return;
      setState(() {
        _refunds = list;
        _groupsByCode = {for (final g in groups) g.code: g};
        _codeNames = {
          for (final g in groups)
            for (final c in g.reasonCodes) c.code: c.name,
        };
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
        _error = appL10n.rhLoadFailed;
        _loading = false;
      });
    }
  }

  /// Tên tiếng Việt của lý do cụ thể (null nếu không tìm thấy).
  ///
  /// Ưu tiên tên backend đã trả về (`*ReasonCodeName`) — KHÔNG lộ mã kỹ thuật.
  String? _reasonCodeName(RefundModel refund) {
    final backendName =
        refund.approvedReasonCodeName ?? refund.declaredReasonCodeName;
    if (backendName != null && backendName.isNotEmpty) return backendName;
    final code = refund.approvedReasonCode ?? refund.declaredReasonCode;
    if (code == null || code.isEmpty) return null;
    return _codeNames[code];
  }

  /// Nhóm lý do đã được Admin xác nhận (fallback về nhóm khách khai báo).
  RefundReasonGroupModel? _groupFor(RefundModel refund) {
    final code = refund.approvedReason ?? refund.declaredReason;
    if (code == null) return null;
    return _groupsByCode[code];
  }

  /// Tên nhóm lý do — ưu tiên tên backend trả về.
  ///
  /// ⚠️ Khách KHÔNG chọn nhóm lý do nữa ⇒ `declaredReason` có thể null khi
  /// Admin chưa duyệt ⇒ fallback sang lý do ngắn gọn khách nhập.
  ///
  /// ⚠️ (BUG-REF-01) Yêu cầu do ĐỔI HÀNH KHÁCH ⇒ nhóm lý do là do HỆ THỐNG
  /// xác định (không phải lỗi của ai) ⇒ hiện nhãn riêng thay vì "Lỗi đối tác".
  String _groupName(RefundModel refund) {
    if (refund.isPassengerChange) {
      return context.l10n.mbRefundPassengerChange;
    }
    final backendName = refund.approvedReasonName ?? refund.declaredReasonName;
    if (backendName != null && backendName.isNotEmpty) return backendName;
    final group = _groupFor(refund);
    if (group != null) return group.name;
    if (refund.reasonSummary.isNotEmpty) return refund.reasonSummary;
    return context.l10n.rhAwaitingAdminTriage;
  }

  bool _matchesFilter(RefundModel r, String filter) {
    switch (filter) {
      case 'ALL':
        return true;
      case 'PENDING_REVIEW':
        return r.isPending;
      case 'APPROVED':
        return r.isApproved || r.isProcessing || r.isManualTransferPending;
      case 'REFUNDED':
        return r.isRefunded;
      case 'REJECTED':
        return r.isRejected || r.isFailed || r.status == 'CANCELLED';
      default:
        return r.status == filter;
    }
  }

  List<RefundModel> get _filtered =>
      _refunds.where((r) => _matchesFilter(r, _filter)).toList();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppCultureColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded,
              size: 18, color: AppCultureColors.textDark),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Text(
          context.l10n.rhTitle,
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w800,
            color: AppCultureColors.textDark,
          ),
        ),
        actions: [
          IconButton(
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded,
                size: 20, color: AppCultureColors.textDark),
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            // Bộ lọc dạng chip tự xuống hàng — không chip nào bị cắt ở mép màn hình
            child: Wrap(
                runSpacing: 8,
                children: _filters.map((f) {
                  final isSelected = _filter == f;
                  final count =
                      _refunds.where((r) => _matchesFilter(r, f)).length;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: GestureDetector(
                      onTap: () => setState(() => _filter = f),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
                        decoration: BoxDecoration(
                          color: isSelected
                              ? AppCultureColors.heritageJade
                              : AppCultureColors.surfaceSubtle,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: isSelected
                                ? AppCultureColors.heritageJade
                                : AppCultureColors.border,
                          ),
                        ),
                        child: Text(
                          '${_filterLabel(f)} ($count)',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: isSelected ? Colors.white : AppCultureColors.textDark,
                          ),
                        ),
                      ),
                    ),
                  );
                }).toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(
                    child: CircularProgressIndicator(
                        color: AppCultureColors.heritageJade),
                  )
                : _error.isNotEmpty
                    ? Center(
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
                                style: const TextStyle(
                                    fontSize: 13, color: AppCultureColors.textMuted),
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
                      )
                    : RefreshIndicator(
                        onRefresh: _load,
                        color: AppCultureColors.heritageJade,
                        child: _filtered.isEmpty
                            ? ListView(
                                physics: const AlwaysScrollableScrollPhysics(),
                                children: [
                                  SizedBox(height: 70),
                                  Icon(Icons.assignment_turned_in_outlined,
                                      size: 52, color: AppCultureColors.textLight),
                                  SizedBox(height: 12),
                                  Center(
                                    child: Text(
                                      context.l10n.rhEmpty,
                                      style: TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                        color: AppCultureColors.textDark,
                                      ),
                                    ),
                                  ),
                                ],
                              )
                            : ListView.builder(
                                padding:
                                    const EdgeInsets.fromLTRB(16, 16, 16, 24),
                                itemCount: _filtered.length,
                                itemBuilder: (ctx, i) => _buildRefundCard(_filtered[i]),
                              ),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _buildRefundCard(RefundModel refund) {
    final badge = _statusBadge(refund.status);

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppCultureColors.border),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.03),
            blurRadius: 8,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                refund.refundCode.isEmpty
                    ? context.l10n.bdRefundNumber(refund.id)
                    : refund.refundCode,
                style: const TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1,
                  color: AppCultureColors.heritageJade,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: badge.bg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  refund.statusLabel,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: badge.fg,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _groupName(refund),
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                        color: AppCultureColors.textDark,
                      ),
                    ),
                    if (_reasonCodeName(refund) != null) ...[
                      const SizedBox(height: 3),
                      Text(
                        _reasonCodeName(refund)!,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: AppCultureColors.textMuted,
                        ),
                      ),
                    ],
                    const SizedBox(height: 4),
                    Text(
                      '${refund.bookingCode ?? context.l10n.rhMyBooking} • '
                      '${refund.formattedCreatedAt}',
                      style: const TextStyle(
                          fontSize: 11.5, color: AppCultureColors.textMuted),
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    // Chỉ hiển thị "Chờ phân loại" khi đang PENDING_REVIEW và chưa có số tiền.
                    refund.displayAmount != null && refund.displayAmount! > 0
                        ? refund.formattedEffectiveAmount
                        : refund.isPending
                            ? context.l10n.bdAwaitingTriage
                            : (refund.isRefunded || refund.isApproved)
                                ? '0 đ (Không hoàn)'
                                : '0 đ',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: refund.displayAmount != null &&
                              refund.displayAmount! > 0
                          ? AppCultureColors.jadeDark
                          : AppCultureColors.textMuted,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    refund.displayAmount != null && refund.displayAmount! > 0
                        ? (refund.isPassengerChange
                            ? context.l10n.rfRefundPercent(100)
                            : refund.refundRatePercent > 0
                                ? context.l10n.rfRefundPercent(refund.refundRatePercent)
                                : refund.statusLabel)
                        : (refund.isPending
                            ? context.l10n.rhAwaitingAdmin
                            : context.l10n.rhNotRefunded),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: refund.displayAmount != null &&
                              refund.displayAmount! > 0
                          ? AppCultureColors.textMuted
                          : AppCultureColors.lacquer600,
                    ),
                  ),
                ],
              ),
            ],
          ),
          if (refund.evidenceAttachments.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final url in refund.evidenceAttachments.take(5))
                  _buildEvidenceThumb(url),
              ],
            ),
          ],
          if (refund.reasonSummary.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppCultureColors.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                refund.reasonSummary,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  height: 1.4,
                  color: AppCultureColors.textDark,
                ),
              ),
            ),
          ],
          if (refund.reasonDetail.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppCultureColors.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                refund.reasonDetail,
                // ⚠️ Lý do yêu cầu hoàn do ĐỔI HÀNH KHÁCH có nhiều dòng ⇒ cần
                // nhiều dòng hơn để khách đọc được, không cắt cụt.
                maxLines: 8,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 11.5,
                  height: 1.4,
                  color: AppCultureColors.textMuted,
                ),
              ),
            ),
          ],
          if (refund.rejectionReason.isNotEmpty) ...[
            const SizedBox(height: 10),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.info_outline_rounded,
                    size: 15, color: AppCultureColors.error),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    context.l10n.rhRejectReason(refund.rejectionReason),
                    style: const TextStyle(
                      fontSize: 11.5,
                      height: 1.35,
                      color: AppCultureColors.lacquer700,
                    ),
                  ),
                ),
              ],
            ),
          ],
          if (refund.method != null) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.payments_outlined,
                    size: 14, color: AppCultureColors.textMuted),
                const SizedBox(width: 6),
                Text(
                  context.l10n.rhMethod(refund.methodLabel),
                  style: const TextStyle(
                      fontSize: 11.5, color: AppCultureColors.textMuted),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  /// Thumbnail bằng chứng đính kèm (ảnh hoặc video).
  Widget _buildEvidenceThumb(String url) {
    final isVideo = url.contains('.mp4') ||
        url.contains('.mov') ||
        url.contains('.webm') ||
        url.contains('.m3u8');
    return GestureDetector(
      onTap: () => _openEvidence(url),
      child: Container(
        width: 62,
        height: 62,
        decoration: BoxDecoration(
          color: AppCultureColors.surfaceSubtle,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: AppCultureColors.border),
        ),
        clipBehavior: Clip.antiAlias,
        child: isVideo
            ? const Icon(
                Icons.play_circle_outline_rounded,
                size: 24,
                color: AppCultureColors.textMuted,
              )
            : Image.network(
                url,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => const Icon(
                  Icons.broken_image_outlined,
                  size: 20,
                  color: AppCultureColors.textLight,
                ),
              ),
      ),
    );
  }

  /// Mở bằng chứng để xem toàn màn hình.
  void _openEvidence(String url) {
    final isVideo = url.contains('.mp4') ||
        url.contains('.mov') ||
        url.contains('.webm') ||
        url.contains('.m3u8');
    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: EdgeInsets.zero,
        child: Stack(
          children: [
            Center(
              child: InteractiveViewer(
                child: isVideo
                    ? InlineVideo(url: url)
                    : Image.network(
                        url,
                        fit: BoxFit.contain,
                        errorBuilder: (_, _, _) => Text(
                          context.l10n.rhEvidenceLoadFailed,
                          style: TextStyle(color: Colors.white),
                        ),
                      ),
              ),
            ),
            Positioned(
              top: 12,
              right: 12,
              child: IconButton(
                onPressed: () => Navigator.of(ctx).pop(),
                icon: const Icon(Icons.close_rounded, color: Colors.white),
              ),
            ),
          ],
        ),
      ),
    );
  }

  static String _filterLabel(String status) {
    switch (status) {
      case 'ALL':
        return appL10n.listAll;
      case 'PENDING_REVIEW':
        return appL10n.rhFilterPending;
      case 'APPROVED':
        return appL10n.payStatusProcessing;
      case 'REFUNDED':
        return appL10n.rhFilterRefunded;
      case 'REJECTED':
        return appL10n.refundToneRejected;
      default:
        return status;
    }
  }

  static ({Color bg, Color fg}) _statusBadge(String status) {
    switch (status) {
      case 'REFUNDED':
        return (bg: AppCultureColors.jadeLight, fg: AppCultureColors.jadeDark);
      case 'REJECTED':
      case 'FAILED':
        return (bg: AppCultureColors.lacquer50, fg: AppCultureColors.lacquer700);
      case 'PENDING_REVIEW':
        return (bg: AppCultureColors.rewardBg, fg: AppCultureColors.rewardText);
      default:
        return (bg: AppCultureColors.oceanLight, fg: AppCultureColors.oceanDark);
    }
  }
}
