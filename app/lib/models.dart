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

  bool get isKid => track == Track.kid;
}

class Topic {
  const Topic(this.key, this.ar);
  final String key;
  final String ar;
}

class Meta {
  const Meta({required this.topics, required this.pinSet});
  factory Meta.fromJson(Map<String, dynamic> j) => Meta(
        topics: (j['topics'] as List? ?? const [])
            .map((t) => Topic(_str(_map(t)['key']), _str(_map(t)['ar'])))
            .toList(),
        pinSet: j['pinSet'] == true,
      );
  final List<Topic> topics;
  final bool pinSet;
}

enum ActivityType { none, choosePicture, sayPicture }

class Activity {
  const Activity(this.type, this.target, this.options);
  factory Activity.fromJson(Map<String, dynamic> j) => Activity(
        switch (j['type']) {
          'choose_picture' => ActivityType.choosePicture,
          'say_picture' => ActivityType.sayPicture,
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
  final String explanationAr;
  final String newSentenceEn;
  final String newSentenceAr;
  final Activity activity;
  final Hint hint;

  /// The sentence the learner is asked to repeat, if any.
  String get practiceSentence => corrected.isNotEmpty ? corrected : newSentenceEn;
}

class TurnResult {
  const TurnResult(this.sessionId, this.turn, this.savedSentenceId, this.minutesLeft);
  factory TurnResult.fromJson(Map<String, dynamic> j) => TurnResult(
        _int(j['sessionId']),
        Turn.fromJson(_map(j['turn'])),
        _intOrNull(j['savedSentenceId']),
        _intOrNull(j['minutesLeft']),
      );
  final int sessionId;
  final Turn turn;
  final int? savedSentenceId;
  final int? minutesLeft;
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
