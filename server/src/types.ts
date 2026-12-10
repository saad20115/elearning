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
  /** Kid games the parent allows inside the conversation. */
  games: KidGame[];
  /** Beginner: answers in a row said correctly without a hint. */
  noHintStreak: number;
  /** Reminder settings; null = defaults. */
  reminders: ReminderSettings | null;
}

export type NewProfile = Omit<Profile, 'id' | 'noHintStreak'> & { noHintStreak?: number };

export type KidGame = 'choose_picture' | 'repeat_after_me' | 'say_picture' | 'talk_friend';
export const KID_GAMES: readonly KidGame[] = ['choose_picture', 'repeat_after_me', 'say_picture', 'talk_friend'];

export type ReminderKind = 'daily' | 'streak' | 'comeback' | 'weekly';
export const REMINDER_KINDS: readonly ReminderKind[] = ['daily', 'streak', 'comeback', 'weekly'];

export interface ReminderSettings {
  /** Kinds switched on. The due-review count rides on the daily reminder. */
  enabled: ReminderKind[];
  /** Daily reminder time, local "HH:MM". */
  dailyAt: string;
  /** Days of the week for the daily reminder, 0 = Sunday. */
  days: number[];
  /** No notifications from quietFrom to quietTo (local hours). */
  quietFrom: number;
  quietTo: number;
  lang: 'ar' | 'en';
}

export const DEFAULT_REMINDERS: ReminderSettings = {
  enabled: ['daily', 'streak', 'comeback', 'weekly'],
  dailyAt: '21:00',
  days: [0, 1, 2, 3, 4, 5, 6],
  quietFrom: 23,
  quietTo: 7,
  lang: 'ar',
};

export type LlmProvider = 'local' | 'claude';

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
