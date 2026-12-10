export type Track = 'kid' | 'beginner' | 'free';
export const TRACKS: readonly Track[] = ['kid', 'beginner', 'free'];

export type Avatar = 'girl' | 'boy' | 'dad' | 'mom';
export const AVATARS: readonly Avatar[] = ['girl', 'boy', 'dad', 'mom'];

export interface Profile {
  id: number;
  name: string;
  track: Track;
  avatar: Avatar;
  /** CEFR-like level used in prompts: A1, A2, B1, B2, C1. */
  level: string;
  age: number | null;
  /** Kid limits; ignored for the other tracks. */
  dailyMinutes: number;
  /** Allowed play window in local hours, [allowedFrom, allowedTo). */
  allowedFrom: number;
  allowedTo: number;
  /** Topics the conversation is kept to (kid track). Empty = defaults. */
  topics: string[];
}

export type NewProfile = Omit<Profile, 'id'>;

export interface Session {
  id: number;
  profileId: number;
  startedAt: Date;
  lastActivityAt: Date;
  endedAt: Date | null;
  turns: number;
  correctTurns: number;
  newSentences: number;
  arabicBridgeCount: number;
  /** Sentences the teacher should weave into this session. */
  dueSentenceIds: number[];
}

export type SentenceSource = 'conversation' | 'import' | 'hint';

export interface Sentence {
  id: number;
  profileId: number;
  en: string;
  ar: string;
  mistake: string;
  topic: string;
  source: SentenceSource;
}

export interface Review {
  sentenceId: number;
  /** Leitner box 1..5. */
  box: number;
  /** Null while the sentence waits in the import queue. */
  dueAt: Date | null;
  queued: boolean;
  mistakesCount: number;
  maxHintUsed: number;
  masteredAt: Date | null;
}

export type DueItem = Sentence & { review: Review };

export interface Attempt {
  profileId: number;
  sentenceId: number | null;
  expected: string;
  spokenText: string;
  matchPercent: number;
}

export type Role = 'user' | 'assistant';

export interface Message {
  role: Role;
  content: string;
}
