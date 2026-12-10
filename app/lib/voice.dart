import 'package:flutter_tts/flutter_tts.dart';
import 'package:speech_to_text/speech_to_text.dart';

/// On-device speech: recognition (English or Arabic) and English text-to-speech.
class Voice {
  final SpeechToText _stt = SpeechToText();
  final FlutterTts _tts = FlutterTts();
  bool _sttReady = false;
  bool _ttsReady = false;

  bool get canListen => _sttReady;
  bool get isListening => _stt.isListening;

  Future<void> init() async {
    try {
      _sttReady = await _stt.initialize();
    } catch (_) {
      _sttReady = false;
    }
    try {
      await _tts.awaitSpeakCompletion(true);
      await _tts.setSpeechRate(0.42);
      _ttsReady = true;
    } catch (_) {
      _ttsReady = false;
    }
  }

  Future<void> speak(String text, {bool arabic = false}) async {
    if (!_ttsReady || text.trim().isEmpty) return;
    await _stt.stop();
    await _tts.setLanguage(arabic ? 'ar-SA' : 'en-US');
    await _tts.speak(text);
  }

  /// Calls [onResult] with partial results, then once with isFinal = true.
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

  Future<void> stopListening() => _stt.stop();

  Future<void> dispose() async {
    await _stt.cancel();
    await _tts.stop();
  }
}
