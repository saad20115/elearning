// Reminders (section 9 of the plan). Every 5 minutes the server works out which
// reminders are due, sends each once, and records it so it is never repeated.
// A kid's reminders and weekly report go to the parent's phones, never the kid's.
import type { Device, Store } from './store/store.ts';
import { lastLocalDates, localClock, localParts, sessionMinutes, type LocalClock } from './time.ts';
import { DEFAULT_REMINDERS, type Profile, type ReminderKind, type ReminderSettings } from './types.ts';

export interface Notice {
  kind: ReminderKind;
  /** Uniqueness key: a reminder with the same (profile, kind, key) is sent once. */
  key: string;
  title: string;
  body: string;
}

export interface ReminderState {
  /** Local dates (YYYY-MM-DD) with practice, last 60 days. */
  practiced: Set<string>;
  /** Today and the previous days, newest first (index 0 = today). */
  recentDates: string[];
  dueCount: number;
  weekNewSentences: number;
  weekPracticeDays: number;
}

const STREAK_AT = 22 * 60 + 30; // 10:30 pm
const WEEKLY_AT = 9 * 60; // Friday 9:00 am
const FRIDAY = 5;
/** A reminder is still sent if the server was down at the exact time, but not hours later. */
const LATE_WINDOW_MIN = 120;

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function inWindow(clock: LocalClock, at: number): boolean {
  return clock.minuteOfDay >= at && clock.minuteOfDay < at + LATE_WINDOW_MIN;
}

function isQuiet(hour: number, s: ReminderSettings): boolean {
  if (s.quietFrom === s.quietTo) return false;
  return s.quietFrom < s.quietTo ? hour >= s.quietFrom && hour < s.quietTo : hour >= s.quietFrom || hour < s.quietTo;
}

/** Consecutive practice days ending yesterday (today may still be coming). */
function streakBeforeToday(state: ReminderState): number {
  let n = 0;
  for (const date of state.recentDates.slice(1)) {
    if (!state.practiced.has(date)) break;
    n++;
  }
  return n;
}

function text(p: Profile, s: ReminderSettings, kind: ReminderKind, v: { due?: number; streak?: number; sentences?: number; days?: number }): { title: string; body: string } {
  const kid = p.track === 'kid';
  if (s.lang === 'en') {
    switch (kind) {
      case 'daily':
        return {
          title: kid ? `${p.name}'s practice time` : 'Time to practice!',
          body: (kid ? `${p.name} hasn't practiced today. ` : `${p.dailyMinutes} minutes today. `) +
            (v.due ? `${v.due} sentences to review.` : ''),
        };
      case 'streak':
        return { title: `Don't break a ${v.streak}-day streak!`, body: kid ? `${p.name} still has time to practice today.` : '5 minutes is enough.' };
      case 'comeback':
        return { title: 'We miss you', body: kid ? `How about a short session with ${p.name} today?` : 'A short session today?' };
      case 'weekly':
        return { title: kid ? `${p.name}'s week` : 'Your week', body: `${v.sentences} new sentences and ${v.days} practice days.` };
    }
  }
  switch (kind) {
    case 'daily':
      return {
        title: kid ? `وقت تدريب ${p.name}` : 'وقت التدريب!',
        body: (kid ? `${p.name} لم يتدرب اليوم بعد. ` : `${p.dailyMinutes} دقيقة اليوم. `) +
          (v.due ? `عندك ${v.due} جملة للمراجعة اليوم.` : ''),
      };
    case 'streak':
      return { title: `لا تكسر سلسلة ${v.streak} يومًا!`, body: kid ? `ما زال أمام ${p.name} وقت للتدريب اليوم.` : '5 دقائق تكفي.' };
    case 'comeback':
      return { title: 'اشتقنا لك', body: kid ? `جلسة قصيرة مع ${p.name} اليوم؟` : 'جلسة قصيرة اليوم؟' };
    case 'weekly':
      return { title: kid ? `أسبوع ${p.name}` : 'أسبوعك', body: `هذا الأسبوع: ${v.sentences} جملة جديدة و${v.days} أيام تدريب` };
  }
}

/** Pure decision: which reminders are due for this profile right now. */
export function dueReminders(profile: Profile, clock: LocalClock, state: ReminderState): Notice[] {
  const s = profile.reminders ?? DEFAULT_REMINDERS;
  if (isQuiet(clock.hour, s)) return [];
  const on = (k: ReminderKind) => s.enabled.includes(k);
  const today = clock.date;
  const practicedToday = state.practiced.has(today);
  const out: Notice[] = [];

  // Daily reminder, or "we miss you" instead of it after 2+ days away.
  if (s.days.includes(clock.weekday) && inWindow(clock, minutes(s.dailyAt)) && !practicedToday) {
    const last = state.recentDates.find((d) => state.practiced.has(d));
    const away = last === undefined ? 0 : state.recentDates.indexOf(last);
    if (away >= 2 && on('comeback')) {
      out.push({ kind: 'comeback', key: `since-${last}`, ...text(profile, s, 'comeback', {}) });
    } else if (on('daily')) {
      out.push({ kind: 'daily', key: today, ...text(profile, s, 'daily', { due: state.dueCount }) });
    }
  }

  const streak = streakBeforeToday(state);
  if (on('streak') && !practicedToday && streak >= 2 && inWindow(clock, STREAK_AT)) {
    out.push({ kind: 'streak', key: today, ...text(profile, s, 'streak', { streak }) });
  }

  if (on('weekly') && clock.weekday === FRIDAY && inWindow(clock, WEEKLY_AT) && state.weekPracticeDays + state.weekNewSentences > 0) {
    out.push({
      kind: 'weekly',
      key: today,
      ...text(profile, s, 'weekly', { sentences: state.weekNewSentences, days: state.weekPracticeDays }),
    });
  }
  return out;
}

/** Kids' reminders go to parents' phones (not linked to a kid); adults' to their own phones. */
export function recipients(profile: Profile, devices: Device[], profiles: Profile[]): Device[] {
  if (profile.track !== 'kid') return devices.filter((d) => d.profileId === profile.id);
  const kids = new Set(profiles.filter((p) => p.track === 'kid').map((p) => p.id));
  return devices.filter((d) => d.profileId === null || !kids.has(d.profileId));
}

export interface Pusher {
  /** Returns false when the token is no longer valid (the app was removed). */
  send(token: string, title: string, body: string): Promise<boolean>;
}

export class ReminderScheduler {
  private readonly store: Store;
  private readonly pusher: Pusher;
  private readonly timeZone: string;

  constructor(store: Store, pusher: Pusher, timeZone: string) {
    this.store = store;
    this.pusher = pusher;
    this.timeZone = timeZone;
  }

  async state(profileId: number, now: Date): Promise<ReminderState> {
    const sessions = await this.store.sessionsSince(profileId, new Date(now.getTime() - 61 * 24 * 60 * 60 * 1000));
    const practiced = new Set<string>();
    for (const s of sessions) {
      if (sessionMinutes(s.startedAt, s.lastActivityAt) >= 1) practiced.add(localParts(s.startedAt, this.timeZone).date);
    }
    const recentDates = lastLocalDates(now, this.timeZone, 60).reverse();
    const week = new Set(recentDates.slice(0, 7));
    const inWeek = sessions.filter((s) => week.has(localParts(s.startedAt, this.timeZone).date));
    return {
      practiced,
      recentDates,
      dueCount: (await this.store.dueItems(profileId, now)).length,
      weekNewSentences: inWeek.reduce((n, s) => n + s.newSentences, 0),
      weekPracticeDays: [...week].filter((d) => practiced.has(d)).length,
    };
  }

  /** One pass; returns how many notifications were sent. */
  async run(now: Date): Promise<number> {
    const devices = await this.store.listDevices();
    if (!devices.length) return 0;
    const profiles = await this.store.listProfiles();
    const clock = localClock(now, this.timeZone);
    let sent = 0;
    for (const profile of profiles) {
      const to = recipients(profile, devices, profiles);
      if (!to.length) continue;
      for (const notice of dueReminders(profile, clock, await this.state(profile.id, now))) {
        if (!(await this.store.markReminderSent(profile.id, notice.kind, notice.key))) continue;
        for (const device of to) {
          if (await this.pusher.send(device.token, notice.title, notice.body)) sent++;
          else await this.store.removeDevice(device.token);
        }
      }
    }
    return sent;
  }

  /** Runs every 5 minutes until the returned function is called. */
  start(log: (err: unknown) => void, intervalMs = 5 * 60 * 1000): () => void {
    const tick = () => this.run(new Date()).catch(log);
    const timer = setInterval(tick, intervalMs);
    timer.unref();
    tick();
    return () => clearInterval(timer);
  }
}
