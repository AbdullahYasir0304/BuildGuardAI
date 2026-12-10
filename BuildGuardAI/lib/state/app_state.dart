import 'dart:async';
import 'package:flutter/material.dart';
import '../models/project.dart';
import '../models/risk_assessment.dart';
import '../services/app_backend.dart';
import '../services/firebase_backend.dart';

class AppState extends ChangeNotifier {
  final AppBackend? backend;
  AppState({this.backend}) {
    authReady = backend == null;
    _authSubscription =
        backend?.sessions.listen(_sessionChanged, onError: (Object error) {
      authReady = true;
      syncError = friendlyError(error);
      notifyListeners();
    });
  }
  AuthSession? session;
  String? get userName => session?.name ?? session?.email?.split('@').first;
  String? get userEmail => session?.email;
  bool get isLoggedIn => session != null;
  bool authReady = false;
  bool reportsLoading = false;
  String? syncError;
  final List<RiskAssessment> riskReports = [];
  final List<Project> projects = [];
  final Set<String> _draftIds = {};
  StreamSubscription<AuthSession?>? _authSubscription;
  StreamSubscription<List<RiskAssessment>>? _riskSubscription;
  StreamSubscription<List<Project>>? _projectSubscription;
  int _generation = 0;

  void _sessionChanged(AuthSession? next) {
    final changed = session?.uid != next?.uid;
    session = next;
    authReady = true;
    if (changed) {
      _generation++;
      _riskSubscription?.cancel();
      _projectSubscription?.cancel();
      riskReports.clear();
      projects.clear();
      _draftIds.clear();
      syncError = null;
      if (next != null && backend != null) {
        _subscribe(next.uid);
      } else {
        reportsLoading = false;
      }
    }
    notifyListeners();
  }

  void _subscribe(String uid) {
    final generation = _generation;
    reportsLoading = true;
    var riskReceived = false, projectsReceived = false;
    void received() {
      reportsLoading = !riskReceived || !projectsReceived;
    }

    void failed(Object error) {
      if (generation != _generation) return;
      syncError = friendlyError(error);
      reportsLoading = false;
      notifyListeners();
    }

    _riskSubscription = backend!.watchRiskReports(uid).listen((reports) {
      if (generation != _generation) return;
      riskReports
        ..clear()
        ..addAll(reports);
      riskReceived = true;
      received();
      notifyListeners();
    }, onError: failed);
    _projectSubscription = backend!.watchProjects(uid).listen((reports) {
      if (generation != _generation) return;
      final local = {for (final p in projects) p.id: p};
      final drafts = projects
          .where((p) =>
              _draftIds.contains(p.id) && !reports.any((r) => r.id == p.id))
          .toList();
      for (final report in reports) {
        report.floorPlanPath = local[report.id]?.floorPlanPath;
      }
      projects
        ..clear()
        ..addAll([...drafts, ...reports]);
      projectsReceived = true;
      received();
      notifyListeners();
    }, onError: failed);
  }

  void retryReports() {
    if (backend == null || session == null) return;
    _generation++;
    _riskSubscription?.cancel();
    _projectSubscription?.cancel();
    syncError = null;
    _subscribe(session!.uid);
    notifyListeners();
  }

  // Without Firebase (local mode) any email/password signs in, in memory only.
  AppBackend get _requiredBackend =>
      backend ??
      (throw const AppFailure(
          'Password reset needs Firebase. See FIREBASE_SETUP.md.'));
  Future<void> login(String email, String password) async => backend == null
      ? _sessionChanged(AuthSession(email, email, null))
      : await backend!.login(email, password);
  Future<void> signUp(String fullName, String email, String password) async =>
      backend == null
          ? _sessionChanged(AuthSession(email, email, fullName))
          : await backend!.signUp(fullName, email, password);
  Future<void> resetPassword(String email) =>
      _requiredBackend.resetPassword(email);
  Future<void> logout() async {
    await backend?.logout();
    _sessionChanged(null);
  }

  Future<void> saveRiskReport(RiskAssessment report) async {
    if (backend == null) {
      // Same assessedAt = a retried report; replace it (Firestore overwrites by id).
      riskReports
        ..removeWhere((r) => r.assessedAt == report.assessedAt)
        ..insert(0, report);
      notifyListeners();
      return;
    }
    final uid = session?.uid;
    if (uid == null) throw const AppFailure('Sign in to save reports.');
    await backend!
        .saveRiskReport(
            uid, report.assessedAt.microsecondsSinceEpoch.toString(), report)
        .timeout(const Duration(seconds: 20));
    if (session?.uid != uid) {
      throw const AppFailure('Your session changed. Sign in and try again.');
    }
  }

  @override
  void dispose() {
    _generation++;
    _authSubscription?.cancel();
    _riskSubscription?.cancel();
    _projectSubscription?.cancel();
    super.dispose();
  }

  /// Adds an analyzed project and, with Firebase, saves it. A failed save keeps
  /// it as a local draft; calling again with the same project retries the save.
  Future<void> addProject(Project project) async {
    final uid = session?.uid;
    if (backend != null && uid == null) {
      throw const AppFailure('Sign in to save reports.');
    }
    if (!projects.any((p) => p.id == project.id)) {
      projects.insert(0, project);
      _draftIds.add(project.id);
      notifyListeners();
    }
    if (backend != null) {
      await backend!
          .saveProject(uid!, project)
          .timeout(const Duration(seconds: 20));
      _draftIds.remove(project.id);
      if (session?.uid != uid) throw const AppFailure('Your session changed.');
    }
  }
}
