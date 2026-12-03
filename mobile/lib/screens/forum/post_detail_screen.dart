import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/forum_model.dart';
import '../../core/models/notification_model.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/token_storage.dart';
import '../../core/services/api_client.dart';
import '../../core/services/forum_service.dart';
import '../common/live_time.dart';
import '../rewards/rewards_widgets.dart' show buildRewardsAppBar;
import 'compose_post_screen.dart';
import 'forum_widgets.dart';
import '../../l10n/locale_controller.dart';

/// Chi tiết bài viết: nội dung đầy đủ, cảm xúc, bình luận và báo cáo.
/// Khi quay lại (`pop`) trả về bài đã cập nhật (hoặc null nếu bài bị xóa) để danh sách đồng bộ.
class PostDetailScreen extends StatefulWidget {
  final ForumPost post;

  const PostDetailScreen({super.key, required this.post});

  @override
  State<PostDetailScreen> createState() => _PostDetailScreenState();
}

class _PostDetailScreenState extends State<PostDetailScreen> {
  final ForumService _service = ForumService();
  final TextEditingController _commentController = TextEditingController();
  final FocusNode _commentFocus = FocusNode();

  late ForumPost _post = widget.post;
  final List<ForumComment> _comments = [];
  int? _myUserId;
  bool _loadingComments = true;
  bool _loadingMore = false;
  bool _hasMore = false;
  bool _sending = false;
  bool _deleted = false;
  String? _commentsError;
  int _page = 0;
  int? _replyParentId;
  String? _replyToAuthorName;
  final Set<int> _expandedThreads = <int>{};

  bool get _isMine => _myUserId != null && _myUserId == _post.authorId;
  bool get _canInteract => _post.isPublished;

  StreamSubscription<AppNotification>? _notificationSub;

  @override
  void initState() {
    super.initState();
    _init();
    // Thời gian thực: có bình luận mới / bài đổi trạng thái → tải ngầm lại bài và bình luận
    _notificationSub = NotificationCenter.instance.incoming.listen((n) {
      if (!mounted || n.refType != 'POST' || n.refId != _post.id) return;
      _refreshPost();
      if (n.type == 'POST_COMMENTED') _loadComments(silent: true);
    });
  }

  @override
  void dispose() {
    _notificationSub?.cancel();
    _commentController.dispose();
    _commentFocus.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    _myUserId = (await TokenStorage.getUser())?.id;
    if (!mounted) return;
    setState(() {});
    await Future.wait([_refreshPost(), _loadComments()]);
  }

  Future<void> _refreshPost() async {
    try {
      final fresh = await _service.getPost(widget.post.id);
      if (mounted) setState(() => _post = fresh);
    } on ApiException {
      // giữ bản đã có từ danh sách
    }
  }

  Future<void> _loadComments({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loadingComments = true;
        _commentsError = null;
      });
    }
    try {
      final result = await _service.getComments(_post.id, page: 0);
      if (!mounted) return;
      setState(() {
        _comments
          ..clear()
          ..addAll(result.items);
        _page = 0;
        _hasMore = result.hasMore;
        _loadingComments = false;
      });
    } on ApiException catch (e) {
      if (!mounted || silent) return; // tải ngầm lỗi thì giữ bình luận đang xem
      setState(() {
        _commentsError = e.message;
        _loadingComments = false;
      });
    }
  }

  Future<void> _loadMore() async {
    if (_loadingMore || !_hasMore) return;
    setState(() => _loadingMore = true);
    try {
      final result = await _service.getComments(_post.id, page: _page + 1);
      if (!mounted) return;
      setState(() {
        _comments.addAll(result.items);
        _page += 1;
        _hasMore = result.hasMore;
        _loadingMore = false;
      });
    } on ApiException {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _toggleHeart() async {
    final before = _post;
    // Cập nhật ngay trên màn hình, lỗi thì hoàn lại.
    setState(() => _post = before.isLiked
        ? before.copyWith(likesCount: (before.likesCount - 1).clamp(0, 1 << 30), clearReaction: true)
        : before.copyWith(likesCount: before.likesCount + 1, myReaction: kHeartReaction));
    try {
      final total = await _service.toggleHeart(before.id);
      if (mounted) setState(() => _post = _post.copyWith(likesCount: total));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _post = before);
      showForumSnack(context, e.message);
    }
  }

  void _startReply(ForumComment target) {
    final rootId = target.parentCommentId ?? target.id;
    setState(() {
      _replyParentId = rootId;
      _replyToAuthorName = target.authorName;
    });
    _commentFocus.requestFocus();
  }

  void _cancelReply() {
    setState(() {
      _replyParentId = null;
      _replyToAuthorName = null;
    });
  }

  Future<void> _sendComment() async {
    final text = _commentController.text.trim();
    if (text.isEmpty || _sending) return;
    final parentId = _replyParentId;
    final replyToName = _replyToAuthorName;
    setState(() => _sending = true);
    try {
      final comment = await _service.addComment(
        _post.id,
        text,
        parentCommentId: parentId,
        replyToAuthorName: replyToName,
      );
      if (!mounted) return;
      setState(() {
        _comments.add(comment);
        if (parentId != null) {
          _expandedThreads.add(parentId);
        }
        _post = _post.copyWith(commentsCount: _post.commentsCount + 1);
        _commentController.clear();
        _replyParentId = null;
        _replyToAuthorName = null;
        _sending = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _sending = false);
      showForumSnack(context, e.message);
    }
  }

  Future<void> _deleteComment(ForumComment comment) async {
    final ok = await confirmAction(
      context,
      title: context.l10n.forumDeleteComment,
      message: context.l10n.forumDeleteCommentConfirm,
      confirmLabel: context.l10n.forumDelete,
      destructive: true,
    );
    if (!ok || !mounted) return;
    try {
      await _service.deleteComment(comment.id);
      if (!mounted) return;
      setState(() {
        final before = _comments.length;
        _comments.removeWhere(
          (c) => c.id == comment.id || c.parentCommentId == comment.id,
        );
        final removed = before - _comments.length;
        if (_replyParentId == comment.id) {
          _replyParentId = null;
          _replyToAuthorName = null;
        }
        _post = _post.copyWith(
          commentsCount: (_post.commentsCount - (removed > 0 ? removed : 1)).clamp(0, 1 << 30),
        );
      });
    } on ApiException catch (e) {
      if (mounted) showForumSnack(context, e.message);
    }
  }

  /// Nhấn giữ bình luận của người khác: báo cáo vi phạm.
  Future<void> _reportComment(ForumComment comment) async {
    final result = await askReportReason(context);
    if (result == null || !mounted) return;
    try {
      await _service.reportComment(comment.id, result.reason, description: result.description);
      if (mounted) showForumSnack(context, appL10n.forumCommentReported);
    } on ApiException catch (e) {
      if (mounted) showForumSnack(context, e.message);
    }
  }

  Future<void> _commentMenu(ForumComment comment) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 8),
            ListTile(
              leading: const Icon(Icons.flag_outlined, color: AppCultureColors.error),
              title: Text(context.l10n.forumReportComment),
              subtitle: Text(context.l10n.forumReportCommentHint),
              onTap: () => Navigator.of(ctx).pop('report'),
            ),
            ListTile(
              leading: const Icon(Icons.close_rounded),
              title: Text(context.l10n.commonClose),
              onTap: () => Navigator.of(ctx).pop(),
            ),
          ],
        ),
      ),
    );
    if (action == 'report' && mounted) await _reportComment(comment);
  }

  Future<void> _report() async {
    final result = await askReportReason(context);
    if (result == null || !mounted) return;
    try {
      await _service.reportPost(_post.id, result.reason, description: result.description);
      if (mounted) showForumSnack(context, appL10n.forumReportSent);
    } on ApiException catch (e) {
      if (mounted) showForumSnack(context, e.message);
    }
  }

  Future<void> _deletePost() async {
    final ok = await confirmAction(
      context,
      title: context.l10n.forumDeletePost,
      message: context.l10n.forumDeletePostConfirm,
      confirmLabel: context.l10n.forumDeletePostShort,
      destructive: true,
    );
    if (!ok || !mounted) return;
    try {
      await _service.deletePost(_post.id);
      if (!mounted) return;
      _deleted = true;
      Navigator.of(context).pop(null);
    } on ApiException catch (e) {
      if (mounted) showForumSnack(context, e.message);
    }
  }

  Future<void> _edit() async {
    final updated = await Navigator.of(context).push<ForumPost>(
      MaterialPageRoute(builder: (_) => ComposePostScreen(editing: _post)),
    );
    if (updated != null && mounted) setState(() => _post = updated);
  }

  Future<void> _submitForReview() async {
    try {
      final updated = await _service.submitPost(_post.id);
      if (!mounted) return;
      setState(() => _post = updated);
      showForumSnack(context, appL10n.forumSentForReview);
    } on ApiException catch (e) {
      if (mounted) showForumSnack(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final canResubmit =
        _isMine && (_post.status == 'DRAFT' || _post.status == 'REJECTED' || _post.status == 'NEEDS_REVISION');
    final canEdit = _isMine && _post.status != 'PENDING_REVIEW';

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_deleted ? null : _post);
      },
      child: Scaffold(
        backgroundColor: AppCultureColors.background,
        appBar: buildRewardsAppBar(
          context,
          context.l10n.forumPost,
          actions: [
            PopupMenuButton<String>(
              tooltip: context.l10n.forumOptions,
              icon: const Icon(Icons.more_vert_rounded, color: AppCultureColors.textDark),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              onSelected: (v) {
                if (v == 'report') _report();
                if (v == 'edit') _edit();
                if (v == 'delete') _deletePost();
              },
              itemBuilder: (_) => [
                if (canEdit) PopupMenuItem(value: 'edit', child: Text(context.l10n.forumEdit)),
                if (_isMine) PopupMenuItem(value: 'delete', child: Text(context.l10n.forumDeletePostShort)),
                if (!_isMine) PopupMenuItem(value: 'report', child: Text(context.l10n.forumReportPost)),
              ],
            ),
          ],
        ),
        body: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                color: AppCultureColors.heritageJade,
                onRefresh: () async {
                  await Future.wait([_refreshPost(), _loadComments()]);
                },
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                  children: [
                    _buildPost(canResubmit),
                    const SizedBox(height: 20),
                    _buildCommentsSection(),
                  ],
                ),
              ),
            ),
            if (_canInteract) _buildCommentBar(),
          ],
        ),
      ),
    );
  }

  Widget _buildPost(bool canResubmit) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppCultureColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              ForumAvatar(name: _post.authorName, url: _post.authorAvatarUrl, size: 44),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _post.authorName,
                      style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
                    ),
                    LiveTime(
                      builder: (_) => Text(
                        [timeAgo(_post.createdAt), if (_post.placeLine != null) _post.placeLine!]
                            .where((e) => e.isNotEmpty)
                            .join(' • '),
                        style: const TextStyle(fontSize: 12, color: AppCultureColors.textMuted),
                      ),
                    ),
                  ],
                ),
              ),
              if (_isMine && !_post.isPublished) ForumStatusChip(post: _post),
            ],
          ),
          const SizedBox(height: 14),
          Text(
            _post.title,
            style: const TextStyle(
              fontSize: 19,
              height: 1.3,
              fontWeight: FontWeight.w700,
              color: AppCultureColors.textDark,
            ),
          ),
          const SizedBox(height: 8),
          SelectableText(
            _post.content,
            style: const TextStyle(fontSize: 14.5, height: 1.6, color: AppCultureColors.textDark),
          ),
          if (_isMine &&
              (_post.status == 'REJECTED' || _post.status == 'NEEDS_REVISION') &&
              (_post.moderationNote?.isNotEmpty ?? false)) ...[
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: ForumStatus.of(_post.status).color.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Text(
                context.l10n.forumModeratorFeedback(_post.moderationNote ?? ''),
                style: TextStyle(
                  fontSize: 13,
                  height: 1.45,
                  color: ForumStatus.of(_post.status).color,
                ),
              ),
            ),
          ],
          if (_post.imageUrls.isNotEmpty) ...[
            const SizedBox(height: 14),
            ..._post.imageUrls.map(
              (url) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 360),
                    child: Image.network(
                      url,
                      width: double.infinity,
                      fit: BoxFit.cover,
                      errorBuilder: (_, _, _) => Container(
                        height: 160,
                        color: AppCultureColors.surfaceSubtle,
                        alignment: Alignment.center,
                        child: const Icon(Icons.broken_image_outlined,
                            color: AppCultureColors.textLight),
                      ),
                      loadingBuilder: (context, child, progress) => progress == null
                          ? child
                          : Container(height: 200, color: AppCultureColors.surfaceSubtle),
                    ),
                  ),
                ),
              ),
            ),
          ],
          const SizedBox(height: 8),
          const Divider(height: 1, color: AppCultureColors.borderLight),
          if (canResubmit) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _submitForReview,
                icon: const Icon(Icons.send_rounded, size: 18),
                label: Text(_post.status == 'DRAFT' ? context.l10n.forumSubmitReview : context.l10n.forumResubmit),
                style: FilledButton.styleFrom(
                  backgroundColor: AppCultureColors.heritageJade,
                  minimumSize: const Size(0, 46),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
          ] else if (_canInteract) ...[
            Row(
              children: [
                TextButton.icon(
                  onPressed: _toggleHeart,
                  icon: Icon(
                    _post.isLiked ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                    size: 21,
                  ),
                  label: Text(
                    '${_post.likesCount}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  style: TextButton.styleFrom(
                    foregroundColor:
                        _post.isLiked ? AppCultureColors.lacquer500 : AppCultureColors.textMuted,
                    minimumSize: const Size(0, 44),
                  ),
                ),
                TextButton.icon(
                  onPressed: () => _commentFocus.requestFocus(),
                  icon: const Icon(Icons.chat_bubble_outline_rounded, size: 19),
                  label: Text(
                    '${_post.commentsCount}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  style: TextButton.styleFrom(
                    foregroundColor: AppCultureColors.textMuted,
                    minimumSize: const Size(0, 44),
                  ),
                ),
              ],
            ),
          ] else
            Padding(
              padding: EdgeInsets.only(top: 12),
              child: Text(
                context.l10n.forumReactionsAfterReview,
                style: TextStyle(fontSize: 12.5, color: AppCultureColors.textMuted),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildCommentsSection() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.l10n.forumComments(_post.commentsCount),
          style: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.2,
            color: AppCultureColors.textDark,
          ),
        ),
        const SizedBox(height: 12),
        if (_loadingComments)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2.4)),
          )
        else if (_commentsError != null)
          Column(
            children: [
              Text(_commentsError!, style: const TextStyle(color: AppCultureColors.error)),
              TextButton(onPressed: _loadComments, child: Text(context.l10n.commonRetry)),
            ],
          )
        else if (_comments.isEmpty)
          Padding(
            padding: EdgeInsets.symmetric(vertical: 20),
            child: Center(
              child: Text(
                context.l10n.forumNoComments,
                style: TextStyle(fontSize: 13, color: AppCultureColors.textMuted),
              ),
            ),
          )
        else ...[
          ..._buildThreadedComments(),
          if (_hasMore)
            Center(
              child: TextButton(
                onPressed: _loadingMore ? null : _loadMore,
                child: Text(_loadingMore ? context.l10n.forumLoading : context.l10n.forumMoreComments),
              ),
            ),
        ],
      ],
    );
  }

  List<Widget> _buildThreadedComments() {
    final roots = <ForumComment>[];
    final byId = <int, ForumComment>{for (final c in _comments) c.id: c};
    final repliesByParent = <int, List<ForumComment>>{};

    for (final c in _comments) {
      final pid = c.parentCommentId;
      if (pid != null && byId.containsKey(pid)) {
        repliesByParent.putIfAbsent(pid, () => <ForumComment>[]).add(c);
      } else {
        roots.add(c);
      }
    }

    return roots.map((root) {
      final replies = repliesByParent[root.id] ?? const <ForumComment>[];
      final isExpanded = _expandedThreads.contains(root.id);
      final visibleReplies =
          isExpanded || replies.length <= 2 ? replies : replies.take(2).toList();
      final hiddenCount = replies.length - visibleReplies.length;

      return Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _buildCommentItem(root, isReply: false),
            if (replies.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(left: 22, top: 8),
                child: Container(
                  decoration: const BoxDecoration(
                    border: Border(
                      left: BorderSide(color: AppCultureColors.border, width: 1.5),
                    ),
                  ),
                  padding: const EdgeInsets.only(left: 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (var i = 0; i < visibleReplies.length; i++) ...[
                        _buildCommentItem(visibleReplies[i], isReply: true),
                        if (i < visibleReplies.length - 1) const SizedBox(height: 10),
                      ],
                      if (hiddenCount > 0)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: InkWell(
                            onTap: () => setState(() => _expandedThreads.add(root.id)),
                            borderRadius: BorderRadius.circular(8),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(
                                    Icons.subdirectory_arrow_right_rounded,
                                    size: 15,
                                    color: AppCultureColors.heritageJade,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    'Xem thêm $hiddenCount phản hồi',
                                    style: const TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w700,
                                      color: AppCultureColors.heritageJade,
                                    ),
                                  ),
                                ],
                              ),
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
    }).toList();
  }

  Widget _buildCommentItem(ForumComment c, {required bool isReply}) {
    final mine = _myUserId != null && c.authorId == _myUserId;
    final isPostAuthor = c.authorId == _post.authorId;
    final mention = c.replyToAuthorName?.trim();

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ForumAvatar(
          name: c.authorName,
          url: c.authorAvatarUrl,
          size: isReply ? 26 : 34,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GestureDetector(
                onLongPress: mine || _myUserId == null ? null : () => _commentMenu(c),
                child: Container(
                  width: double.infinity,
                  padding: EdgeInsets.symmetric(
                    horizontal: isReply ? 12 : 14,
                    vertical: isReply ? 9 : 10,
                  ),
                  decoration: BoxDecoration(
                    color: isReply ? AppCultureColors.surfaceSubtle : Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(
                      color: isReply ? AppCultureColors.borderLight : AppCultureColors.border,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            c.authorName,
                            style: TextStyle(
                              fontSize: isReply ? 12.5 : 13,
                              fontWeight: FontWeight.w700,
                              color: AppCultureColors.textDark,
                            ),
                          ),
                          if (isPostAuthor)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                              decoration: BoxDecoration(
                                color: AppCultureColors.heritageJade.withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: const Text(
                                'Tác giả',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: AppCultureColors.heritageJade,
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text.rich(
                        TextSpan(
                          style: TextStyle(
                            fontSize: isReply ? 13 : 13.5,
                            height: 1.45,
                            color: AppCultureColors.textDark,
                          ),
                          children: [
                            if (mention != null && mention.isNotEmpty)
                              TextSpan(
                                text: '@$mention ',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: AppCultureColors.heritageJade,
                                ),
                              ),
                            TextSpan(text: c.content),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 4),
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: Wrap(
                  spacing: 12,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    LiveTime(
                      builder: (_) => Text(
                        timeAgo(c.createdAt),
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppCultureColors.textLight,
                        ),
                      ),
                    ),
                    if (_canInteract)
                      InkWell(
                        onTap: () => _startReply(c),
                        borderRadius: BorderRadius.circular(6),
                        child: const Padding(
                          padding: EdgeInsets.symmetric(horizontal: 2, vertical: 2),
                          child: Text(
                            'Trả lời',
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: AppCultureColors.textMuted,
                            ),
                          ),
                        ),
                      ),
                    if (mine)
                      InkWell(
                        onTap: () => _deleteComment(c),
                        borderRadius: BorderRadius.circular(6),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
                          child: Text(
                            context.l10n.forumDelete,
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: AppCultureColors.textLight,
                            ),
                          ),
                        ),
                      )
                    else if (_myUserId != null)
                      InkWell(
                        onTap: () => _commentMenu(c),
                        borderRadius: BorderRadius.circular(6),
                        child: const Padding(
                          padding: EdgeInsets.symmetric(horizontal: 2, vertical: 2),
                          child: Text(
                            'Báo cáo',
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: AppCultureColors.textLight,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildCommentBar() {
    return SafeArea(
      child: Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: AppCultureColors.border)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_replyParentId != null && _replyToAuthorName != null)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(16, 8, 8, 6),
                decoration: BoxDecoration(
                  color: AppCultureColors.heritageJade.withValues(alpha: 0.06),
                  border: const Border(
                    bottom: BorderSide(color: AppCultureColors.borderLight),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.reply_rounded,
                      size: 16,
                      color: AppCultureColors.heritageJade,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'Đang trả lời $_replyToAuthorName',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: AppCultureColors.heritageJade,
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: _cancelReply,
                      icon: const Icon(Icons.close_rounded, size: 18),
                      color: AppCultureColors.textMuted,
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                      padding: EdgeInsets.zero,
                    ),
                  ],
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _commentController,
                      focusNode: _commentFocus,
                      maxLength: 1000,
                      minLines: 1,
                      maxLines: 3,
                      textInputAction: TextInputAction.newline,
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: _replyToAuthorName != null
                            ? 'Trả lời $_replyToAuthorName...'
                            : context.l10n.forumCommentHint,
                        hintStyle: const TextStyle(fontSize: 13.5, color: AppCultureColors.textLight),
                        filled: true,
                        fillColor: AppCultureColors.surfaceSubtle,
                        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(22),
                          borderSide: BorderSide.none,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  IconButton(
                    tooltip: context.l10n.forumSendComment,
                    onPressed: _sending ? null : _sendComment,
                    icon: _sending
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2.2),
                          )
                        : const Icon(Icons.send_rounded, color: AppCultureColors.heritageJade),
                    constraints: const BoxConstraints(minWidth: 46, minHeight: 46),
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
