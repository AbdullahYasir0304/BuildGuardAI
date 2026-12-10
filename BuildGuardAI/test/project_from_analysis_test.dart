import 'package:buildguard_ai/models/project.dart';
import 'package:buildguard_ai/models/violation.dart';
import 'package:flutter_test/flutter_test.dart';

// Payload captured from the backend's real ldaRuleEngine output (trimmed).
const _response = {
  'analysis': {
    'building': {'type': 'residential', 'building_dimensions': "40' x 25'"},
  },
  'compliance': {
    'summary': {
      'total_rules': 14,
      'passed': 1,
      'failed': 2,
      'unknown': 2,
      'not_applicable': 9,
      'overall_status': 'FAIL',
    },
    'results': [
      {
        'rule_id': 'R005',
        'rule_name': 'Minimum Habitable Room Height',
        'status': 'UNKNOWN',
        'actual': null,
        'required': '9 ft 6 in',
        'unit': 'ft',
        'affected_element': 'All habitable rooms',
        'reason': 'Floor plan does not provide clear storey height.',
        'source': {'section': 'Section 5.2.2(a)(iii)'},
      },
      {
        'rule_id': 'R001',
        'rule_name': 'Minimum Habitable Room Area',
        'status': 'FAIL',
        'actual': 80,
        'required': 100,
        'unit': 'sq ft',
        'affected_element': 'Bedroom 1',
        'reason': 'Room area of 80 sq ft is below the 100 sq ft minimum.',
        'source': {'section': 'Section 5.2.2(a)(i)'},
      },
      {
        'rule_id': 'R002',
        'rule_name': 'Minimum Habitable Room Width',
        'status': 'PASS',
        'actual': 8,
        'required': 8,
        'unit': 'ft',
        'affected_element': 'Bedroom 1',
        'reason': null,
        'source': {'section': 'Section 5.2.2(a)(i)'},
      },
    ],
  },
};

void main() {
  test('maps backend compliance response to a Project', () {
    final p = Project.fromAnalysis(
        name: 'Test', floorPlanPath: '/x.jpg', json: _response);

    expect(p.riskLevel, RiskLevel.high);
    expect([p.rulesPassed, p.rulesFailed, p.rulesUnknown], [1, 2, 2]);
    expect(p.riskSummary, contains("residential, 40' x 25'"));

    // Sorted FAIL, UNKNOWN, PASS (passes shown as ✓ tiles).
    expect(p.violations.map((v) => v.severity),
        [Severity.high, Severity.medium, Severity.low]);
    final fail = p.violations.first;
    expect(fail.severity, Severity.high);
    expect(fail.title, 'Minimum Habitable Room Area — Bedroom 1');
    expect(fail.description, contains('Actual: 80 sq ft'));
    expect(fail.description, contains('LDA Section 5.2.2(a)(i)'));

    final unknown = p.violations[1];
    expect(unknown.severity, Severity.medium);
    expect(unknown.description, contains('Required: 9 ft 6 in\n'));
  });

  test('tolerates missing summary/results', () {
    final p = Project.fromAnalysis(
        name: 'T', floorPlanPath: '/x.jpg', json: {'compliance': {}});
    expect(p.riskLevel, RiskLevel.pending);
    expect(p.violations, isEmpty);
  });
}
