import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../widgets.dart';

enum PinMode { verify, create }

/// Parent PIN entry. Pops `true` once the PIN is verified (or a new one is saved).
class PinScreen extends StatefulWidget {
  const PinScreen({super.key, required this.api, this.mode = PinMode.verify});
  final Api api;
  final PinMode mode;

  @override
  State<PinScreen> createState() => _PinScreenState();
}

class _PinScreenState extends State<PinScreen> {
  String _pin = '';
  String? _first; // create mode: the PIN typed the first time
  String? _error;
  bool _busy = false;

  String get _title => switch (widget.mode) {
        PinMode.verify => 'رمز ولي الأمر',
        PinMode.create => _first == null ? 'اختر رمزًا من 4 أرقام' : 'اكتب الرمز مرة ثانية',
      };

  void _digit(String d) {
    if (_busy || _pin.length >= 4) return;
    setState(() {
      _pin += d;
      _error = null;
    });
    if (_pin.length == 4) _submit();
  }

  void _backspace() {
    if (_busy || _pin.isEmpty) return;
    setState(() => _pin = _pin.substring(0, _pin.length - 1));
  }

  Future<void> _submit() async {
    if (widget.mode == PinMode.create && _first == null) {
      setState(() {
        _first = _pin;
        _pin = '';
      });
      return;
    }
    if (widget.mode == PinMode.create && _first != _pin) {
      setState(() {
        _first = null;
        _pin = '';
        _error = 'الرمزان غير متطابقين، ابدأ من جديد.';
      });
      return;
    }
    setState(() => _busy = true);
    try {
      if (widget.mode == PinMode.create) {
        await widget.api.setPin(_pin);
      } else {
        await widget.api.verifyPin(_pin);
      }
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      setState(() {
        _error = e.arabic;
        _pin = '';
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                const Icon(Icons.lock_rounded, size: 48, color: AppColors.primary),
                const SizedBox(height: 12),
                Text(_title, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text('هذه المنطقة للوالدين فقط', style: t.bodyMedium?.copyWith(color: AppColors.muted)),
                const SizedBox(height: 20),
                PinDots(filled: _pin.length, error: _error != null),
                SizedBox(
                  height: 32,
                  child: _error == null
                      ? null
                      : Text(_error!, style: t.bodyMedium?.copyWith(color: AppColors.coral, fontWeight: FontWeight.w700)),
                ),
                PinPad(onDigit: _digit, onBackspace: _backspace),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
