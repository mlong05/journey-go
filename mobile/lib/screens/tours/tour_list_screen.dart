import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/constants/app_colors.dart';
import '../../l10n/locale_controller.dart';
import '../../core/models/booking_model.dart';
import '../../core/models/refund_model.dart';
import '../../core/models/tour_journey_model.dart';
import '../../core/models/tour_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/booking_service.dart';
import '../../core/services/catalog_service.dart';
import '../../core/services/progress_service.dart';
import '../../core/services/refund_service.dart';
import '../../core/services/tour_service.dart';
import '../rewards/rewards_widgets.dart' show RewardsMessageView, RewardsSkeletonList;
import 'tour_cards.dart';
import 'tour_detail_screen.dart';

/// Mở màn chi tiết tour; dùng chung cho trang chủ, danh sách và các nơi khác.
Future<void> openTourDetail(BuildContext context, TourModel tour) {
  return Navigator.of(context).push(MaterialPageRoute(builder: (_) => TourDetailScreen(tour: tour)));
}

/// Mở danh sách tour với bộ lọc ban đầu (từ ô tìm kiếm, chip chủ đề, "Xem tất cả"...).
Future<void> openTourList(
  BuildContext context, {
  TourFilter filter = const TourFilter(),
  String? title,
  bool focusSearch = false,
}) {
  return Navigator.of(context).push(
    MaterialPageRoute(builder: (_) => TourListScreen(initialFilter: filter, title: title, focusSearch: focusSearch)),
  );
}

/// Danh sách tour đã xuất bản: tìm kiếm, bộ lọc (vùng miền, chủ đề, hình thức, sắp xếp), cuộn để tải thêm.
class TourListScreen extends StatefulWidget {
  final TourFilter initialFilter;
  final String? title;
  final bool focusSearch;

  const TourListScreen({super.key, this.initialFilter = const TourFilter(), this.title, this.focusSearch = false});

  @override
  State<TourListScreen> createState() => _TourListScreenState();
}

class _TourListScreenState extends State<TourListScreen> {
  static const _pageSize = 20;

  final TourService _service = TourService();
  final CatalogService _catalog = CatalogService();
  late final TextEditingController _search = TextEditingController(text: widget.initialFilter.query ?? '');
  final ScrollController _scroll = ScrollController();
  Timer? _debounce;

  late TourFilter _filter = widget.initialFilter;
  List<CatalogItem> _regions = const [];
  List<CatalogItem> _themes = const [];
  Set<int> _owned = const {};

  final List<TourModel> _tours = [];
  int _page = 0;
  bool _last = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  /// Mỗi lần đổi bộ lọc tăng lên; kết quả của lần tải cũ về muộn sẽ bị bỏ qua.
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_onScroll);
    _loadCatalog();
    // ⚠️ Chờ nạp danh sách tour ĐÃ MUA xong rồi mới tải danh sách tour — nếu
    // không, lọc có thể bỏ sót tour đã mua ở lần render đầu tiên.
    _loadOwned().then((_) {
      if (mounted) _reload();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _loadCatalog() async {
    try {
      final results = await Future.wait([_catalog.getRegions(), _catalog.getThemes()]);
      if (mounted) {
        setState(() {
          _regions = results[0];
          _themes = results[1];
        });
      }
    } catch (_) {
      // Không có danh mục thì vẫn tìm được theo từ khóa và hình thức.
    }
  }

  /// Tour du khách ĐÃ MUA và CÒN CHẶN đặt lại ⇒ không hiển thị lại trong danh sách.
  ///
  /// ⚠️ Chỉ đơn `CONFIRMED` còn hiệu lực mới chặn. Đơn `COMPLETED` (đã đi xong) hoặc
  /// `CONFIRMED` có ngày đi đã qua ⇒ tour hiện lại, du khách đặt tiếp được.
  ///
  /// ⚠️ BUG-BIZ-06: dùng `getAccessibleBookings()` (đơn tôi đặt + đơn tôi được MỜI)
  /// thay vì `getMine()` ⇒ người được mời cũng không thấy tour đã tham gia ở danh sách
  /// (xem tour đã mua ở tab "Chuyến đi của tôi").
  ///
  /// ⚠️ Lời mời CHƯA xác nhận cũng ẩn tour ⇒ gộp thêm `getMyPendingInvitations()`
  /// (`getAccessibleBookings()` chỉ có đơn khi hành khách ĐÃ liên kết tài khoản).
  Future<void> _loadOwned() async {
    Future<T> safe<T>(Future<T> Function() fn, T fallback) async {
      try {
        return await fn();
      } catch (_) {
        return fallback;
      }
    }

    try {
      final results = await Future.wait<Object>([
        BookingService().getAccessibleBookings(),
        safe<List<RefundModel>>(() => RefundService().getMyRefunds(page: 0, size: 100), const []),
        safe<List<TourJourney>>(ProgressService().getJourneys, const []),
        safe<List<Map<String, dynamic>>>(BookingService().getMyPendingInvitations, const []),
      ]);
      final bookings = results[0] as List<BookingModel>;
      final refundIndex = RefundStateIndex.fromRefunds(results[1] as List<RefundModel>);
      final journeys = results[2] as List<TourJourney>;
      final invitations = results[3] as List<Map<String, dynamic>>;

      final ids = <int>{
        for (final b in bookings)
          if (b.blocksRebook && !refundIndex.revokesTourAccess(b.id)) b.tourId,
        for (final j in journeys)
          if (j.status == ProgressStatus.inProgress &&
              (j.bookingId == null || !refundIndex.revokesTourAccess(j.bookingId!)))
            j.tourId,
      };
      for (final inv in invitations) {
        final tourId = inv['tourId'];
        final status = inv['status'];
        final usable = inv['usable'];
        if (tourId == null) continue;
        if (status != 'PENDING' || usable == false) continue;
        final parsed = tourId is int ? tourId : int.tryParse('$tourId');
        if (parsed != null) ids.add(parsed);
      }
      if (mounted) setState(() => _owned = ids);
    } catch (_) {}
  }

  Future<void> _reload() async {
    final gen = ++_generation;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await _service.searchTours(filter: _filter, page: 0, size: _pageSize);
      if (!mounted || gen != _generation) return;
      setState(() {
        _tours
          ..clear()
          ..addAll(page.tours);
        _page = 0;
        _last = page.last;
        _loading = false;
      });
      _ensureVisible();
    } on ApiException catch (e) {
      if (!mounted || gen != _generation) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  /// Nếu trang vừa tải toàn là tour đã mua ⇒ tự tải thêm trang kế tiếp cho tới
  /// khi có tour hiển thị được (hoặc hết dữ liệu).
  Future<void> _ensureVisible() async {
    var guard = 0;
    while (mounted &&
        !_last &&
        _tours.every((t) => _owned.contains(t.id)) &&
        guard < 10) {
      guard++;
      await _loadMore();
    }
  }

  Future<void> _loadMore() async {
    if (_loadingMore || _last || _loading) return;
    final gen = _generation;
    setState(() => _loadingMore = true);
    try {
      final page = await _service.searchTours(filter: _filter, page: _page + 1, size: _pageSize);
      if (!mounted || gen != _generation) return;
      setState(() {
        _tours.addAll(page.tours);
        _page++;
        _last = page.last;
      });
    } on ApiException {
      // Giữ danh sách đã có; cuộn lại sẽ thử tiếp.
    } finally {
      if (mounted && gen == _generation) setState(() => _loadingMore = false);
    }
  }

  void _onScroll() {
    if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 400) _loadMore();
  }

  void _onQueryChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      _filter = TourFilter(
        query: value,
        regionId: _filter.regionId,
        themeId: _filter.themeId,
        format: _filter.format,
        order: _filter.order,
      );
      _reload();
    });
  }

  void _apply(TourFilter filter) {
    setState(() => _filter = filter);
    _reload();
  }

  Future<void> _openFilters() async {
    final result = await showModalBottomSheet<TourFilter>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: AppCultureColors.surface,
      builder: (_) => _FilterSheet(filter: _filter, regions: _regions, themes: _themes),
    );
    if (result != null) _apply(result);
  }

  Future<void> _open(TourModel tour) async {
    await openTourDetail(context, tour);
    _loadOwned();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppCultureColors.background,
      appBar: AppBar(
        backgroundColor: AppCultureColors.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        titleSpacing: 0,
        title: Text(
          widget.title ?? context.l10n.homeAllTours,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: AppCultureColors.textDark),
        ),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(62),
          child: _buildSearchRow(),
        ),
      ),
      // Chip lọc nằm trong thân trang (không bị ép trong thanh tiêu đề cao cố định) nên xuống hàng thoải mái
      body: Column(
        children: [
          ColoredBox(
            color: AppCultureColors.surface,
            child: SizedBox(width: double.infinity, child: _buildQuickChips()),
          ),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _buildSearchRow() {
    final active = _filter.activeCount;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              controller: _search,
              autofocus: widget.focusSearch,
              textInputAction: TextInputAction.search,
              onChanged: _onQueryChanged,
              decoration: InputDecoration(
                hintText: context.l10n.listSearchHint,
                hintStyle: const TextStyle(fontSize: 14, color: AppCultureColors.textLight),
                prefixIcon: const Icon(Icons.search_rounded, color: AppCultureColors.textMuted),
                suffixIcon: _search.text.isEmpty
                    ? null
                    : IconButton(
                        icon: const Icon(Icons.close_rounded, size: 18),
                        onPressed: () {
                          _search.clear();
                          _onQueryChanged('');
                          setState(() {});
                        },
                      ),
                filled: true,
                fillColor: AppCultureColors.surfaceSubtle,
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(vertical: 12),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
            ),
          ),
          const SizedBox(width: 8),
          Badge(
            isLabelVisible: active > 0,
            label: Text('$active'),
            backgroundColor: AppCultureColors.heritageJade,
            child: IconButton.filledTonal(
              onPressed: _openFilters,
              tooltip: context.l10n.listFilter,
              icon: const Icon(Icons.tune_rounded),
              style: IconButton.styleFrom(
                backgroundColor: AppCultureColors.surfaceSubtle,
                foregroundColor: AppCultureColors.textDark,
                fixedSize: const Size(46, 46),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Hàng chip lọc nhanh: hình thức tour và bộ lọc đang bật (bấm để bỏ).
  Widget _buildQuickChips() {
    String? nameOf(List<CatalogItem> items, int? id) =>
        id == null ? null : items.where((i) => i.id == id).firstOrNull?.name;
    final region = nameOf(_regions, _filter.regionId);
    final theme = nameOf(_themes, _filter.themeId);

    // Chip lọc tự xuống hàng (không cuộn ngang) — mọi chip hiện trọn
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 8, 8),
      child: Wrap(
        runSpacing: 6,
        children: [
          for (final (value, label) in [
            (null, context.l10n.listAll),
            ('DAY_TRIP', context.l10n.homeCatDayTrip),
            ('MULTI_DAY', context.l10n.homeCatMultiDay),
          ])
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                label: Text(label),
                selected: _filter.format == value,
                onSelected: (_) => _apply(
                  value == null ? _filter.copyWith(clearFormat: true) : _filter.copyWith(format: value),
                ),
                selectedColor: AppCultureColors.jadeLight,
                labelStyle: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  color: _filter.format == value ? AppCultureColors.jadeDark : AppCultureColors.textMuted,
                ),
                showCheckmark: false,
                visualDensity: VisualDensity.compact,
              ),
            ),
          if (region != null) _removableChip(region, () => _apply(_filter.copyWith(clearRegion: true))),
          if (theme != null) _removableChip(theme, () => _apply(_filter.copyWith(clearTheme: true))),
          if (_filter.order != TourOrder.newest)
            _removableChip(_filter.order.label, () => _apply(_filter.copyWith(order: TourOrder.newest))),
        ],
      ),
    );
  }

  Widget _removableChip(String label, VoidCallback onRemove) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InputChip(
        label: Text(label),
        onDeleted: onRemove,
        onPressed: _openFilters,
        backgroundColor: AppCultureColors.oceanLight,
        labelStyle: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppCultureColors.oceanDark),
        deleteIconColor: AppCultureColors.oceanDark,
        visualDensity: VisualDensity.compact,
      ),
    );
  }

  Widget _buildBody() {
    if (_loading) return const RewardsSkeletonList(count: 4, itemHeight: 144);
    if (_error != null) {
      return RewardsMessageView(
        icon: Icons.cloud_off_rounded,
        title: context.l10n.homeToursErrorTitle,
        message: _error,
        onRetry: _reload,
      );
    }

    // ⚠️ Tour đã mua (đã thanh toán) ⇒ KHÔNG hiển thị lại, không cho đặt tiếp.
    final visible = _tours.where((t) => !_owned.contains(t.id)).toList();

    if (visible.isEmpty) {
      final filtered = _filter.activeCount > 0 || (_filter.query?.isNotEmpty ?? false);
      return RewardsMessageView(
        icon: Icons.travel_explore_rounded,
        title: context.l10n.listEmptyTitle,
        message: _owned.isNotEmpty && !filtered
            ? context.l10n.listAllOwned
            : context.l10n.listEmptyHint,
        onRetry: filtered
            ? () {
                _search.clear();
                _apply(const TourFilter());
              }
            : null,
      );
    }
    return RefreshIndicator(
      color: AppCultureColors.heritageJade,
      onRefresh: _reload,
      child: ListView.separated(
        controller: _scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        itemCount: visible.length + 1,
        separatorBuilder: (_, _) => const SizedBox(height: 12),
        itemBuilder: (_, i) {
          if (i == visible.length) {
            return _loadingMore
                ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: Center(child: CircularProgressIndicator(strokeWidth: 2.4)),
                  )
                : const SizedBox(height: 4);
          }
          final tour = visible[i];
          return TourListTile(tour: tour, owned: false, onTap: () => _open(tour));
        },
      ),
    );
  }
}

/// Bảng chọn bộ lọc: vùng miền, chủ đề, hình thức, sắp xếp.
class _FilterSheet extends StatefulWidget {
  final TourFilter filter;
  final List<CatalogItem> regions;
  final List<CatalogItem> themes;

  const _FilterSheet({required this.filter, required this.regions, required this.themes});

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  late int? _regionId = widget.filter.regionId;
  late int? _themeId = widget.filter.themeId;
  late String? _format = widget.filter.format;
  late TourOrder _order = widget.filter.order;

  String _orderLabel(TourOrder o, AppLocalizations l10n) => switch (o) {
        TourOrder.newest => l10n.listSortNewest,
        TourOrder.priceAsc => l10n.listSortPriceAsc,
        TourOrder.priceDesc => l10n.listSortPriceDesc,
        TourOrder.departure => l10n.listSortDeparture,
      };

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                l10n.listFilter,
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: AppCultureColors.textDark),
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _group(
                      l10n.listSort,
                      [
                        for (final o in TourOrder.values)
                          _chip(_orderLabel(o, l10n), _order == o, () => setState(() => _order = o)),
                      ],
                    ),
                    _group(l10n.listGroupFormat, [
                      _chip(l10n.listAll, _format == null, () => setState(() => _format = null)),
                      _chip(l10n.homeCatDayTrip, _format == 'DAY_TRIP', () => setState(() => _format = 'DAY_TRIP')),
                      _chip(l10n.homeCatMultiDay, _format == 'MULTI_DAY', () => setState(() => _format = 'MULTI_DAY')),
                    ]),
                    if (widget.regions.isNotEmpty)
                      _group(l10n.listGroupRegion, [
                        _chip(l10n.listAll, _regionId == null, () => setState(() => _regionId = null)),
                        for (final r in widget.regions)
                          _chip(r.name, _regionId == r.id, () => setState(() => _regionId = r.id)),
                      ]),
                    if (widget.themes.isNotEmpty)
                      _group(l10n.listGroupTheme, [
                        _chip(l10n.listAll, _themeId == null, () => setState(() => _themeId = null)),
                        for (final t in widget.themes)
                          _chip(t.name, _themeId == t.id, () => setState(() => _themeId = t.id)),
                      ]),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => setState(() {
                        _regionId = null;
                        _themeId = null;
                        _format = null;
                        _order = TourOrder.newest;
                      }),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(l10n.listReset),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 2,
                    child: FilledButton(
                      onPressed: () => Navigator.of(context).pop(
                        TourFilter(
                          query: widget.filter.query,
                          regionId: _regionId,
                          themeId: _themeId,
                          format: _format,
                          order: _order,
                        ),
                      ),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppCultureColors.heritageJade,
                        minimumSize: const Size.fromHeight(48),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(l10n.listApply, style: const TextStyle(fontWeight: FontWeight.w700)),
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

  Widget _group(String title, List<Widget> chips) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppCultureColors.textDark),
          ),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: chips),
        ],
      ),
    );
  }

  Widget _chip(String label, bool selected, VoidCallback onTap) {
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      onSelected: (_) => onTap(),
      showCheckmark: false,
      selectedColor: AppCultureColors.jadeLight,
      side: BorderSide(color: selected ? AppCultureColors.heritageJade : AppCultureColors.border),
      labelStyle: TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: selected ? AppCultureColors.jadeDark : AppCultureColors.textMuted,
      ),
    );
  }
}
