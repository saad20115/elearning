import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Colors from the Figma design.
abstract final class AppColors {
  static const bg = Color(0xFFFFF8EE);
  static const ink = Color(0xFF1F2340);
  static const muted = Color(0xFF6B7090);
  static const primary = Color(0xFF6C4DF6);
  static const primarySoft = Color(0xFFECE8FF);
  static const green = Color(0xFF2DBE7E);
  static const greenSoft = Color(0xFFDDF6EA);
  static const coral = Color(0xFFFF6B6B);
  static const coralSoft = Color(0xFFFFE3E3);
  static const sky = Color(0xFF3DB8FF);
  static const skySoft = Color(0xFFDFF3FF);
  static const yellowSoft = Color(0xFFFFF1C9);
  static const line = Color(0xFFECE6DA);
  static const grayBg = Color(0xFFF6F6FB);
}

ThemeData buildTheme({bool googleFonts = true}) {
  final base = ThemeData(
    useMaterial3: true,
    fontFamily: googleFonts ? GoogleFonts.cairo().fontFamily : null,
    colorScheme: ColorScheme.fromSeed(
      seedColor: AppColors.primary,
      primary: AppColors.primary,
      surface: AppColors.bg,
    ),
    scaffoldBackgroundColor: AppColors.bg,
  );
  final text = base.textTheme.apply(bodyColor: AppColors.ink, displayColor: AppColors.ink);
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(20));
  return base.copyWith(
    textTheme: text,
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.bg,
      foregroundColor: AppColors.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: true,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(60),
        shape: shape,
        textStyle: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(60),
        shape: shape,
        side: const BorderSide(color: AppColors.line, width: 2),
        foregroundColor: AppColors.ink,
        textStyle: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: AppColors.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: AppColors.line),
      ),
    ),
  );
}
