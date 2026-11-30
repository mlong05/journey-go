import 'dart:async';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show HapticFeedback;
import 'package:shared_preferences/shared_preferences.dart';

/// Âm thanh hiệu ứng ngắn + rung phản hồi cho thông báo và các mốc trải nghiệm
/// (check-in điểm đến, quét QR, trả lời đúng/sai, hết giờ đếm ngược, hoàn thành trạm/huy hiệu).
///
/// Chạy mượt trên cả Android & iOS qua `audioplayers` (chế độ ambient / không cướp audio focus
/// để không làm ngắt nhạc nền hay Audio Guide). Du khách có thể bật/tắt riêng Âm thanh và Rung
/// trong màn Tài khoản (rất hữu ích khi vào chùa, đền hoặc không gian yên tĩnh).
class ExperienceFeedback {
  ExperienceFeedback._();
  static final ExperienceFeedback instance = ExperienceFeedback._();

  static const _soundKey = 'exp_feedback_sound_enabled';
  static const _hapticsKey = 'exp_feedback_haptics_enabled';

  final ValueNotifier<bool> soundEnabled = ValueNotifier<bool>(true);
  final ValueNotifier<bool> hapticsEnabled = ValueNotifier<bool>(true);

  AudioPlayer? _player;
  bool _audioReady = false;

  /// Đọc cài đặt bật/tắt đã lưu khi khởi động app.
  Future<void> load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      soundEnabled.value = prefs.getBool(_soundKey) ?? true;
      hapticsEnabled.value = prefs.getBool(_hapticsKey) ?? true;
    } catch (_) {}
  }

  Future<void> setSoundEnabled(bool enabled) async {
    soundEnabled.value = enabled;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_soundKey, enabled);
    } catch (_) {}
    if (enabled) unawaited(_playAsset('sounds/notify.wav', volume: 0.7));
  }

  Future<void> setHapticsEnabled(bool enabled) async {
    hapticsEnabled.value = enabled;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_hapticsKey, enabled);
    } catch (_) {}
    if (enabled) unawaited(HapticFeedback.lightImpact());
  }

  Future<AudioPlayer?> _ensurePlayer() async {
    if (kIsWeb) return null;
    if (_audioReady && _player != null) return _player;
    try {
      final player = _player ?? AudioPlayer(playerId: 'journeygo_sfx');
      await player.setReleaseMode(ReleaseMode.stop);
      // Dùng mediaPlayer (tránh SoundPool lowLatency hay rớt âm lần đầu trên Android)
      // và kênh media để phát rõ ngay cả khi điện thoại bật chế độ rung/im lặng chuông.
      await player.setPlayerMode(PlayerMode.mediaPlayer);
      await player.setAudioContext(
        AudioContext(
          android: const AudioContextAndroid(
            isSpeakerphoneOn: false,
            stayAwake: false,
            contentType: AndroidContentType.sonification,
            usageType: AndroidUsageType.media,
            audioFocus: AndroidAudioFocus.none,
          ),
          iOS: AudioContextIOS(
            category: AVAudioSessionCategory.playback,
            options: const {AVAudioSessionOptions.mixWithOthers},
          ),
        ),
      );
      _player = player;
      _audioReady = true;
      return player;
    } catch (e) {
      debugPrint('ExperienceFeedback audio init skipped: $e');
      return null;
    }
  }

  Future<void> _playAsset(String assetPath, {double volume = 1.0}) async {
    if (!soundEnabled.value) return;
    try {
      final player = await _ensurePlayer();
      if (player == null) return;
      await player.play(AssetSource(assetPath), volume: volume);
    } catch (e) {
      debugPrint('ExperienceFeedback play skipped ($assetPath): $e');
    }
  }

  Future<void> _pulse(List<(Future<void> Function(), int)> pattern) async {
    if (!hapticsEnabled.value) return;
    try {
      for (final step in pattern) {
        if (step.$2 > 0) await Future.delayed(Duration(milliseconds: step.$2));
        await step.$1();
      }
    } catch (_) {}
  }

  // ── Các mốc sự kiện ─────────────────────────────────────────────────────────

  /// Nhận thông báo mới trong app / tin nhắn mới.
  void onNotification() {
    unawaited(_playAsset('sounds/notify.wav', volume: 1.0));
    unawaited(_pulse([
      (HapticFeedback.mediumImpact, 0),
      (HapticFeedback.lightImpact, 110),
    ]));
  }

  /// Check-in điểm đến hoặc quét QR mở khóa thành công.
  void onCheckIn() {
    unawaited(_playAsset('sounds/checkin.wav', volume: 1.0));
    unawaited(_pulse([
      (HapticFeedback.mediumImpact, 0),
    ]));
  }

  /// Trả lời đúng câu đố / nhận điểm thưởng.
  void onCorrect() {
    unawaited(_playAsset('sounds/correct.wav', volume: 1.0));
    unawaited(_pulse([
      (HapticFeedback.lightImpact, 0),
      (HapticFeedback.mediumImpact, 90),
    ]));
  }

  /// Trả lời chưa đúng.
  void onWrong() {
    unawaited(_playAsset('sounds/wrong.wav', volume: 1.0));
    unawaited(_pulse([
      (HapticFeedback.heavyImpact, 0),
    ]));
  }

  /// Hết giờ đếm ngược hoạt động thực địa / hoàn thành trạm / hoàn thành hành trình / mở huy hiệu.
  void onComplete() {
    unawaited(_playAsset('sounds/complete.wav', volume: 1.0));
    unawaited(_pulse([
      (HapticFeedback.mediumImpact, 0),
      (HapticFeedback.mediumImpact, 120),
      (HapticFeedback.heavyImpact, 140),
    ]));
  }
}
