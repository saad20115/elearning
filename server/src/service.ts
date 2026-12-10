// Conversation, memory and parental-limit logic, independent of HTTP.
import { LlmUnavailableError, type LlmClient } from './llm.ts';
import { buildSystemPrompt, openingMessage, TURN_SCHEMA } from './prompt.ts';
import { compareSpeech, PASS_PERCENT, type MatchResult } from './pronunciation.ts';
import { applyResult, canSaveNewSentences, DUE_PER_SESSION, IMPORT_RELEASE_PER_DAY, newReview, orderDue } from './srs.ts';
import type { Store } from './store/store.ts';
import { lastLocalDates, localParts, sessionMinutes, withinHours } from './time.ts';
import { InvalidTurnError, parseTurn, type Turn } from './turn.ts';
import type { Message, Profile, Session } from './types.ts';

export type ServiceErrorCode =
  | 'not_found'
  | 'session_ended'
  | 'time_up'
  | 'outside_hours'
  | 'model_unavailable'
  | 'bad_model_output'
  | 'speech_unavailable'
  | 'invalid_input';

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly status: number;
  constructor(code: ServiceErrorCode, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const HISTORY_MESSAGES = 12;
const RECENT_MISTAKES = 5;
const STREAK_LOOKBACK_DAYS = 60;
export const GRADUATION_SENTENCES = 100;
export const GRADUATION_STREAK = 5;

export interface TurnInput {
  text: string;
  /** 'ar' when the learner used the Arabic bridge. */
  lang: 'en' | 'ar';
  /** Highest hint step (0-4) the learner opened before answering. */
  hintLevel: number;
}

export interface TurnResult {
  sessionId: number;
  turn: Turn;
  savedSentenceId: number | null;
  minutesLeft: number | null;
  /** Set once, when a beginner has just moved to free talk. */
  promoted?: boolean;
}

export interface SessionSummary {
  minutes: number;
  turns: number;
  stars: number;
  newSentences: number;
  streakDays: number;
}

export interface Dashboard {
  profile: Profile;
  todayMinutes: number;
  dailyMinutes: number;
  week: { date: string; minutes: number }[];
  weekStars: number;
  weekPracticeDays: number;
  weekArabicBridge: number;
  sentencesTotal: number;
}

export interface ImportItem {
  en: string;
  ar?: string;
  mistake?: string;
}

export class Service {
  private readonly store: Store;
  private readonly llm: LlmClient;
  private readonly timeZone: string;

  constructor(store: Store, llm: LlmClient, timeZone: string) {
    this.store = store;
    this.llm = llm;
    this.timeZone = timeZone;
  }

  private async requireProfile(id: number): Promise<Profile> {
    const p = await this.store.getProfile(id);
    if (!p) throw new ServiceError('not_found', 404, `profile ${id} not found`);
    return p;
  }

  private async requireOpenSession(id: number): Promise<Session> {
    const s = await this.store.getSession(id);
    if (!s) throw new ServiceError('not_found', 404, `session ${id} not found`);
    if (s.endedAt) throw new ServiceError('session_ended', 409, 'session has ended');
    return s;
  }

  private async sessionsFrom(profileId: number, now: Date, days: number): Promise<Session[]> {
    // One extra day so the oldest local date is fully covered in any timezone.
    return this.store.sessionsSince(profileId, new Date(now.getTime() - (days + 1) * 24 * 60 * 60 * 1000));
  }

  private minutesByDate(sessions: Session[]): Map<string, number> {
    const byDate = new Map<string, number>();
    for (const s of sessions) {
      const date = localParts(s.startedAt, this.timeZone).date;
      byDate.set(date, (byDate.get(date) ?? 0) + sessionMinutes(s.startedAt, s.lastActivityAt));
    }
    return byDate;
  }

  async minutesToday(profileId: number, now: Date): Promise<number> {
    const today = localParts(now, this.timeZone).date;
    return this.minutesByDate(await this.sessionsFrom(profileId, now, 1)).get(today) ?? 0;
  }

  /** Throws when a kid may not practice right now; returns minutes left (null = no limit). */
  async checkAccess(profile: Profile, now: Date): Promise<number | null> {
    if (profile.track !== 'kid') return null;
    const { hour } = localParts(now, this.timeZone);
    if (!withinHours(hour, profile.allowedFrom, profile.allowedTo)) {
      throw new ServiceError('outside_hours', 403, 'outside the allowed hours');
    }
    const left = profile.dailyMinutes - (await this.minutesToday(profile.id, now));
    if (left <= 0) throw new ServiceError('time_up', 403, 'daily time is used up');
    return left;
  }

  private async askModel(profile: Profile, dueSentenceIds: number[], history: Message[]): Promise<Turn> {
    const due = await this.store.sentencesByIds(dueSentenceIds);
    const system = buildSystemPrompt({
      profile,
      dueSentences: due.map((s) => s.en),
      recentMistakes: await this.store.recentMistakes(profile.id, RECENT_MISTAKES),
    });
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await this.llm.chat(system, history, TURN_SCHEMA);
        return parseTurn(raw, profile.track, Math.random, profile.games);
      } catch (err) {
        if (err instanceof LlmUnavailableError) {
          throw new ServiceError('model_unavailable', 503, err.message);
        }
        if (!(err instanceof InvalidTurnError)) throw err;
        lastError = err; // retry once on malformed output
      }
    }
    throw new ServiceError('bad_model_output', 502, (lastError as Error).message);
  }

  async startSession(profileId: number, now: Date): Promise<TurnResult> {
    const profile = await this.requireProfile(profileId);
    const minutesLeft = await this.checkAccess(profile, now);

    // Release imported sentences gradually: a batch on the first session of the day.
    if ((await this.minutesToday(profileId, now)) === 0) {
      await this.store.releaseQueued(profileId, IMPORT_RELEASE_PER_DAY, now);
    }
    const dueIds = orderDue(await this.store.dueItems(profileId, now))
      .slice(0, DUE_PER_SESSION)
      .map((d) => d.id);
    // Ask the model first: a failed start must not create a session that counts against a kid's minutes.
    const turn = await this.askModel(profile, dueIds, [{ role: 'user', content: openingMessage(profile) }]);
    const session = await this.store.createSession(profileId, dueIds, now);
    await this.store.addMessage(session.id, 'assistant', turn.reply);
    return { sessionId: session.id, turn, savedSentenceId: null, minutesLeft };
  }

  async takeTurn(sessionId: number, input: TurnInput, now: Date): Promise<TurnResult> {
    const text = input.text.trim().slice(0, 500);
    if (!text) throw new ServiceError('invalid_input', 400, 'text is empty');
    const session = await this.requireOpenSession(sessionId);
    const profile = await this.requireProfile(session.profileId);
    const minutesLeft = await this.checkAccess(profile, now);

    const userContent = input.lang === 'ar' ? `[ARABIC] ${text}` : text;
    const history = await this.store.recentMessages(sessionId, HISTORY_MESSAGES);
    const turn = await this.askModel(profile, session.dueSentenceIds, [...history, { role: 'user', content: userContent }]);
    await this.store.addMessage(sessionId, 'user', userContent);
    await this.store.addMessage(sessionId, 'assistant', turn.reply);

    // A due sentence said correctly in conversation counts as a passed review.
    if (input.lang === 'en') {
      for (const due of await this.store.sentencesByIds(session.dueSentenceIds)) {
        const review = await this.store.getReview(due.id);
        if (review && review.dueAt && review.dueAt <= now && compareSpeech(due.en, text).percent >= PASS_PERCENT) {
          await this.store.saveReview(applyResult(review, true, now, input.hintLevel));
        }
      }
    }

    let savedSentenceId: number | null = null;
    if (turn.newSentence.en) {
      const dueCount = (await this.store.dueItems(profile.id, now)).length;
      if (canSaveNewSentences(dueCount)) {
        const saved = await this.store.addSentence(
          profile.id,
          {
            en: turn.newSentence.en,
            ar: turn.newSentence.ar,
            mistake: turn.isCorrect || input.lang === 'ar' ? '' : text,
            topic: '',
            source: input.hintLevel >= 3 ? 'hint' : 'conversation',
          },
          (id) => ({ ...newReview(id, now), maxHintUsed: input.hintLevel }),
        );
        savedSentenceId = saved?.id ?? null;
      }
    }

    await this.store.updateSession(sessionId, {
      lastActivityAt: now,
      turns: session.turns + 1,
      correctTurns: session.correctTurns + (input.lang === 'en' && turn.isCorrect ? 1 : 0),
      arabicBridgeCount: session.arabicBridgeCount + (input.lang === 'ar' ? 1 : 0),
      newSentences: session.newSentences + (savedSentenceId ? 1 : 0),
    });
    const promoted = await this.trackGraduation(profile, input.lang === 'en' && turn.isCorrect && input.hintLevel === 0);
    return { sessionId, turn, savedSentenceId, minutesLeft, ...(promoted ? { promoted } : {}) };
  }

  /** Beginners move to free talk after 100 saved sentences and 5 unaided answers in a row. */
  private async trackGraduation(profile: Profile, unaided: boolean): Promise<boolean> {
    if (profile.track !== 'beginner') return false;
    const streak = unaided ? profile.noHintStreak + 1 : 0;
    if (streak >= GRADUATION_STREAK && (await this.store.countSentences(profile.id)) >= GRADUATION_SENTENCES) {
      await this.store.updateProfile(profile.id, { track: 'free', level: 'A2', noHintStreak: 0 });
      return true;
    }
    if (streak !== profile.noHintStreak) await this.store.updateProfile(profile.id, { noHintStreak: streak });
    return false;
  }

  /** Learner repeated a sentence; compares and, for a saved sentence, updates its review. */
  async recordAttempt(
    sessionId: number,
    input: { expected: string; spoken: string; sentenceId: number | null; hintLevel: number },
    now: Date,
  ): Promise<MatchResult> {
    const session = await this.requireOpenSession(sessionId);
    const match = compareSpeech(input.expected, input.spoken);
    let sentenceId: number | null = null;
    if (input.sentenceId !== null) {
      const sentence = await this.store.getSentence(input.sentenceId);
      const review = sentence?.profileId === session.profileId ? await this.store.getReview(sentence.id) : null;
      if (review) {
        sentenceId = review.sentenceId;
        await this.store.saveReview(applyResult(review, match.passed, now, input.hintLevel));
      }
    }
    await this.store.addAttempt({
      profileId: session.profileId,
      sentenceId,
      expected: input.expected.slice(0, 300),
      spokenText: input.spoken.slice(0, 300),
      matchPercent: match.percent,
    });
    await this.store.updateSession(sessionId, { lastActivityAt: now });
    return match;
  }

  /** Due sentences for the quick listen-and-repeat round at the end of a session. */
  async reviewRound(sessionId: number, now: Date, limit = 15): Promise<{ id: number; en: string; ar: string }[]> {
    const session = await this.requireOpenSession(sessionId);
    return orderDue(await this.store.dueItems(session.profileId, now))
      .slice(0, limit)
      .map((d) => ({ id: d.id, en: d.en, ar: d.ar }));
  }

  async endSession(sessionId: number, now: Date): Promise<SessionSummary> {
    const s = await this.requireOpenSession(sessionId);
    const ended = await this.store.updateSession(sessionId, { endedAt: now, lastActivityAt: now });
    return {
      minutes: sessionMinutes(ended.startedAt, ended.lastActivityAt),
      turns: ended.turns,
      stars: ended.correctTurns,
      newSentences: ended.newSentences,
      streakDays: await this.streakDays(s.profileId, now),
    };
  }

  async streakDays(profileId: number, now: Date): Promise<number> {
    const practiced = this.minutesByDate(await this.sessionsFrom(profileId, now, STREAK_LOOKBACK_DAYS));
    const dates = lastLocalDates(now, this.timeZone, STREAK_LOOKBACK_DAYS).reverse(); // today first
    let streak = 0;
    for (const [i, date] of dates.entries()) {
      if (practiced.has(date)) streak++;
      else if (i === 0) continue; // not practiced yet today: the streak can still continue
      else break;
    }
    return streak;
  }

  async dashboard(profileId: number, now: Date): Promise<Dashboard> {
    const profile = await this.requireProfile(profileId);
    const sessions = await this.sessionsFrom(profileId, now, 7);
    const byDate = this.minutesByDate(sessions);
    const dates = lastLocalDates(now, this.timeZone, 7);
    const inWeek = sessions.filter((s) => dates.includes(localParts(s.startedAt, this.timeZone).date));
    return {
      profile,
      todayMinutes: byDate.get(dates[dates.length - 1]!) ?? 0,
      dailyMinutes: profile.dailyMinutes,
      week: dates.map((date) => ({ date, minutes: byDate.get(date) ?? 0 })),
      weekStars: inWeek.reduce((n, s) => n + s.correctTurns, 0),
      weekPracticeDays: dates.filter((d) => byDate.has(d)).length,
      weekArabicBridge: inWeek.reduce((n, s) => n + s.arabicBridgeCount, 0),
      sentencesTotal: await this.store.countSentences(profileId),
    };
  }

  /** "Today's sentences" file from Claude: queued, released a few per day. */
  async importSentences(profileId: number, items: ImportItem[], now: Date): Promise<{ added: number; skipped: number }> {
    await this.requireProfile(profileId);
    let added = 0;
    for (const item of items) {
      const en = typeof item.en === 'string' ? item.en.trim().slice(0, 200) : '';
      if (!en) continue;
      const saved = await this.store.addSentence(
        profileId,
        {
          en,
          ar: typeof item.ar === 'string' ? item.ar.trim().slice(0, 200) : '',
          mistake: typeof item.mistake === 'string' ? item.mistake.trim().slice(0, 200) : '',
          topic: '',
          source: 'import',
        },
        (id) => newReview(id, now, true),
      );
      if (saved) added++;
    }
    return { added, skipped: items.length - added };
  }
}
