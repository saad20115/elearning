import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../notifications.dart';
import '../widgets.dart';

/// Reminder settings for one learner (section 9 of the plan).
/// A kid's reminders go to the parent's phone and need the parent's PIN.
class RemindersScreen extends StatefulWidget {
  const RemindersScreen({super.key, required this.api, required this.profile});
  final Api api;
  final Profile profile;

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

const _dayNames = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

class _RemindersScreenState extends State<RemindersScreen> {
  late ReminderSettings _s = widget.profile.reminders ?? const ReminderSettings();
  bool _saving = false;

  TimeOfDay get _time {
    final parts = _s.dailyAt.split(':');
    return TimeOfDay(hour: int.parse(parts[0]), minute: int.parse(parts[1]));
  }

  String _two(int n) => n.toString().padLeft(2, '0');

  Future<void> _pickTime() async {
    final picked = await showTimePicker(context: context, initialTime: _time);
    if (picked != null) setState(() => _s = _s.copyWith(dailyAt: '${_two(picked.hour)}:${_two(picked.minute)}'));
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final nav = Navigator.of(context);
    try {
      await widget.api.setReminders(widget.profile.id, _s);
      // Kids' reminders arrive on this (parent's) phone; adults' on their own.
      await Notifications.register(widget.api, profileId: widget.profile.isKid ? null : widget.profile.id);
      if (!mounted) return;
      showMessage(context, 'تم حفظ التذكيرات');
      nav.pop(true);
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text('تذكيرات ${widget.profile.name}')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (widget.profile.isKid)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text('تصل تذكيرات الأطفال إلى هاتف ولي الأمر.', style: t.bodyMedium),
              ),
            SoftCard(
              child: Column(children: [
                for (final kind in ReminderKind.values)
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(kind.labelAr),
                    value: _s.enabled.contains(kind.key),
                    onChanged: (on) => setState(() {
                      final next = {..._s.enabled};
                      on ? next.add(kind.key) : next.remove(kind.key);
                      _s = _s.copyWith(enabled: next);
                    }),
                  ),
              ]),
            ),
            const SizedBox(height: 16),
            SoftCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('وقت التذكير اليومي'),
                    trailing: Directionality(
                      textDirection: TextDirection.ltr,
                      child: Text(_s.dailyAt, style: t.titleMedium),
                    ),
                    onTap: _pickTime,
                  ),
                  const Text('الأيام'),
                  const SizedBox(height: 8),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (var d = 0; d < 7; d++)
                      FilterChip(
                        label: Text(_dayNames[d]),
                        selected: _s.days.contains(d),
                        onSelected: (on) => setState(() {
                          final next = {..._s.days};
                          on ? next.add(d) : next.remove(d);
                          _s = _s.copyWith(days: next);
                        }),
                      ),
                  ]),
                ],
              ),
            ),
            const SizedBox(height: 16),
            SoftCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('ساعات الهدوء: من ${_s.quietFrom}:00 إلى ${_s.quietTo}:00'),
                  Row(children: [
                    Expanded(
                      child: DropdownButton<int>(
                        isExpanded: true,
                        value: _s.quietFrom,
                        items: [for (var h = 0; h < 24; h++) DropdownMenuItem(value: h, child: Text('من $h:00'))],
                        onChanged: (h) => setState(() => _s = _s.copyWith(quietFrom: h)),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: DropdownButton<int>(
                        isExpanded: true,
                        value: _s.quietTo,
                        items: [for (var h = 0; h < 24; h++) DropdownMenuItem(value: h, child: Text('إلى $h:00'))],
                        onChanged: (h) => setState(() => _s = _s.copyWith(quietTo: h)),
                      ),
                    ),
                  ]),
                  const SizedBox(height: 12),
                  const Text('لغة التذكير'),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'ar', label: Text('العربية')),
                      ButtonSegment(value: 'en', label: Text('English')),
                    ],
                    selected: {_s.lang},
                    onSelectionChanged: (v) => setState(() => _s = _s.copyWith(lang: v.first)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            FilledButton(onPressed: _saving || _s.days.isEmpty ? null : _save, child: const Text('حفظ')),
          ],
        ),
      ),
    );
  }
}
