import pg from 'pg';
import type {
  Attempt, Avatar, DueItem, KidGame, LlmProvider, Message, NewProfile, Profile, ReminderSettings, Review, Role,
  Sentence, SentenceSource, Session, Track,
} from '../types.ts';
import type { Device, NewSentence, ProfilePatch, SessionPatch, Store } from './store.ts';

type Row = Record<string, unknown>;

function toProfile(r: Row): Profile {
  return {
    id: r.id as number,
    name: r.name as string,
    track: r.track as Track,
    avatar: r.avatar as Avatar,
    level: r.level as string,
    age: (r.age as number | null) ?? null,
    dailyMinutes: r.daily_minutes as number,
    allowedFrom: r.allowed_from as number,
    allowedTo: r.allowed_to as number,
    topics: (r.topics as string[]) ?? [],
    games: (r.games as KidGame[]) ?? [],
    noHintStreak: (r.no_hint_streak as number) ?? 0,
    reminders: (r.reminders as ReminderSettings | null) ?? null,
  };
}

function toSession(r: Row): Session {
  return {
    id: r.id as number,
    profileId: r.profile_id as number,
    startedAt: r.started_at as Date,
    lastActivityAt: r.last_activity_at as Date,
    endedAt: (r.ended_at as Date | null) ?? null,
    turns: r.turns as number,
    correctTurns: r.correct_turns as number,
    newSentences: r.new_sentences as number,
    arabicBridgeCount: r.arabic_bridge_count as number,
    dueSentenceIds: (r.due_sentence_ids as number[]) ?? [],
  };
}

function toSentence(r: Row, idCol = 'id'): Sentence {
  return {
    id: r[idCol] as number,
    profileId: r.profile_id as number,
    en: r.en as string,
    ar: r.ar as string,
    mistake: r.mistake as string,
    topic: r.topic as string,
    source: r.source as SentenceSource,
  };
}

function toReview(r: Row): Review {
  return {
    sentenceId: r.sentence_id as number,
    box: r.box as number,
    dueAt: (r.due_at as Date | null) ?? null,
    queued: r.queued as boolean,
    mistakesCount: r.mistakes_count as number,
    maxHintUsed: r.max_hint_used as number,
    masteredAt: (r.mastered_at as Date | null) ?? null,
  };
}

const PROFILE_COLUMNS: Record<keyof Omit<Profile, 'id'>, string> = {
  name: 'name',
  track: 'track',
  avatar: 'avatar',
  level: 'level',
  age: 'age',
  dailyMinutes: 'daily_minutes',
  allowedFrom: 'allowed_from',
  allowedTo: 'allowed_to',
  topics: 'topics',
  games: 'games',
  noHintStreak: 'no_hint_streak',
  reminders: 'reminders',
};

/** jsonb parameters must be sent as JSON text (pg would turn a JS array into a Postgres array). */
function columnValue(key: string, value: unknown): unknown {
  return key === 'reminders' && value !== null ? JSON.stringify(value) : value;
}

const SESSION_COLUMNS: Record<keyof SessionPatch, string> = {
  lastActivityAt: 'last_activity_at',
  endedAt: 'ended_at',
  turns: 'turns',
  correctTurns: 'correct_turns',
  newSentences: 'new_sentences',
  arabicBridgeCount: 'arabic_bridge_count',
};

/** Builds "col = $n" pairs from a patch, using only whitelisted columns. */
function setClause(patch: object, columns: Record<string, string>, start = 1): { sql: string; values: unknown[] } {
  const parts: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const col = columns[key];
    if (!col || value === undefined) continue;
    values.push(columnValue(key, value));
    parts.push(`${col} = $${start + values.length - 1}`);
  }
  return { sql: parts.join(', '), values };
}

export class PostgresStore implements Store {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 10 });
  }

  private async rows(sql: string, params: unknown[] = []): Promise<Row[]> {
    return (await this.pool.query(sql, params)).rows as Row[];
  }

  async listProfiles(): Promise<Profile[]> {
    return (await this.rows('SELECT * FROM profiles ORDER BY id')).map(toProfile);
  }

  async getProfile(id: number): Promise<Profile | null> {
    const [r] = await this.rows('SELECT * FROM profiles WHERE id = $1', [id]);
    return r ? toProfile(r) : null;
  }

  async createProfile(p: NewProfile): Promise<Profile> {
    const [r] = await this.rows(
      `INSERT INTO profiles (name, track, avatar, level, age, daily_minutes, allowed_from, allowed_to, topics, games, no_hint_streak, reminders)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [
        p.name, p.track, p.avatar, p.level, p.age, p.dailyMinutes, p.allowedFrom, p.allowedTo, p.topics,
        p.games, p.noHintStreak ?? 0, columnValue('reminders', p.reminders),
      ],
    );
    return toProfile(r!);
  }

  async updateProfile(id: number, patch: ProfilePatch): Promise<Profile | null> {
    const { sql, values } = setClause(patch, PROFILE_COLUMNS, 2);
    if (!sql) return this.getProfile(id);
    const [r] = await this.rows(`UPDATE profiles SET ${sql} WHERE id = $1 RETURNING *`, [id, ...values]);
    return r ? toProfile(r) : null;
  }

  async getPinHash(): Promise<string | null> {
    const [r] = await this.rows('SELECT parent_pin_hash FROM family_settings WHERE id = 1');
    return (r?.parent_pin_hash as string | null) ?? null;
  }

  async setPinHash(hash: string): Promise<void> {
    await this.pool.query('UPDATE family_settings SET parent_pin_hash = $1 WHERE id = 1', [hash]);
  }

  async createSession(profileId: number, dueSentenceIds: number[], now: Date): Promise<Session> {
    const [r] = await this.rows(
      `INSERT INTO sessions (profile_id, started_at, last_activity_at, due_sentence_ids)
       VALUES ($1, $2, $2, $3) RETURNING *`,
      [profileId, now, dueSentenceIds],
    );
    return toSession(r!);
  }

  async getSession(id: number): Promise<Session | null> {
    const [r] = await this.rows('SELECT * FROM sessions WHERE id = $1', [id]);
    return r ? toSession(r) : null;
  }

  async updateSession(id: number, patch: SessionPatch): Promise<Session> {
    const { sql, values } = setClause(patch, SESSION_COLUMNS, 2);
    const [r] = sql
      ? await this.rows(`UPDATE sessions SET ${sql} WHERE id = $1 RETURNING *`, [id, ...values])
      : await this.rows('SELECT * FROM sessions WHERE id = $1', [id]);
    if (!r) throw new Error(`session ${id} not found`);
    return toSession(r);
  }

  async sessionsSince(profileId: number, since: Date): Promise<Session[]> {
    return (
      await this.rows('SELECT * FROM sessions WHERE profile_id = $1 AND started_at >= $2 ORDER BY started_at', [
        profileId,
        since,
      ])
    ).map(toSession);
  }

  async addMessage(sessionId: number, role: Role, content: string): Promise<void> {
    await this.pool.query('INSERT INTO messages (session_id, role, content) VALUES ($1, $2, $3)', [
      sessionId,
      role,
      content,
    ]);
  }

  async recentMessages(sessionId: number, limit: number): Promise<Message[]> {
    const rows = await this.rows(
      'SELECT role, content FROM messages WHERE session_id = $1 ORDER BY id DESC LIMIT $2',
      [sessionId, limit],
    );
    return rows.reverse().map((r) => ({ role: r.role as Role, content: r.content as string }));
  }

  async addSentence(profileId: number, s: NewSentence, review: (id: number) => Review): Promise<Sentence | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `INSERT INTO sentences (profile_id, en, ar, mistake, topic, source)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (profile_id, lower(btrim(en))) DO NOTHING RETURNING *`,
        [profileId, s.en, s.ar, s.mistake, s.topic, s.source],
      );
      const row = res.rows[0] as Row | undefined;
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }
      const sentence = toSentence(row);
      const r = review(sentence.id);
      await client.query(
        `INSERT INTO reviews (sentence_id, box, due_at, queued, mistakes_count, max_hint_used, mastered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [r.sentenceId, r.box, r.dueAt, r.queued, r.mistakesCount, r.maxHintUsed, r.masteredAt],
      );
      await client.query('COMMIT');
      return sentence;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getSentence(id: number): Promise<Sentence | null> {
    const [r] = await this.rows('SELECT * FROM sentences WHERE id = $1', [id]);
    return r ? toSentence(r) : null;
  }

  async sentencesByIds(ids: number[]): Promise<Sentence[]> {
    if (!ids.length) return [];
    return (await this.rows('SELECT * FROM sentences WHERE id = ANY($1::int[])', [ids])).map((r) => toSentence(r));
  }

  async countSentences(profileId: number): Promise<number> {
    const [r] = await this.rows('SELECT count(*)::int AS n FROM sentences WHERE profile_id = $1', [profileId]);
    return (r?.n as number) ?? 0;
  }

  async recentMistakes(profileId: number, limit: number): Promise<string[]> {
    const rows = await this.rows(
      `SELECT s.mistake FROM sentences s JOIN reviews r ON r.sentence_id = s.id
       WHERE s.profile_id = $1 AND s.mistake <> '' AND r.mistakes_count > 0
       ORDER BY s.id DESC LIMIT $2`,
      [profileId, limit],
    );
    return rows.map((r) => r.mistake as string);
  }

  async getReview(sentenceId: number): Promise<Review | null> {
    const [r] = await this.rows('SELECT * FROM reviews WHERE sentence_id = $1', [sentenceId]);
    return r ? toReview(r) : null;
  }

  async saveReview(r: Review): Promise<void> {
    await this.pool.query(
      `UPDATE reviews SET box = $2, due_at = $3, queued = $4, mistakes_count = $5, max_hint_used = $6, mastered_at = $7
       WHERE sentence_id = $1`,
      [r.sentenceId, r.box, r.dueAt, r.queued, r.mistakesCount, r.maxHintUsed, r.masteredAt],
    );
  }

  async dueItems(profileId: number, now: Date): Promise<DueItem[]> {
    const rows = await this.rows(
      `SELECT s.*, r.* FROM sentences s JOIN reviews r ON r.sentence_id = s.id
       WHERE s.profile_id = $1 AND NOT r.queued AND r.due_at <= $2`,
      [profileId, now],
    );
    return rows.map((r) => ({ ...toSentence(r, 'sentence_id'), review: toReview(r) }));
  }

  async releaseQueued(profileId: number, count: number, now: Date): Promise<number> {
    const res = await this.pool.query(
      `UPDATE reviews SET queued = false, due_at = $3
       WHERE sentence_id IN (
         SELECT r.sentence_id FROM reviews r JOIN sentences s ON s.id = r.sentence_id
         WHERE s.profile_id = $1 AND r.queued ORDER BY s.id LIMIT $2)`,
      [profileId, count, now],
    );
    return res.rowCount ?? 0;
  }

  async addAttempt(a: Attempt): Promise<void> {
    await this.pool.query(
      `INSERT INTO attempts (profile_id, sentence_id, expected, spoken_text, match_percent)
       VALUES ($1, $2, $3, $4, $5)`,
      [a.profileId, a.sentenceId, a.expected, a.spokenText, a.matchPercent],
    );
  }

  async saveDeviceToken(token: string, platform: string, profileId: number | null): Promise<void> {
    await this.pool.query(
      `INSERT INTO devices (token, platform, profile_id) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET platform = EXCLUDED.platform, profile_id = EXCLUDED.profile_id`,
      [token, platform, profileId],
    );
  }

  async listDevices(): Promise<Device[]> {
    return (await this.rows('SELECT token, platform, profile_id FROM devices ORDER BY created_at')).map((r) => ({
      token: r.token as string,
      platform: r.platform as string,
      profileId: (r.profile_id as number | null) ?? null,
    }));
  }

  async removeDevice(token: string): Promise<void> {
    await this.pool.query('DELETE FROM devices WHERE token = $1', [token]);
  }

  async markReminderSent(profileId: number, kind: string, key: string): Promise<boolean> {
    const res = await this.pool.query(
      'INSERT INTO sent_reminders (profile_id, kind, key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [profileId, kind, key],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getLlmProvider(): Promise<LlmProvider> {
    const [r] = await this.rows('SELECT llm_provider FROM family_settings WHERE id = 1');
    return (r?.llm_provider as LlmProvider) ?? 'local';
  }

  async setLlmProvider(provider: LlmProvider): Promise<void> {
    await this.pool.query('UPDATE family_settings SET llm_provider = $1 WHERE id = 1', [provider]);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
