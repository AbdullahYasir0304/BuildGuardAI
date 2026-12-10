import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'app_backend.dart';

/// Override with `--dart-define=API_BASE_URL=http://<your-mac-ip>:3000`
/// when running on a physical device.
final String apiBaseUrl =
    const String.fromEnvironment('API_BASE_URL').isNotEmpty
        ? const String.fromEnvironment('API_BASE_URL')
        : Platform.isAndroid
            ? 'http://10.0.2.2:3000' // Android emulator -> host machine
            : 'http://localhost:3000'; // iOS simulator / desktop

const supportedImageTypes = {
  'jpg': 'jpeg',
  'jpeg': 'jpeg',
  'png': 'png',
  'webp': 'webp',
};
const maxImageBytes = 10 * 1024 * 1024; // matches backend multer limit

/// POST /api/floor-plan/analyze (multipart, field `image`).
/// Returns the backend's `{analysis, compliance}` JSON.
Future<Map<String, dynamic>> analyzeFloorPlan(String imagePath) async {
  final ext = imagePath.split('.').last.toLowerCase();
  final subtype = supportedImageTypes[ext];
  if (subtype == null) {
    throw const AppFailure('Unsupported image type. Use JPG, PNG, or WebP.');
  }

  final request = http.MultipartRequest(
    'POST',
    Uri.parse('$apiBaseUrl/api/floor-plan/analyze'),
  )..files.add(await http.MultipartFile.fromPath(
      'image',
      imagePath,
      contentType: MediaType('image', subtype),
    ));
  // Gemini analysis is synchronous and can take a while.
  final body = await _send(request, const Duration(minutes: 5));
  if (body['compliance'] is! Map) {
    throw const AppFailure('Unexpected response from the analysis server.');
  }
  return body;
}

/// POST /api/risk/assess with [RiskAssessment.facts]; returns Gemini's report.
Future<Map<String, dynamic>> assessRisk(Map<String, dynamic> facts) => _send(
    http.Request('POST', Uri.parse('$apiBaseUrl/api/risk/assess'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode(facts),
    const Duration(minutes: 2));

/// Sends [request] and returns its JSON object, mapping failures to [AppFailure].
Future<Map<String, dynamic>> _send(
    http.BaseRequest request, Duration timeout) async {
  final http.Response response;
  try {
    response =
        await http.Response.fromStream(await request.send().timeout(timeout));
  } on TimeoutException {
    throw const AppFailure('The analysis timed out. Please try again.');
  } on SocketException {
    throw AppFailure('Cannot reach the analysis server at $apiBaseUrl. '
        'Make sure the backend is running and this device is on the same network.');
  } on http.ClientException catch (e) {
    throw AppFailure('Request failed: ${e.message}');
  }

  Object? body;
  try {
    body = jsonDecode(response.body);
  } on FormatException {
    body = null;
  }

  if (response.statusCode != 200) {
    if (body is Map && body['error'] is String) {
      final details = body['details'] is String ? '\n${body['details']}' : '';
      throw AppFailure('${body['error']}$details');
    }
    throw AppFailure('Server error (${response.statusCode}).');
  }
  if (body is! Map<String, dynamic>) {
    throw const AppFailure('Unexpected response from the analysis server.');
  }
  return body;
}
