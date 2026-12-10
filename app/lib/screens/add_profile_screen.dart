import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets.dart';

/// Parent adds a learner. Needs [Api.parentPin] to be set.
class AddProfileScreen extends StatefulWidget {
  const AddProfileScreen({super.key, required this.api});
  final Api api;

  @override
  State<AddProfileScreen> createState() => _AddProfileScreenState();
}

class _AddProfileScreenState extends State<AddProfileScreen> {
  final _name = TextEditingController();
  Track _track = Track.kid;
  String _avatar = 'girl';
  int _age = 7;
  String _level = 'A1';
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      showMessage(context, 'اكتب الاسم أولًا');
      return;
    }
    setState(() => _busy = true);
    try {
      await widget.api.createProfile({
        'name': name,
        'track': _track.name,
        'avatar': _avatar,
        if (_track == Track.kid) 'age': _age,
        'level': _track == Track.free ? _level : 'A1',
      });
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    Widget label(String s) => Padding(
          padding: const EdgeInsets.only(top: 20, bottom: 8),
          child: Text(s, style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
        );
    return Scaffold(
      appBar: AppBar(title: const Text('إضافة متدرب')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            label('الاسم'),
            TextField(controller: _name, maxLength: 40, textInputAction: TextInputAction.done),
            label('المسار'),
            SegmentedButton<Track>(
              segments: [for (final tr in Track.values) ButtonSegment(value: tr, label: Text(tr.labelAr))],
              selected: {_track},
              onSelectionChanged: (s) => setState(() {
                _track = s.first;
                _avatar = _track == Track.kid ? 'girl' : 'dad';
              }),
            ),
            const SizedBox(height: 8),
            Text(
              switch (_track) {
                Track.kid => 'محادثة قصيرة مع الببغاء بولي وألعاب صور داخل المحادثة، تحت إشرافك.',
                Track.beginner => 'محادثة بجمل قصيرة مع مساعدة كاملة بالعربي.',
                Track.free => 'محادثة حرة عن يومك وعملك مع تصحيح لطيف.',
              },
              style: t.bodyMedium?.copyWith(color: AppColors.muted),
            ),
            label('الصورة'),
            Wrap(
              spacing: 12,
              children: [
                for (final a in const ['girl', 'boy', 'dad', 'mom'])
                  ChoiceChip(
                    label: Illustration(avatarPicture(a), size: 56),
                    selected: _avatar == a,
                    onSelected: (_) => setState(() => _avatar = a),
                  ),
              ],
            ),
            if (_track == Track.kid) ...[
              label('العمر: $_age'),
              Slider(value: _age.toDouble(), min: 3, max: 14, divisions: 11, onChanged: (v) => setState(() => _age = v.round())),
            ],
            if (_track == Track.free) ...[
              label('المستوى'),
              SegmentedButton<String>(
                segments: [for (final l in const ['A1', 'A2', 'B1', 'B2', 'C1']) ButtonSegment(value: l, label: Text(l))],
                selected: {_level},
                onSelectionChanged: (s) => setState(() => _level = s.first),
              ),
            ],
            const SizedBox(height: 32),
            FilledButton(onPressed: _busy ? null : _save, child: const Text('حفظ')),
          ],
        ),
      ),
    );
  }
}
