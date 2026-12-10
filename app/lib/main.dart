import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'api.dart';
import 'screens/home_screen.dart';
import 'theme.dart';

void main() {
  runApp(ElearningApp(api: Api()));
}

class ElearningApp extends StatelessWidget {
  const ElearningApp({super.key, required this.api, this.googleFonts = true});
  final Api api;
  final bool googleFonts;

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'تكلم',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(googleFonts: googleFonts),
        locale: const Locale('ar'),
        supportedLocales: const [Locale('ar'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: HomeScreen(api: api),
      );
}
