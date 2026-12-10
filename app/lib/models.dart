// Shapes of the server's JSON responses (server/src/app.ts).

int _int(Object? v) => (v as num?)?.toInt() ?? 0;
int? _intOrNull(Object? v) => (v as num?)?.toInt();
String _str(Object? v) => v is String ? v : '';
List<String> _strs(Object? v) => v is List ? v.whereType<String>().toList() : const [];
Map<String, dynamic> _map(Object? v) => v is Map<String, dynamic> ? v : const {};

enum Track {
  kid('طفل'),
  beginner('مبتدئ'),
  free('محادثة حرة');

  const Track(this.labelAr);
  final String labelAr;

  static Track parse(Object? v) => Track.values.firstWhere((t) => t.name == v, orElse: () => Track.free);
}

class Profile {
  const Profile({
    required this.id,
    required this.name,
    required this.track,
    required this.avatar,
    required this.level,
    required this.age,
    required this.dailyMinutes,
    required this.allowedFrom,
    required this.allowedTo,
    required this.topics,
    this.games = const [],
    this.reminders,
  });

  factory Profile.fromJson(Map<String, dynamic> j) => Profile(
        id: _int(j['id']),
        name: _str(j['name']),
        track: Track.parse(j['track']),
        avatar: _str(j['avatar']),
        level: _str(j['level']),
        age: _intOrNull(j['age']),
        dailyMinutes: _int(j['dailyMinutes']),
        allowedFrom: _int(j['allowedFrom']),
        allowedTo: _int(j['allowedTo']),
        topics: _strs(j['topics']),
        games: _strs(j['games']),
        reminders: j['reminders'] is Map<String, dynamic> ? ReminderSettings.fromJson(j['reminders'] as Map<String, dynamic>) : null,
      );

  final int id;
  final String name;
  final Track track;
  final String avatar;
  final String level;
  final int? age;
  final int dailyMinutes;
  final int allowedFrom;
  final int allowedTo;
  final List<String> topics;

  /// Kid games the parent allows (see [KidGame]).
  final List<String> games;

  /// Null = the server's defaults.
  final ReminderSettings? reminders;

  bool get isKid => track == Track.kid;
}

/// The four kid games of the plan; each is a turn inside the conversation.
enum KidGame {
  choosePicture('choose_picture', 'اسمع واختر'),
  repeatAfterMe('repeat_after_me', 'ردّد مثلي'),
  sayPicture('say_picture', 'قل ما ترى'),
  talkFriend('talk_friend', 'تكلّم مع صديقك');

  const KidGame(this.key, this.labelAr);
  final String key;
  final String labelAr;
}

enum ReminderKind {
  daily('daily', 'تذكير التدريب اليومي'),
  streak('streak', 'حماية السلسلة (10:30 مساءً)'),
  comeback('comeback', 'العودة بعد انقطاع يومين'),
  weekly('weekly', 'التقرير الأسبوعي (الجمعة صباحًا)');

  const ReminderKind(this.key, this.labelAr);
  final String key;
  final String labelAr;
}

class ReminderSettings {
  const ReminderSettings({
    this.enabled = const {'daily', 'streak', 'comeback', 'weekly'},
    this.dailyAt = '21:00',
    this.days = const {0, 1, 2, 3, 4, 5, 6},
    this.quietFrom = 23,
    this.quietTo = 7,
    this.lang = 'ar',
  });

  factory ReminderSettings.fromJson(Map<String, dynamic> j) => ReminderSettings(
        enabled: _strs(j['enabled']).toSet(),
        dailyAt: _str(j['dailyAt']).isEmpty ? '21:00' : _str(j['dailyAt']),
        days: (j['days'] as List? ?? const []).whereType<num>().map((d) => d.toInt()).toSet(),
        quietFrom: _int(j['quietFrom']),
        quietTo: _int(j['quietTo']),
        lang: j['lang'] == 'en' ? 'en' : 'ar',
      );

  final Set<String> enabled;
  final String dailyAt;

  /// 0 = Sunday ... 6 = Saturday.
  final Set<int> days;
  final int quietFrom;
  final int quietTo;
  final String lang;

  Map<String, Object?> toJson() => {
        'enabled': enabled.toList(),
        'dailyAt': dailyAt,
        'days': (days.toList()..sort()),
        'quietFrom': quietFrom,
        'quietTo': quietTo,
        'lang': lang,
      };

  ReminderSettings copyWith({Set<String>? enabled, String? dailyAt, Set<int>? days, int? quietFrom, int? quietTo, String? lang}) =>
      ReminderSettings(
        enabled: enabled ?? this.enabled,
        dailyAt: dailyAt ?? this.dailyAt,
        days: days ?? this.days,
        quietFrom: quietFrom ?? this.quietFrom,
        quietTo: quietTo ?? this.quietTo,
        lang: lang ?? this.lang,
      );
}

class ParentSettings {
  const ParentSettings(this.llmProvider, this.claudeAvailable);
  factory ParentSettings.fromJson(Map<String, dynamic> j) =>
      ParentSettings(j['llmProvider'] == 'claude' ? 'claude' : 'local', j['claudeAvailable'] == true);
  final String llmProvider;
  final bool claudeAvailable;
}

class Topic {
  const Topic(this.key, this.ar);
  final String key;
  final String ar;
}

class Meta {
  const Meta({required this.topics, required this.pinSet, this.speech = false});
  factory Meta.fromJson(Map<String, dynamic> j) => Meta(
        topics: (j['topics'] as List? ?? const [])
            .map((t) => Topic(_str(_map(t)['key']), _str(_map(t)['ar'])))
            .toList(),
        pinSet: j['pinSet'] == true,
        speech: j['speech'] == true,
      );
  final List<Topic> topics;
  final bool pinSet;

  /// The server offers Whisper + Kokoro speech.
  final bool speech;
}

enum ActivityType { none, choosePicture, repeatAfterMe, sayPicture, talkFriend }

class Activity {
  const Activity(this.type, this.target, this.options);
  factory Activity.fromJson(Map<String, dynamic> j) => Activity(
        switch (j['type']) {
          'choose_picture' => ActivityType.choosePicture,
          'repeat_after_me' => ActivityType.repeatAfterMe,
          'say_picture' => ActivityType.sayPicture,
          'talk_friend' => ActivityType.talkFriend,
          _ => ActivityType.none,
        },
        _str(j['target']),
        _strs(j['options']),
      );
  final ActivityType type;
  final String target;
  final List<String> options;
}

class Hint {
  const Hint(this.starter, this.keywords, this.modelSentence, this.modelSentenceAr);
  factory Hint.fromJson(Map<String, dynamic> j) =>
      Hint(_str(j['starter']), _strs(j['keywords']), _str(j['modelSentence']), _str(j['modelSentenceAr']));
  final String starter;
  final List<String> keywords;
  final String modelSentence;
  final String modelSentenceAr;

  /// Hint steps that have something to show, in order.
  int get steps => [starter.isNotEmpty, keywords.isNotEmpty, modelSentence.isNotEmpty, modelSentenceAr.isNotEmpty]
      .lastIndexWhere((x) => x) + 1;
}

class Turn {
  const Turn({
    required this.isCorrect,
    required this.corrected,
    required this.reply,
    this.replyAr = '',
    required this.explanationAr,
    required this.newSentenceEn,
    required this.newSentenceAr,
    required this.activity,
    required this.hint,
  });

  factory Turn.fromJson(Map<String, dynamic> j) {
    final ns = _map(j['newSentence']);
    return Turn(
      isCorrect: j['isCorrect'] != false,
      corrected: _str(j['corrected']),
      reply: _str(j['reply']),
      replyAr: _str(j['replyAr']),
      explanationAr: _str(j['explanationAr']),
      newSentenceEn: _str(ns['en']),
      newSentenceAr: _str(ns['ar']),
      activity: Activity.fromJson(_map(j['activity'])),
      hint: Hint.fromJson(_map(j['hint'])),
    );
  }

  final bool isCorrect;
  final String corrected;
  final String reply;

  /// Arabic translation of [reply]: always shown for beginners, on tap for free talk.
  final String replyAr;
  final String explanationAr;
  final String newSentenceEn;
  final String newSentenceAr;
  final Activity activity;
  final Hint hint;

  /// The sentence the learner is asked to repeat, if any.
  String get practiceSentence => corrected.isNotEmpty ? corrected : newSentenceEn;
}

class TurnResult {
  const TurnResult(this.sessionId, this.turn, this.savedSentenceId, this.minutesLeft, {this.promoted = false});
  factory TurnResult.fromJson(Map<String, dynamic> j) => TurnResult(
        _int(j['sessionId']),
        Turn.fromJson(_map(j['turn'])),
        _intOrNull(j['savedSentenceId']),
        _intOrNull(j['minutesLeft']),
        promoted: j['promoted'] == true,
      );
  final int sessionId;
  final Turn turn;
  final int? savedSentenceId;
  final int? minutesLeft;

  /// A beginner has just moved up to free talk.
  final bool promoted;
}

class WordMark {
  const WordMark(this.word, this.ok);
  final String word;
  final bool ok;
}

class MatchResult {
  const MatchResult(this.percent, this.passed, this.words);
  factory MatchResult.fromJson(Map<String, dynamic> j) => MatchResult(
        _int(j['percent']),
        j['passed'] == true,
        (j['words'] as List? ?? const []).map((w) => WordMark(_str(_map(w)['word']), _map(w)['ok'] == true)).toList(),
      );
  final int percent;
  final bool passed;
  final List<WordMark> words;
}

class ReviewSentence {
  const ReviewSentence(this.id, this.en, this.ar);
  final int id;
  final String en;
  final String ar;
}

class SessionSummary {
  const SessionSummary(this.minutes, this.turns, this.stars, this.newSentences, this.streakDays);
  factory SessionSummary.fromJson(Map<String, dynamic> j) => SessionSummary(
        _int(j['minutes']),
        _int(j['turns']),
        _int(j['stars']),
        _int(j['newSentences']),
        _int(j['streakDays']),
      );
  final int minutes;
  final int turns;
  final int stars;
  final int newSentences;
  final int streakDays;
}

class ProfileStatus {
  const ProfileStatus(this.minutesLeft, this.blocked, this.streakDays);
  factory ProfileStatus.fromJson(Map<String, dynamic> j) =>
      ProfileStatus(_intOrNull(j['minutesLeft']), j['blocked'] as String?, _int(j['streakDays']));
  final int? minutesLeft;
  final String? blocked;
  final int streakDays;
}

class DayMinutes {
  const DayMinutes(this.date, this.minutes);
  final String date;
  final int minutes;
}

class Dashboard {
  const Dashboard({
    required this.profile,
    required this.todayMinutes,
    required this.week,
    required this.weekStars,
    required this.weekPracticeDays,
    required this.weekArabicBridge,
    required this.sentencesTotal,
  });

  factory Dashboard.fromJson(Map<String, dynamic> j) => Dashboard(
        profile: Profile.fromJson(_map(j['profile'])),
        todayMinutes: _int(j['todayMinutes']),
        week: (j['week'] as List? ?? const [])
            .map((d) => DayMinutes(_str(_map(d)['date']), _int(_map(d)['minutes'])))
            .toList(),
        weekStars: _int(j['weekStars']),
        weekPracticeDays: _int(j['weekPracticeDays']),
        weekArabicBridge: _int(j['weekArabicBridge']),
        sentencesTotal: _int(j['sentencesTotal']),
      );

  final Profile profile;
  final int todayMinutes;
  final List<DayMinutes> week;
  final int weekStars;
  final int weekPracticeDays;
  final int weekArabicBridge;
  final int sentencesTotal;
}
