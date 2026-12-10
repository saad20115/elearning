import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../notifications.dart';
import '../theme.dart';
import '../widgets.dart';
import 'add_profile_screen.dart';
import 'conversation_screen.dart';
import 'parent_screen.dart';
import 'pin_screen.dart';
import 'reminders_screen.dart';

/// "Who is practicing today?"
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api});
  final Api api;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  List<Profile>? _profiles;
  bool _pinSet = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final meta = await widget.api.meta();
      final profiles = await widget.api.profiles();
      if (!mounted) return;
      setState(() {
        _pinSet = meta.pinSet;
        _profiles = profiles;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.arabic);
    }
  }

  /// First run: the parent sets a PIN, then adds the first learner.
  Future<void> _firstRun() async {
    final nav = Navigator.of(context);
    final ok = await nav.push<bool>(
      MaterialPageRoute(builder: (_) => PinScreen(api: widget.api, mode: PinMode.create)),
    );
    if (ok != true || !mounted) return;
    await nav.push(MaterialPageRoute(builder: (_) => AddProfileScreen(api: widget.api)));
    await _load();
  }

  Future<void> _openParent() async {
    final nav = Navigator.of(context);
    final ok = await nav.push<bool>(MaterialPageRoute(builder: (_) => PinScreen(api: widget.api)));
    if (ok != true || !mounted) return;
    await nav.push(MaterialPageRoute(builder: (_) => ParentScreen(api: widget.api)));
    widget.api.parentPin = null; // leave the parent area locked again
    await _load();
  }

  /// Adults set their own reminders (long-press their card); kids' are in the parent area.
  Future<void> _openReminders(Profile p) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => RemindersScreen(api: widget.api, profile: p)));
    await _load();
  }

  Future<void> _start(Profile p) async {
    try {
      final status = await widget.api.status(p.id);
      if (!mounted) return;
      if (status.blocked != null) {
        showMessage(context, ApiException(403, status.blocked!, '').arabic);
        return;
      }
      // An adult practicing on this phone gets their own reminders here.
      if (!p.isKid) unawaited(Notifications.register(widget.api, profileId: p.id));
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => ConversationScreen(api: widget.api, profile: p)),
      );
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.arabic);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final profiles = _profiles;
    Widget body;
    if (_error != null) {
      body = _Centered(
        icon: Icons.wifi_off_rounded,
        text: _error!,
        action: FilledButton(onPressed: _load, child: const Text('حاول مرة أخرى')),
      );
    } else if (profiles == null) {
      body = const Center(child: CircularProgressIndicator());
    } else if (!_pinSet || profiles.isEmpty) {
      body = _Centered(
        illustration: 'parrot',
        text: 'أهلًا! لنجهز التطبيق لعائلتك.',
        action: FilledButton(
          onPressed: _pinSet ? _openParent : _firstRun,
          child: const Text('ابدأ الإعداد'),
        ),
      );
    } else {
      body = GridView.count(
        crossAxisCount: 2,
        padding: const EdgeInsets.all(20),
        mainAxisSpacing: 16,
        crossAxisSpacing: 16,
        childAspectRatio: 0.85,
        children: [
          for (final p in profiles)
            _ProfileCard(profile: p, onTap: () => _start(p), onLongPress: p.isKid ? null : () => _openReminders(p)),
        ],
      );
    }
    return Scaffold(
      appBar: AppBar(
        title: Text('من يتدرب اليوم؟', style: t.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
      ),
      body: SafeArea(child: RefreshIndicator(onRefresh: _load, child: body)),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: TextButton.icon(
            onPressed: _openParent,
            icon: const Icon(Icons.lock_outline_rounded),
            label: const Text('ولي الأمر'),
            style: TextButton.styleFrom(foregroundColor: AppColors.muted),
          ),
        ),
      ),
    );
  }
}

class _ProfileCard extends StatelessWidget {
  const _ProfileCard({required this.profile, required this.onTap, this.onLongPress});
  final Profile profile;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final bg = switch (profile.track) {
      Track.kid => AppColors.yellowSoft,
      Track.beginner => AppColors.skySoft,
      Track.free => AppColors.primarySoft,
    };
    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(28),
      child: InkWell(
        borderRadius: BorderRadius.circular(28),
        onTap: onTap,
        onLongPress: onLongPress,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Expanded(child: Illustration(avatarPicture(profile.avatar), size: 120)),
              Text(profile.name, style: t.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
              Text(profile.track.labelAr, style: t.bodySmall?.copyWith(color: AppColors.muted)),
            ],
          ),
        ),
      ),
    );
  }
}

class _Centered extends StatelessWidget {
  const _Centered({required this.text, required this.action, this.icon, this.illustration});
  final String text;
  final Widget action;
  final IconData? icon;
  final String? illustration;

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(32),
        children: [
          const SizedBox(height: 40),
          if (illustration != null) Illustration(illustration!, size: 160),
          if (icon != null) Icon(icon, size: 64, color: AppColors.muted),
          const SizedBox(height: 20),
          Text(text, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 24),
          action,
        ],
      );
}
