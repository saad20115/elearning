import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import 'models.dart';
import 'theme.dart';

/// Pictures exported from the Figma file (assets/illustrations).
const _illustrations = {'parrot', 'girl', 'boy', 'dad', 'apple', 'banana', 'car', 'cat', 'lion'};

/// Kid picture words; must match server/src/kidVocab.ts.
const pictureWords = {
  'apple': ('apple', 'تفاحة'),
  'banana': ('banana', 'موزة'),
  'car': ('car', 'سيارة'),
  'cat': ('cat', 'قطة'),
};

class Illustration extends StatelessWidget {
  const Illustration(this.name, {super.key, this.size = 96});
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) => SvgPicture.asset(
        'assets/illustrations/${_illustrations.contains(name) ? name : 'parrot'}.svg',
        width: size,
        height: size,
      );
}

String avatarPicture(String avatar) => avatar == 'mom' ? 'girl' : avatar;

/// English text inside the Arabic (RTL) app.
class En extends StatelessWidget {
  const En(this.text, {super.key, this.style, this.textAlign});
  final String text;
  final TextStyle? style;
  final TextAlign? textAlign;

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.ltr,
        child: Text(text, style: style, textAlign: textAlign),
      );
}

/// Each spoken word, green when heard right and coral when missed.
class WordMarks extends StatelessWidget {
  const WordMarks(this.result, {super.key});
  final MatchResult result;

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.ltr,
        child: Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final w in result.words)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: w.ok ? AppColors.greenSoft : AppColors.coralSoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  w.word,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: w.ok ? AppColors.green : AppColors.coral,
                  ),
                ),
              ),
          ],
        ),
      );
}

class PinDots extends StatelessWidget {
  const PinDots({super.key, required this.filled, this.error = false});
  final int filled;
  final bool error;

  @override
  Widget build(BuildContext context) => Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < 4; i++)
            Container(
              key: ValueKey('dot$i'),
              margin: const EdgeInsets.all(10),
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: i < filled ? (error ? AppColors.coral : AppColors.primary) : Colors.transparent,
                border: Border.all(color: error ? AppColors.coral : AppColors.primary, width: 2),
              ),
            ),
        ],
      );
}

/// Phone-style number pad. Digits are always laid out left-to-right.
class PinPad extends StatelessWidget {
  const PinPad({super.key, required this.onDigit, required this.onBackspace});
  final ValueChanged<String> onDigit;
  final VoidCallback onBackspace;

  @override
  Widget build(BuildContext context) {
    Widget key(String label, VoidCallback onTap, {Widget? child}) => Padding(
          padding: const EdgeInsets.all(8),
          child: Material(
            color: Colors.white,
            shape: const CircleBorder(side: BorderSide(color: AppColors.line, width: 2)),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: onTap,
              child: SizedBox(
                width: 76,
                height: 76,
                child: Center(
                  child: child ??
                      Text(label, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w700, color: AppColors.ink)),
                ),
              ),
            ),
          ),
        );
    final rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
    ];
    return Directionality(
      textDirection: TextDirection.ltr,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final r in rows)
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [for (final d in r) key(d, () => onDigit(d))]),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const SizedBox(width: 92),
              key('0', () => onDigit('0')),
              key('⌫', onBackspace, child: const Icon(Icons.backspace_outlined, color: AppColors.muted, semanticLabel: 'مسح')),
            ],
          ),
        ],
      ),
    );
  }
}

/// Rounded white card used across screens.
class SoftCard extends StatelessWidget {
  const SoftCard({super.key, required this.child, this.color = Colors.white, this.padding = const EdgeInsets.all(16)});
  final Widget child;
  final Color color;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Container(
        padding: padding,
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: AppColors.line),
        ),
        child: child,
      );
}

void showMessage(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating));
}
