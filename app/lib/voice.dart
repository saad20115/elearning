import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:speech_to_text/speech_to_text.dart';

import 'api.dart';

/// Speech for the conversation: recognition (English or Arabic) and speaking.
abstract class Voice {
  /// Server speech (Whisper + Kokoro) when the server offers it, else the phone's own.
  factory Voice.create(Api api, {required bool serverSpeech}) =>
      serverSpeech ? ServerVoice(api) : DeviceVoice();

  Future<void> init();
  bool get canListen;
  Future<void> speak(String text, {bool arabic = false});

  /// Calls [onResult] with partial results (if any), then once with isFinal = true.
  Future<void> listen({required bool arabic, required void Function(String words, bool isFinal) onResult});
  Future<void> stopListening();
  Future<void> dispose();
}

/// The phone's speech recognition and voice (the plan's fallback; works offline on iPhone).
class DeviceVoice implements Voice {
  final SpeechToText _stt = SpeechToText();
  final FlutterTts _tts = FlutterTts();
  bool _sttReady = false;
  bool _ttsReady = false;

  @override
  bool get canListen => _sttReady;

  @override
  Future<void> init() async {
    try {
      _sttReady = await _stt.initialize();
    } catch (_) {
      _sttReady = false;
    }
    await initTts();
  }

  Future<void> initTts() async {
    try {
      await _tts.awaitSpeakCompletion(true);
      await _tts.setSpeechRate(0.42);
      _ttsReady = true;
    } catch (_) {
      _ttsReady = false;
    }
  }

  @override
  Future<void> speak(String text, {bool arabic = false}) async {
    if (!_ttsReady || text.trim().isEmpty) return;
    if (_sttReady) await _stt.stop();
    await _tts.setLanguage(arabic ? 'ar-SA' : 'en-US');
    await _tts.speak(text);
  }

  @override
  Future<void> listen({required bool arabic, required void Function(String words, bool isFinal) onResult}) async {
    if (!_sttReady) return;
    await _tts.stop();
    await _stt.listen(
      listenOptions: SpeechListenOptions(
        localeId: arabic ? 'ar_SA' : 'en_US',
        listenFor: const Duration(seconds: 30),
        pauseFor: const Duration(seconds: 3),
        partialResults: true,
        listenMode: ListenMode.dictation,
      ),
      onResult: (r) => onResult(r.recognizedWords, r.finalResult),
    );
  }

  @override
  Future<void> stopListening() async {
    if (_sttReady) await _stt.stop();
  }

  @override
  Future<void> dispose() async {
    if (_sttReady) await _stt.cancel();
    await _tts.stop();
  }
}

/// Records on the phone and sends the audio to the server (faster-whisper); plays the
/// server's Kokoro voice. The recording is deleted right after it is sent.
class ServerVoice implements Voice {
  ServerVoice(this._api);

  final Api _api;
  final AudioRecorder _recorder = AudioRecorder();
  final AudioPlayer _player = AudioPlayer();
  final DeviceVoice _fallback = DeviceVoice();
  bool _canRecord = false;
  Completer<void>? _stop;

  static const _speechDb = -35.0;
  static const _silenceDb = -45.0;
  static const _silenceAfterSpeech = Duration(milliseconds: 1600);
  static const _noSpeechTimeout = Duration(seconds: 8);
  static const _maxLength = Duration(seconds: 30);

  @override
  bool get canListen => _canRecord;

  @override
  Future<void> init() async {
    try {
      _canRecord = await _recorder.hasPermission();
    } catch (_) {
      _canRecord = false;
    }
    await _fallback.initTts();
  }

  @override
  Future<void> speak(String text, {bool arabic = false}) async {
    if (text.trim().isEmpty) return;
    // Kokoro's voice is English; Arabic uses the phone's voice.
    if (arabic) return _fallback.speak(text, arabic: true);
    try {
      final audio = await _api.speak(text);
      await _player.stop();
      final done = _player.onPlayerComplete.first;
      await _player.play(BytesSource(audio, mimeType: 'audio/mpeg'));
      await done.timeout(const Duration(seconds: 30), onTimeout: () {});
    } on Exception {
      await _fallback.speak(text);
    }
  }

  @override
  Future<void> listen({required bool arabic, required void Function(String words, bool isFinal) onResult}) async {
    if (!_canRecord || _stop != null) return;
    await _player.stop();
    final dir = await getTemporaryDirectory();
    final path = '${dir.path}/speech-${DateTime.now().millisecondsSinceEpoch}.m4a';
    final stop = _stop = Completer<void>();
    await _recorder.start(const RecordConfig(encoder: AudioEncoder.aacLc, sampleRate: 16000, numChannels: 1), path: path);
    onResult('', false);

    // Stop by itself after the learner finishes speaking.
    final started = DateTime.now();
    DateTime? heard;
    DateTime? quietSince;
    final sub = _recorder.onAmplitudeChanged(const Duration(milliseconds: 200)).listen((a) {
      final now = DateTime.now();
      if (a.current > _speechDb) {
        heard ??= now;
        quietSince = null;
      } else if (heard != null && a.current < _silenceDb) {
        quietSince ??= now;
        if (now.difference(quietSince!) >= _silenceAfterSpeech && !stop.isCompleted) stop.complete();
      }
      final noSpeech = heard == null && now.difference(started) >= _noSpeechTimeout;
      if ((noSpeech || now.difference(started) >= _maxLength) && !stop.isCompleted) stop.complete();
    });

    await stop.future;
    await sub.cancel();
    _stop = null;
    final file = await _recorder.stop();
    if (file == null) return onResult('', true);
    final recording = File(file);
    try {
      if (heard == null) return onResult('', true);
      final text = await _api.transcribe(await recording.readAsBytes(), 'audio/mp4', arabic: arabic);
      onResult(text, true);
    } on ApiException {
      onResult('', true);
    } finally {
      if (await recording.exists()) await recording.delete();
    }
  }

  @override
  Future<void> stopListening() async {
    final stop = _stop;
    if (stop != null && !stop.isCompleted) stop.complete();
  }

  @override
  Future<void> dispose() async {
    await stopListening();
    await _recorder.dispose();
    await _player.dispose();
    await _fallback.dispose();
  }
}
