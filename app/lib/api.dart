import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import 'config.dart';
import 'models.dart';

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message, {this.retryAfterSeconds});

  final int status;
  final String code;
  final String message;
  final int? retryAfterSeconds;

  /// A short Arabic message for the user.
  String get arabic => switch (code) {
        'time_up' => 'انتهى وقت اليوم. نلتقي غدًا!',
        'outside_hours' => 'ليس هذا وقت التدريب الآن.',
        'model_unavailable' => 'المعلم غير متاح الآن. تأكد أن السيرفر والنموذج يعملان.',
        'bad_model_output' => 'حدث خطأ بسيط، حاول مرة أخرى.',
        'wrong_pin' => 'الرمز غير صحيح.',
        'pin_locked' => 'محاولات كثيرة. انتظر ${((retryAfterSeconds ?? 300) / 60).ceil()} دقائق.',
        'unauthorized' => 'رمز العائلة في إعدادات التطبيق غير صحيح.',
        'network' => 'لا يوجد اتصال بالسيرفر.',
        'session_ended' => 'انتهت هذه الجلسة.',
        'speech_unavailable' => 'خدمة الصوت غير متاحة الآن.',
        _ => 'حدث خطأ، حاول مرة أخرى.',
      };

  @override
  String toString() => 'ApiException($status, $code, $message)';
}

class Api {
  Api({http.Client? client, String? baseUrl, String? token})
      : _client = client ?? http.Client(),
        _base = baseUrl ?? AppConfig.serverUrl,
        _token = token ?? AppConfig.familyToken;

  final http.Client _client;
  final String _base;
  final String _token;

  /// The verified parent PIN, kept in memory only while the parent area is open.
  String? parentPin;

  Future<Map<String, dynamic>> _send(String method, String path, {Object? body, String? pin}) async {
    final req = http.Request(method, Uri.parse('$_base$path'));
    req.headers['authorization'] = 'Bearer $_token';
    if (pin != null) req.headers['x-parent-pin'] = pin;
    if (body != null) {
      req.headers['content-type'] = 'application/json';
      req.body = jsonEncode(body);
    }
    final http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req)).timeout(const Duration(seconds: 90));
    } on TimeoutException catch (e) {
      throw ApiException(0, 'network', e.toString());
    } on http.ClientException catch (e) {
      throw ApiException(0, 'network', e.message);
    }
    Object? decoded;
    try {
      decoded = res.bodyBytes.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    } on FormatException {
      decoded = null;
    }
    final json = decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
    if (res.statusCode >= 400) {
      throw ApiException(
        res.statusCode,
        json['error'] as String? ?? 'http_${res.statusCode}',
        json['message'] as String? ?? '',
        retryAfterSeconds: (json['retryAfterSeconds'] as num?)?.toInt(),
      );
    }
    return json;
  }

  /// Set from /meta: the server offers Whisper + Kokoro speech.
  bool serverSpeech = false;

  Future<Meta> meta() async {
    final m = Meta.fromJson(await _send('GET', '/meta'));
    serverSpeech = m.speech;
    return m;
  }

  Future<List<Profile>> profiles() async {
    final j = await _send('GET', '/profiles');
    return (j['profiles'] as List? ?? const []).cast<Map<String, dynamic>>().map(Profile.fromJson).toList();
  }

  Future<ProfileStatus> status(int profileId) async =>
      ProfileStatus.fromJson(await _send('GET', '/profiles/$profileId/status'));

  // ---- parent ----

  /// Sets the first PIN, or changes it (then [parentPin] must be the current one).
  Future<void> setPin(String newPin) async {
    await _send('POST', '/parent/pin', body: {'newPin': newPin}, pin: parentPin);
    parentPin = newPin;
  }

  Future<void> verifyPin(String pin) async {
    await _send('POST', '/parent/verify', body: const {}, pin: pin);
    parentPin = pin;
  }

  Future<Profile> createProfile(Map<String, Object?> fields) async {
    final j = await _send('POST', '/profiles', body: fields, pin: parentPin);
    return Profile.fromJson(j['profile'] as Map<String, dynamic>);
  }

  Future<Profile> updateProfile(int id, Map<String, Object?> fields) async {
    final j = await _send('PATCH', '/profiles/$id', body: fields, pin: parentPin);
    return Profile.fromJson(j['profile'] as Map<String, dynamic>);
  }

  Future<Dashboard> dashboard(int profileId) async =>
      Dashboard.fromJson(await _send('GET', '/profiles/$profileId/dashboard', pin: parentPin));

  // ---- conversation ----

  Future<TurnResult> startSession(int profileId) async =>
      TurnResult.fromJson(await _send('POST', '/profiles/$profileId/sessions'));

  Future<TurnResult> takeTurn(int sessionId, String text, {bool arabic = false, int hintLevel = 0}) async =>
      TurnResult.fromJson(await _send('POST', '/sessions/$sessionId/turns',
          body: {'text': text, 'lang': arabic ? 'ar' : 'en', 'hintLevel': hintLevel}));

  Future<MatchResult> attempt(int sessionId,
          {required String expected, required String spoken, int? sentenceId, int hintLevel = 0}) async =>
      MatchResult.fromJson(await _send('POST', '/sessions/$sessionId/attempts', body: {
        'expected': expected,
        'spoken': spoken,
        'sentenceId': sentenceId,
        'hintLevel': hintLevel,
      }));

  Future<List<ReviewSentence>> reviewRound(int sessionId) async {
    final j = await _send('GET', '/sessions/$sessionId/review-round');
    return (j['sentences'] as List? ?? const [])
        .cast<Map<String, dynamic>>()
        .map((s) => ReviewSentence((s['id'] as num).toInt(), s['en'] as String, s['ar'] as String? ?? ''))
        .toList();
  }

  Future<SessionSummary> endSession(int sessionId) async =>
      SessionSummary.fromJson(await _send('POST', '/sessions/$sessionId/end'));

  // ---- settings ----

  /// Adults may set their own; a kid's reminders need [parentPin].
  Future<ReminderSettings> setReminders(int profileId, ReminderSettings settings) async {
    final j = await _send('PUT', '/profiles/$profileId/reminders', body: settings.toJson(), pin: parentPin);
    return ReminderSettings.fromJson(j['reminders'] as Map<String, dynamic>);
  }

  Future<ParentSettings> parentSettings() async =>
      ParentSettings.fromJson(await _send('GET', '/parent/settings', pin: parentPin));

  Future<ParentSettings> setLlmProvider(String provider) async =>
      ParentSettings.fromJson(await _send('PUT', '/parent/settings', body: {'llmProvider': provider}, pin: parentPin));

  /// Push-notification token of this phone. [profileId] = the adult using it; null for a parent's phone.
  Future<void> registerDevice(String token, String platform, {int? profileId}) async {
    await _send('POST', '/devices', body: {'token': token, 'platform': platform, 'profileId': profileId});
  }

  // ---- server speech ----

  Future<String> transcribe(List<int> audio, String mimeType, {bool arabic = false}) async {
    final req = http.Request('POST', Uri.parse('$_base/speech/transcribe?lang=${arabic ? 'ar' : 'en'}'))
      ..headers['authorization'] = 'Bearer $_token'
      ..headers['content-type'] = mimeType
      ..bodyBytes = audio;
    final res = await _raw(req);
    final j = jsonDecode(utf8.decode(res.bodyBytes));
    return j is Map<String, dynamic> && j['text'] is String ? j['text'] as String : '';
  }

  Future<Uint8List> speak(String text) async {
    final req = http.Request('POST', Uri.parse('$_base/speech/speak'))
      ..headers['authorization'] = 'Bearer $_token'
      ..headers['content-type'] = 'application/json'
      ..body = jsonEncode({'text': text});
    return (await _raw(req)).bodyBytes;
  }

  Future<http.Response> _raw(http.Request req) async {
    final http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req)).timeout(const Duration(seconds: 60));
    } on TimeoutException catch (e) {
      throw ApiException(0, 'network', e.toString());
    } on http.ClientException catch (e) {
      throw ApiException(0, 'network', e.message);
    }
    if (res.statusCode >= 400) throw ApiException(res.statusCode, 'speech_unavailable', res.body);
    return res;
  }
}
