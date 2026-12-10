import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dueReminders, recipients, ReminderScheduler, type Pusher, type ReminderState } from '../src/reminders.ts';
import { MemoryStore } from '../src/store/memory.ts';
import { localClock } from '../src/time.ts';
import type { Profile } from '../src/types.ts';

const TZ = 'Asia/Riyadh'; // UTC+3
/** A local Riyadh time on a given date, e.g. at('2026-12-10', '21:05'). */
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+03:00`);

const adult: Profile = {
  id: 1, name: 'Ahmed', track: 'free', avatar: 'dad', level: 'A2', age: null,
  dailyMinutes: 15, allowedFrom: 0, allowedTo: 24, topics: [], games: [], noHintStreak: 0, reminders: null,
};
const kid: Profile = { ...adult, id: 2, name: 'Sara', track: 'kid', avatar: 'girl' };

// 2026-12-10 is a Thursday.
const dates = (today: string, n = 10) =>
  Array.from({ length: n }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) - i * 86400000).toISOString().slice(0, 10));

function state(practiced: string[], extra: Partial<ReminderState> = {}): ReminderState {
  return { practiced: new Set(practiced), recentDates: dates('2026-12-10'), dueCount: 0, weekNewSentences: 0, weekPracticeDays: 0, ...extra };
}

describe('which reminders are due', () => {
  it('daily reminder at 9 pm with the review count, not before, and not after practice', () => {
    const s = state(['2026-12-09'], { dueCount: 12 });
    assert.deepEqual(dueReminders(adult, localClock(at('2026-12-10', '20:55'), TZ), s), []);
    const [n] = dueReminders(adult, localClock(at('2026-12-10', '21:00'), TZ), s);
    assert.equal(n?.kind, 'daily');
    assert.match(n!.body, /12 جملة للمراجعة/);
    assert.deepEqual(dueReminders(adult, localClock(at('2026-12-10', '21:00'), TZ), state(['2026-12-10'])), []);
  });

  it('"we miss you" replaces the daily reminder after 2 days away', () => {
    const [n] = dueReminders(adult, localClock(at('2026-12-10', '21:10'), TZ), state(['2026-12-07']));
    assert.equal(n?.kind, 'comeback');
    assert.equal(n?.key, 'since-2026-12-07');
  });

  it('streak protection at 10:30 pm only when a streak is at risk', () => {
    const clock = localClock(at('2026-12-10', '22:35'), TZ);
    const kinds = dueReminders(adult, clock, state(['2026-12-09', '2026-12-08', '2026-12-07'])).map((n) => n.kind);
    assert.ok(kinds.includes('streak'));
    assert.ok(!dueReminders(adult, clock, state(['2026-12-09'])).some((n) => n.kind === 'streak'));
  });

  it('weekly report on Friday morning', () => {
    const fri = { ...state([]), recentDates: dates('2026-12-11'), weekNewSentences: 24, weekPracticeDays: 5 };
    const [n] = dueReminders(adult, localClock(at('2026-12-11', '09:10'), TZ), fri);
    assert.equal(n?.kind, 'weekly');
    assert.equal(n?.body, 'هذا الأسبوع: 24 جملة جديدة و5 أيام تدريب');
  });

  it('respects quiet hours, chosen days, switched-off kinds and English', () => {
    const quiet = { ...adult, reminders: { enabled: ['daily' as const], dailyAt: '23:30', days: [4], quietFrom: 23, quietTo: 7, lang: 'ar' as const } };
    assert.deepEqual(dueReminders(quiet, localClock(at('2026-12-10', '23:31'), TZ), state(['2026-12-09'])), []);
    const notThursday = { ...adult, reminders: { ...quiet.reminders, dailyAt: '21:00', days: [0, 1] } };
    assert.deepEqual(dueReminders(notThursday, localClock(at('2026-12-10', '21:00'), TZ), state(['2026-12-09'])), []);
    const english = { ...adult, reminders: { ...quiet.reminders, dailyAt: '21:00', lang: 'en' as const } };
    assert.equal(dueReminders(english, localClock(at('2026-12-10', '21:00'), TZ), state(['2026-12-09']))[0]?.title, 'Time to practice!');
  });

  it("a kid's reminder names the kid and goes to parents' phones", () => {
    const [n] = dueReminders(kid, localClock(at('2026-12-10', '21:00'), TZ), state(['2026-12-09']));
    assert.match(n!.title, /سارة|Sara/);
    const devices = [
      { token: 'parent', platform: 'ios', profileId: null },
      { token: 'dad', platform: 'ios', profileId: 1 },
      { token: 'tablet', platform: 'android', profileId: 2 },
    ];
    assert.deepEqual(recipients(kid, devices, [adult, kid]).map((d) => d.token), ['parent', 'dad']);
    assert.deepEqual(recipients(adult, devices, [adult, kid]).map((d) => d.token), ['dad']);
  });
});

describe('scheduler', () => {
  class FakePusher implements Pusher {
    sent: { token: string; title: string }[] = [];
    async send(token: string, title: string) {
      if (token === 'gone') return false;
      this.sent.push({ token, title });
      return true;
    }
  }

  it('sends each reminder once and drops dead tokens', async () => {
    const store = new MemoryStore();
    const p = await store.createProfile({ ...adult, id: undefined } as never);
    await store.saveDeviceToken('phone', 'ios', p.id);
    await store.saveDeviceToken('gone', 'android', p.id);
    const pusher = new FakePusher();
    const scheduler = new ReminderScheduler(store, pusher, TZ);

    assert.equal(await scheduler.run(at('2026-12-10', '21:00')), 1);
    assert.equal(await scheduler.run(at('2026-12-10', '21:05')), 0);
    assert.deepEqual(pusher.sent.map((s) => s.token), ['phone']);
    assert.deepEqual((await store.listDevices()).map((d) => d.token), ['phone']);
  });
});
