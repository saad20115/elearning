import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../voice.dart';
import '../widgets.dart';
import 'review_round_screen.dart';
import 'session_end_screen.dart';

class _Item {
  _Item.user(this.text, {this.arabic = false})
      : fromUser = true,
        turn = null,
        savedSentenceId = null;
  _Item.teacher(TurnResult r)
      : fromUser = false,
        text = r.turn.reply,
        arabic = false,
        turn = r.turn,
        savedSentenceId = r.savedSentenceId;

  final bool fromUser;
  final String text;
  final bool arabic;
  final Turn? turn;
  final int? savedSentenceId;
  MatchResult? match;

  /// The kid's game turn is done (right picture, or the repeat was accepted).
  bool pictureAnswered = false;
  final Set<String> wrongPictures = {};
  int repeatTries = 0;

  /// Free talk: the Arabic translation is shown on tap.
  bool showArabic = false;
}

const _idleHintDelay = Duration(seconds: 8);

/// One conversation. Kids' picture games appear as turns inside it.
class ConversationScreen extends StatefulWidget {
  const ConversationScreen({super.key, required this.api, required this.profile, this.voice});
  final Api api;
  final Profile profile;
  final Voice? voice;

  @override
  State<ConversationScreen> createState() => _ConversationScreenState();
}

enum _Listening { none, reply, replyArabic, repeat }

class _ConversationScreenState extends State<ConversationScreen> {
  late final Voice _voice = widget.voice ?? Voice.create(widget.api, serverSpeech: widget.api.serverSpeech);
  Timer? _idleHint;
  final _items = <_Item>[];
  final _scroll = ScrollController();
  final _textCtrl = TextEditingController();
  int? _sessionId;
  bool _waiting = false;
  String? _error;
  _Listening _listening = _Listening.none;
  String _partial = '';
  int _hintLevel = 0;
  bool _typing = false;
  bool _finishing = false;

  // Kids: daily minutes left, counted down on the device too.
  int? _minutesLeft;
  final _clock = Stopwatch();
  Timer? _ticker;

  Profile get _p => widget.profile;
  _Item? get _lastTeacher => _items.lastWhere((i) => !i.fromUser, orElse: () => _Item.user(''));

  @override
  void initState() {
    super.initState();
    _begin();
  }

  @override
  void dispose() {
    _ticker?.cancel();
    _idleHint?.cancel();
    _voice.dispose();
    _scroll.dispose();
    _textCtrl.dispose();
    super.dispose();
  }

  Future<void> _begin() async {
    setState(() {
      _waiting = true;
      _error = null;
    });
    await _voice.init();
    try {
      final r = await widget.api.startSession(_p.id);
      if (!mounted) return;
      _sessionId = r.sessionId;
      _minutesLeft = r.minutesLeft;
      if (_minutesLeft != null) {
        _clock.start();
        _ticker = Timer.periodic(const Duration(seconds: 15), (_) => _tick());
      }
      _addTeacher(r);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.arabic);
    } finally {
      if (mounted) setState(() => _waiting = false);
    }
  }

  int? get _remaining => _minutesLeft == null ? null : _minutesLeft! - _clock.elapsed.inMinutes;

  void _tick() {
    if (!mounted) return;
    setState(() {});
    if ((_remaining ?? 1) <= 0) _finish(timeUp: true);
  }

  void _addTeacher(TurnResult r) {
    setState(() {
      _items.add(_Item.teacher(r));
      _hintLevel = 0;
    });
    _scrollDown();
    _voice.speak(r.turn.reply).then((_) => _armIdleHint());
    if (r.promoted) _celebratePromotion();
  }

  /// Beginners: the first hint step appears by itself if they stay silent.
  void _armIdleHint() {
    _idleHint?.cancel();
    if (_p.track != Track.beginner || !mounted) return;
    _idleHint = Timer(_idleHintDelay, () {
      final hint = _lastTeacher?.turn?.hint;
      if (!mounted || _waiting || _listening != _Listening.none || _hintLevel > 0) return;
      if (hint == null || hint.steps == 0) return;
      setState(() => _hintLevel = 1);
      _scrollDown();
    });
  }

  Future<void> _celebratePromotion() async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Illustration('parrot', size: 96),
        title: const Text('مبروك! انتقلت للمحادثة الحرة', textAlign: TextAlign.center),
        content: const Text(
          'حفظت 100 جملة وأجبت 5 مرات متتالية بدون مساعدة. من الآن نتكلم بحرية أكثر، والترجمة تظهر عند الضغط.',
          textAlign: TextAlign.center,
        ),
        actions: [FilledButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('يلا!'))],
      ),
    );
  }

  void _scrollDown() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
      }
    });
  }

  Future<void> _send(String text, {bool arabic = false}) async {
    final id = _sessionId;
    text = text.trim();
    if (id == null || text.isEmpty || _waiting) return;
    _idleHint?.cancel();
    setState(() {
      _items.add(_Item.user(text, arabic: arabic));
      _waiting = true;
      _partial = '';
    });
    _scrollDown();
    try {
      _addTeacher(await widget.api.takeTurn(id, text, arabic: arabic, hintLevel: _hintLevel));
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'time_up' || e.code == 'outside_hours') {
        showMessage(context, e.arabic);
        _finish(timeUp: true);
      } else {
        showMessage(context, e.arabic);
      }
    } finally {
      if (mounted) setState(() => _waiting = false);
    }
  }

  Future<void> _listen(_Listening mode, {_Item? repeatOf}) async {
    if (_listening != _Listening.none) {
      await _voice.stopListening();
      return;
    }
    if (!_voice.canListen) {
      showMessage(context, 'الميكروفون غير متاح. اسمح للتطبيق باستخدامه أو اكتب ردك.');
      setState(() => _typing = true);
      return;
    }
    _idleHint?.cancel();
    setState(() {
      _listening = mode;
      _partial = '';
    });
    await _voice.listen(
      arabic: mode == _Listening.replyArabic,
      onResult: (words, isFinal) {
        if (!mounted) return;
        setState(() => _partial = words);
        if (!isFinal) return;
        setState(() => _listening = _Listening.none);
        if (words.trim().isEmpty) {
          setState(() => _partial = '');
          _armIdleHint();
          return;
        }
        if (mode == _Listening.repeat && repeatOf != null) {
          _checkRepeat(repeatOf, words);
        } else {
          _send(words, arabic: mode == _Listening.replyArabic);
        }
      },
    );
  }

  Future<void> _checkRepeat(_Item item, String spoken) async {
    final id = _sessionId;
    final turn = item.turn;
    if (id == null || turn == null || spoken.trim().isEmpty) return;
    final game = _p.isKid && turn.activity.type == ActivityType.repeatAfterMe;
    try {
      final m = await widget.api.attempt(id,
          expected: game ? turn.activity.target : turn.practiceSentence,
          spoken: spoken,
          sentenceId: game ? null : item.savedSentenceId,
          hintLevel: _hintLevel);
      if (!mounted) return;
      setState(() {
        item.match = m;
        item.repeatTries++;
        _partial = '';
      });
      if (!game) {
        if (m.passed) _voice.speak(_p.isKid ? 'Great job!' : 'Well done!');
        return;
      }
      // "Repeat after me" inside the conversation: no losing. A good try after
      // two attempts also moves the conversation on.
      if (m.passed || item.repeatTries >= 2) {
        setState(() => item.pictureAnswered = true);
        await _voice.speak(m.passed ? 'Great job!' : 'Good try!');
        _send(spoken);
      } else {
        await _voice.speak('Almost! Listen again.');
        await _voice.speak(turn.activity.target);
      }
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    }
  }

  void _pickPicture(_Item item, String key) {
    final turn = item.turn;
    if (turn == null || item.pictureAnswered || _waiting) return;
    final target = turn.activity.target;
    final word = pictureWords[key]?.$1 ?? key;
    final targetWord = pictureWords[target]?.$1 ?? target;
    if (key == target) {
      setState(() => item.pictureAnswered = true);
      _send('The $word!');
    } else if (item.wrongPictures.isEmpty) {
      // The character names what was picked, then asks again.
      setState(() => item.wrongPictures.add(key));
      _voice.speak('That is the $word. Where is the $targetWord?');
    } else {
      // Second miss: the character shows the right answer and the talk goes on.
      setState(() {
        item.wrongPictures.add(key);
        item.pictureAnswered = true;
      });
      _voice.speak('This is the $targetWord!').then((_) => _send('The $targetWord!'));
    }
  }

  Future<void> _finish({bool timeUp = false}) async {
    if (_finishing) return;
    _finishing = true;
    _ticker?.cancel();
    _idleHint?.cancel();
    final nav = Navigator.of(context);
    await _voice.stopListening();
    if (timeUp) {
      setState(() {});
      await _voice.speak(_p.isKid ? "Time's up! I loved talking with you. Bye bye!" : "Time's up. See you tomorrow!");
    }
    final id = _sessionId;
    if (id == null) {
      nav.pop();
      return;
    }
    try {
      if (!timeUp) {
        final review = await widget.api.reviewRound(id);
        if (review.isNotEmpty && mounted) {
          await nav.push(MaterialPageRoute(
            builder: (_) => ReviewRoundScreen(api: widget.api, voice: _voice, sessionId: id, sentences: review),
          ));
        }
      }
      final summary = await widget.api.endSession(id);
      if (!mounted) return;
      await nav.pushReplacement(MaterialPageRoute(
        builder: (_) => SessionEndScreen(api: widget.api, profile: _p, summary: summary),
      ));
    } on ApiException catch (e) {
      if (mounted) {
        showMessage(context, e.arabic);
        nav.pop();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final teacherName = _p.isKid ? 'بولي' : 'المعلم';
    return PopScope(
      canPop: _sessionId == null,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _finish();
      },
      child: Scaffold(
        appBar: AppBar(
          leading: IconButton(icon: const Icon(Icons.close_rounded), onPressed: _finish, tooltip: 'إنهاء'),
          title: Row(mainAxisSize: MainAxisSize.min, children: [
            const Illustration('parrot', size: 36),
            const SizedBox(width: 8),
            Text(teacherName, style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          ]),
          actions: [
            if (_remaining != null)
              Padding(
                padding: const EdgeInsetsDirectional.only(end: 12),
                child: Chip(
                  avatar: const Icon(Icons.timer_outlined, size: 18),
                  label: Text('${_remaining! < 0 ? 0 : _remaining} د'),
                  backgroundColor: AppColors.yellowSoft,
                  side: BorderSide.none,
                ),
              ),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: _error != null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(32),
                          child: Column(mainAxisSize: MainAxisSize.min, children: [
                            Text(_error!, textAlign: TextAlign.center, style: t.titleMedium),
                            const SizedBox(height: 16),
                            FilledButton(onPressed: _begin, child: const Text('حاول مرة أخرى')),
                          ]),
                        ),
                      )
                    : ListView.builder(
                        controller: _scroll,
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length + (_waiting ? 1 : 0),
                        itemBuilder: (_, i) => i == _items.length
                            ? const _Typing()
                            : _items[i].fromUser
                                ? _UserBubble(item: _items[i])
                                : _TeacherBubble(
                                    item: _items[i],
                                    isLast: identical(_items[i], _lastTeacher),
                                    track: _p.track,
                                    hintLevel: _hintLevel,
                                    onToggleArabic: () => setState(() => _items[i].showArabic = !_items[i].showArabic),
                                    listeningRepeat: _listening == _Listening.repeat,
                                    onSpeak: (s) => _voice.speak(s),
                                    onSpeakArabic: (s) => _voice.speak(s, arabic: true),
                                    onRepeat: () => _listen(_Listening.repeat, repeatOf: _items[i]),
                                    onPicture: (k) => _pickPicture(_items[i], k),
                                  ),
                      ),
              ),
              if (_partial.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
                  child: En(_partial, style: t.bodyLarge?.copyWith(color: AppColors.muted, fontStyle: FontStyle.italic)),
                ),
              if (_error == null) _controls(context),
            ],
          ),
        ),
      ),
    );
  }

  Widget _controls(BuildContext context) {
    final hint = _lastTeacher?.turn?.hint;
    final canHint = hint != null && _hintLevel < hint.steps;
    // Kids talk only: no keyboard and no hint button (Polly helps inside the talk).
    final kid = _p.isKid;
    final busy = _waiting || _sessionId == null;
    final listeningReply = _listening == _Listening.reply;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: AppColors.line)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_typing && !kid)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Directionality(
                textDirection: TextDirection.ltr,
                child: TextField(
                  controller: _textCtrl,
                  enabled: !busy,
                  textInputAction: TextInputAction.send,
                  decoration: InputDecoration(
                    hintText: 'Type in English…',
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.send_rounded),
                      onPressed: () {
                        _send(_textCtrl.text);
                        _textCtrl.clear();
                      },
                    ),
                  ),
                  onSubmitted: (v) {
                    _send(v);
                    _textCtrl.clear();
                  },
                ),
              ),
            ),
          Row(
            children: [
              if (kid)
                const SizedBox(width: 84)
              else
                _SideButton(
                  icon: Icons.lightbulb_outline_rounded,
                  label: 'مساعدة',
                  onTap: busy || !canHint
                      ? null
                      : () {
                          _idleHint?.cancel();
                          setState(() => _hintLevel++);
                          _scrollDown();
                        },
                ),
              Expanded(
                child: Center(
                  child: GestureDetector(
                    onTap: busy ? null : () => _listen(_Listening.reply),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      width: listeningReply ? 96 : 84,
                      height: listeningReply ? 96 : 84,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: busy ? AppColors.line : (listeningReply ? AppColors.coral : AppColors.primary),
                        boxShadow: [
                          if (!busy)
                            BoxShadow(
                              color: (listeningReply ? AppColors.coral : AppColors.primary).withValues(alpha: 0.35),
                              blurRadius: 18,
                              offset: const Offset(0, 6),
                            ),
                        ],
                      ),
                      child: Icon(
                        listeningReply ? Icons.stop_rounded : Icons.mic_rounded,
                        color: Colors.white,
                        size: 44,
                        semanticLabel: 'تكلم بالإنجليزي',
                      ),
                    ),
                  ),
                ),
              ),
              _SideButton(
                icon: _listening == _Listening.replyArabic ? Icons.stop_rounded : Icons.translate_rounded,
                label: 'قل بالعربي',
                onTap: busy ? null : () => _listen(_Listening.replyArabic),
              ),
            ],
          ),
          if (!kid)
            TextButton.icon(
            onPressed: () => setState(() => _typing = !_typing),
            icon: Icon(_typing ? Icons.keyboard_hide_outlined : Icons.keyboard_outlined, size: 18),
            label: Text(_typing ? 'إخفاء الكتابة' : 'اكتب بدل الكلام'),
            style: TextButton.styleFrom(foregroundColor: AppColors.muted),
          ),
        ],
      ),
    );
  }
}

class _SideButton extends StatelessWidget {
  const _SideButton({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 84,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(icon, color: onTap == null ? AppColors.line : AppColors.primary, size: 30),
              Text(label, style: TextStyle(fontSize: 12, color: onTap == null ? AppColors.muted : AppColors.ink)),
            ]),
          ),
        ),
      );
}

class _Typing extends StatelessWidget {
  const _Typing();
  @override
  Widget build(BuildContext context) => const Align(
        alignment: AlignmentDirectional.centerEnd,
        child: Padding(
          padding: EdgeInsets.all(12),
          child: SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 3)),
        ),
      );
}

class _UserBubble extends StatelessWidget {
  const _UserBubble({required this.item});
  final _Item item;

  @override
  Widget build(BuildContext context) => Align(
        // The learner is on the right (start in RTL).
        alignment: AlignmentDirectional.centerStart,
        child: Container(
          margin: const EdgeInsets.only(bottom: 12, left: 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            color: AppColors.primary,
            borderRadius: BorderRadius.circular(22),
          ),
          child: item.arabic
              ? Text(item.text, style: const TextStyle(color: Colors.white, fontSize: 17))
              : En(item.text, style: const TextStyle(color: Colors.white, fontSize: 17)),
        ),
      );
}

class _TeacherBubble extends StatelessWidget {
  const _TeacherBubble({
    required this.item,
    required this.isLast,
    required this.track,
    required this.hintLevel,
    required this.onToggleArabic,
    required this.listeningRepeat,
    required this.onSpeak,
    required this.onSpeakArabic,
    required this.onRepeat,
    required this.onPicture,
  });

  final _Item item;
  final bool isLast;
  final Track track;
  final int hintLevel;
  final VoidCallback onToggleArabic;
  final bool listeningRepeat;
  final ValueChanged<String> onSpeak;
  final ValueChanged<String> onSpeakArabic;
  final VoidCallback onRepeat;
  final ValueChanged<String> onPicture;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final turn = item.turn!;
    final practice = turn.practiceSentence;
    final kid = track == Track.kid;
    final activity = turn.activity.type;
    // Arabic translation: always for beginners, on tap for free talk, never for kids.
    final showArabic = turn.replyAr.isNotEmpty && (track == Track.beginner || (track == Track.free && item.showArabic));
    return Align(
      alignment: AlignmentDirectional.centerEnd,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12, right: 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            SoftCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Flexible(child: En(item.text, style: t.titleMedium?.copyWith(height: 1.4))),
                      IconButton(
                        onPressed: () => onSpeak(item.text),
                        icon: const Icon(Icons.volume_up_rounded, color: AppColors.primary),
                        tooltip: 'استمع',
                      ),
                    ],
                  ),
                  if (showArabic)
                    Text(turn.replyAr, style: t.bodyLarge?.copyWith(color: AppColors.muted, height: 1.5)),
                  if (track == Track.free && turn.replyAr.isNotEmpty)
                    TextButton(
                      onPressed: onToggleArabic,
                      style: TextButton.styleFrom(
                        minimumSize: const Size(0, 32),
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        foregroundColor: AppColors.muted,
                      ),
                      child: Text(item.showArabic ? 'إخفاء الترجمة' : 'ترجمة'),
                    ),
                ],
              ),
            ),
            // Kid games, as turns inside the conversation.
            if (kid && activity == ActivityType.choosePicture) ...[
              const SizedBox(height: 8),
              _PictureChoices(item: item, onPick: onPicture),
            ],
            if (kid && activity == ActivityType.sayPicture) ...[
              const SizedBox(height: 8),
              SoftCard(color: AppColors.yellowSoft, child: Illustration(turn.activity.target, size: 140)),
            ],
            if (kid && activity == ActivityType.talkFriend && turn.activity.options.isNotEmpty) ...[
              const SizedBox(height: 8),
              SoftCard(
                color: AppColors.skySoft,
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  for (final key in turn.activity.options)
                    Padding(padding: const EdgeInsets.all(4), child: Illustration(key, size: 72)),
                ]),
              ),
            ],
            if (kid && activity == ActivityType.repeatAfterMe && turn.activity.target.isNotEmpty) ...[
              const SizedBox(height: 8),
              _RepeatCard(
                item: item,
                listening: listeningRepeat,
                onSpeak: onSpeak,
                onRepeat: onRepeat,
              ),
            ],
            if (practice.isNotEmpty && !turn.isCorrect && !(kid && activity == ActivityType.repeatAfterMe)) ...[
              const SizedBox(height: 8),
              SoftCard(
                color: AppColors.greenSoft,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('قلها كذا', style: t.labelLarge?.copyWith(color: AppColors.green, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    En(practice, style: t.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                    if (turn.explanationAr.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(turn.explanationAr, style: t.bodyMedium?.copyWith(color: AppColors.muted)),
                    ],
                    if (item.match != null) ...[
                      const SizedBox(height: 8),
                      WordMarks(item.match!),
                      const SizedBox(height: 4),
                      Text(
                        item.match!.passed ? 'ممتاز! ${item.match!.percent}%' : 'قريب! حاول مرة ثانية (${item.match!.percent}%)',
                        style: t.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: item.match!.passed ? AppColors.green : AppColors.coral,
                        ),
                      ),
                    ],
                    const SizedBox(height: 8),
                    Wrap(spacing: 8, children: [
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44)),
                        onPressed: () => onSpeak(practice),
                        icon: const Icon(Icons.volume_up_rounded),
                        label: const Text('استمع'),
                      ),
                      FilledButton.icon(
                        style: FilledButton.styleFrom(minimumSize: const Size(0, 44), backgroundColor: AppColors.green),
                        onPressed: onRepeat,
                        icon: Icon(listeningRepeat ? Icons.stop_rounded : Icons.mic_rounded),
                        label: const Text('كرر'),
                      ),
                    ]),
                  ],
                ),
              ),
            ],
            if (isLast && hintLevel > 0) ...[
              const SizedBox(height: 8),
              _HintCard(hint: turn.hint, level: hintLevel, onSpeak: onSpeak, onSpeakArabic: onSpeakArabic),
            ],
          ],
        ),
      ),
    );
  }
}

/// "Repeat after me": Polly says a short sentence, the kid says it back.
class _RepeatCard extends StatelessWidget {
  const _RepeatCard({required this.item, required this.listening, required this.onSpeak, required this.onRepeat});
  final _Item item;
  final bool listening;
  final ValueChanged<String> onSpeak;
  final VoidCallback onRepeat;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final target = item.turn!.activity.target;
    final match = item.match;
    return SoftCard(
      color: AppColors.greenSoft,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('ردّد مثلي', style: t.labelLarge?.copyWith(color: AppColors.green, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          if (match != null) WordMarks(match) else En(target, style: t.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
          if (match != null && item.pictureAnswered) ...[
            const SizedBox(height: 4),
            Row(mainAxisSize: MainAxisSize.min, children: [
              for (var i = 0; i < 3; i++)
                Icon(Icons.star_rounded, color: i < (match.passed ? 3 : 2) ? const Color(0xFFFFC23D) : AppColors.line),
            ]),
          ],
          if (!item.pictureAnswered) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 8, children: [
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 52)),
                onPressed: () => onSpeak(target),
                icon: const Icon(Icons.volume_up_rounded),
                label: const Text('اسمع'),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 52), backgroundColor: AppColors.green),
                onPressed: onRepeat,
                icon: Icon(listening ? Icons.stop_rounded : Icons.mic_rounded),
                label: const Text('قلها'),
              ),
            ]),
          ],
        ],
      ),
    );
  }
}

class _PictureChoices extends StatelessWidget {
  const _PictureChoices({required this.item, required this.onPick});
  final _Item item;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context) {
    final target = item.turn!.activity.target;
    return SizedBox(
      width: 300,
      child: GridView.count(
        crossAxisCount: 2,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        children: [
          for (final key in item.turn!.activity.options)
            Material(
              key: ValueKey('pic-$key'),
              color: item.pictureAnswered && key == target
                  ? AppColors.greenSoft
                  : item.wrongPictures.contains(key)
                      ? AppColors.coralSoft
                      : Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(24),
                side: BorderSide(
                  color: item.pictureAnswered && key == target ? AppColors.green : AppColors.line,
                  width: 2,
                ),
              ),
              child: InkWell(
                borderRadius: BorderRadius.circular(24),
                onTap: () => onPick(key),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Semantics(label: pictureWords[key]?.$2 ?? key, child: Illustration(key)),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _HintCard extends StatelessWidget {
  const _HintCard({required this.hint, required this.level, required this.onSpeak, required this.onSpeakArabic});
  final Hint hint;
  final int level;
  final ValueChanged<String> onSpeak;
  final ValueChanged<String> onSpeakArabic;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return SoftCard(
      color: AppColors.yellowSoft,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('مساعدة', style: t.labelLarge?.copyWith(fontWeight: FontWeight.w800)),
          if (level >= 1 && hint.starter.isNotEmpty) En('${hint.starter}…', style: t.titleMedium),
          if (level >= 2 && hint.keywords.isNotEmpty) En(hint.keywords.join(' · '), style: t.bodyLarge?.copyWith(color: AppColors.muted)),
          if (level >= 3 && hint.modelSentence.isNotEmpty)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: En(hint.modelSentence, style: t.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
              IconButton(onPressed: () => onSpeak(hint.modelSentence), icon: const Icon(Icons.volume_up_rounded)),
            ]),
          if (level >= 4 && hint.modelSentenceAr.isNotEmpty) Text(hint.modelSentenceAr, style: t.bodyLarge),
        ],
      ),
    );
  }
}
