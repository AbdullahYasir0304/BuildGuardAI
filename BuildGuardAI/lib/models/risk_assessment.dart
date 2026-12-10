import 'package:intl/intl.dart';

class ProjectRisk {
  final String category, level, title, why, action;
  const ProjectRisk(
      this.category, this.level, this.title, this.why, this.action);
}

/// Schedule and budget are checked here, so a basic report works offline.
/// When the backend is reachable, Gemini adds the weather risk and rewrites
/// the advice ([withAi]); the schedule/budget levels always stay ours.
class RiskAssessment {
  static const stages = [
    'Excavation / Foundation',
    'Grey Structure',
    'Plaster',
    'Electrical / Plumbing',
    'Flooring / Tiles',
    'Painting',
    'Finishing',
  ];
  static const levels = ['High', 'Medium', 'Low', 'Unknown'];

  final String name, city, stage;
  final DateTime start, completion, assessedAt;
  final double progress, budget, spent;

  /// Workers on site; null for reports saved before this field existed.
  final int? workers;

  /// Gemini's one-line summary; null for a basic (offline) report.
  final String? summary;
  final List<ProjectRisk>? _stored;
  late final List<ProjectRisk> risks = _stored ?? _localRisks();

  RiskAssessment(
      {required this.name,
      required this.city,
      required this.stage,
      required this.start,
      required this.completion,
      required this.progress,
      required this.budget,
      required this.spent,
      this.workers,
      DateTime? assessedAt,
      this.summary,
      List<ProjectRisk>? risks})
      : assessedAt = assessedAt ?? DateTime.now(),
        _stored = risks;

  bool get isAi => summary != null;

  String get level => levels
      .firstWhere((l) => l == 'Unknown' || risks.any((r) => r.level == l));

  int get _totalDays => completion.difference(start).inDays;
  int get _elapsedDays => assessedAt.difference(start).inDays;

  double get expectedProgress => _totalDays <= 0
      ? 100
      : (_elapsedDays / _totalDays * 100).clamp(0, 100).toDouble();

  /// Finish date if the current pace continues.
  DateTime? get projectedFinish => progress <= 0 || _elapsedDays <= 0
      ? null
      : start.add(Duration(days: (_elapsedDays * 100 / progress).round()));

  /// Crew needed to hit the deadline, scaling today's crew by required/current pace.
  /// ponytail: assumes output scales linearly with workers; breaks down past ~2x crew.
  int? get workersNeeded {
    final w = workers, daysLeft = completion.difference(assessedAt).inDays;
    if (w == null || w <= 0 || progress <= 0 || progress >= 100) return null;
    if (_elapsedDays <= 0 || daysLeft <= 0) return null;
    final paceNow = progress / _elapsedDays,
        paceNeeded = (100 - progress) / daysLeft;
    return (w * paceNeeded / paceNow).ceil();
  }

  /// Earned-value estimate: total cost if spending keeps pace with progress.
  double? get projectedCost => progress <= 0 ? null : spent * 100 / progress;

  List<ProjectRisk> _localRisks() {
    final date = DateFormat('d MMM yyyy');
    final behind = expectedProgress - progress;
    final finish = projectedFinish;
    final late = assessedAt.isAfter(completion);
    final ProjectRisk schedule;
    if (progress >= 100) {
      schedule = const ProjectRisk('Schedule', 'Low', 'Construction complete',
          'Progress is at 100%.', 'No schedule action needed.');
    } else if (_elapsedDays < 0) {
      schedule = ProjectRisk(
          'Schedule',
          'Low',
          'Not started yet',
          'Work starts on ${date.format(start)}.',
          'Confirm workers and materials before the start date.');
    } else {
      final level = late || behind > 20
          ? 'High'
          : behind > 10
              ? 'Medium'
              : 'Low';
      schedule = ProjectRisk(
          'Schedule',
          level,
          late
              ? 'Deadline has passed'
              : level == 'Low'
                  ? 'On schedule'
                  : '${behind.round()}% behind schedule',
          'By today you should be about ${expectedProgress.round()}% done; '
              'you are at ${progress.round()}%.'
              '${finish == null ? '' : ' At this pace you finish around ${date.format(finish)}.'}',
          level == 'Low'
              ? 'Keep tracking progress every week.'
              : 'Re-plan the remaining work and add workers to the slowest tasks.');
    }

    final used = (spent / budget * 100).round();
    final cost = projectedCost;
    final over = cost == null ? null : cost / budget - 1;
    final budgetLevel = spent > budget || (over ?? 0) > .25
        ? 'High'
        : over == null
            ? 'Unknown'
            : over > .10
                ? 'Medium'
                : 'Low';
    final budgetRisk = ProjectRisk(
        'Budget',
        budgetLevel,
        switch (budgetLevel) {
          'Unknown' => 'Not enough data yet',
          'Low' => 'Budget on track',
          _ => spent > budget
              ? 'Budget already exceeded'
              : 'Likely ${(over! * 100).round()}% over budget',
        },
        cost == null
            ? 'You have used $used% of the budget; progress is 0%, '
                'so the final cost can\'t be projected yet.'
            : 'You have used $used% of the budget and finished '
                '${progress.round()}% of the work. At this rate the project '
                'needs ${(cost / budget * 100).round()}% of the budget.',
        budgetLevel == 'Low' || budgetLevel == 'Unknown'
            ? 'Keep recording expenses as work progresses.'
            : 'Make a cost-to-complete estimate and cut or delay non-essential spending.');

    final need = workersNeeded, crew = workers;
    return [
      schedule,
      budgetRisk,
      // Local only: Gemini has no Workforce category, so this survives withAi.
      if (need != null && crew != null)
        ProjectRisk(
            'Workforce',
            need > 2 * crew
                ? 'High'
                : need > crew
                    ? 'Medium'
                    : 'Low',
            need > crew
                ? 'Need about $need workers (you have $crew)'
                : 'Crew of $crew is enough',
            'At the pace so far, about $need workers finish the remaining '
                '${(100 - progress).round()}% by ${date.format(completion)}.',
            need > 2 * crew
                ? 'More workers alone won\'t recover this; extend the deadline or cut scope.'
                : need > crew
                    ? 'Add about ${need - crew} workers, starting with the slowest tasks.'
                    : 'Keep the current crew.'),
      const ProjectRisk(
          'Weather',
          'Unknown',
          'Weather not checked',
          'The weather check needs the BuildGuard server.',
          'Retry when the server is reachable.'),
    ];
  }

  /// Sent to the backend; Gemini writes the report from these facts only.
  Map<String, dynamic> get facts {
    final iso = DateFormat('yyyy-MM-dd');
    final finish = projectedFinish, cost = projectedCost;
    return {
      'project': name,
      'city': city,
      'stage': stage,
      'today': iso.format(assessedAt),
      'schedule': {
        'level': risks[0].level,
        'start': iso.format(start),
        'deadline': iso.format(completion),
        'progress_percent': progress.round(),
        'expected_progress_percent': expectedProgress.round(),
        if (finish != null) 'projected_finish': iso.format(finish),
        if (workers != null) 'workers_on_site': workers,
        if (workersNeeded != null) 'workers_needed_for_deadline': workersNeeded,
      },
      'budget': {
        'level': risks[1].level,
        'budget_used_percent': (spent / budget * 100).round(),
        if (cost != null)
          'projected_cost_percent_of_budget': (cost / budget * 100).round(),
      },
    };
  }

  /// Merges Gemini's report; local schedule/budget levels win.
  RiskAssessment withAi(Map<String, dynamic> json) {
    final ai = {
      for (final r in (json['risks'] as List? ?? const []).whereType<Map>())
        r['category']: r
    };
    return RiskAssessment(
        name: name,
        city: city,
        stage: stage,
        start: start,
        completion: completion,
        progress: progress,
        budget: budget,
        spent: spent,
        workers: workers,
        assessedAt: assessedAt,
        summary: '${json['summary'] ?? ''}',
        risks: [
          for (final local in risks)
            if (ai[local.category] case final Map r)
              ProjectRisk(
                  local.category,
                  local.category == 'Weather' && levels.contains(r['level'])
                      ? r['level'] as String
                      : local.level,
                  '${r['title']}',
                  '${r['why']}',
                  '${r['action']}')
            else
              local
        ]);
  }
}
