import 'package:flutter_test/flutter_test.dart';
import 'package:buildguard_ai/models/risk_assessment.dart';

// 1 Jun 2026 → 28 Feb 2027 (272 days); checked 16 Nov 2026 (day 168),
// so about 62% of the time has passed.
RiskAssessment assess(
        {double progress = 35, double spent = 6100000, DateTime? assessedAt}) =>
    RiskAssessment(
        name: 'Green Residency House',
        city: 'Lahore',
        stage: 'Grey Structure',
        start: DateTime(2026, 6),
        completion: DateTime(2027, 2, 28),
        progress: progress,
        budget: 8500000,
        spent: spent,
        assessedAt: assessedAt ?? DateTime(2026, 11, 16));

List<String> levels(RiskAssessment r) => r.risks.map((r) => r.level).toList();

void main() {
  test('Behind schedule and overspending are High; weather needs the server',
      () {
    final r = assess();
    expect(levels(r), ['High', 'High', 'Unknown']);
    expect(r.level, 'High');
    expect(r.expectedProgress.round(), 62);
    expect(r.risks[0].why, contains('about 62% done'));
    expect(r.risks[1].why, contains('used 72% of the budget'));
    expect(r.risks[1].why, contains('needs 205% of the budget'));
    expect(r.isAi, isFalse);
  });

  test('On-track project is Low', () {
    final r = assess(progress: 62, spent: 5000000);
    expect(levels(r), ['Low', 'Low', 'Unknown']);
    expect(r.level, 'Low');
  });

  test('Thresholds: 10-20% behind and 10-25% over are Medium', () {
    // 50% done vs 62% expected; 4.9M/50% = 9.8M, 15% over.
    expect(levels(assess(progress: 50, spent: 4900000)).take(2),
        ['Medium', 'Medium']);
  });

  test('Edge cases: no progress, overspent, not started, deadline passed', () {
    expect(assess(progress: 0, spent: 0).risks[1].level, 'Unknown');
    expect(assess(progress: 0, spent: 9000000).risks[1].level, 'High');
    expect(assess(assessedAt: DateTime(2026, 5)).risks[0].title,
        'Not started yet');
    final late = assess(progress: 90, assessedAt: DateTime(2027, 3, 10));
    expect(late.risks[0].level, 'High');
    expect(late.risks[0].title, 'Deadline has passed');
  });

  test('Gemini text is merged but local schedule/budget levels win', () {
    final local = assess(progress: 62, spent: 5000000);
    expect(local.facts['schedule']['level'], 'Low');
    expect(local.facts['budget']['projected_cost_percent_of_budget'], 95);
    final ai = local.withAi({
      'summary': 'Avoid pouring concrete on 4-6 Dec.',
      'risks': [
        {
          'category': 'Schedule',
          'level': 'High', // ignored: local level is Low
          'title': 'On track',
          'why': 'w',
          'action': 'a'
        },
        {
          'category': 'Weather',
          'level': 'High',
          'title': 'Rain on 4-6 Dec',
          'why': 'Rain during slab work.',
          'action': 'Pour on 2 Dec.'
        },
      ]
    });
    expect(ai.isAi, isTrue);
    expect(levels(ai), ['Low', 'Low', 'High']);
    expect(ai.risks[0].title, 'On track');
    expect(ai.risks[1].title, 'Budget on track'); // missing from AI: kept local
    expect(ai.risks[2].action, 'Pour on 2 Dec.');
    expect(ai.assessedAt, local.assessedAt);
  });

  test('Workers needed scales crew by required vs current pace', () {
    // 35% in 168 days; 65% left in 104 days → 10 × (0.625 / 0.208) ≈ 30.
    final r = RiskAssessment(
        name: 'X',
        city: 'Lahore',
        stage: 'Grey Structure',
        start: DateTime(2026, 6),
        completion: DateTime(2027, 2, 28),
        progress: 35,
        budget: 8500000,
        spent: 3000000,
        workers: 10,
        assessedAt: DateTime(2026, 11, 16));
    expect(r.workersNeeded, 30);
    final crew = r.risks.firstWhere((x) => x.category == 'Workforce');
    expect(crew.level, 'High');
    expect(crew.action, contains("won't recover"));
    expect(r.withAi({'summary': 's', 'risks': []}).risks, contains(crew));
    expect(r.facts['schedule']['workers_needed_for_deadline'], 30);
    expect(assess().workersNeeded, isNull); // no worker count given
  });
}
