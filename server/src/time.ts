// Local-time helpers for daily limits, allowed hours and streaks.

export interface LocalParts {
  /** YYYY-MM-DD in the family's timezone. */
  date: string;
  hour: number;
}

export function localParts(at: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

export interface LocalClock extends LocalParts {
  /** Minutes since local midnight. */
  minuteOfDay: number;
  /** 0 = Sunday ... 6 = Saturday. */
  weekday: number;
}

export function localClock(at: Date, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const { date, hour } = localParts(at, timeZone);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { date, hour, minuteOfDay: hour * 60 + Number(get('minute')), weekday };
}

/** The local dates of the last `days` days, oldest first, ending today. */
export function lastLocalDates(now: Date, timeZone: string, days: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(localParts(new Date(now.getTime() - i * 24 * 60 * 60 * 1000), timeZone).date);
  }
  return out;
}

export function sessionMinutes(startedAt: Date, lastActivityAt: Date): number {
  return Math.max(1, Math.ceil((lastActivityAt.getTime() - startedAt.getTime()) / 60000));
}

/** True when `hour` is inside [from, to). from === to means no hours allowed; 0..24 means all day. */
export function withinHours(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}
