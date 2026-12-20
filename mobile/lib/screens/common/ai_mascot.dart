import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../core/constants/app_colors.dart';

/// Bảng màu Hướng dẫn viên AI — đồng bộ hoàn toàn với nhận diện xanh ngọc di sản & trung tính của JourneyGo.
abstract final class AiPalette {
  static const indigo = AppCultureColors.heritageJade;
  static const violet = AppCultureColors.jadeDark;
  static const pink = AppCultureColors.brand;
  static const ink = AppCultureColors.textDark;
  static const soft = AppCultureColors.jadeLight;
  static const softer = Color(0xFFF3FAF9);
  static const line = AppCultureColors.border;

  static const gradient = LinearGradient(
    colors: AppCultureColors.brandGradient,
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

/// Linh vật robot AI JourneyGo: nền xanh ngọc di sản, nhấp nhô nhẹ, chớp mắt, ăng-ten nhấp nháy
/// và (tuỳ chọn) vòng sáng lan ra định kỳ để du khách dễ nhận diện ngay là trợ lý AI.
/// Đặt [animated] = false để đứng yên (dùng bên cạnh các tin nhắn cũ).
class AiMascot extends StatefulWidget {
  final double size;
  final bool animated;

  /// Vòng sáng lan ra quanh linh vật (gây chú ý trên Trang chủ & màn chào).
  final bool pulseRing;

  /// Viền trắng mảnh bên ngoài (giúp nổi bật khi đặt trên nền ảnh banner).
  final bool showBorder;

  const AiMascot({
    super.key,
    this.size = 46,
    this.animated = true,
    this.pulseRing = false,
    this.showBorder = false,
  });

  @override
  State<AiMascot> createState() => _AiMascotState();
}

class _AiMascotState extends State<AiMascot> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 3200),
  );

  @override
  void initState() {
    super.initState();
    if (widget.animated) _c.repeat();
  }

  @override
  void didUpdateWidget(AiMascot old) {
    super.didUpdateWidget(old);
    if (widget.animated && !_c.isAnimating) {
      _c.repeat();
    } else if (!widget.animated && _c.isAnimating) {
      _c.stop();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.size;
    return SizedBox(
      width: s,
      height: s,
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, _) {
          final t = widget.animated ? _c.value : 0.0;
          // Nhấp nhô lên xuống nhẹ nhàng + nghiêng đầu rất nhẹ
          final bob = math.sin(t * 2 * math.pi * 2) * s * 0.04;
          final tilt = math.sin(t * 2 * math.pi) * 0.055;
          // Vòng sáng: lan ra trong 45% đầu chu kỳ rồi mờ dần
          final ring = t < 0.45 ? t / 0.45 : null;
          return Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.center,
            children: [
              if (widget.pulseRing && ring != null)
                Transform.scale(
                  scale: 1 + ring * 0.36,
                  child: Container(
                    width: s,
                    height: s,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: AppCultureColors.brand.withValues(alpha: (1 - ring) * 0.55),
                        width: 2.2,
                      ),
                    ),
                  ),
                ),
              Container(
                width: s,
                height: s,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: AiPalette.gradient,
                  border: widget.showBorder
                      ? Border.all(color: Colors.white.withValues(alpha: 0.9), width: 1.6)
                      : null,
                  boxShadow: [
                    BoxShadow(
                      color: AppCultureColors.heritageJade.withValues(alpha: 0.34),
                      blurRadius: s * 0.3,
                      offset: Offset(0, s * 0.1),
                    ),
                  ],
                ),
                child: Transform.translate(
                  offset: Offset(0, bob),
                  child: Transform.rotate(
                    angle: tilt,
                    child: CustomPaint(painter: _BotFacePainter(t: t)),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Mặt robot thân thiện: đầu trắng bo tròn, ăng-ten vàng nhấp nháy, hai mắt chớp, miệng cười.
class _BotFacePainter extends CustomPainter {
  final double t;
  const _BotFacePainter({required this.t});

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final c = Offset(w / 2, size.height / 2 + w * 0.05);

    // Ăng-ten + đèn vàng (nhấp nháy)
    final antennaTop = Offset(w / 2, c.dy - w * 0.36);
    canvas.drawLine(
      Offset(w / 2, c.dy - w * 0.22),
      antennaTop,
      Paint()
        ..color = Colors.white
        ..strokeWidth = w * 0.045
        ..strokeCap = StrokeCap.round,
    );
    final glow = 0.55 + 0.45 * math.sin(t * 2 * math.pi * 3).abs();
    canvas.drawCircle(antennaTop, w * 0.095, Paint()..color = const Color(0xFFFDE68A).withValues(alpha: glow * 0.5));
    canvas.drawCircle(antennaTop, w * 0.058, Paint()..color = const Color(0xFFFACC15));

    // Tai hai bên
    final ear = Paint()..color = Colors.white.withValues(alpha: 0.92);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromCenter(center: Offset(c.dx - w * 0.33, c.dy), width: w * 0.08, height: w * 0.16),
        Radius.circular(w * 0.04),
      ),
      ear,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromCenter(center: Offset(c.dx + w * 0.33, c.dy), width: w * 0.08, height: w * 0.16),
        Radius.circular(w * 0.04),
      ),
      ear,
    );

    // Đầu
    final head = RRect.fromRectAndRadius(
      Rect.fromCenter(center: c, width: w * 0.58, height: w * 0.44),
      Radius.circular(w * 0.16),
    );
    canvas.drawRRect(head, Paint()..color = Colors.white);

    // Màn hình mặt (xanh ngọc đậm đồng bộ)
    final face = RRect.fromRectAndRadius(
      Rect.fromCenter(center: c, width: w * 0.46, height: w * 0.31),
      Radius.circular(w * 0.11),
    );
    canvas.drawRRect(face, Paint()..color = const Color(0xFF083344));

    // Mắt: chớp tự nhiên ở cuối chu kỳ
    final blink = (t > 0.86 && t < 0.91) ? 0.15 : 1.0;
    final eye = Paint()..color = const Color(0xFF5EEAD4);
    for (final dx in [-0.1, 0.1]) {
      canvas.drawOval(
        Rect.fromCenter(
          center: Offset(c.dx + w * dx, c.dy - w * 0.02),
          width: w * 0.075,
          height: w * 0.1 * blink,
        ),
        eye,
      );
    }

    // Miệng cười
    canvas.drawArc(
      Rect.fromCenter(center: Offset(c.dx, c.dy + w * 0.045), width: w * 0.12, height: w * 0.07),
      0.15 * math.pi,
      0.7 * math.pi,
      false,
      Paint()
        ..color = const Color(0xFF5EEAD4)
        ..style = PaintingStyle.stroke
        ..strokeWidth = w * 0.025
        ..strokeCap = StrokeCap.round,
    );

    // Má cam đào ấm nhẹ
    final cheek = Paint()..color = const Color(0xFFFDBA74).withValues(alpha: 0.85);
    canvas.drawCircle(Offset(c.dx - w * 0.17, c.dy + w * 0.06), w * 0.028, cheek);
    canvas.drawCircle(Offset(c.dx + w * 0.17, c.dy + w * 0.06), w * 0.028, cheek);
  }

  @override
  bool shouldRepaint(_BotFacePainter old) => old.t != t;
}

/// Ba chấm nhảy "đang soạn câu trả lời".
class AiTypingDots extends StatefulWidget {
  final Color color;
  const AiTypingDots({super.key, this.color = AiPalette.indigo});

  @override
  State<AiTypingDots> createState() => _AiTypingDotsState();
}

class _AiTypingDotsState extends State<AiTypingDots> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100))
    ..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < 3; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Transform.translate(
              offset: Offset(0, -3 * math.max(0, math.sin((_c.value - i * 0.15) * 2 * math.pi))),
              child: Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(
                  color: widget.color.withValues(alpha: 0.5 + 0.5 * math.max(0, math.sin((_c.value - i * 0.15) * 2 * math.pi))),
                  shape: BoxShape.circle,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
