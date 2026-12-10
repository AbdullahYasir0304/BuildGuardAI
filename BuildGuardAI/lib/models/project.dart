import 'violation.dart';

enum RiskLevel { high, medium, low, pending }

class Project {
  final String id;
  final String name;
  final DateTime createdAt;
  String? floorPlanPath; // local only; re-attached after a Firestore reload
  final RiskLevel riskLevel;
  final List<Violation> violations;
  final String? riskSummary;
  final int? rulesPassed;
  final int? rulesFailed;
  final int? rulesUnknown;

  Project({
    required this.id,
    required this.name,
    required this.createdAt,
    this.floorPlanPath,
    this.riskLevel = RiskLevel.pending,
    this.violations = const [],
    this.riskSummary,
    this.rulesPassed,
    this.rulesFailed,
    this.rulesUnknown,
  });

  /// Maps the backend's `{analysis, compliance}` response.
  /// FAIL -> high, UNKNOWN (couldn't verify) -> medium, PASS -> low.
  factory Project.fromAnalysis({
    required String name,
    required String floorPlanPath,
    required Map<String, dynamic> json,
  }) {
    final compliance = json['compliance'] as Map;
    final summary =
        compliance['summary'] is Map ? compliance['summary'] as Map : const {};
    final results = compliance['results'] is List
        ? compliance['results'] as List
        : const [];
    final building =
        json['analysis'] is Map && json['analysis']['building'] is Map
            ? json['analysis']['building'] as Map
            : const {};

    final violations = <Violation>[];
    for (final r in results.whereType<Map>()) {
      final status = r['status'];
      if (status is! String) continue;
      final element = r['affected_element'];
      // Strings like "9 ft 6 in" already carry their unit.
      String withUnit(Object? v) =>
          v is num && r['unit'] != null ? '$v ${r['unit']}' : '$v';
      final source = r['source'] is Map ? r['source']['section'] : null;
      violations.add(Violation(
        title: [
          r['rule_name'] ?? r['rule_id'] ?? 'Rule',
          if (element != null) element
        ].join(' — '),
        description: [
          if (status == 'PASS') 'Passed.',
          if (status == 'NOT_APPLICABLE') 'Not applicable.',
          if (status == 'FAIL') 'Failed.',
          if (status == 'UNKNOWN') 'Could not be verified from the plan.',
          if (r['reason'] != null) r['reason'],
          if (r['actual'] != null) 'Actual: ${withUnit(r['actual'])}',
          if (r['required'] != null) 'Required: ${withUnit(r['required'])}',
          if (source != null) 'LDA $source',
        ].join('\n'),
        severity: switch (status) {
          'FAIL' => Severity.high,
          'UNKNOWN' => Severity.medium,
          _ => Severity.low,
        },
      ));
    }
    // Failures, then unverified, then passes.
    violations.sort((a, b) => a.severity.index.compareTo(b.severity.index));

    final overall = summary['overall_status'];
    final buildingInfo = [building['type'], building['building_dimensions']]
        .where((v) => v != null)
        .join(', ');

    return Project(
      id: DateTime.now().millisecondsSinceEpoch.toString(),
      name: name,
      createdAt: DateTime.now(),
      floorPlanPath: floorPlanPath,
      riskLevel: switch (overall) {
        'FAIL' => RiskLevel.high,
        'INCOMPLETE' => RiskLevel.medium,
        'PASS' => RiskLevel.low,
        _ => RiskLevel.pending,
      },
      violations: violations,
      riskSummary: [
        'LDA compliance: ${overall ?? 'unknown'} · ${summary['total_rules'] ?? 0} rules checked',
        if (buildingInfo.isNotEmpty) 'Building: $buildingInfo',
      ].join('\n'),
      rulesPassed: summary['passed'] as int?,
      rulesFailed: summary['failed'] as int?,
      rulesUnknown: summary['unknown'] as int?,
    );
  }
}
