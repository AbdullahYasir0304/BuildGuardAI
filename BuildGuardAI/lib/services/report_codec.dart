import '../models/project.dart';
import '../models/risk_assessment.dart';
import '../models/violation.dart';

/// Store the findings as generated; loading a report must not rerun today's rules.
class ReportCodec {
  static Map<String, dynamic> riskToMap(RiskAssessment r) => {
        'schemaVersion': 2,
        'name': r.name,
        'city': r.city,
        'stage': r.stage,
        'start': r.start.toIso8601String(),
        'completion': r.completion.toIso8601String(),
        'assessedAt': r.assessedAt.toIso8601String(),
        'progress': r.progress,
        'budget': r.budget,
        'spent': r.spent,
        'workers': r.workers,
        'summary': r.summary,
        'risks': r.risks
            .map((v) => {
                  'category': v.category,
                  'level': v.level,
                  'title': v.title,
                  'why': v.why,
                  'action': v.action
                })
            .toList(),
      };

  static RiskAssessment riskFromMap(Map<String, dynamic> d) => RiskAssessment(
        name: d['name'] as String,
        city: d['city'] as String,
        stage: d['stage'] as String,
        start: DateTime.parse(d['start'] as String),
        completion: DateTime.parse(d['completion'] as String),
        assessedAt: DateTime.parse(d['assessedAt'] as String),
        progress: (d['progress'] as num).toDouble(),
        budget: (d['budget'] as num).toDouble(),
        spent: (d['spent'] as num).toDouble(),
        workers: (d['workers'] as num?)?.toInt(),
        summary: d['summary'] as String?,
        risks: (d['risks'] as List)
            .map((v) => ProjectRisk(
                v['category'] as String,
                v['level'] as String,
                v['title'] as String,
                v['why'] as String,
                v['action'] as String))
            .toList(),
      );

  static Map<String, dynamic> projectToMap(Project p) => {
        'schemaVersion': 1, 'name': p.name,
        'createdAtIso': p.createdAt.toIso8601String(),
        'rulesPassed': p.rulesPassed, 'rulesFailed': p.rulesFailed,
        'rulesUnknown': p.rulesUnknown,
        'riskLevel': p.riskLevel.name, 'riskSummary': p.riskSummary,
        // A device path / web blob URL is not a durable cloud image reference.
        'violations': p.violations
            .map((v) => {
                  'title': v.title,
                  'description': v.description,
                  'severity': v.severity.name
                })
            .toList(),
      };
  static Project projectFromMap(String id, Map<String, dynamic> d) => Project(
        id: id,
        name: d['name'] as String,
        createdAt: DateTime.parse(d['createdAtIso'] as String),
        rulesPassed: (d['rulesPassed'] as num?)?.toInt(),
        rulesFailed: (d['rulesFailed'] as num?)?.toInt(),
        rulesUnknown: (d['rulesUnknown'] as num?)?.toInt(),
        riskLevel: RiskLevel.values.byName(d['riskLevel'] as String),
        riskSummary: d['riskSummary'] as String?,
        violations: (d['violations'] as List)
            .map((v) => Violation(
                title: v['title'] as String,
                description: v['description'] as String,
                severity: Severity.values.byName(v['severity'] as String)))
            .toList(),
      );
}
