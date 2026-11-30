import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/models/booking_model.dart';
import 'package:mobile/l10n/app_localizations.dart';
import 'package:mobile/core/models/tour_detail_model.dart';
import 'package:mobile/screens/tours/booking_group_sheet.dart';

/// Validate ngay sinh vs khoang tuoi cua loai khach o form DAT TOUR (mobile).
///
/// Gan voi man gui yeu cau doi hanh khach: ngay sinh phai khop khoang tuoi cua
/// loai khach da chon (tinh tai NGAY TRAI NGHIEM) ⇒ bao loi do + chan xac nhan.
void main() {
  const experienceDate = '2026-12-07';

  TourDetailModel detail() => const TourDetailModel(
        id: 7,
        title: 'Hoi An co trong hai ngay',
        wizardTour: false,
        price: 1500000,
      );

  Future<void> openSheet(WidgetTester tester) async {
    tester.view.physicalSize = const Size(400 * 3, 900 * 3);
    tester.view.devicePixelRatio = 3.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(MaterialApp(
      locale: const Locale('vi'),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: Scaffold(
        body: Builder(
          builder: (ctx) => ElevatedButton(
            onPressed: () => showBookingGroupSheet(
              context: ctx,
              detail: detail(),
              experienceDate: experienceDate,
              remainingSlots: 5,
              accountEmail: 'khach@example.com',
            ),
            child: const Text('open'),
          ),
        ),
      ),
    ));

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    // Mở accordion hành khách đầu tiên để hiện ô nhập.
    await tester.tap(find.text('Hành khách 1'));
    await tester.pumpAndSettle();
  }

  group('GuestType — khoang tuoi', () {
    test('tuoi khớp loai khach', () {
      expect(GuestType.ageMatches(GuestType.adult, 12), isTrue);
      expect(GuestType.ageMatches(GuestType.adult, 30), isTrue);
      expect(GuestType.ageMatches(GuestType.adult, 11), isFalse);
      expect(GuestType.ageMatches(GuestType.child, 5), isTrue);
      expect(GuestType.ageMatches(GuestType.child, 11), isTrue);
      expect(GuestType.ageMatches(GuestType.child, 12), isFalse);
      expect(GuestType.ageMatches(GuestType.child, 4), isFalse);
      expect(GuestType.ageMatches(GuestType.toddler, 2), isTrue);
      expect(GuestType.ageMatches(GuestType.toddler, 4), isTrue);
      expect(GuestType.ageMatches(GuestType.toddler, 5), isFalse);
      expect(GuestType.ageMatches(GuestType.infant, 0), isTrue);
      expect(GuestType.ageMatches(GuestType.infant, 1), isTrue);
      expect(GuestType.ageMatches(GuestType.infant, 2), isFalse);
    });

    test('suy ra loai khach tu tuoi', () {
      expect(GuestType.forAge(30), GuestType.adult);
      expect(GuestType.forAge(12), GuestType.adult);
      expect(GuestType.forAge(8), GuestType.child);
      expect(GuestType.forAge(3), GuestType.toddler);
      expect(GuestType.forAge(1), GuestType.infant);
      expect(GuestType.forAge(0), GuestType.infant);
      expect(GuestType.forAge(-1), isNull);
    });
  });

  group('parse/format ngay sinh', () {
    test('dd/MM/yyyy <-> ISO', () {
      expect(parseBirthDateInput('05/12/1996'), '1996-12-05');
      expect(formatBirthDateForInput('1996-12-05'), '05/12/1996');
      expect(parseBirthDateInput('31/02/2024'), '');
      expect(parseBirthDateInput('12/05'), '');
    });
  });

  group('Form dat tour — validate ngay sinh', () {
    testWidgets('ngay sinh nghia nguoi lon o nhom "Nguoi lon" => hop le',
        (tester) async {
      await openSheet(tester);

      await tester.enterText(find.widgetWithText(TextField, 'Ngày sinh *'),
          '05/12/1996');
      await tester.pumpAndSettle();

      // Không có lỗi tuổi (người lớn 30 tuổi ở ngày 07/12/2026).
      expect(find.textContaining('phải'), findsNothing);
    });

    testWidgets('ngay sinh nghia tre em o nhom "Nguoi lon" => bao loi tuoi',
        (tester) async {
      await openSheet(tester);

      // 08/12/2018 => 8 tuổi tại 07/12/2026 ⇒ KHÔNG phải người lớn.
      await tester.enterText(
          find.widgetWithText(TextField, 'Ngày sinh *'), '08/12/2018');
      await tester.pumpAndSettle();

      expect(find.textContaining('phải'), findsOneWidget);
    });

    testWidgets('ngay sinh khong ton tai => bao loi ngay sinh khong hop le',
        (tester) async {
      await openSheet(tester);

      await tester.enterText(
          find.widgetWithText(TextField, 'Ngày sinh *'), '31/02/1996');
      await tester.pumpAndSettle();

      expect(find.text('Ngày sinh không hợp lệ.'), findsWidgets);
    });
  });
}
