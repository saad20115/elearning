import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../voice.dart';
import '../widgets.dart';

/// Quick listen-and-repeat of due sentences at the end of a session.
class ReviewRoundScreen extends StatefulWidget {
  const ReviewRoundScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.sessionId,
    required this.sentences,
  });

  final Api api;
  final Voice voice;
  final int sessionId;
  final List<ReviewSentence> sentences;

  @override
  State<ReviewRoundScreen> createState() => _ReviewRoundScreenState();
}

class _ReviewRoundScreenState extends State<ReviewRoundScreen> {
  int _index = 0;
  MatchResult? _match;
  bool _listening = false;
  String _partial = '';

  ReviewSentence get _current => widget.sentences[_index];

  @override
  void initState() {
    super.initState();
    widget.voice.speak(_current.en);
  }

  Future<void> _repeat() async {
    if (_listening) {
      await widget.voice.stopListening();
      return;
    }
    setState(() {
      _listening = true;
      _partial = '';
    });
    await widget.voice.listen(
      arabic: false,
      onResult: (words, isFinal) async {
        if (!mounted) return;
        setState(() => _partial = words);
        if (!isFinal) return;
        setState(() => _listening = false);
        try {
          final m = await widget.api.attempt(widget.sessionId, expected: _current.en, spoken: words, sentenceId: _current.id);
          if (mounted) setState(() => _match = m);
        } on ApiException catch (e) {
          if (mounted) showMessage(context, e.arabic);
        }
      },
    );
  }

  void _next() {
    if (_index + 1 >= widget.sentences.length) {
      Navigator.of(context).pop();
      return;
    }
    setState(() {
      _index++;
      _match = null;
      _partial = '';
    });
    widget.voice.speak(_current.en);
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final m = _match;
    return Scaffold(
      appBar: AppBar(
        title: Text('مراجعة سريعة ${_index + 1}/${widget.sentences.length}'),
        actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('تخطي'))],
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            children: [
              LinearProgressIndicator(
                value: (_index + 1) / widget.sentences.length,
                borderRadius: BorderRadius.circular(8),
                minHeight: 8,
              ),
              const Spacer(),
              SoftCard(
                padding: const EdgeInsets.all(24),
                child: Column(children: [
                  En(_current.en, textAlign: TextAlign.center, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                  if (_current.ar.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(_current.ar, textAlign: TextAlign.center, style: t.titleMedium?.copyWith(color: AppColors.muted)),
                  ],
                  IconButton(
                    iconSize: 36,
                    onPressed: () => widget.voice.speak(_current.en),
                    icon: const Icon(Icons.volume_up_rounded, color: AppColors.primary),
                  ),
                ]),
              ),
              const SizedBox(height: 16),
              if (_partial.isNotEmpty && m == null) En(_partial, style: t.bodyLarge?.copyWith(color: AppColors.muted)),
              if (m != null) ...[
                WordMarks(m),
                const SizedBox(height: 8),
                Text(
                  m.passed ? 'ممتاز!' : 'قريب! حاول مرة ثانية',
                  style: t.titleMedium?.copyWith(color: m.passed ? AppColors.green : AppColors.coral, fontWeight: FontWeight.w800),
                ),
              ],
              const Spacer(),
              FilledButton.icon(
                onPressed: _repeat,
                icon: Icon(_listening ? Icons.stop_rounded : Icons.mic_rounded),
                label: Text(_listening ? 'أوقف' : 'كرر الجملة'),
              ),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: _next, child: const Text('التالي')),
            ],
          ),
        ),
      ),
    );
  }
}
