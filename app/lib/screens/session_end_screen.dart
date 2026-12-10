import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets.dart';
import 'conversation_screen.dart';

const _stickers = ['lion', 'cat', 'car', 'apple', 'banana'];

/// A kid earns one sticker per session; it changes from session to session.
String stickerFor(SessionSummary s) => _stickers[(s.stars + s.minutes + s.newSentences + s.streakDays) % _stickers.length];

class _Sticker extends StatelessWidget {
  const _Sticker({required this.picture});
  final String picture;

  @override
  Widget build(BuildContext context) => Center(
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0.4, end: 1),
          duration: const Duration(milliseconds: 600),
          curve: Curves.elasticOut,
          builder: (_, scale, child) => Transform.scale(scale: scale, child: child),
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.yellowSoft,
              shape: BoxShape.circle,
              border: Border.all(color: const Color(0xFFFFC23D), width: 4),
            ),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Illustration(picture, size: 90),
              const Text('ملصق جديد!', style: TextStyle(fontWeight: FontWeight.w800)),
            ]),
          ),
        ),
      );
}

class SessionEndScreen extends StatelessWidget {
  const SessionEndScreen({super.key, required this.api, required this.profile, required this.summary});
  final Api api;
  final Profile profile;
  final SessionSummary summary;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final shownStars = summary.stars.clamp(0, 5);
    Widget stat(String value, String label, Color color) => Expanded(
          child: SoftCard(
            color: color,
            padding: const EdgeInsets.symmetric(vertical: 14),
            child: Column(children: [
              Text(value, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
              Text(label, style: t.bodySmall),
            ]),
          ),
        );
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 24),
            const Illustration('parrot', size: 150),
            const SizedBox(height: 16),
            Text('أحسنت يا ${profile.name}!',
                textAlign: TextAlign.center, style: t.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 0; i < 5; i++)
                  Icon(
                    Icons.star_rounded,
                    size: 44,
                    color: i < shownStars ? const Color(0xFFFFC23D) : AppColors.line,
                  ),
              ],
            ),
            Text('${summary.stars} نجمة', textAlign: TextAlign.center, style: t.titleMedium),
            if (profile.isKid && summary.stars > 0) ...[
              const SizedBox(height: 20),
              _Sticker(picture: stickerFor(summary)),
            ],
            const SizedBox(height: 24),
            Row(children: [
              stat('${summary.minutes}', 'دقيقة', AppColors.skySoft),
              const SizedBox(width: 8),
              stat('${summary.newSentences}', 'جملة جديدة', AppColors.greenSoft),
              const SizedBox(width: 8),
              stat('${summary.streakDays}', 'أيام متتالية', AppColors.yellowSoft),
            ]),
            const SizedBox(height: 32),
            FilledButton(
              onPressed: () => Navigator.of(context).pushReplacement(
                MaterialPageRoute(builder: (_) => ConversationScreen(api: api, profile: profile)),
              ),
              child: const Text('نتكلم مرة ثانية'),
            ),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: () => Navigator.of(context).pop(), child: const Text('إنهاء')),
          ],
        ),
      ),
    );
  }
}
