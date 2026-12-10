import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/project.dart';
import '../services/api_service.dart';
import '../services/firebase_backend.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/primary_button.dart';

class AnalyzingScreen extends StatefulWidget {
  final String projectName;
  final String imagePath;
  const AnalyzingScreen(
      {super.key, required this.projectName, required this.imagePath});

  @override
  State<AnalyzingScreen> createState() => _AnalyzingScreenState();
}

class _AnalyzingScreenState extends State<AnalyzingScreen> {
  String? _error;
  Project? _project; // kept so Retry after a failed save skips re-analysis

  @override
  void initState() {
    super.initState();
    _run();
  }

  Future<void> _run() async {
    setState(() => _error = null);
    try {
      final project = _project ??= Project.fromAnalysis(
        name: widget.projectName,
        floorPlanPath: widget.imagePath,
        json: await analyzeFloorPlan(widget.imagePath),
      );
      if (!mounted) return;
      final state = context.read<AppState>();
      try {
        await state.addProject(project);
      } catch (e) {
        debugPrint('Firebase save failed: $e'); // log only, keep local draft
        if (!state.projects.any((p) => p.id == project.id)) rethrow;
      }
      if (!mounted) return;
      Navigator.pushReplacementNamed(context, '/result', arguments: project.id);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final failed = _error != null;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(leading: const BackButton()),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                width: 96,
                height: 96,
                decoration: BoxDecoration(
                  color: failed
                      ? AppColors.danger.withValues(alpha: 0.1)
                      : AppColors.primarySoft,
                  shape: BoxShape.circle,
                ),
                child: failed
                    ? const Icon(Icons.error_outline_rounded,
                        color: AppColors.danger, size: 44)
                    : const Padding(
                        padding: EdgeInsets.all(24),
                        child: CircularProgressIndicator(
                          strokeWidth: 3.5,
                          color: AppColors.primary,
                        ),
                      ),
              ),
              const SizedBox(height: 28),
              Text(
                failed ? 'Analysis Failed' : 'Analyzing Floor Plan',
                style: const TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w800,
                  color: AppColors.navy,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                _error ??
                    'Checking your floor plan against LDA building regulations. '
                        'This can take up to a minute…',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 14,
                ),
              ),
              if (failed) ...[
                const SizedBox(height: 24),
                PrimaryButton(label: 'Retry', onPressed: _run),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
