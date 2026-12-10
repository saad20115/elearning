// In-memory store: used by the tests and for running the server without a database.
import type { Attempt, DueItem, LlmProvider, Message, NewProfile, Profile, Review, Role, Sentence, Session } from '../types.ts';
import type { Device, NewSentence, ProfilePatch, SessionPatch, Store } from './store.ts';

function copyProfile(p: Profile): Profile {
  return {
    ...p,
    topics: [...p.topics],
    games: [...p.games],
    reminders: p.reminders ? { ...p.reminders, enabled: [...p.reminders.enabled], days: [...p.reminders.days] } : null,
  };
}

export class MemoryStore implements Store {
  private profiles = new Map<number, Profile>();
  private sessions = new Map<number, Session>();
  private sentences = new Map<number, Sentence>();
  private reviews = new Map<number, Review>();
  private messages: { sessionId: number; role: Role; content: string }[] = [];
  readonly attempts: Attempt[] = [];
  private devices = new Map<string, { platform: string; profileId: number | null }>();
  private pinHash: string | null = null;
  private sentReminders = new Set<string>();
  private llmProvider: LlmProvider = 'local';
  private ids = { profile: 0, session: 0, sentence: 0 };

  async listProfiles(): Promise<Profile[]> {
    return [...this.profiles.values()].map(copyProfile);
  }

  async getProfile(id: number): Promise<Profile | null> {
    const p = this.profiles.get(id);
    return p ? copyProfile(p) : null;
  }

  async createProfile(input: NewProfile): Promise<Profile> {
    const p = copyProfile({ noHintStreak: 0, ...input, id: ++this.ids.profile });
    this.profiles.set(p.id, p);
    return copyProfile(p);
  }

  async updateProfile(id: number, patch: ProfilePatch): Promise<Profile | null> {
    const p = this.profiles.get(id);
    if (!p) return null;
    const next = copyProfile({ ...p, ...patch, id });
    this.profiles.set(id, next);
    return copyProfile(next);
  }

  async getPinHash(): Promise<string | null> {
    return this.pinHash;
  }

  async setPinHash(hash: string): Promise<void> {
    this.pinHash = hash;
  }

  async createSession(profileId: number, dueSentenceIds: number[], now: Date): Promise<Session> {
    const s: Session = {
      id: ++this.ids.session,
      profileId,
      startedAt: now,
      lastActivityAt: now,
      endedAt: null,
      turns: 0,
      correctTurns: 0,
      newSentences: 0,
      arabicBridgeCount: 0,
      dueSentenceIds: [...dueSentenceIds],
    };
    this.sessions.set(s.id, s);
    return { ...s };
  }

  async getSession(id: number): Promise<Session | null> {
    const s = this.sessions.get(id);
    return s ? { ...s } : null;
  }

  async updateSession(id: number, patch: SessionPatch): Promise<Session> {
    const s = this.sessions.get(id);
    if (!s) throw new Error(`session ${id} not found`);
    const next = { ...s, ...patch };
    this.sessions.set(id, next);
    return { ...next };
  }

  async sessionsSince(profileId: number, since: Date): Promise<Session[]> {
    return [...this.sessions.values()]
      .filter((s) => s.profileId === profileId && s.startedAt >= since)
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
      .map((s) => ({ ...s }));
  }

  async addMessage(sessionId: number, role: Role, content: string): Promise<void> {
    this.messages.push({ sessionId, role, content });
  }

  async recentMessages(sessionId: number, limit: number): Promise<Message[]> {
    return this.messages
      .filter((m) => m.sessionId === sessionId)
      .slice(-limit)
      .map(({ role, content }) => ({ role, content }));
  }

  async addSentence(profileId: number, input: NewSentence, review: (id: number) => Review): Promise<Sentence | null> {
    const key = input.en.trim().toLowerCase();
    for (const s of this.sentences.values()) {
      if (s.profileId === profileId && s.en.trim().toLowerCase() === key) return null;
    }
    const s: Sentence = { ...input, id: ++this.ids.sentence, profileId };
    this.sentences.set(s.id, s);
    this.reviews.set(s.id, review(s.id));
    return { ...s };
  }

  async getSentence(id: number): Promise<Sentence | null> {
    const s = this.sentences.get(id);
    return s ? { ...s } : null;
  }

  async sentencesByIds(ids: number[]): Promise<Sentence[]> {
    return ids.flatMap((id) => {
      const s = this.sentences.get(id);
      return s ? [{ ...s }] : [];
    });
  }

  async countSentences(profileId: number): Promise<number> {
    return [...this.sentences.values()].filter((s) => s.profileId === profileId).length;
  }

  async recentMistakes(profileId: number, limit: number): Promise<string[]> {
    return [...this.sentences.values()]
      .filter((s) => s.profileId === profileId && s.mistake && (this.reviews.get(s.id)?.mistakesCount ?? 0) > 0)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((s) => s.mistake);
  }

  async getReview(sentenceId: number): Promise<Review | null> {
    const r = this.reviews.get(sentenceId);
    return r ? { ...r } : null;
  }

  async saveReview(review: Review): Promise<void> {
    this.reviews.set(review.sentenceId, { ...review });
  }

  async dueItems(profileId: number, now: Date): Promise<DueItem[]> {
    const out: DueItem[] = [];
    for (const s of this.sentences.values()) {
      const r = this.reviews.get(s.id);
      if (s.profileId === profileId && r && !r.queued && r.dueAt && r.dueAt <= now) {
        out.push({ ...s, review: { ...r } });
      }
    }
    return out;
  }

  async releaseQueued(profileId: number, count: number, now: Date): Promise<number> {
    let released = 0;
    for (const s of [...this.sentences.values()].sort((a, b) => a.id - b.id)) {
      if (released >= count) break;
      const r = this.reviews.get(s.id);
      if (s.profileId === profileId && r?.queued) {
        this.reviews.set(s.id, { ...r, queued: false, dueAt: now });
        released++;
      }
    }
    return released;
  }

  async addAttempt(attempt: Attempt): Promise<void> {
    this.attempts.push({ ...attempt });
  }

  async saveDeviceToken(token: string, platform: string, profileId: number | null): Promise<void> {
    this.devices.set(token, { platform, profileId });
  }

  async listDevices(): Promise<Device[]> {
    return [...this.devices.entries()].map(([token, d]) => ({ token, ...d }));
  }

  async removeDevice(token: string): Promise<void> {
    this.devices.delete(token);
  }

  async markReminderSent(profileId: number, kind: string, key: string): Promise<boolean> {
    const id = `${profileId}|${kind}|${key}`;
    if (this.sentReminders.has(id)) return false;
    this.sentReminders.add(id);
    return true;
  }

  async getLlmProvider(): Promise<LlmProvider> {
    return this.llmProvider;
  }

  async setLlmProvider(provider: LlmProvider): Promise<void> {
    this.llmProvider = provider;
  }

  async close(): Promise<void> {}
}
