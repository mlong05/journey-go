import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/tour_detail_model.dart';
import '../../core/services/api_client.dart';
import '../../core/services/journey_service.dart';
import '../common/heritage_motion.dart';
import '../common/inline_video.dart';
import '../common/ink.dart';
import '../common/photo.dart';
import '../culture/cultural_stories.dart';
import '../../l10n/locale_controller.dart';

/// Đánh dấu du khách đã đọc phần văn hoá của một trạm (lưu trên máy, chỉ để hiện nhãn "Mới").
class CultureReadStore {
  static String _key(int journeyId, int destinationId) => 'jg_culture_read_${journeyId}_$destinationId';

  static Future<bool> isRead(int journeyId, int destinationId) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getBool(_key(journeyId, destinationId)) ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<void> markRead(int journeyId, int destinationId) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_key(journeyId, destinationId), true);
    } catch (_) {}
  }
}

/// Lưu tạm nội dung văn hoá của trạm trên máy (theo ngôn ngữ) để đọc ngoại tuyến khi vào khu di tích mất sóng 4G.
class StopCultureCache {
  static String _key(int journeyId, int destinationId, String lang) =>
      'jg_culture_cache_${journeyId}_${destinationId}_$lang';

  static Future<void> save(int journeyId, int destinationId, String lang, StopCulture culture) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_key(journeyId, destinationId, lang), jsonEncode(culture.toJson()));
    } catch (_) {}
  }

  static Future<StopCulture?> load(int journeyId, int destinationId, String lang) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_key(journeyId, destinationId, lang));
      if (raw == null || raw.isEmpty) return null;
      final map = jsonDecode(raw);
      if (map is! Map<String, dynamic>) return null;
      return StopCulture.fromJson(map);
    } catch (_) {
      return null;
    }
  }
}

/// Kết quả khi rời màn văn hoá: du khách bấm "Sang phần Trải nghiệm".
const String goToExperience = 'experience';

/// Phần "Nội dung văn hóa" của một trạm: trình bày như một trang tạp chí di sản.
///
/// Tour 5 bước lấy nội dung từ `GET /journeys/{id}/destinations/{stopId}/culture` (mở sẵn theo Booking
/// đã thanh toán để du khách đọc trước trên đường tới điểm); tour luồng cũ dùng các câu chuyện văn hoá của điểm đến.
class StopCultureScreen extends StatefulWidget {
  final int journeyId;
  final int destinationId;
  final int order;
  final String name;
  final bool wizard;
  final bool hasExperience;

  /// Du khách đã check-in tại điểm này hay chưa. Nếu chưa check-in (đọc trước trên xe), phần chân trang
  /// hiển thị nhắc check-in GPS/QR để mở Trải nghiệm thực tế & Câu đố văn hóa.
  final bool checkedIn;

  const StopCultureScreen({
    super.key,
    required this.journeyId,
    required this.destinationId,
    required this.order,
    required this.name,
    required this.wizard,
    required this.hasExperience,
    this.checkedIn = true,
  });

  static Future<String?> open(BuildContext context, StopCultureScreen screen) =>
      Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => screen));

  @override
  State<StopCultureScreen> createState() => _StopCultureScreenState();
}

enum _AudioSectionKind { intro, story, funFact, timeline }

class _NarrationChunk {
  final _AudioSectionKind kind;
  final String section;
  final String text;
  final int? paragraphIndex;
  final int? timelineIndex;
  final bool isHeading;
  final double startSec;
  final double durationSec;
  final int pauseAfterMs;

  const _NarrationChunk({
    required this.kind,
    required this.section,
    required this.text,
    this.paragraphIndex,
    this.timelineIndex,
    this.isHeading = false,
    required this.startSec,
    required this.durationSec,
    this.pauseAfterMs = 0,
  });

  double get endSec => startSec + durationSec;
}

class _StopCultureScreenState extends State<StopCultureScreen> {
  final ScrollController _scrollCtrl = ScrollController();
  final PageController _storyPageCtrl = PageController(viewportFraction: 0.92);
  final FlutterTts _tts = FlutterTts();

  StopCulture? _culture;
  bool _loading = true;
  bool _fromCache = false;
  String? _error;

  double _readProgress = 0;
  bool _storyCardsMode = true;
  int _storyPage = 0;

  bool _speaking = false;
  bool _paused = false;
  double _ttsRate = 1.0;
  List<_NarrationChunk> _chunks = const [];
  int _chunkIndex = 0;
  double _elapsedSec = 0;
  Timer? _audioTimer;
  Timer? _pauseTimer;
  int _speakGen = 0;

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScroll);
    _initTts();
    if (widget.wizard) {
      _load();
    } else {
      CultureReadStore.markRead(widget.journeyId, widget.destinationId);
      _loading = false;
    }
  }

  void _initTts() {
    _tts.setCompletionHandler(() {
      if (!mounted || !_speaking) return;
      final current = _chunkIndex < _chunks.length ? _chunks[_chunkIndex] : null;
      final next = _chunkIndex + 1;
      if (next < _chunks.length) {
        final pauseMs = current?.pauseAfterMs ?? 0;
        if (pauseMs > 0) {
          final gen = _speakGen;
          _pauseTimer?.cancel();
          _pauseTimer = Timer(Duration(milliseconds: pauseMs), () {
            if (!mounted || !_speaking || gen != _speakGen) return;
            _speakChunkAt(next);
          });
        } else {
          _speakChunkAt(next);
        }
      } else {
        _audioTimer?.cancel();
        _pauseTimer?.cancel();
        setState(() {
          _speaking = false;
          _paused = false;
          _chunkIndex = 0;
          _elapsedSec = 0;
        });
      }
    });
    _tts.setCancelHandler(() {
      // Hủy chủ động do tua / đổi tốc độ / tạm dừng: đã xử lý bằng `_speakGen`.
    });
    _tts.setErrorHandler((_) {
      _audioTimer?.cancel();
      _pauseTimer?.cancel();
      if (mounted) {
        setState(() {
          _speaking = false;
          _paused = false;
        });
      }
    });
  }

  void _onScroll() {
    if (!_scrollCtrl.hasClients) return;
    final max = _scrollCtrl.position.maxScrollExtent;
    final next = max <= 0 ? 0.0 : (_scrollCtrl.offset / max).clamp(0.0, 1.0);
    if ((next - _readProgress).abs() > 0.01) {
      setState(() => _readProgress = next);
    }
  }

  @override
  void dispose() {
    _speakGen++;
    _audioTimer?.cancel();
    _pauseTimer?.cancel();
    _tts.stop();
    _scrollCtrl.removeListener(_onScroll);
    _scrollCtrl.dispose();
    _storyPageCtrl.dispose();
    super.dispose();
  }

  double _estimateDurationSec(String text) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return 1.5;
    // Nhật/Hoa: đếm ký tự (~4.8 ký tự/giây ở 1.0x); Việt/Anh: đếm từ (~2.7 từ/giây ở 1.0x).
    final cjkCount = RegExp(r'[\u3040-\u30ff\u3400-\u9fff]').allMatches(trimmed).length;
    final baseSec = cjkCount > trimmed.length * 0.25
        ? trimmed.length / 4.8
        : trimmed.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).length / 2.7;
    return (baseSec / _ttsRate).clamp(1.8, 45.0);
  }

  List<String> _splitSentences(String text) {
    final cleaned = text.trim();
    if (cleaned.isEmpty) return const [];
    final raw = cleaned
        .split(RegExp(r'(?<=[.!?。！？])\s+|(?<=[。！？])'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();
    return raw.isEmpty ? [cleaned] : raw;
  }

  List<_NarrationChunk> _buildNarrationChunks(StopCulture c, List<String> paragraphs) {
    final out = <_NarrationChunk>[];
    var cursor = 0.0;

    void addChunk(
      _AudioSectionKind kind,
      String section,
      String text, {
      int? paragraphIndex,
      int? timelineIndex,
      bool isHeading = false,
      int pauseAfterMs = 0,
    }) {
      final cleaned = text.trim();
      if (cleaned.isEmpty) return;
      final speechDur = isHeading ? (1.2 / _ttsRate).clamp(0.9, 2.2) : _estimateDurationSec(cleaned);
      final totalDur = speechDur + pauseAfterMs / 1000.0;
      out.add(_NarrationChunk(
        kind: kind,
        section: section,
        text: cleaned,
        paragraphIndex: paragraphIndex,
        timelineIndex: timelineIndex,
        isHeading: isHeading,
        startSec: cursor,
        durationSec: totalDur,
        pauseAfterMs: pauseAfterMs,
      ));
      cursor += totalDur;
    }

    void addSentences(
      _AudioSectionKind kind,
      String section,
      String source, {
      int? paragraphIndex,
      int? timelineIndex,
      int endPauseMs = 0,
    }) {
      final list = _splitSentences(source);
      for (var i = 0; i < list.length; i++) {
        addChunk(
          kind,
          section,
          list[i],
          paragraphIndex: paragraphIndex,
          timelineIndex: timelineIndex,
          pauseAfterMs: i == list.length - 1 ? endPauseMs : 0,
        );
      }
    }

    if (c.shortDescription != null && c.shortDescription!.trim().isNotEmpty) {
      addSentences(_AudioSectionKind.intro, widget.name, c.shortDescription!, endPauseMs: 550);
    }

    if (paragraphs.isNotEmpty) {
      addChunk(
        _AudioSectionKind.story,
        appL10n.jsStory,
        '${appL10n.jsStory}.',
        paragraphIndex: 0,
        isHeading: true,
        pauseAfterMs: 650,
      );
      for (var i = 0; i < paragraphs.length; i++) {
        addSentences(
          _AudioSectionKind.story,
          appL10n.jsStory,
          paragraphs[i],
          paragraphIndex: i,
          endPauseMs: i == paragraphs.length - 1 ? 550 : 250,
        );
      }
    }

    if (c.funFact != null && c.funFact!.trim().isNotEmpty) {
      final rawTitle = appL10n.scFunFact.trim();
      final heading = RegExp(r'[.!?。！？]$').hasMatch(rawTitle) ? rawTitle : '$rawTitle.';
      addChunk(
        _AudioSectionKind.funFact,
        appL10n.scFunFact,
        heading,
        isHeading: true,
        pauseAfterMs: 650,
      );
      addSentences(_AudioSectionKind.funFact, appL10n.scFunFact, c.funFact!, endPauseMs: 550);
    }

    if (c.timeline.isNotEmpty) {
      final lines = <String>[];
      for (final item in c.timeline) {
        final line = [if (item.period != null) item.period!.trim(), if (item.event != null) item.event!.trim()]
            .where((s) => s.isNotEmpty)
            .join('. ');
        if (line.isNotEmpty) lines.add(line);
      }
      if (lines.isNotEmpty) {
        addChunk(
          _AudioSectionKind.timeline,
          appL10n.scTimeline,
          '${appL10n.scTimeline}.',
          isHeading: true,
          pauseAfterMs: 650,
        );
        for (var i = 0; i < lines.length; i++) {
          addSentences(
            _AudioSectionKind.timeline,
            appL10n.scTimeline,
            lines[i],
            timelineIndex: i,
            endPauseMs: i == lines.length - 1 ? 0 : 400,
          );
        }
      }
    }
    return out;
  }

  double get _totalAudioSec => _chunks.isEmpty ? 0 : _chunks.last.endSec;

  _NarrationChunk? get _activeChunk =>
      (_speaking || _paused) && _chunks.isNotEmpty && _chunkIndex < _chunks.length
          ? _chunks[_chunkIndex]
          : null;

  String _fmtMmSs(double sec) {
    final s = sec.round().clamp(0, 35999);
    final m = (s ~/ 60).toString().padLeft(2, '0');
    final r = (s % 60).toString().padLeft(2, '0');
    return '$m:$r';
  }

  Future<void> _pauseTts() async {
    _speakGen++;
    _audioTimer?.cancel();
    _pauseTimer?.cancel();
    try {
      await _tts.stop();
    } catch (_) {}
    if (mounted) {
      setState(() {
        _speaking = false;
        _paused = _chunks.isNotEmpty;
      });
    }
  }

  Future<void> _speakChunkAt(int index) async {
    if (_chunks.isEmpty) return;
    final target = index.clamp(0, _chunks.length - 1);
    final gen = ++_speakGen;
    _audioTimer?.cancel();
    _pauseTimer?.cancel();
    try {
      await _tts.stop();
    } catch (_) {}
    if (!mounted || gen != _speakGen) return;

    final chunk = _chunks[target];
    setState(() {
      _chunkIndex = target;
      _elapsedSec = chunk.startSec;
      _speaking = true;
      _paused = false;
    });

    // Nếu đang ở chế độ thẻ vuốt và câu thuộc đoạn khác ⇒ tự lật sang đúng thẻ đang đọc
    if (_storyCardsMode && chunk.paragraphIndex != null && chunk.paragraphIndex != _storyPage && _storyPageCtrl.hasClients) {
      _storyPageCtrl.animateToPage(
        chunk.paragraphIndex!,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOutCubic,
      );
    }

    _audioTimer = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!mounted || !_speaking || gen != _speakGen) return;
      setState(() {
        _elapsedSec = (_elapsedSec + 0.25).clamp(chunk.startSec, chunk.endSec);
      });
    });

    try {
      final lang = Localizations.localeOf(context).languageCode;
      final ttsLang = switch (lang) {
        'ja' => 'ja-JP',
        'en' => 'en-US',
        _ => 'vi-VN',
      };
      await _tts.setLanguage(ttsLang);
      await _tts.setSpeechRate(_ttsRate * 0.5);
      await _tts.setPitch(1.0);
      if (!mounted || gen != _speakGen) return;
      await _tts.speak(chunk.text);
    } catch (_) {
      _audioTimer?.cancel();
      if (mounted && gen == _speakGen) {
        setState(() {
          _speaking = false;
          _paused = false;
        });
      }
    }
  }

  Future<void> _togglePlayPause(List<_NarrationChunk> chunks) async {
    if (chunks.isEmpty) return;
    _chunks = chunks;
    if (_speaking) {
      await _pauseTts();
      return;
    }
    if (_paused && _chunkIndex < _chunks.length) {
      await _speakChunkAt(_chunkIndex);
      return;
    }
    await _speakChunkAt(0);
  }

  Future<void> _seekToSeconds(double targetSec, List<_NarrationChunk> chunks) async {
    if (chunks.isEmpty) return;
    _chunks = chunks;
    final clamped = targetSec.clamp(0.0, _totalAudioSec);
    var idx = _chunks.indexWhere((c) => clamped < c.endSec);
    if (idx < 0) idx = _chunks.length - 1;
    if (_speaking) {
      await _speakChunkAt(idx);
    } else {
      setState(() {
        _chunkIndex = idx;
        _elapsedSec = _chunks[idx].startSec;
        _paused = true;
      });
    }
  }

  Future<void> _seekBy(double deltaSec, List<_NarrationChunk> chunks) async {
    if (chunks.isEmpty) return;
    _chunks = chunks;
    final target = (_elapsedSec + deltaSec).clamp(0.0, _totalAudioSec);
    var idx = _chunks.indexWhere((c) => target < c.endSec);
    if (idx < 0) idx = _chunks.length - 1;
    // Nếu câu dài hơn 5s mà bấm tua vẫn nằm trong cùng câu ⇒ nhảy sang câu trước/sau để có phản hồi tức thì
    if (idx == _chunkIndex) {
      if (deltaSec < 0 && _chunkIndex > 0) idx = _chunkIndex - 1;
      if (deltaSec > 0 && _chunkIndex < _chunks.length - 1) idx = _chunkIndex + 1;
    }
    if (_speaking) {
      await _speakChunkAt(idx);
    } else {
      setState(() {
        _chunkIndex = idx;
        _elapsedSec = _chunks[idx].startSec;
        _paused = true;
      });
    }
  }

  Future<void> _cycleTtsRate(StopCulture c, List<String> paragraphs) async {
    final next = _ttsRate == 0.75
        ? 1.0
        : (_ttsRate == 1.0 ? 1.25 : (_ttsRate == 1.25 ? 1.5 : 0.75));
    final keepIdx = _chunkIndex;
    final wasSpeaking = _speaking;
    setState(() {
      _ttsRate = next;
      _chunks = _buildNarrationChunks(c, paragraphs);
      if (_chunks.isNotEmpty) {
        _chunkIndex = keepIdx.clamp(0, _chunks.length - 1);
        _elapsedSec = _chunks[_chunkIndex].startSec;
      }
    });
    if (wasSpeaking) {
      await _speakChunkAt(_chunkIndex);
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _fromCache = false;
    });
    final lang = appL10n.localeName;
    try {
      final culture = await JourneyService().getCulture(
        journeyId: widget.journeyId,
        destinationId: widget.destinationId,
      );
      await StopCultureCache.save(widget.journeyId, widget.destinationId, lang, culture);
      if (!mounted) return;
      setState(() {
        _culture = culture;
        _fromCache = false;
      });
    } on ApiException catch (e) {
      final cached = await StopCultureCache.load(widget.journeyId, widget.destinationId, lang);
      if (!mounted) return;
      if (cached != null) {
        setState(() {
          _culture = cached;
          _fromCache = true;
        });
      } else {
        setState(() => _error = e.message);
      }
    } catch (_) {
      final cached = await StopCultureCache.load(widget.journeyId, widget.destinationId, lang);
      if (mounted && cached != null) {
        setState(() {
          _culture = cached;
          _fromCache = true;
        });
      }
    } finally {
      CultureReadStore.markRead(widget.journeyId, widget.destinationId);
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Ảnh đầu trang: chỉ ảnh của nội dung văn hoá; không có ⇒ để trống (KHÔNG mượn ảnh trạm / tour).
  String? get _hero => _culture?.imageUrl ?? _culture?.culturalImages.firstOrNull;

  @override
  Widget build(BuildContext context) {
    final video = _culture?.videoUrl;
    final hasParallaxHero = video == null && _hero != null;

    return Scaffold(
      backgroundColor: AppInk.paper,
      body: Column(
        children: [
          Expanded(
            child: CustomScrollView(
              controller: _scrollCtrl,
              slivers: [
                SliverAppBar(
                  backgroundColor: AppInk.paper,
                  surfaceTintColor: Colors.transparent,
                  foregroundColor: hasParallaxHero ? Colors.white : AppInk.ink,
                  pinned: true,
                  expandedHeight: hasParallaxHero ? 260 : null,
                  titleSpacing: 0,
                  leading: IconButton(
                    icon: Container(
                      padding: const EdgeInsets.all(6),
                      decoration: hasParallaxHero
                          ? BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.35),
                              shape: BoxShape.circle,
                            )
                          : null,
                      child: Icon(
                        Icons.arrow_back_rounded,
                        color: hasParallaxHero ? Colors.white : AppInk.ink,
                      ),
                    ),
                    onPressed: () => Navigator.of(context).maybePop(),
                  ),
                  title: Text(
                    appL10n.scStopHeader(widget.order.toString().padLeft(2, '0')),
                    style: AppType.eyebrow(
                      color: hasParallaxHero ? Colors.white.withValues(alpha: 0.92) : AppInk.accent,
                    ),
                  ),
                  flexibleSpace: hasParallaxHero
                      ? FlexibleSpaceBar(
                          collapseMode: CollapseMode.parallax,
                          background: Stack(
                            fit: StackFit.expand,
                            children: [
                              Photo(url: _hero, width: 640, semanticLabel: widget.name),
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  gradient: LinearGradient(
                                    begin: Alignment.topCenter,
                                    end: Alignment.bottomCenter,
                                    colors: [
                                      Colors.black.withValues(alpha: 0.42),
                                      Colors.black.withValues(alpha: 0.08),
                                      Colors.black.withValues(alpha: 0.72),
                                    ],
                                    stops: const [0.0, 0.45, 1.0],
                                  ),
                                ),
                              ),
                              Positioned(
                                left: 20,
                                right: 20,
                                bottom: 18,
                                child: Text(
                                  widget.name,
                                  style: AppType.display(size: 25, color: Colors.white),
                                ),
                              ),
                            ],
                          ),
                        )
                      : null,
                  bottom: PreferredSize(
                    preferredSize: const Size.fromHeight(2.5),
                    child: LinearProgressIndicator(
                      value: _readProgress,
                      minHeight: 2.5,
                      backgroundColor: AppInk.border.withValues(alpha: 0.4),
                      valueColor: const AlwaysStoppedAnimation<Color>(AppInk.accent),
                    ),
                  ),
                ),
                if (video != null)
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          InlineVideo(key: ValueKey(video), url: video),
                          const SizedBox(height: 14),
                          Row(
                            children: [
                              const Icon(Icons.movie_outlined, size: 16, color: AppInk.muted),
                              const SizedBox(width: 6),
                              Text(appL10n.scVideo, style: const TextStyle(fontSize: 12.5, color: AppInk.muted)),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(widget.name, style: AppType.display(size: 25)),
                        ],
                      ),
                    ),
                  )
                else if (!hasParallaxHero)
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
                      child: Text(widget.name, style: AppType.display(size: 25)),
                    ),
                  ),
                SliverToBoxAdapter(child: _body()),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _body() {
    if (!widget.wizard) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CulturalStoriesSection(destinationId: widget.destinationId, unlocked: true, showTeaser: true),
            const SizedBox(height: 28),
            _footer(),
          ],
        ),
      );
    }
    if (_loading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 80),
        child: Center(child: CircularProgressIndicator(color: AppInk.accent)),
      );
    }
    if (_error != null) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
        child: Column(
          children: [
            const Icon(Icons.lock_outline_rounded, size: 40, color: AppInk.muted),
            const SizedBox(height: 12),
            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(height: 1.5, color: AppInk.muted)),
            const SizedBox(height: 16),
            OutlinedButton(onPressed: _load, child: Text(appL10n.commonRetry)),
          ],
        ),
      );
    }
    final c = _culture!;
    final paragraphs = (c.culturalContent ?? '')
        .split(RegExp(r'\n\s*\n|\r\n\s*\r\n'))
        .map((p) => p.trim())
        .where((p) => p.isNotEmpty)
        .toList();

    final chunks = _chunks.isNotEmpty ? _chunks : _buildNarrationChunks(c, paragraphs);
    final activeParagraph = _activeChunk?.paragraphIndex;

    return Padding(
      padding: const EdgeInsets.fromLTRB(0, 16, 0, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_fromCache)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: AppInk.soft,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppInk.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.offline_pin_outlined, size: 15, color: AppInk.muted),
                    const SizedBox(width: 6),
                    Text(
                      appL10n.scOfflineCached,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppInk.muted),
                    ),
                  ],
                ),
              ),
            ),
          if (c.shortDescription != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: Reveal(
                order: 0,
                child: Container(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                  decoration: BoxDecoration(
                    color: AppInk.soft,
                    borderRadius: BorderRadius.circular(12),
                    border: const Border(left: BorderSide(color: AppInk.brass, width: 3)),
                  ),
                  child: Text(
                    c.shortDescription!,
                    style: AppType.reading(size: 15.5, color: AppInk.ink).copyWith(fontStyle: FontStyle.italic),
                  ),
                ),
              ),
            ),
          if (chunks.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
              child: Reveal(
                order: 1,
                child: _audioGuideBar(c, paragraphs, chunks),
              ),
            ),
          if (paragraphs.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(child: _SectionTitle(label: appL10n.jsStory)),
                  if (paragraphs.length > 1) _storyModeToggle(),
                ],
              ),
            ),
            if (_storyCardsMode && paragraphs.length > 1)
              _storyCarousel(paragraphs, chunks)
            else
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (var i = 0; i < paragraphs.length; i++)
                      AnimatedContainer(
                        duration: const Duration(milliseconds: 220),
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: activeParagraph == i
                            ? const EdgeInsets.fromLTRB(12, 10, 12, 10)
                            : EdgeInsets.zero,
                        decoration: activeParagraph == i
                            ? BoxDecoration(
                                color: AppInk.accentSoft,
                                borderRadius: BorderRadius.circular(12),
                                border: const Border(left: BorderSide(color: AppInk.accent, width: 3)),
                              )
                            : null,
                        child: Text(paragraphs[i], style: AppType.reading(size: 16)),
                      ),
                  ],
                ),
              ),
          ],
          if (c.culturalImages.isNotEmpty) ...[
            const SizedBox(height: 22),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _SectionTitle(label: appL10n.scImages, trailing: appL10n.scImageCount(c.culturalImages.length)),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _gallery(c.culturalImages),
            ),
          ],
          if (c.funFact != null) ...[
            const SizedBox(height: 22),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _funFactCard(
                c.funFact!,
                highlighted: _activeChunk?.kind == _AudioSectionKind.funFact,
              ),
            ),
          ],
          if (c.timeline.isNotEmpty) ...[
            const SizedBox(height: 26),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _SectionTitle(
                label: appL10n.scTimeline,
                trailing: '${c.timeline.length}',
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _timelineSection(
                c.timeline,
                activeTimelineIndex:
                    _activeChunk?.kind == _AudioSectionKind.timeline ? _activeChunk?.timelineIndex : null,
              ),
            ),
          ],
          if (c.glossary.isNotEmpty) ...[
            const SizedBox(height: 26),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _SectionTitle(
                label: appL10n.scGlossary,
                trailing: '${c.glossary.length}',
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _glossarySection(c.glossary),
            ),
          ],
          if (c.artifacts.isNotEmpty) ...[
            const SizedBox(height: 28),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _SectionTitle(label: appL10n.tdArtifacts, trailing: appL10n.scArtifactCount(c.artifacts.length)),
            ),
            _artifactShowcase(c.artifacts),
          ],
          if (c.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
              child: Text(appL10n.scNoContent, style: const TextStyle(color: AppInk.muted)),
            ),
          const SizedBox(height: 28),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: _footer(),
          ),
        ],
      ),
    );
  }

  Widget _audioGuideBar(StopCulture c, List<String> paragraphs, List<_NarrationChunk> chunks) {
    final total = chunks.isEmpty ? 1.0 : chunks.last.endSec;
    final current = _elapsedSec.clamp(0.0, total);
    final active = _activeChunk;
    final activeSection = active?.section ?? appL10n.jsStory;
    final isActive = _speaking || _paused;

    final sectionChips = <({_AudioSectionKind kind, String label, int firstIdx})>[];
    for (final item in [
      (_AudioSectionKind.story, appL10n.jsStory),
      (_AudioSectionKind.funFact, appL10n.scFunFact),
      (_AudioSectionKind.timeline, appL10n.scTimeline),
    ]) {
      final firstIdx = chunks.indexWhere((ch) => ch.kind == item.$1);
      if (firstIdx >= 0) {
        sectionChips.add((kind: item.$1, label: item.$2, firstIdx: firstIdx));
      }
    }

    Widget seekBtn(String label, double delta) => InkWell(
          onTap: () => _seekBy(delta, chunks),
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppInk.border),
            ),
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                color: AppInk.ink,
                fontFeatures: [FontFeature.tabularFigures()],
              ),
            ),
          ),
        );

    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
      decoration: BoxDecoration(
        color: isActive ? AppInk.accentSoft : AppInk.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: isActive ? AppInk.accent.withValues(alpha: 0.4) : AppInk.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Material(
                color: AppInk.accent,
                shape: const CircleBorder(),
                child: InkWell(
                  onTap: () => _togglePlayPause(chunks),
                  customBorder: const CircleBorder(),
                  child: SizedBox(
                    width: 42,
                    height: 42,
                    child: Icon(
                      _speaking ? Icons.pause_rounded : Icons.headphones_rounded,
                      color: Colors.white,
                      size: 21,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _speaking
                          ? appL10n.scAudioReading(activeSection)
                          : _paused
                              ? appL10n.scAudioPaused(activeSection)
                              : appL10n.scAudioTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppInk.ink),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isActive && active != null
                          ? active.text
                          : appL10n.scAudioSubtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11.5, color: AppInk.muted),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Material(
                color: AppInk.soft,
                borderRadius: BorderRadius.circular(20),
                child: InkWell(
                  onTap: () => _cycleTtsRate(c, paragraphs),
                  borderRadius: BorderRadius.circular(20),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: AppInk.border),
                    ),
                    child: Text(
                      '${_ttsRate}x',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppInk.ink),
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          SliderTheme(
            data: SliderTheme.of(context).copyWith(
              trackHeight: 3.5,
              thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
              overlayShape: const RoundSliderOverlayShape(overlayRadius: 14),
              activeTrackColor: AppInk.accent,
              inactiveTrackColor: AppInk.border,
              thumbColor: AppInk.accent,
            ),
            child: Slider(
              min: 0,
              max: total,
              value: current,
              onChanged: (v) => setState(() => _elapsedSec = v),
              onChangeEnd: (v) => _seekToSeconds(v, chunks),
            ),
          ),
          Row(
            children: [
              Text(
                _fmtMmSs(current),
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppInk.muted,
                  fontFeatures: [FontFeature.tabularFigures()],
                ),
              ),
              const Spacer(),
              seekBtn('-10s', -10),
              const SizedBox(width: 6),
              seekBtn('-5s', -5),
              const SizedBox(width: 6),
              seekBtn('+5s', 5),
              const SizedBox(width: 6),
              seekBtn('+10s', 10),
              const Spacer(),
              Text(
                _fmtMmSs(total),
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppInk.muted,
                  fontFeatures: [FontFeature.tabularFigures()],
                ),
              ),
            ],
          ),
          if (sectionChips.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final chip in sectionChips)
                  Builder(builder: (_) {
                    final selected = isActive && active?.kind == chip.kind;
                    return InkWell(
                      borderRadius: BorderRadius.circular(99),
                      onTap: () {
                        _chunks = chunks;
                        _speakChunkAt(chip.firstIdx);
                      },
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 160),
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: selected ? AppInk.accent : Colors.white,
                          borderRadius: BorderRadius.circular(99),
                          border: Border.all(
                            color: selected ? AppInk.accent : AppInk.border,
                          ),
                        ),
                        child: Text(
                          chip.label,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: selected ? Colors.white : AppInk.muted,
                          ),
                        ),
                      ),
                    );
                  }),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _storyModeToggle() {
    Widget btn(String label, bool active, VoidCallback onTap) => GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: active ? AppInk.accent : Colors.transparent,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Text(
              label,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                color: active ? Colors.white : AppInk.muted,
              ),
            ),
          ),
        );

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: AppInk.soft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppInk.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          btn(appL10n.scModeCards, _storyCardsMode, () => setState(() => _storyCardsMode = true)),
          btn(appL10n.scModeFull, !_storyCardsMode, () => setState(() => _storyCardsMode = false)),
        ],
      ),
    );
  }

  Widget _storyCarousel(List<String> paragraphs, List<_NarrationChunk> chunks) {
    final activeParagraph = _activeChunk?.paragraphIndex;
    return Column(
      children: [
        SizedBox(
          height: 225,
          child: PageView.builder(
            controller: _storyPageCtrl,
            itemCount: paragraphs.length,
            onPageChanged: (i) => setState(() => _storyPage = i),
            itemBuilder: (_, i) {
              final text = paragraphs[i];
              final isReadingThis = activeParagraph == i;
              return Padding(
                padding: const EdgeInsets.only(right: 10),
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: isReadingThis ? AppInk.accentSoft : AppInk.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: isReadingThis ? AppInk.accent : AppInk.border),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.04),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: AppInk.accentSoft,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              appL10n.scPartOf(
                                (i + 1).toString().padLeft(2, '0'),
                                paragraphs.length.toString().padLeft(2, '0'),
                              ),
                              style: AppType.eyebrow(color: AppInk.accent),
                            ),
                          ),
                          const Spacer(),
                          InkWell(
                            onTap: () {
                              _chunks = chunks;
                              final firstIdx = chunks.indexWhere((ch) => ch.paragraphIndex == i);
                              if (_speaking && isReadingThis) {
                                _pauseTts();
                              } else if (firstIdx >= 0) {
                                _speakChunkAt(firstIdx);
                              }
                            },
                            borderRadius: BorderRadius.circular(16),
                            child: Padding(
                              padding: const EdgeInsets.all(4),
                              child: Icon(
                                _speaking && isReadingThis ? Icons.pause_circle_filled_rounded : Icons.volume_up_rounded,
                                size: 20,
                                color: AppInk.accent,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Expanded(
                        child: SingleChildScrollView(
                          child: Text(text, style: AppType.reading(size: 15.5)),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 10),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < paragraphs.length; i++)
              AnimatedContainer(
                duration: const Duration(milliseconds: 220),
                margin: const EdgeInsets.symmetric(horizontal: 3),
                width: _storyPage == i ? 18 : 6,
                height: 6,
                decoration: BoxDecoration(
                  color: _storyPage == i ? AppInk.accent : AppInk.border,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
          ],
        ),
      ],
    );
  }

  /// Lưới 3 cột ảnh vuông nhỏ; chạm để xem lớn và vuốt qua lại.
  Widget _gallery(List<String> images) {
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: EdgeInsets.zero,
      itemCount: images.length,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 3,
        mainAxisSpacing: 6,
        crossAxisSpacing: 6,
      ),
      itemBuilder: (_, i) => Semantics(
        button: true,
        label: appL10n.scViewImage(i + 1),
        child: GestureDetector(
          onTap: () => _viewImage(images, i),
          child: Photo(url: images[i], width: 140, borderRadius: BorderRadius.circular(10)),
        ),
      ),
    );
  }

  void _viewImage(List<String> images, int initial) {
    Navigator.of(context).push(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => _ImageViewer(images: images, initial: initial),
      ),
    );
  }

  /// Thẻ hiện vật dạng bảo tàng:
  /// - 1 hiện vật: thẻ full-width căn thẳng lề `horizontal: 20` với toàn trang, không hiện badge số thừa.
  /// - ≥ 2 hiện vật: danh sách vuốt ngang căn thẳng lề trái `20`, hé mép thẻ kế tiếp ở bên phải.
  Widget _artifactShowcase(List<TourArtifact> artifacts) {
    Widget buildCard(TourArtifact a, int index, {required bool single}) {
      final label = appL10n.scArtifactNumber((index + 1).toString().padLeft(2, '0'));
      final compactBadge = '${(index + 1).toString().padLeft(2, '0')} / ${artifacts.length.toString().padLeft(2, '0')}';
      return Pressable(
        onTap: () => _showArtifact(a, label),
        child: Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: AppInk.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppInk.border),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.04),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            mainAxisSize: single ? MainAxisSize.min : MainAxisSize.max,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                height: single ? 156 : 126,
                width: double.infinity,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (a.imageUrl != null)
                      Photo(url: a.imageUrl, width: single ? 420 : 320, semanticLabel: a.name)
                    else
                      Container(
                        color: AppInk.soft,
                        child: const Icon(Icons.museum_outlined, size: 36, color: AppInk.muted),
                      ),
                    if (!single)
                      Positioned(
                        left: 10,
                        top: 10,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.62),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(compactBadge, style: AppType.eyebrow(color: Colors.white)),
                        ),
                      ),
                    if (a.videoUrl != null)
                      Positioned(
                        right: 10,
                        top: 10,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          decoration: BoxDecoration(
                            color: AppInk.accent,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.play_arrow_rounded, size: 14, color: Colors.white),
                              const SizedBox(width: 2),
                              Text(appL10n.scHasVideo, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: Colors.white)),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (single)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        a.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppType.display(size: 16),
                      ),
                      if (a.shortDescription != null) ...[
                        const SizedBox(height: 5),
                        Text(
                          a.shortDescription!,
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13, height: 1.4, color: AppInk.muted),
                        ),
                      ],
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Text(
                            appL10n.scExploreDetail,
                            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppInk.accent),
                          ),
                          const SizedBox(width: 4),
                          const Icon(Icons.arrow_forward_rounded, size: 14, color: AppInk.accent),
                        ],
                      ),
                    ],
                  ),
                )
              else
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          a.name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: AppType.display(size: 15.5),
                        ),
                        if (a.shortDescription != null) ...[
                          const SizedBox(height: 4),
                          Text(
                            a.shortDescription!,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12.5, height: 1.35, color: AppInk.muted),
                          ),
                        ],
                        const Spacer(),
                        Row(
                          children: [
                            Text(
                              appL10n.scExploreDetail,
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppInk.accent),
                            ),
                            const SizedBox(width: 4),
                            const Icon(Icons.arrow_forward_rounded, size: 13, color: AppInk.accent),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      );
    }

    if (artifacts.length == 1) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: buildCard(artifacts.first, 0, single: true),
      );
    }

    final cardWidth = (MediaQuery.sizeOf(context).width * 0.80).clamp(240.0, 340.0);
    return SizedBox(
      height: 262,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: artifacts.length,
        separatorBuilder: (_, _) => const SizedBox(width: 12),
        itemBuilder: (_, i) => SizedBox(
          width: cardWidth,
          child: buildCard(artifacts[i], i, single: false),
        ),
      ),
    );
  }

  Widget _funFactCard(String fact, {bool highlighted = false}) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 220),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            (highlighted ? AppInk.accent : AppInk.brass).withValues(alpha: highlighted ? 0.14 : 0.13),
            (highlighted ? AppInk.accent : AppInk.brass).withValues(alpha: 0.05),
          ],
        ),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: (highlighted ? AppInk.accent : AppInk.brass).withValues(alpha: highlighted ? 0.7 : 0.35),
          width: highlighted ? 1.6 : 1,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(9),
            decoration: BoxDecoration(
              color: AppInk.brass.withValues(alpha: 0.18),
              borderRadius: BorderRadius.circular(12),
            ),
            child: const Icon(Icons.lightbulb_outline_rounded, size: 20, color: AppInk.brass),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(appL10n.scFunFact.toUpperCase(), style: AppType.eyebrow(color: AppInk.brass)),
                const SizedBox(height: 5),
                Text(fact, style: AppType.reading(size: 14.5)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _timelineSection(List<CulturalTimelineItem> items, {int? activeTimelineIndex}) {
    return Column(
      children: [
        for (var i = 0; i < items.length; i++)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: 24,
                  child: Column(
                    children: [
                      Container(
                        width: 11,
                        height: 11,
                        margin: const EdgeInsets.only(top: 5),
                        decoration: BoxDecoration(
                          color: AppInk.accent,
                          shape: BoxShape.circle,
                          border: Border.all(color: AppInk.accentSoft, width: 2.5),
                        ),
                      ),
                      if (i < items.length - 1)
                        Expanded(
                          child: Container(
                            width: 2,
                            margin: const EdgeInsets.symmetric(vertical: 3),
                            color: AppInk.accent.withValues(alpha: 0.25),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 220),
                    margin: EdgeInsets.only(bottom: i < items.length - 1 ? 14 : 0),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: activeTimelineIndex == i ? AppInk.accentSoft : AppInk.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: activeTimelineIndex == i ? AppInk.accent : AppInk.border,
                        width: activeTimelineIndex == i ? 1.5 : 1,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (items[i].period != null) ...[
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: AppInk.accentSoft,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              items[i].period!,
                              style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppInk.accent),
                            ),
                          ),
                          const SizedBox(height: 6),
                        ],
                        if (items[i].event != null) Text(items[i].event!, style: AppType.reading(size: 14.5)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _glossarySection(List<CulturalGlossaryItem> items) {
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: AppInk.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppInk.border),
      ),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++)
            Container(
              decoration: BoxDecoration(
                border: i < items.length - 1 ? const Border(bottom: BorderSide(color: AppInk.line)) : null,
              ),
              child: ExpansionTile(
                tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
                childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
                iconColor: AppInk.accent,
                collapsedIconColor: AppInk.muted,
                shape: const Border(),
                collapsedShape: const Border(),
                leading: Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: AppInk.accentSoft,
                    borderRadius: BorderRadius.circular(9),
                  ),
                  child: const Icon(Icons.menu_book_rounded, size: 17, color: AppInk.accent),
                ),
                title: Text(
                  items[i].term ?? '',
                  style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: AppInk.ink),
                ),
                children: [
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                    decoration: BoxDecoration(
                      color: AppInk.paper,
                      borderRadius: BorderRadius.circular(10),
                      border: const Border(left: BorderSide(color: AppInk.accent, width: 3)),
                    ),
                    child: Text(items[i].meaning ?? '', style: AppType.reading(size: 14, color: AppInk.ink)),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  /// Bảng chi tiết hiện vật: ảnh vừa khung (không tràn màn), mô tả đầy đủ, video nếu có.
  void _showArtifact(TourArtifact a, String label) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: AppInk.paper,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        maxChildSize: 0.92,
        builder: (_, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
          children: [
            if (a.imageUrl != null)
              GestureDetector(
                onTap: () => _viewImage([a.imageUrl!], 0),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 240),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: AspectRatio(aspectRatio: 4 / 3, child: Photo(url: a.imageUrl, width: 400, semanticLabel: a.name)),
                  ),
                ),
              ),
            const SizedBox(height: 14),
            Text(label, style: AppType.eyebrow()),
            const SizedBox(height: 4),
            Text(a.name, style: AppType.display(size: 21)),
            if (a.shortDescription != null) ...[
              const SizedBox(height: 10),
              Text(a.shortDescription!, style: AppType.reading(size: 15.5)),
            ],
            if (a.videoUrl != null) ...[
              const SizedBox(height: 16),
              InlineVideo(url: a.videoUrl!),
            ],
          ],
        ),
      ),
    );
  }

  Widget _footer() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const _Ornament(),
        const SizedBox(height: 20),
        if (widget.hasExperience && widget.checkedIn)
          FilledButton.icon(
            onPressed: () => Navigator.of(context).pop(goToExperience),
            style: FilledButton.styleFrom(
              backgroundColor: AppInk.accent,
              foregroundColor: Colors.white,
              minimumSize: const Size.fromHeight(52),
              shape: const StadiumBorder(),
              textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
            ),
            icon: const Icon(Icons.explore_outlined),
            label: Text(appL10n.scToExperience),
          )
        else ...[
          if (widget.hasExperience && !widget.checkedIn) ...[
            Container(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              decoration: BoxDecoration(
                color: AppInk.soft,
                borderRadius: BorderRadius.circular(14),
                border: const Border(left: BorderSide(color: AppInk.brass, width: 3)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.my_location_rounded, size: 18, color: AppInk.brass),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      appL10n.scCheckInToUnlockExp,
                      style: const TextStyle(fontSize: 13, height: 1.45, color: AppInk.ink, fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          OutlinedButton(
            onPressed: () => Navigator.of(context).maybePop(),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppInk.ink,
              side: const BorderSide(color: AppInk.ink),
              minimumSize: const Size.fromHeight(52),
              shape: const StadiumBorder(),
            ),
            child: Text(appL10n.scBackToRoute),
          ),
        ],
      ],
    );
  }
}

/// Tiêu đề mục: chữ có chân, gạch mảnh màu son bên dưới.
class _SectionTitle extends StatelessWidget {
  final String label;
  final String? trailing;
  const _SectionTitle({required this.label, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(child: Text(label, style: AppType.display(size: 19))),
              if (trailing != null) Text(trailing!, style: const TextStyle(fontSize: 12.5, color: AppInk.muted)),
            ],
          ),
          const SizedBox(height: 6),
          Container(width: 28, height: 2, color: AppInk.lacquer),
        ],
      ),
    );
  }
}

/// Đường phân cách hai vạch mảnh, giữa là ô vuông xoay — họa tiết trang trí kiểu sách cổ.
class _Ornament extends StatelessWidget {
  const _Ornament();

  @override
  Widget build(BuildContext context) {
    Widget line() => Expanded(child: Container(height: 1, color: AppInk.border));
    return Row(
      children: [
        line(),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Transform.rotate(
            angle: 0.785398,
            child: Container(width: 7, height: 7, decoration: BoxDecoration(border: Border.all(color: AppInk.brass))),
          ),
        ),
        line(),
      ],
    );
  }
}

class _ImageViewer extends StatelessWidget {
  final List<String> images;
  final int initial;
  const _ImageViewer({required this.images, required this.initial});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white),
      body: PageView.builder(
        controller: PageController(initialPage: initial),
        itemCount: images.length,
        itemBuilder: (_, i) => InteractiveViewer(
          child: Center(
            child: Image.network(
              images[i],
              fit: BoxFit.contain,
              errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined, color: Colors.white54, size: 48),
            ),
          ),
        ),
      ),
    );
  }
}
