// Validates and cleans the model's JSON before it reaches the app.
import { PICTURE_KEYS } from './kidVocab.ts';
import type { Track } from './types.ts';

export type ActivityType = 'none' | 'choose_picture' | 'say_picture';

export interface Turn {
  isCorrect: boolean;
  corrected: string;
  reply: string;
  explanationAr: string;
  newSentence: { en: string; ar: string };
  activity: { type: ActivityType; target: string; options: string[] };
  hint: { starter: string; keywords: string[]; modelSentence: string; modelSentenceAr: string };
}

export class InvalidTurnError extends Error {}

const NO_ACTIVITY = { type: 'none' as const, target: '', options: [] as string[] };
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|app)\b)/i;

function str(v: unknown, max = 600): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function strList(v: unknown, maxItems: number): string[] {
  return Array.isArray(v) ? v.map((x) => str(x, 60)).filter(Boolean).slice(0, maxItems) : [];
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function cleanActivity(raw: unknown, track: Track, random: () => number): Turn['activity'] {
  if (track !== 'kid') return NO_ACTIVITY;
  const a = obj(raw);
  const type = a.type;
  const target = str(a.target, 40).toLowerCase();
  if (!PICTURE_KEYS.has(target)) return NO_ACTIVITY;
  if (type === 'say_picture') return { type, target, options: [target] };
  if (type !== 'choose_picture') return NO_ACTIVITY;
  const given = strList(a.options, 8).map((o) => o.toLowerCase()).filter((o) => PICTURE_KEYS.has(o) && o !== target);
  // Always show 4 pictures: the target plus known distractors.
  const fillers = shuffle([...PICTURE_KEYS].filter((k) => k !== target && !given.includes(k)), random);
  const others = [...new Set([...given, ...fillers])].slice(0, 3);
  return { type, target, options: shuffle([target, ...others], random) };
}

export function parseTurn(raw: string | unknown, track: Track, random: () => number = Math.random): Turn {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new InvalidTurnError('model did not return JSON');
    }
  }
  const o = obj(data);
  const reply = str(o.reply);
  if (!reply) throw new InvalidTurnError('model reply is empty');
  if (track === 'kid' && LINK.test(reply)) throw new InvalidTurnError('kid reply contained a link');

  const ns = obj(o.new_sentence);
  const h = obj(o.hint);
  const corrected = str(o.corrected);
  return {
    isCorrect: o.is_correct === true || (o.is_correct !== false && !corrected),
    corrected,
    reply,
    explanationAr: str(o.explanation_ar, 300),
    newSentence: { en: str(ns.en, 200), ar: str(ns.ar, 200) },
    activity: cleanActivity(o.activity, track, random),
    hint: {
      starter: str(h.starter, 60),
      keywords: strList(h.keywords, 3),
      modelSentence: str(h.model_sentence, 200),
      modelSentenceAr: str(h.model_sentence_ar, 200),
    },
  };
}
