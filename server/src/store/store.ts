import type { Attempt, DueItem, Message, NewProfile, Profile, Review, Role, Sentence, SentenceSource, Session } from '../types.ts';

export type ProfilePatch = Partial<Omit<Profile, 'id'>>;
export type SessionPatch = Partial<Pick<Session, 'lastActivityAt' | 'endedAt' | 'turns' | 'correctTurns' | 'newSentences' | 'arabicBridgeCount'>>;

export interface NewSentence {
  en: string;
  ar: string;
  mistake: string;
  topic: string;
  source: SentenceSource;
}

/** All persistence goes through this interface (Postgres in production, memory in tests). */
export interface Store {
  listProfiles(): Promise<Profile[]>;
  getProfile(id: number): Promise<Profile | null>;
  createProfile(input: NewProfile): Promise<Profile>;
  updateProfile(id: number, patch: ProfilePatch): Promise<Profile | null>;

  getPinHash(): Promise<string | null>;
  setPinHash(hash: string): Promise<void>;

  createSession(profileId: number, dueSentenceIds: number[], now: Date): Promise<Session>;
  getSession(id: number): Promise<Session | null>;
  updateSession(id: number, patch: SessionPatch): Promise<Session>;
  /** Sessions that started at or after `since`, oldest first. */
  sessionsSince(profileId: number, since: Date): Promise<Session[]>;

  addMessage(sessionId: number, role: Role, content: string): Promise<void>;
  recentMessages(sessionId: number, limit: number): Promise<Message[]>;

  /** Saves the sentence and its review; returns null if this profile already has it. */
  addSentence(profileId: number, input: NewSentence, review: (sentenceId: number) => Review): Promise<Sentence | null>;
  getSentence(id: number): Promise<Sentence | null>;
  sentencesByIds(ids: number[]): Promise<Sentence[]>;
  countSentences(profileId: number): Promise<number>;
  /** Mistakes of recently missed sentences, newest first. */
  recentMistakes(profileId: number, limit: number): Promise<string[]>;

  getReview(sentenceId: number): Promise<Review | null>;
  saveReview(review: Review): Promise<void>;
  /** Unqueued reviews due at or before `now`. */
  dueItems(profileId: number, now: Date): Promise<DueItem[]>;
  /** Moves up to `count` queued (imported) sentences into box 1, due now. */
  releaseQueued(profileId: number, count: number, now: Date): Promise<number>;

  addAttempt(attempt: Attempt): Promise<void>;

  saveDeviceToken(token: string, platform: string, profileId: number | null): Promise<void>;

  close(): Promise<void>;
}
