import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/models/tour_journey_model.dart';
import 'package:mobile/l10n/app_localizations.dart';
import 'package:mobile/screens/journey/journey_summary_screen.dart';

void main() {
  testWidgets(
    'JourneySummaryScreen renders long tour title without RenderFlex overflow',
    (tester) async {
      final journey = TourJourney(
        id: 1,
        tourId: 10,
        bookingId: null,
        tourName: 'Đêm rằm Phố Hội: Chùa Cầu, Hội quán & hoa đăng sông Hoài',
        status: ProgressStatus.completed,
        currentOrder: 2,
        totalDestinations: 2,
        completionBonusPoints: 50,
        completionRank: CompletionRank.completed,
        startedAt: DateTime(2026, 11, 29, 22, 23),
        completedAt: DateTime(2026, 11, 29, 22, 45),
        destinations: const [
          JourneyDestination(
            destinationId: 1,
            name: 'Nhà cổ Tấn Ký',
            orderIndex: 1,
            experienceId: 1,
            status: ProgressStatus.completed,
            checkedIn: true,
            checkedInAt: null,
            badgeAwarded: true,
            tasksCompleted: 2,
            totalTasks: 2,
            tasks: [
              JourneyTask(
                taskId: 1,
                name: 'Câu đố văn hóa',
                type: 'QUIZ',
                orderIndex: 1,
                status: ProgressStatus.completed,
                pointsEarned: 20,
                attempts: 1,
                isCorrect: false,
              ),
              JourneyTask(
                taskId: 2,
                name: 'Trải nghiệm thực tế',
                type: 'EXPERIENCE',
                orderIndex: 2,
                status: ProgressStatus.completed,
                pointsEarned: 50,
                attempts: 1,
                isCorrect: true,
              ),
            ],
          ),
          JourneyDestination(
            destinationId: 2,
            name: 'Hội quán Phúc Kiến & Bến hoa đăng sông Hoài',
            orderIndex: 2,
            experienceId: 2,
            status: ProgressStatus.completed,
            checkedIn: true,
            checkedInAt: null,
            badgeAwarded: true,
            tasksCompleted: 2,
            totalTasks: 2,
            tasks: [
              JourneyTask(
                taskId: 3,
                name: 'Câu đố văn hóa',
                type: 'QUIZ',
                orderIndex: 1,
                status: ProgressStatus.completed,
                pointsEarned: 10,
                attempts: 1,
                isCorrect: true,
              ),
              JourneyTask(
                taskId: 4,
                name: 'Trải nghiệm thực tế',
                type: 'EXPERIENCE',
                orderIndex: 2,
                status: ProgressStatus.completed,
                pointsEarned: 50,
                attempts: 1,
                isCorrect: true,
              ),
            ],
          ),
        ],
      );

      await tester.binding.setSurfaceSize(const Size(360, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('vi'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(1.2)),
            child: JourneySummaryScreen(journey: journey),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 800));

      expect(tester.takeException(), isNull);
      expect(find.text('Hoàn thành hành trình'), findsOneWidget);
      await tester.scrollUntilVisible(find.textContaining('+50'), 200);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('+50'), findsWidgets);
    },
  );
}
