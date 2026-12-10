import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets.dart';
import '../notifications.dart';
import 'add_profile_screen.dart';
import 'pin_screen.dart';
import 'reminders_screen.dart';

/// Parent dashboard: weekly progress per learner, and limits for kids.
class ParentScreen extends StatefulWidget {
  const ParentScreen({super.key, required this.api});
  final Api api;

  @override
  State<ParentScreen> createState() => _ParentScreenState();
}

class _ParentScreenState extends State<ParentScreen> {
  List<Profile> _profiles = [];
  List<Topic> _topics = [];
  int? _selectedId;
  Dashboard? _dash;
  ParentSettings? _settings;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
    // This is a parent's phone: kids' reminders and reports arrive here.
    Notifications.register(widget.api);
  }

  Future<void> _openReminders(Profile p) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => RemindersScreen(api: widget.api, profile: p)));
    await _load();
  }

  Future<void> _setProvider(String provider) async {
    try {
      final s = await widget.api.setLlmProvider(provider);
      if (mounted) setState(() => _settings = s);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    }
  }

  Future<void> _load() async {
    try {
      final meta = await widget.api.meta();
      final profiles = await widget.api.profiles();
      final id = profiles.any((p) => p.id == _selectedId) ? _selectedId : profiles.firstOrNull?.id;
      final dash = id == null ? null : await widget.api.dashboard(id);
      final settings = await widget.api.parentSettings();
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _topics = meta.topics;
        _profiles = profiles;
        _selectedId = id;
        _dash = dash;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.arabic);
    }
  }

  Future<void> _select(int id) async {
    setState(() {
      _selectedId = id;
      _dash = null;
    });
    await _load();
  }

  Future<void> _addProfile() async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => AddProfileScreen(api: widget.api)));
    await _load();
  }

  Future<void> _changePin() async {
    final ok = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => PinScreen(api: widget.api, mode: PinMode.create)),
    );
    if (ok == true && mounted) showMessage(context, 'تم تغيير الرمز');
  }

  Future<void> _save(Map<String, Object?> fields) async {
    final id = _selectedId;
    if (id == null) return;
    try {
      await widget.api.updateProfile(id, fields);
      await _load();
      if (mounted) showMessage(context, 'تم الحفظ');
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    }
  }

  @override
  Widget build(BuildContext context) {
    final dash = _dash;
    return Scaffold(
      appBar: AppBar(
        title: const Text('لوحة ولي الأمر'),
        actions: [
          IconButton(onPressed: _changePin, icon: const Icon(Icons.password_rounded), tooltip: 'تغيير الرمز'),
          IconButton(onPressed: _addProfile, icon: const Icon(Icons.person_add_alt_1_rounded), tooltip: 'إضافة متدرب'),
        ],
      ),
      body: SafeArea(
        child: _error != null
            ? Center(child: Text(_error!))
            : ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final p in _profiles)
                          Padding(
                            padding: const EdgeInsetsDirectional.only(end: 8),
                            child: ChoiceChip(
                              avatar: Illustration(avatarPicture(p.avatar), size: 24),
                              label: Text(p.name),
                              selected: p.id == _selectedId,
                              onSelected: (_) => _select(p.id),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  if (dash == null)
                    const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
                  else ...[
                    _WeekCard(dash: dash),
                    const SizedBox(height: 16),
                    if (dash.profile.isKid)
                      _KidLimits(key: ValueKey(dash.profile.id), profile: dash.profile, topics: _topics, onSave: _save),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: () => _openReminders(dash.profile),
                      icon: const Icon(Icons.notifications_active_outlined),
                      label: Text('تذكيرات ${dash.profile.name}'),
                    ),
                  ],
                  if (_settings != null) ...[
                    const SizedBox(height: 16),
                    _TeacherModelCard(settings: _settings!, onChange: _setProvider),
                  ],
                ],
              ),
      ),
    );
  }
}

class _WeekCard extends StatelessWidget {
  const _WeekCard({required this.dash});
  final Dashboard dash;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final maxMinutes = dash.week.fold<int>(dash.profile.dailyMinutes, (m, d) => d.minutes > m ? d.minutes : m);
    Widget stat(String value, String label, Color color) => Expanded(
          child: SoftCard(
            color: color,
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Column(children: [
              Text(value, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
              Text(label, style: t.bodySmall, textAlign: TextAlign.center),
            ]),
          ),
        );
    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('هذا الأسبوع', style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          SizedBox(
            height: 110,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                for (final d in dash.week)
                  Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        Text('${d.minutes}', style: t.labelSmall),
                        Container(
                          margin: const EdgeInsets.symmetric(horizontal: 6),
                          height: 70 * (maxMinutes == 0 ? 0 : d.minutes / maxMinutes) + 4,
                          decoration: BoxDecoration(
                            color: d.minutes > 0 ? AppColors.primary : AppColors.line,
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        Text(d.date.substring(8), style: t.labelSmall?.copyWith(color: AppColors.muted)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            stat('${dash.todayMinutes}', 'دقيقة اليوم', AppColors.skySoft),
            const SizedBox(width: 8),
            stat('${dash.weekStars}', 'نجمة', AppColors.yellowSoft),
            const SizedBox(width: 8),
            stat('${dash.weekPracticeDays}/7', 'أيام تدريب', AppColors.greenSoft),
          ]),
          const SizedBox(height: 8),
          Row(children: [
            stat('${dash.sentencesTotal}', 'جملة محفوظة', AppColors.primarySoft),
            const SizedBox(width: 8),
            stat('${dash.weekArabicBridge}', 'مرة استعان بالعربي', AppColors.grayBg),
          ]),
        ],
      ),
    );
  }
}

/// Which model plays the teacher: the free local one, or Claude Haiku (paid, needs a server key).
class _TeacherModelCard extends StatelessWidget {
  const _TeacherModelCard({required this.settings, required this.onChange});
  final ParentSettings settings;
  final ValueChanged<String> onChange;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('نموذج المعلم', style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          SegmentedButton<String>(
            segments: [
              const ButtonSegment(value: 'local', label: Text('المحلي (مجاني)')),
              ButtonSegment(value: 'claude', label: const Text('Claude Haiku'), enabled: settings.claudeAvailable),
            ],
            selected: {settings.llmProvider},
            onSelectionChanged: (v) => onChange(v.first),
          ),
          const SizedBox(height: 8),
          Text(
            settings.claudeAvailable
                ? 'إذا توقف النموذج المحلي يرد Claude تلقائيًا.'
                : 'لتفعيل Claude أضف ANTHROPIC_API_KEY في إعدادات الخادم.',
            style: t.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _KidLimits extends StatefulWidget {
  const _KidLimits({super.key, required this.profile, required this.topics, required this.onSave});
  final Profile profile;
  final List<Topic> topics;
  final Future<void> Function(Map<String, Object?>) onSave;

  @override
  State<_KidLimits> createState() => _KidLimitsState();
}

class _KidLimitsState extends State<_KidLimits> {
  late int _minutes = widget.profile.dailyMinutes;
  late RangeValues _hours = RangeValues(widget.profile.allowedFrom.toDouble(), widget.profile.allowedTo.toDouble());
  late final Set<String> _topics = {...widget.profile.topics};
  late final Set<String> _games = {...widget.profile.games};

  String _hour(double h) => '${h.round()}:00';

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('حدود ${widget.profile.name}', style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          Text('الوقت اليومي: $_minutes دقيقة'),
          Slider(
            value: _minutes.toDouble(),
            min: 5,
            max: 60,
            divisions: 11,
            label: '$_minutes',
            onChanged: (v) => setState(() => _minutes = v.round()),
          ),
          Text('الساعات المسموحة: من ${_hour(_hours.start)} إلى ${_hour(_hours.end)}'),
          RangeSlider(
            values: _hours,
            min: 0,
            max: 24,
            divisions: 24,
            labels: RangeLabels(_hour(_hours.start), _hour(_hours.end)),
            onChanged: (v) => setState(() => _hours = v),
          ),
          const SizedBox(height: 8),
          const Text('مواضيع المحادثة'),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final topic in widget.topics)
                FilterChip(
                  label: Text(topic.ar),
                  selected: _topics.contains(topic.key),
                  onSelected: (on) => setState(() => on ? _topics.add(topic.key) : _topics.remove(topic.key)),
                ),
            ],
          ),
          const SizedBox(height: 16),
          const Text('ألعاب داخل المحادثة'),
          for (final game in KidGame.values)
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(game.labelAr),
              value: _games.contains(game.key),
              onChanged: (on) => setState(() => on ? _games.add(game.key) : _games.remove(game.key)),
            ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _topics.isEmpty
                ? null
                : () => widget.onSave({
                      'dailyMinutes': _minutes,
                      'allowedFrom': _hours.start.round(),
                      'allowedTo': _hours.end.round(),
                      'topics': _topics.toList(),
                      'games': _games.toList(),
                    }),
            child: const Text('حفظ الحدود'),
          ),
        ],
      ),
    );
  }
}
