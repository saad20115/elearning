// Spaced repetition (Leitner boxes), as specified in section 7 of the plan.
import type { DueItem, Review } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days until the next review, indexed by box (1..5). */
export const BOX_INTERVAL_DAYS: Readonly<Record<number, number>> = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };
export const MAX_BOX = 5;

/** Above this many due sentences the app stops saving new ones. */
export const MAX_DUE_BEFORE_PAUSING_NEW = 40;
/** Sentences woven into the conversation per session. */
export const DUE_PER_SESSION = 5;
/** Imported sentences released from the queue per day. */
export const IMPORT_RELEASE_PER_DAY = 5;

export function newReview(sentenceId: number, now: Date, queued = false): Review {
  return {
    sentenceId,
    box: 1,
    dueAt: queued ? null : new Date(now.getTime() + DAY_MS),
    queued,
    mistakesCount: 0,
    maxHintUsed: 0,
    masteredAt: null,
  };
}

/**
 * Apply one review result. Passing moves the sentence up one box; failing
 * sends it back to box 1. Passing in box 5 marks it mastered.
 */
export function applyResult(review: Review, passed: boolean, now: Date, hintUsed = 0): Review {
  const maxHintUsed = Math.max(review.maxHintUsed, hintUsed);
  if (!passed) {
    return {
      ...review,
      box: 1,
      dueAt: new Date(now.getTime() + DAY_MS * (BOX_INTERVAL_DAYS[1] ?? 1)),
      queued: false,
      mistakesCount: review.mistakesCount + 1,
      maxHintUsed,
    };
  }
  const masteredNow = review.box >= MAX_BOX;
  const box = Math.min(review.box + 1, MAX_BOX);
  return {
    ...review,
    box,
    dueAt: new Date(now.getTime() + DAY_MS * (BOX_INTERVAL_DAYS[box] ?? 30)),
    queued: false,
    maxHintUsed,
    masteredAt: masteredNow ? (review.masteredAt ?? now) : review.masteredAt,
  };
}

/** Most-missed sentences first, then the longest overdue. */
export function orderDue(items: DueItem[]): DueItem[] {
  return [...items].sort((a, b) => {
    if (b.review.mistakesCount !== a.review.mistakesCount) {
      return b.review.mistakesCount - a.review.mistakesCount;
    }
    return (a.review.dueAt?.getTime() ?? 0) - (b.review.dueAt?.getTime() ?? 0);
  });
}

export function canSaveNewSentences(dueCount: number): boolean {
  return dueCount <= MAX_DUE_BEFORE_PAUSING_NEW;
}
