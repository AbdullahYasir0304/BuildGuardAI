import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';
import '../models/risk_assessment.dart';
import '../services/api_service.dart';
import '../services/firebase_backend.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/module_ui.dart';

final _date = DateFormat('dd MMM yyyy');

class RiskManagementTab extends StatefulWidget {
  const RiskManagementTab({super.key});
  @override
  State<RiskManagementTab> createState() => _RiskManagementTabState();
}

class _RiskManagementTabState extends State<RiskManagementTab> {
  final _form = GlobalKey<FormState>();
  final _fields = <String, TextEditingController>{
    for (final key in [
      'Project Name',
      'City',
      'Budget (PKR)',
      'Spent So Far (PKR)',
      'Workers on Site (optional)'
    ])
      key: TextEditingController(),
  };
  String _stage = RiskAssessment.stages[1];
  DateTime? _start, _completion;
  double _progress = 0;
  bool _busy = false;
  RiskAssessment? _report;
  String? _aiError;

  @override
  void dispose() {
    for (final controller in _fields.values) {
      controller.dispose();
    }
    super.dispose();
  }

  double number(String key) => double.tryParse(_fields[key]!.text) ?? 0;

  void message(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  /// Always produces a report: Gemini's when the backend answers, otherwise
  /// the local schedule/budget check (with a Retry).
  Future<void> check([RiskAssessment? base]) async {
    if (base == null) {
      if (!_form.currentState!.validate()) return;
      if (!_completion!.isAfter(_start!)) {
        message('Completion must be after the start date.');
        return;
      }
    }
    final report = base ??
        RiskAssessment(
            name: _fields['Project Name']!.text.trim(),
            city: _fields['City']!.text.trim(),
            stage: _stage,
            start: _start!,
            completion: _completion!,
            progress: _progress,
            budget: number('Budget (PKR)'),
            spent: number('Spent So Far (PKR)'),
            workers: _fields['Workers on Site (optional)']!.text.trim().isEmpty
                ? null
                : number('Workers on Site (optional)').round());
    setState(() => _busy = true);
    var result = report;
    String? aiError;
    try {
      result = report.withAi(await assessRisk(report.facts));
    } catch (error) {
      aiError = friendlyError(error);
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _report = result;
      _aiError = aiError;
    });
    try {
      await context.read<AppState>().saveRiskReport(result);
    } catch (error) {
      debugPrint('Firebase save failed: $error'); // log only
    }
  }

  Widget field(String label,
          {bool money = false,
          bool optional = false,
          String hint = 'e.g. 5000000'}) =>
      Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: TextFormField(
              controller: _fields[label],
              keyboardType: money
                  ? const TextInputType.numberWithOptions(decimal: true)
                  : TextInputType.text,
              style: const TextStyle(fontSize: 12),
              decoration: InputDecoration(
                  labelText: label,
                  floatingLabelBehavior: FloatingLabelBehavior.always,
                  hintText: money ? hint : null,
                  labelStyle: const TextStyle(
                      fontSize: 12, color: AppColors.textSecondary)),
              validator: (value) {
                if ((value ?? '').trim().isEmpty) {
                  return optional ? null : 'Required';
                }
                if (!money) return null;
                final n = double.tryParse(value!);
                if (n == null || !n.isFinite || n < 0) {
                  return 'Enter a valid amount';
                }
                if (label == 'Budget (PKR)' && n == 0) {
                  return 'Must be greater than zero';
                }
                return null;
              }));

  Widget dateField(String label, DateTime? value, bool start) => Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: FormField<DateTime>(
          validator: (_) => value == null ? 'Select a date' : null,
          builder: (state) => InkWell(
              onTap: () async {
                final date = await showDatePicker(
                    context: context,
                    initialDate: value ?? DateTime.now(),
                    firstDate: DateTime(2000),
                    lastDate: DateTime(2100));
                if (date != null && mounted) {
                  setState(() => start ? _start = date : _completion = date);
                }
              },
              borderRadius: BorderRadius.circular(14),
              child: InputDecorator(
                  decoration: InputDecoration(
                      labelText: label,
                      errorText: state.errorText,
                      floatingLabelBehavior: FloatingLabelBehavior.always,
                      suffixIcon:
                          const Icon(Icons.calendar_today_outlined, size: 16)),
                  child: Text(
                      value == null ? 'Select date' : _date.format(value),
                      style: const TextStyle(fontSize: 11))))));

  Widget pair(Widget first, Widget second) =>
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: first),
        const SizedBox(width: 12),
        Expanded(child: second)
      ]);

  @override
  Widget build(BuildContext context) {
    if (_report != null) {
      return RiskReportView(
          report: _report!,
          aiError: _aiError,
          onRetry: _busy ? null : () => check(_report),
          onNew: () => setState(() => _report = null));
    }
    // Live hint so the user sees the schedule check while filling the form.
    final expected =
        _start != null && _completion != null && _completion!.isAfter(_start!)
            ? RiskAssessment(
                    name: '',
                    city: '',
                    stage: _stage,
                    start: _start!,
                    completion: _completion!,
                    progress: _progress,
                    budget: 1,
                    spent: 0)
                .expectedProgress
                .round()
            : null;
    return SafeArea(
        child: Form(
            key: _form,
            // Not ListView: lazily disposed off-screen fields would skip validation.
            child: SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const ModuleHeading('Risk Check',
                          'Check schedule, budget and the next 14 days of weather for your current stage.'),
                      ModulePanel(
                          title: 'Project',
                          icon: Icons.apartment_outlined,
                          children: [
                            field('Project Name'),
                            field('City'),
                            DropdownButtonFormField<String>(
                                initialValue: _stage,
                                isExpanded: true,
                                style: const TextStyle(
                                    fontSize: 12, color: AppColors.navy),
                                decoration: const InputDecoration(
                                    labelText: 'Current Stage',
                                    floatingLabelBehavior:
                                        FloatingLabelBehavior.always),
                                items: RiskAssessment.stages
                                    .map((v) => DropdownMenuItem(
                                        value: v, child: Text(v)))
                                    .toList(),
                                onChanged: (v) => setState(() => _stage = v!)),
                          ]),
                      ModulePanel(
                          title: 'Schedule',
                          icon: Icons.calendar_month_outlined,
                          children: [
                            pair(
                                dateField('Start Date', _start, true),
                                dateField(
                                    'Expected Completion', _completion, false)),
                            Text('Current Progress ${_progress.round()}%',
                                style: const TextStyle(
                                    fontSize: 12, fontWeight: FontWeight.w600)),
                            Slider(
                                value: _progress,
                                max: 100,
                                divisions: 100,
                                label: '${_progress.round()}%',
                                onChanged: (v) =>
                                    setState(() => _progress = v)),
                            field('Workers on Site (optional)',
                                money: true, optional: true, hint: 'e.g. 12'),
                            if (expected != null)
                              Text(
                                  'ⓘ By today you should be about $expected% done',
                                  style: const TextStyle(
                                      fontSize: 11,
                                      color: AppColors.textSecondary)),
                          ]),
                      ModulePanel(
                          title: 'Budget',
                          icon: Icons.account_balance_wallet_outlined,
                          children: [
                            field('Budget (PKR)', money: true),
                            field('Spent So Far (PKR)', money: true),
                          ]),
                      ModuleButton(
                          _busy ? 'Checking weather and risks…' : 'Check Risks',
                          onPressed: _busy ? null : check,
                          icon: Icons.auto_awesome_outlined),
                    ]))));
  }
}

class RiskReportView extends StatelessWidget {
  final RiskAssessment report;
  final VoidCallback? onNew, onRetry;

  /// Why the AI report failed, shown on a fresh basic report.
  final String? aiError;
  const RiskReportView(
      {super.key,
      required this.report,
      this.onNew,
      this.onRetry,
      this.aiError});

  static Color color(String level) => switch (level) {
        'High' => AppColors.danger,
        'Medium' => AppColors.amber,
        'Low' => AppColors.success,
        _ => AppColors.textMuted,
      };
  static IconData icon(String level) => switch (level) {
        'High' => Icons.cancel_rounded,
        'Medium' => Icons.warning_rounded,
        'Low' => Icons.check_circle_rounded,
        _ => Icons.help_outline_rounded,
      };

  Future<void> export(BuildContext context) async {
    try {
      final doc = pw.Document();
      doc.addPage(pw.MultiPage(
          build: (_) => [
                pw.Header(
                    level: 0, child: pw.Text('BuildGuard AI - Risk Report')),
                pw.Text(report.name,
                    style: pw.TextStyle(
                        fontSize: 20, fontWeight: pw.FontWeight.bold)),
                pw.Text(
                    '${report.city} | ${report.stage} | ${report.progress.round()}% done | '
                    'Deadline ${_date.format(report.completion)} | Checked ${_date.format(report.assessedAt)}'),
                pw.SizedBox(height: 12),
                pw.Text('Overall risk: ${report.level}',
                    style: pw.TextStyle(
                        fontSize: 16, fontWeight: pw.FontWeight.bold)),
                if (report.summary != null) pw.Text(report.summary!),
                for (final r in report.risks) ...[
                  pw.SizedBox(height: 12),
                  pw.Text('${r.category}: ${r.title} (${r.level})',
                      style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
                  pw.Text('Why: ${r.why}'),
                  pw.Text('What to do: ${r.action}'),
                ],
                pw.SizedBox(height: 16),
                pw.Text(
                    'For guidance only; not professional or regulatory advice.',
                    style: const pw.TextStyle(fontSize: 9)),
              ]));
      await Printing.sharePdf(
          bytes: await doc.save(), filename: 'buildguard-risk-report.pdf');
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
            content: Text('Could not export the report. Please try again.')));
      }
    }
  }

  @override
  Widget build(BuildContext context) => SafeArea(
          child: ListView(padding: const EdgeInsets.all(20), children: [
        ModuleHeading(report.name,
            '${report.city} · ${report.stage} · ${report.progress.round()}% done · checked ${_date.format(report.assessedAt)}'),
        Container(
            padding: const EdgeInsets.all(20),
            margin: const EdgeInsets.only(bottom: 18),
            decoration: BoxDecoration(
                color: color(report.level).withValues(alpha: .07),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                    color: color(report.level).withValues(alpha: .2))),
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Eyebrow('Overall Risk'),
              const SizedBox(height: 8),
              Text(report.level,
                  style: TextStyle(
                      fontSize: 30,
                      fontWeight: FontWeight.w800,
                      color: color(report.level))),
              const SizedBox(height: 8),
              Text(
                  report.summary ??
                      'ⓘ Basic check: schedule and budget only. '
                          '${aiError ?? 'The AI report was not available.'}',
                  style: const TextStyle(fontSize: 12, height: 1.6)),
              if (!report.isAi && onRetry != null)
                TextButton.icon(
                    onPressed: onRetry,
                    icon: const Icon(Icons.refresh, size: 18),
                    label: const Text('Retry AI report')),
            ])),
        for (final r in report.risks)
          Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: ExpansionTile(
                  initiallyExpanded: r.level == 'High',
                  shape: const Border(),
                  collapsedShape: const Border(),
                  leading: Icon(icon(r.level), color: color(r.level)),
                  title: Text(r.title,
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.w700)),
                  subtitle: Text('${r.category} · ${r.level}',
                      style: TextStyle(fontSize: 10, color: color(r.level))),
                  expandedCrossAxisAlignment: CrossAxisAlignment.start,
                  childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  children: [
                    const Eyebrow('Why'),
                    const SizedBox(height: 4),
                    Text(r.why,
                        style: const TextStyle(fontSize: 12, height: 1.6)),
                    const SizedBox(height: 12),
                    const Eyebrow('What to do'),
                    const SizedBox(height: 4),
                    Text(r.action,
                        style: const TextStyle(fontSize: 12, height: 1.6)),
                  ])),
        const SizedBox(height: 8),
        ModuleButton('Download Report as PDF',
            onPressed: () => export(context), icon: Icons.download_outlined),
        if (onNew != null)
          TextButton.icon(
              onPressed: onNew,
              icon: const Icon(Icons.refresh),
              label: const Text('New Risk Check')),
        const SizedBox(height: 8),
        const Text(
            'For guidance only. Weather from the Open-Meteo forecast; advice written by Gemini AI.',
            style: TextStyle(fontSize: 10, color: AppColors.textMuted)),
      ]));
}
