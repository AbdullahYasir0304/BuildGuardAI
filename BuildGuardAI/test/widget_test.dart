import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:buildguard_ai/main.dart';
import 'package:buildguard_ai/screens/home_shell.dart';
import 'package:buildguard_ai/screens/risk_management_tab.dart';
import 'package:buildguard_ai/state/app_state.dart';
import 'package:buildguard_ai/theme/app_theme.dart';
import 'package:provider/provider.dart';

void main() {
  testWidgets('Risk form falls back to a saved basic report without the server',
      (tester) async {
    tester.view.physicalSize = const Size(430, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final state = AppState();
    await tester.pumpWidget(ChangeNotifierProvider.value(
        value: state,
        child: MaterialApp(
            theme: AppTheme.light,
            home: const Scaffold(body: RiskManagementTab()))));

    Future<void> fill(String label, String value) async {
      final target = find.byWidgetPredicate(
          (w) => w is TextField && w.decoration?.labelText == label);
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.enterText(target, value);
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
    }

    for (final item in {
      'Project Name': 'Test House',
      'City': 'Lahore',
      'Budget (PKR)': '8500000',
      'Spent So Far (PKR)': '6100000',
    }.entries) {
      await fill(item.key, item.value);
    }
    Future<void> date(String label, String value) async {
      final target = find
          .ancestor(of: find.text(label), matching: find.byType(InkWell))
          .first;
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      await tester.tap(target);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Switch to input'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, value);
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
    }

    await date('Start Date', '06/01/2026');
    await date('Expected Completion', '02/28/2027');
    expect(find.textContaining('By today you should be about'), findsOneWidget);
    await tester.ensureVisible(find.text('Check Risks'));
    await tester.pumpAndSettle();
    // Tests block real HTTP, so the backend call fails and the local check is used.
    await tester.runAsync(() async {
      await tester.tap(find.text('Check Risks'));
      for (var i = 0;
          i < 50 && find.byType(RiskReportView).evaluate().isEmpty;
          i++) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
        await tester.pump();
      }
    });
    await tester.pumpAndSettle();
    expect(find.byType(RiskReportView), findsOneWidget);
    expect(find.textContaining('Basic check'), findsOneWidget);
    expect(find.text('Retry AI report'), findsOneWidget);
    expect(state.riskReports.single.name, 'Test House');
    expect(state.riskReports.single.isAi, isFalse);
    expect(state.riskReports.single.risks.map((r) => r.category),
        ['Schedule', 'Budget', 'Weather']);
    await tester.scrollUntilVisible(find.text('Download Report as PDF'), 400,
        scrollable: find
            .descendant(
                of: find.byType(RiskReportView),
                matching: find.byType(Scrollable))
            .first);
    await tester.pumpAndSettle();
    expect(find.text('Download Report as PDF'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Landing fits a narrow phone and Login opens the form',
      (tester) async {
    tester.view.physicalSize = const Size(320, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const BuildGuardApp());
    expect(find.text('Our Core Features'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Login').first);
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsNWidgets(2));
  });

  testWidgets('Home opens Risk, validates empty input, and retains tab state',
      (tester) async {
    await tester.pumpWidget(ChangeNotifierProvider(
        create: (_) => AppState(),
        child: MaterialApp(theme: AppTheme.light, home: const HomeShell())));
    expect(find.text('Welcome Back!'), findsOneWidget);
    await tester.ensureVisible(find.text('Open Risk Management'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Open Risk Management'));
    await tester.pumpAndSettle();
    expect(find.text('Risk Check'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).first, 'My house');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Check Risks'), 300,
        scrollable: find
            .descendant(
                of: find.byType(RiskManagementTab),
                matching: find.byType(Scrollable))
            .first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check Risks'));
    await tester.pumpAndSettle();
    expect(find.text('Required'), findsWidgets);
    expect(find.byType(RiskReportView), findsNothing);
    await tester.tap(find.text('Home').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Risk').last);
    await tester.pumpAndSettle();
    expect(
        find.byWidgetPredicate(
            (w) => w is TextFormField && w.controller?.text == 'My house'),
        findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Risk form renders at phone width', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(ChangeNotifierProvider(
        create: (_) => AppState(),
        child: MaterialApp(
            theme: AppTheme.light,
            home: const Scaffold(body: RiskManagementTab()))));
    expect(find.text('Risk Check'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
