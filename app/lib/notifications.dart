import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'api.dart';
import 'config.dart';

/// Push reminders through Firebase Cloud Messaging. Firebase is set up from
/// --dart-define values (see README); without them reminders are simply off.
abstract final class Notifications {
  static FirebaseOptions? get _options {
    final ios = !kIsWeb && Platform.isIOS;
    final apiKey = ios ? AppConfig.firebaseIosApiKey : AppConfig.firebaseAndroidApiKey;
    final appId = ios ? AppConfig.firebaseIosAppId : AppConfig.firebaseAndroidAppId;
    if (apiKey.isEmpty || appId.isEmpty || AppConfig.firebaseProjectId.isEmpty) return null;
    return FirebaseOptions(
      apiKey: apiKey,
      appId: appId,
      messagingSenderId: AppConfig.firebaseSenderId,
      projectId: AppConfig.firebaseProjectId,
      iosBundleId: ios ? AppConfig.iosBundleId : null,
    );
  }

  /// Asks for permission (first time only) and registers this phone with the server.
  /// [profileId] = the adult using this phone; null when a parent opens their area.
  static Future<void> register(Api api, {int? profileId}) async {
    final options = _options;
    if (options == null) return;
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp(options: options);
      final messaging = FirebaseMessaging.instance;
      final settings = await messaging.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      if (Platform.isIOS && await messaging.getAPNSToken() == null) return; // APNs not ready yet; next time
      // The server sends with firebase-admin's `token` target, which takes a
      // registration token; the newer register()/FID flow needs server changes too.
      // ignore: deprecated_member_use
      final token = await messaging.getToken();
      if (token == null) return;
      await api.registerDevice(token, Platform.isIOS ? 'ios' : 'android', profileId: profileId);
    } catch (e) {
      debugPrint('notifications unavailable: $e');
    }
  }
}
