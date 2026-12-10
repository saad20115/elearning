/// Values passed at build time, never committed. Keep them in a git-ignored
/// app/env.json and run:  flutter run --dart-define-from-file=env.json
abstract final class AppConfig {
  static const serverUrl = String.fromEnvironment('SERVER_URL', defaultValue: 'http://127.0.0.1:8080');
  static const familyToken = String.fromEnvironment('FAMILY_TOKEN');

  // Optional: reminders through Firebase Cloud Messaging (values from the Firebase console).
  static const firebaseProjectId = String.fromEnvironment('FIREBASE_PROJECT_ID');
  static const firebaseSenderId = String.fromEnvironment('FIREBASE_SENDER_ID');
  static const firebaseIosApiKey = String.fromEnvironment('FIREBASE_IOS_API_KEY');
  static const firebaseIosAppId = String.fromEnvironment('FIREBASE_IOS_APP_ID');
  static const firebaseAndroidApiKey = String.fromEnvironment('FIREBASE_ANDROID_API_KEY');
  static const firebaseAndroidAppId = String.fromEnvironment('FIREBASE_ANDROID_APP_ID');
  static const iosBundleId = String.fromEnvironment('IOS_BUNDLE_ID', defaultValue: 'com.elitetech.elearningApp');
}
