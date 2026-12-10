import 'dart:convert';

import 'package:elearning_app/api.dart';
import 'package:elearning_app/main.dart';
import 'package:elearning_app/models.dart';
import 'package:elearning_app/screens/pin_screen.dart';
import 'package:elearning_app/screens/session_end_screen.dart';
import 'package:elearning_app/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A fake server: answers by "METHOD /path" and records requests.
MockClient fakeServer(Map<String, (int, Object)> routes, List<http.Request> seen) => MockClient((req) async {
      seen.add(req);
      final r = routes['${req.method} ${req.url.path}'] ?? (404, {'error': 'not_found'});
      return http.Response(jsonEncode(r.$2), r.$1, headers: {'content-type': 'application/json; charset=utf-8'});
    });

Map<String, Object?> profileJson(int id, String name, String track) => {
      'id': id,
      'name': name,
      'track': track,
      'avatar': track == 'kid' ? 'girl' : 'dad',
      'level': 'A1',
      'age': null,
      'dailyMinutes': 10,
      'allowedFrom': 0,
      'allowedTo': 24,
      'topics': <String>[],
    };

Widget wrap(Widget child) => MaterialApp(
      theme: buildTheme(googleFonts: false),
      locale: const Locale('ar'),
      home: child,
    );

void main() {
  group('models', () {
    test('parses a kid picture turn', () {
      final r = TurnResult.fromJson({
        'sessionId': 3,
        'savedSentenceId': null,
        'minutesLeft': 7,
        'turn': {
          'isCorrect': false,
          'corrected': 'It is a cat.',
          'reply': 'Yes! It is a cat. Where is the apple?',
          'explanationAr': '',
          'newSentence': {'en': '', 'ar': ''},
          'activity': {'type': 'choose_picture', 'target': 'apple', 'options': ['cat', 'apple', 'car', 'banana']},
          'hint': {'starter': 'It is', 'keywords': ['apple'], 'modelSentence': '', 'modelSentenceAr': ''},
        },
      });
      expect(r.minutesLeft, 7);
      expect(r.turn.activity.type, ActivityType.choosePicture);
      expect(r.turn.practiceSentence, 'It is a cat.');
      expect(r.turn.hint.steps, 2);
    });

    test('parses the new games, the translation and a promotion', () {
      final r = TurnResult.fromJson({
        'sessionId': 3,
        'promoted': true,
        'turn': {
          'reply': 'Say it with me: I like cats.',
          'replyAr': 'قلها معي: أحب القطط.',
          'activity': {'type': 'repeat_after_me', 'target': 'I like cats.', 'options': []},
        },
      });
      expect(r.promoted, isTrue);
      expect(r.turn.replyAr, 'قلها معي: أحب القطط.');
      expect(r.turn.activity.type, ActivityType.repeatAfterMe);
      final friend = Activity.fromJson({'type': 'talk_friend', 'target': '', 'options': ['cat']});
      expect(friend.type, ActivityType.talkFriend);
    });

    test('reminder settings round-trip and keep defaults', () {
      final s = ReminderSettings.fromJson({'enabled': ['daily'], 'dailyAt': '20:30', 'days': [5, 0], 'quietFrom': 22, 'quietTo': 6, 'lang': 'en'});
      expect(s.toJson(), {'enabled': ['daily'], 'dailyAt': '20:30', 'days': [0, 5], 'quietFrom': 22, 'quietTo': 6, 'lang': 'en'});
      const d = ReminderSettings();
      expect(d.dailyAt, '21:00');
      expect(d.enabled, hasLength(4));
      expect(Profile.fromJson({...profileJson(1, 'سارة', 'kid'), 'games': ['choose_picture']}).games, ['choose_picture']);
    });
  });

  group('api', () {
    test('sends the family token and the parent PIN, and maps errors', () async {
      final seen = <http.Request>[];
      final api = Api(
        baseUrl: 'http://server',
        token: 'family-token',
        client: fakeServer({
          'POST /parent/verify': (200, {'ok': true}),
          'GET /profiles/1/dashboard': (403, {'error': 'wrong_pin', 'message': 'wrong parent PIN'}),
          'POST /profiles/1/sessions': (403, {'error': 'time_up', 'message': 'daily time is used up'}),
        }, seen),
      );
      await api.verifyPin('4821');
      expect(seen.last.headers['authorization'], 'Bearer family-token');
      expect(seen.last.headers['x-parent-pin'], '4821');
      expect(api.parentPin, '4821');

      await expectLater(api.dashboard(1), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'wrong_pin')));
      try {
        await api.startSession(1);
        fail('expected time_up');
      } on ApiException catch (e) {
        expect(e.arabic, contains('انتهى وقت اليوم'));
      }
      // A conversation request never carries the parent PIN.
      expect(seen.last.headers.containsKey('x-parent-pin'), isFalse);
    });

    test('server speech flag, kid reminders with the PIN, and the model choice', () async {
      final seen = <http.Request>[];
      final api = Api(
        baseUrl: 'http://server',
        token: 't',
        client: fakeServer({
          'GET /meta': (200, {'topics': [], 'pinSet': true, 'speech': true}),
          'PUT /profiles/2/reminders': (200, {'reminders': const ReminderSettings(lang: 'en').toJson()}),
          'PUT /parent/settings': (200, {'llmProvider': 'claude', 'claudeAvailable': true}),
        }, seen),
      );
      await api.meta();
      expect(api.serverSpeech, isTrue);
      api.parentPin = '4821';
      final saved = await api.setReminders(2, const ReminderSettings(lang: 'en'));
      expect(saved.lang, 'en');
      expect(seen.last.headers['x-parent-pin'], '4821');
      final s = await api.setLlmProvider('claude');
      expect(s.llmProvider, 'claude');
      expect(jsonDecode(seen.last.body), {'llmProvider': 'claude'});
    });

    test('reports a network failure', () async {
      final api = Api(baseUrl: 'http://server', token: 't', client: MockClient((_) => throw http.ClientException('down')));
      await expectLater(api.profiles(), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'network')));
    });
  });

  group('screens', () {
    setUp(() {
      // iPhone-sized screen (390x844 logical, as in the Figma frames).
      final view = TestWidgetsFlutterBinding.instance.platformDispatcher.implicitView!;
      view.physicalSize = const Size(1170, 2532);
      view.devicePixelRatio = 3;
    });
    tearDown(() => TestWidgetsFlutterBinding.instance.platformDispatcher.implicitView!.reset());

    testWidgets('home lists the family and is right-to-left', (tester) async {
      final api = Api(
        baseUrl: 'http://server',
        token: 't',
        client: fakeServer({
          'GET /meta': (200, {'topics': [], 'pinSet': true}),
          'GET /profiles': (200, {'profiles': [profileJson(1, 'سارة', 'kid'), profileJson(2, 'أحمد', 'free')]}),
        }, []),
      );
      await tester.pumpWidget(ElearningApp(api: api, googleFonts: false));
      await tester.pumpAndSettle();
      expect(find.text('من يتدرب اليوم؟'), findsOneWidget);
      expect(find.text('سارة'), findsOneWidget);
      expect(find.text('أحمد'), findsOneWidget);
      expect(Directionality.of(tester.element(find.text('سارة'))), TextDirection.rtl);
    });

    testWidgets('a kid gets a sticker at the end of a session', (tester) async {
      final api = Api(baseUrl: 'http://server', token: 't', client: fakeServer({}, []));
      final kid = Profile.fromJson(profileJson(1, 'سارة', 'kid'));
      const summary = SessionSummary(8, 12, 4, 3, 2);
      await tester.pumpWidget(wrap(SessionEndScreen(api: api, profile: kid, summary: summary)));
      await tester.pumpAndSettle();
      expect(find.text('ملصق جديد!'), findsOneWidget);

      final adult = Profile.fromJson(profileJson(2, 'أحمد', 'free'));
      await tester.pumpWidget(wrap(SessionEndScreen(api: api, profile: adult, summary: summary)));
      await tester.pumpAndSettle();
      expect(find.text('ملصق جديد!'), findsNothing);
    });

    testWidgets('first run asks to set up', (tester) async {
      final api = Api(
        baseUrl: 'http://server',
        token: 't',
        client: fakeServer({
          'GET /meta': (200, {'topics': [], 'pinSet': false}),
          'GET /profiles': (200, {'profiles': []}),
        }, []),
      );
      await tester.pumpWidget(ElearningApp(api: api, googleFonts: false));
      await tester.pumpAndSettle();
      expect(find.text('ابدأ الإعداد'), findsOneWidget);
    });

    testWidgets('PIN pad verifies after 4 digits and shows a wrong PIN', (tester) async {
      final seen = <http.Request>[];
      final api = Api(
        baseUrl: 'http://server',
        token: 't',
        client: fakeServer({'POST /parent/verify': (403, {'error': 'wrong_pin'})}, seen),
      );
      await tester.pumpWidget(wrap(PinScreen(api: api)));
      for (final d in ['1', '2', '3']) {
        await tester.tap(find.text(d));
      }
      await tester.pump();
      expect(seen, isEmpty);
      await tester.tap(find.text('4'));
      await tester.pumpAndSettle();
      expect(seen.single.headers['x-parent-pin'], '1234');
      expect(find.text('الرمز غير صحيح.'), findsOneWidget);
    });

    testWidgets('creating a PIN asks for it twice', (tester) async {
      final seen = <http.Request>[];
      final api = Api(
        baseUrl: 'http://server',
        token: 't',
        client: fakeServer({'POST /parent/pin': (200, {'ok': true})}, seen),
      );
      await tester.pumpWidget(wrap(PinScreen(api: api, mode: PinMode.create)));
      Future<void> type(String pin) async {
        for (final d in pin.split('')) {
          await tester.tap(find.text(d));
        }
        await tester.pumpAndSettle();
      }

      await type('2580');
      expect(find.text('اكتب الرمز مرة ثانية'), findsOneWidget);
      await type('2581');
      expect(find.text('الرمزان غير متطابقين، ابدأ من جديد.'), findsOneWidget);
      expect(seen, isEmpty);
      await type('2580');
      await type('2580');
      expect(jsonDecode(seen.single.body), {'newPin': '2580'});
    });
  });
}
