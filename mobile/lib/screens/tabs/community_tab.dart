import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/material.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/auth_models.dart';
import '../../core/models/forum_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/forum_service.dart';
import '../../core/services/tour_service.dart';
import '../common/bright.dart';
import '../common/heritage_motion.dart';
import '../common/tab_refresh.dart';
import '../forum/compose_post_screen.dart';
import '../forum/forum_widgets.dart';
import '../forum/my_posts_screen.dart';
import '../forum/post_detail_screen.dart';
import '../rewards/rewards_widgets.dart' show RewardsMessageView, RewardsSkeletonList;
import '../../l10n/locale_controller.dart';

/// Tab Diễn đàn: bảng tin bài viết đã được kiểm duyệt, lọc theo tour (bài viết chỉ gắn tour).
class CommunityTab extends StatefulWidget {
  final UserModel currentUser;

  final ValueListenable<int>? selectedTab;

  const CommunityTab({super.key, required this.currentUser, this.selectedTab});

  @override
  State<CommunityTab> createState() => _CommunityTabState();
}

class _CommunityTabState extends State<CommunityTab> with RefreshOnTabReturn {

  @override
  ValueListenable<int>? get selectedTab => widget.selectedTab;

  @override
  int get tabIndex => 2;

  @override
  void onTabReturn() => _load(silent: true);
  static const int _pageSize = 10;

  final ForumService _service = ForumService();
  final ScrollController _scroll = ScrollController();
  final TextEditingController _searchCtrl = TextEditingController();

  final List<ForumPost> _posts = [];
  ForumOption? _tour;
  String _searchQuery = '';

  /// false = Mới nhất, true = Nổi bật (nhiều tim nhất).
  bool _popular = false;
  bool _loading = true;
  bool _loadingMore = false;
  bool _hasMore = false;
  String? _error;
  int _page = 0;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.hasClients &&
          _scroll.position.pixels >= _scroll.position.maxScrollExtent - 300) {
        _loadMore();
      }
    });
    _load();
  }

  @override
  void dispose() {
    _scroll.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  /// [silent]: làm mới khi quay lại tab, giữ bài đang hiện thay vì vòng chờ.
  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final result = await _service.getFeed(
        page: 0,
        size: _pageSize,
        tourId: _tour?.id,
        popular: _popular,
      );
      if (!mounted) return;
      setState(() {
        _posts
          ..clear()
          ..addAll(result.items);
        _page = 0;
        _hasMore = result.hasMore;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _loadMore() async {
    if (_loading || _loadingMore || !_hasMore) return;
    setState(() => _loadingMore = true);
    try {
      final result = await _service.getFeed(
        page: _page + 1,
        size: _pageSize,
        tourId: _tour?.id,
        popular: _popular,
      );
      if (!mounted) return;
      setState(() {
        _posts.addAll(result.items);
        _page += 1;
        _hasMore = result.hasMore;
        _loadingMore = false;
      });
    } on ApiException {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _toggleHeart(ForumPost post) async {
    final index = _posts.indexWhere((p) => p.id == post.id);
    if (index < 0) return;
    final before = _posts[index];

    // Cập nhật ngay trên màn hình, lỗi thì hoàn lại.
    final ForumPost optimistic = before.isLiked
        ? before.copyWith(likesCount: (before.likesCount - 1).clamp(0, 1 << 30), clearReaction: true)
        : before.copyWith(likesCount: before.likesCount + 1, myReaction: kHeartReaction);
    setState(() => _posts[index] = optimistic);

    try {
      final total = await _service.toggleHeart(before.id);
      if (!mounted) return;
      final i = _posts.indexWhere((p) => p.id == post.id);
      if (i >= 0) setState(() => _posts[i] = _posts[i].copyWith(likesCount: total));
    } on ApiException catch (e) {
      if (!mounted) return;
      final i = _posts.indexWhere((p) => p.id == post.id);
      if (i >= 0) setState(() => _posts[i] = before);
      showForumSnack(context, e.message);
    }
  }

  Future<void> _open(ForumPost post) async {
    final result = await Navigator.of(context).push<ForumPost?>(
      MaterialPageRoute(builder: (_) => PostDetailScreen(post: post)),
    );
    if (!mounted) return;
    final index = _posts.indexWhere((p) => p.id == post.id);
    if (index < 0) return;
    setState(() {
      if (result == null) {
        _posts.removeAt(index);
      } else {
        _posts[index] = result;
      }
    });
  }

  Future<void> _compose() async {
    final saved = await Navigator.of(context).push<ForumPost>(
      MaterialPageRoute(builder: (_) => const ComposePostScreen()),
    );
    if (saved != null && mounted) _load();
  }

  void _openMyPosts() {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => const MyPostsScreen()));
  }

  Future<void> _filterTour() async {
    final picked = await showForumOptionPicker(
      context,
      title: context.l10n.forumFilterTour,
      loader: () async =>
          (await TourService().getPublishedTours()).map((t) => ForumOption(t.id, t.title)).toList(),
    );
    if (picked == null || !mounted) return;
    setState(() => _tour = picked.id < 0 ? null : picked);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppCultureColors.background,
      body: SafeArea(bottom: false, child: _buildBody()),
    );
  }

  /// Băng đầu trang sáng (nhóm xanh trời = cộng đồng): tiêu đề màu mực, nút "Bài của tôi".
  Widget _buildHeader() {
    return BrightHeroCard(
      tone: AppTone.sky,
      padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
      child: HeroTitle(
        title: context.l10n.forumTitle,
        subtitle: context.l10n.forumSubtitle,
        trailing: Padding(
          padding: const EdgeInsets.only(left: 10),
          child: Material(
            color: AppCultureColors.surface,
            shape: StadiumBorder(side: BorderSide(color: AppTone.sky.soft)),
            child: InkWell(
              customBorder: const StadiumBorder(),
              onTap: _openMyPosts,
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.article_outlined, size: 16, color: AppCultureColors.skyDark),
                    SizedBox(width: 5),
                    Text(
                      context.l10n.forumMyPosts,
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppCultureColors.skyDark),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildBody() {
    if ((_loading || _error != null) && _posts.isEmpty) {
      return Column(
        children: [
          Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 0), child: _buildHeader()),
          Expanded(
            child: _loading
                ? const RewardsSkeletonList(count: 3, itemHeight: 200)
                : RewardsMessageView(
                    icon: Icons.cloud_off_rounded,
                    title: context.l10n.forumLoadFailed,
                    message: _error,
                    onRetry: _load,
                  ),
          ),
        ],
      );
    }

    final filtering = _tour != null;
    final query = _searchQuery.trim().toLowerCase();
    final visiblePosts = query.isEmpty
        ? _posts
        : _posts.where((p) {
            final hay = '${p.title} ${p.content} ${p.tourTitle ?? ''} ${p.authorName}'.toLowerCase();
            return hay.contains(query);
          }).toList();
    // Giống trang Cộng đồng trên web: tiêu đề + ô viết bài cuộn đi, thanh tìm kiếm + "Mới nhất / Nổi bật / Lọc tour"
    // dính ở đầu màn hình, chỉ bài viết trôi bên dưới.
    final lang = Localizations.localeOf(context).languageCode;
    final emptySearchTitle = lang == 'en'
        ? 'No matching posts found'
        : lang == 'ja'
            ? '一致する投稿が見つかりません'
            : 'Không tìm thấy bài viết phù hợp';
    final emptySearchDesc = lang == 'en'
        ? 'Try another keyword or clear your search to see the full feed.'
        : lang == 'ja'
            ? '別のキーワードを試すか、検索をクリアしてください。'
            : 'Thử từ khóa khác hoặc xóa tìm kiếm để xem toàn bộ bảng tin.';
    return RefreshIndicator(
      color: AppCultureColors.heritageJade,
      onRefresh: _load,
      child: CustomScrollView(
        controller: _scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
            sliver: SliverList.list(children: [
              _buildHeader(),
              const SizedBox(height: 14),
              _buildComposeCard(),
              const SizedBox(height: 8),
              _buildSearchBox(),
              const SizedBox(height: 2),
            ]),
          ),
          SliverPersistentHeader(
            pinned: true,
            delegate: _PinnedBarDelegate(
              height: 64,
              child: Container(
                color: AppCultureColors.background,
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                alignment: Alignment.center,
                child: _buildFilters(),
              ),
            ),
          ),
          SliverPadding(
            // Chừa đủ chỗ cho thanh điều hướng và nút CHECK-IN nổi ở đáy
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 100),
            sliver: SliverList.list(children: [
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 40),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2.4)),
            )
          else if (visiblePosts.isEmpty)
            SizedBox(
              height: 300,
              child: RewardsMessageView(
                icon: query.isNotEmpty ? Icons.search_off_rounded : Icons.forum_outlined,
                title: query.isNotEmpty
                    ? emptySearchTitle
                    : (filtering ? context.l10n.forumNoMatch : context.l10n.forumNoPosts),
                message: query.isNotEmpty
                    ? emptySearchDesc
                    : (filtering ? context.l10n.forumNoMatchHint : context.l10n.forumNoPostsHint),
              ),
            )
          else ...[
            for (final (i, p) in visiblePosts.indexed)
              Reveal(
                key: ValueKey(p.id),
                order: i < 4 ? i : 0,
                child: ForumPostCard(
                  post: p,
                  onTap: () => _open(p),
                  onLike: () => _toggleHeart(p),
                ),
              ),
            if (_loadingMore && query.isEmpty)
              const Padding(
                padding: EdgeInsets.all(12),
                child: Center(child: CircularProgressIndicator(strokeWidth: 2.4)),
              ),
          ],
            ]),
          ),
        ],
      ),
    );
  }

  Widget _buildSearchBox() {
    final lang = Localizations.localeOf(context).languageCode;
    final hint = lang == 'en'
        ? 'Search posts, places...'
        : lang == 'ja'
            ? '投稿やスポットを検索...'
            : 'Tìm bài viết, địa điểm...';
    return TextField(
      controller: _searchCtrl,
      onChanged: (v) => setState(() => _searchQuery = v),
      textInputAction: TextInputAction.search,
      style: const TextStyle(fontSize: 13.5, color: AppCultureColors.textDark),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(fontSize: 13.5, color: AppCultureColors.textLight),
        prefixIcon: const Icon(Icons.search_rounded, size: 19, color: AppCultureColors.textMuted),
        suffixIcon: _searchQuery.isNotEmpty
            ? IconButton(
                onPressed: () {
                  _searchCtrl.clear();
                  setState(() => _searchQuery = '');
                },
                icon: const Icon(Icons.close_rounded, size: 18, color: AppCultureColors.textMuted),
              )
            : null,
        filled: true,
        fillColor: Colors.white,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppCultureColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppCultureColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppCultureColors.heritageJade),
        ),
      ),
    );
  }

  Widget _buildComposeCard() {
    return InkWell(
      onTap: _compose,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: AppCultureColors.border),
        ),
        child: Row(
          children: [
            ForumAvatar(
              name: widget.currentUser.fullName,
              url: widget.currentUser.avatarUrl,
              size: 42,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                context.l10n.forumComposePrompt,
                style: TextStyle(fontSize: 14, color: AppCultureColors.textMuted),
              ),
            ),
            const Icon(Icons.add_photo_alternate_outlined,
                color: AppCultureColors.heritageJade, size: 24),
          ],
        ),
      ),
    );
  }

  Widget _buildFilters() {
    Widget chip({
      required IconData icon,
      required String hint,
      required ForumOption? value,
      required VoidCallback onTap,
      required VoidCallback onClear,
    }) {
      final selected = value != null;
      return Expanded(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: selected ? AppCultureColors.jadeLight : Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: selected ? AppCultureColors.heritageJade : AppCultureColors.border,
              ),
            ),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 16,
                  color: selected ? AppCultureColors.jadeDark : AppCultureColors.textMuted,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    selected ? value.label : hint,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: selected ? AppCultureColors.jadeDark : AppCultureColors.textDark,
                    ),
                  ),
                ),
                if (selected)
                  InkWell(
                    onTap: onClear,
                    child: const Padding(
                      padding: EdgeInsets.only(left: 4),
                      child: Icon(Icons.close_rounded, size: 16, color: AppCultureColors.jadeDark),
                    ),
                  )
                else
                  const Icon(Icons.keyboard_arrow_down_rounded,
                      size: 18, color: AppCultureColors.textMuted),
              ],
            ),
          ),
        ),
      );
    }

    // Sắp xếp: Mới nhất / Nổi bật — giống trang Cộng đồng trên web.
    Widget sortButton(String label, IconData icon, bool popular) {
      final on = _popular == popular;
      return InkWell(
        onTap: () {
          if (on) return;
          setState(() => _popular = popular);
          _load();
        },
        borderRadius: BorderRadius.circular(10),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: on ? AppCultureColors.heritageJade : Colors.transparent,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 15, color: on ? Colors.white : AppCultureColors.textMuted),
              const SizedBox(width: 4),
              Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: on ? Colors.white : AppCultureColors.textDark,
                  )),
            ],
          ),
        ),
      );
    }

    // Bài viết chỉ gắn tour (không gắn điểm đến nữa) nên chỉ lọc theo tour
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(3),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppCultureColors.border),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              sortButton(context.l10n.forumSortNewest, Icons.schedule_rounded, false),
              sortButton(context.l10n.forumSortTop, Icons.local_fire_department_rounded, true),
            ],
          ),
        ),
        const SizedBox(width: 8),
        chip(
          icon: Icons.route_rounded,
          hint: context.l10n.forumFilterTour,
          value: _tour,
          onTap: _filterTour,
          onClear: () {
            setState(() => _tour = null);
            _load();
          },
        ),
      ],
    );
  }
}

/// Thanh dính ở đầu danh sách khi cuộn (thanh sắp xếp / lọc tour) — cao cố định [height].
class _PinnedBarDelegate extends SliverPersistentHeaderDelegate {
  final double height;
  final Widget child;

  const _PinnedBarDelegate({required this.height, required this.child});

  @override
  double get minExtent => height;

  @override
  double get maxExtent => height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    // Có bóng nhẹ khi đã dính lên trên nội dung, để tách khỏi bài viết đang trôi bên dưới.
    return DecoratedBox(
      decoration: BoxDecoration(
        boxShadow: overlapsContent || shrinkOffset > 0
            ? [BoxShadow(color: Colors.black.withValues(alpha: 0.06), blurRadius: 8, offset: const Offset(0, 2))]
            : const [],
      ),
      child: SizedBox.expand(child: child),
    );
  }

  @override
  bool shouldRebuild(_PinnedBarDelegate oldDelegate) =>
      oldDelegate.height != height || oldDelegate.child != child;
}
