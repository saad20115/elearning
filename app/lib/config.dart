/// Values passed at build time, never committed:
///   flutter run --dart-define=SERVER_URL=http://192.168.1.20:8080 --dart-define=FAMILY_TOKEN=...
/// or keep them in a git-ignored file and use --dart-define-from-file=env.json
abstract final class AppConfig {
  static const serverUrl = String.fromEnvironment('SERVER_URL', defaultValue: 'http://127.0.0.1:8080');
  static const familyToken = String.fromEnvironment('FAMILY_TOKEN');
}
