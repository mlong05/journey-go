import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/models/tour_journey_model.dart';
import 'package:mobile/l10n/locale_controller.dart';
import 'package:mobile/screens/journey/activity_timer_bubble.dart';
import 'package:mobile/screens/journey/activity_timer_store.dart';
import 'package:mobile/screens/journey/stop_experience_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

Widget _wrapWithApp(Widget child, {GlobalKey<NavigatorState>? navigatorKey}) {
  final navKey = navigatorKey ?? GlobalKey<NavigatorState>();
  return MaterialApp(
    locale: const Locale('vi'),
    supportedLocales: AppLocalizations.supportedLocales,
    localizationsDelegates: const [
      AppLocalizations.delegate,
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    navigatorKey: navKey,
    builder: (context, inner) => ActivityTimerBubbleHost(
      navigatorKey: navKey,
      child: inner ?? const SizedBox.shrink(),
    ),
    home: child,
  );
}

JourneyDestination _sampleDestination() => JourneyDestination.fromJson({
      'destinationId': 3,
      'name': 'Cố đô Hoa Lư (Đền Vua Đinh – Vua Lê)',
      'stopOrder': 3,
      'checkedIn': true,
      'tasks': [
        {
          'taskId': 42,
          'name': 'Chiêm ngưỡng Long sàng đá trước Bái đường Đền Vua Đinh',
          'type': 'QR_SCAN',
          'status': 'OPEN',
          'pointsEarned': 0,
          'attempts': 0,
          'requiresLocation': true,
          'qrRequired': true,
        },
      ],
    });

void main() {
  setUp(() {
    LocaleController.instance.value = const Locale('vi');
    ActiveActivityTimer.instance.current.value = null;
    ActiveActivityTimer.instance.openTaskId.value = null;
    ActiveActivityTimer.instance.bubbleHidden.value = false;
  });

  tearDown(() {
    ActiveActivityTimer.instance.current.value = null;
    ActiveActivityTimer.instance.openTaskId.value = null;
    ActiveActivityTimer.instance.bubbleHidden.value = false;
  });

  testWidgets('ActivityTimerBubbleHost hiện bong bóng trên màn khác và ẩn khi ở đúng màn nhiệm vụ', (tester) async {
    await tester.pumpWidget(_wrapWithApp(const Scaffold(body: Center(child: Text('Diễn đàn')))));
    await tester.pump();

    ActiveActivityTimer.instance.current.value = ActiveActivity(
      journeyId: 10,
      taskId: 42,
      destinationId: 3,
      taskName: 'Chiêm ngưỡng Long sàng đá',
      destinationName: 'Cố đô Hoa Lư',
      endsAt: DateTime.now().add(const Duration(seconds: 114)),
      totalSeconds: 120,
    );
    await tester.pump();

    // Đang ở màn Diễn đàn (openTaskId == null) ⇒ bong bóng nổi phải hiện
    expect(find.text('Chiêm ngưỡng Long sàng đá'), findsOneWidget);

    // Mở đúng màn nhiệm vụ 42 ⇒ bong bóng ẩn
    ActiveActivityTimer.instance.openTaskId.value = 42;
    await tester.pump();
    expect(find.text('Chiêm ngưỡng Long sàng đá'), findsNothing);

    // Rời màn nhiệm vụ ⇒ bong bóng hiện lại ngay lập tức
    ActiveActivityTimer.instance.openTaskId.value = null;
    await tester.pump();
    expect(find.text('Chiêm ngưỡng Long sàng đá'), findsOneWidget);
  });

  testWidgets('StopExperienceScreen hiện "Đang thực hiện · mm:ss" + "Tiếp tục" và "Hết giờ · Chờ quét QR" + "Quét QR"',
      (tester) async {
    await tester.pumpWidget(
      _wrapWithApp(
        StopExperienceScreen(journeyId: 10, destination: _sampleDestination()),
      ),
    );
    await tester.pump();

    // Chưa bắt đầu ⇒ "Chưa làm" + "Bắt đầu"
    expect(find.text('Chưa làm'), findsOneWidget);
    expect(find.text('Bắt đầu'), findsOneWidget);

    // Đang đếm ngược ⇒ "Đang thực hiện · ..." + "Tiếp tục"
    ActiveActivityTimer.instance.current.value = ActiveActivity(
      journeyId: 10,
      taskId: 42,
      destinationId: 3,
      taskName: 'Chiêm ngưỡng Long sàng đá trước Bái đường Đền Vua Đinh',
      destinationName: 'Cố đô Hoa Lư (Đền Vua Đinh – Vua Lê)',
      endsAt: DateTime.now().add(const Duration(seconds: 95)),
      totalSeconds: 120,
    );
    await tester.pump();

    expect(find.textContaining('Đang thực hiện · '), findsOneWidget);
    expect(find.text('Tiếp tục'), findsOneWidget);
    expect(find.text('Bắt đầu'), findsNothing);

    // Hết giờ ⇒ "Hết giờ · Chờ quét QR" + "Quét QR"
    ActiveActivityTimer.instance.current.value = ActiveActivity(
      journeyId: 10,
      taskId: 42,
      destinationId: 3,
      taskName: 'Chiêm ngưỡng Long sàng đá trước Bái đường Đền Vua Đinh',
      destinationName: 'Cố đô Hoa Lư (Đền Vua Đinh – Vua Lê)',
      endsAt: DateTime.now().subtract(const Duration(seconds: 2)),
      totalSeconds: 120,
    );
    await tester.pump();

    expect(find.text('Hết giờ · Chờ quét QR'), findsOneWidget);
    expect(find.text('Quét QR'), findsOneWidget);
  });

  test('ActivityTimerStore giữ mã QR theo trạm và TaskContent.withProgress cập nhật số lượt còn lại', () async {
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await ActivityTimerStore.saveQr(
      journeyId: 10,
      taskId: 42,
      questionIndex: 0,
      qrValue: 'JGE-3007AB143B1C458B',
    );
    expect(
      await ActivityTimerStore.loadQr(journeyId: 10, taskId: 42, questionIndex: 0),
      'JGE-3007AB143B1C458B',
    );
    // Đổi sang trạm khác thì QR cũ không còn hiệu lực
    expect(
      await ActivityTimerStore.loadQr(journeyId: 10, taskId: 42, questionIndex: 1),
      isNull,
    );

    await ActivityTimerStore.saveQr(
      journeyId: 10,
      taskId: 42,
      questionIndex: 0,
      qrValue: 'JGE-3007AB143B1C458B',
    );
    await ActivityTimerStore.clear(journeyId: 10, taskId: 42);
    expect(
      await ActivityTimerStore.loadQr(journeyId: 10, taskId: 42, questionIndex: 0),
      isNull,
    );

    final content = TaskContent.fromJson({
      'taskId': 42,
      'taskName': 'Thả hoa đăng',
      'taskType': 'QR_SCAN',
      'attempts': 0,
      'maxAttempts': 3,
      'attemptsRemaining': 3,
      'unlocked': true,
      'qrRequired': true,
    });
    final afterWrong = content.withProgress(attempts: 1, attemptsRemaining: 2, status: 'IN_PROGRESS');
    expect(afterWrong.attempts, 1);
    expect(afterWrong.attemptsRemaining, 2);
    expect(afterWrong.unlocked, isTrue);
    expect(afterWrong.qrRequired, isTrue);
  });
}
