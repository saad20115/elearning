import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareSpeech, tokenize } from '../src/pronunciation.ts';
import { buildSystemPrompt } from '../src/prompt.ts';
import { applyResult, canSaveNewSentences, newReview, orderDue } from '../src/srs.ts';
import { localParts, withinHours } from '../src/time.ts';
import { InvalidTurnError, parseTurn } from '../src/turn.ts';
import type { DueItem, Profile } from '../src/types.ts';

const NOW = new Date('2026-12-10T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('spaced repetition', () => {
  it('a new sentence is due tomorrow in box 1; a queued one has no due date', () => {
    const r = newReview(1, NOW);
    assert.equal(r.box, 1);
    assert.equal(r.dueAt?.getTime(), NOW.getTime() + DAY);
    assert.equal(newReview(1, NOW, true).dueAt, null);
  });

  it('passing climbs 1→2→3→4→5 with 3, 7, 14, 30 day gaps, then masters', () => {
    let r = newReview(1, NOW);
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) {
      r = applyResult(r, true, NOW);
      gaps.push(Math.round((r.dueAt!.getTime() - NOW.getTime()) / DAY));
    }
    assert.deepEqual(gaps, [3, 7, 14, 30]);
    assert.equal(r.box, 5);
    assert.equal(r.masteredAt, null);
    r = applyResult(r, true, NOW);
    assert.equal(r.box, 5);
    assert.equal(r.masteredAt?.getTime(), NOW.getTime());
  });

  it('failing returns to box 1 and counts the mistake', () => {
    const r = applyResult({ ...newReview(1, NOW), box: 4 }, false, NOW, 3);
    assert.equal(r.box, 1);
    assert.equal(r.mistakesCount, 1);
    assert.equal(r.maxHintUsed, 3);
  });

  it('orders the most-missed first, then the oldest due', () => {
    const item = (id: number, mistakes: number, dueDaysAgo: number): DueItem => ({
      id, profileId: 1, en: `s${id}`, ar: '', mistake: '', topic: '', source: 'conversation',
      review: { ...newReview(id, NOW), mistakesCount: mistakes, dueAt: new Date(NOW.getTime() - dueDaysAgo * DAY) },
    });
    const ids = orderDue([item(1, 0, 1), item(2, 2, 0), item(3, 0, 5)]).map((d) => d.id);
    assert.deepEqual(ids, [2, 3, 1]);
  });

  it('pauses new sentences above 40 due', () => {
    assert.equal(canSaveNewSentences(40), true);
    assert.equal(canSaveNewSentences(41), false);
  });
});

describe('pronunciation check', () => {
  it('expands contractions and ignores punctuation and case', () => {
    assert.deepEqual(tokenize("It's a Cat!"), ['it', 'is', 'a', 'cat']);
  });

  it('passes an exact repeat, including contracted forms', () => {
    const r = compareSpeech("It's a cat.", 'it is a cat');
    assert.equal(r.percent, 100);
    assert.equal(r.passed, true);
  });

  it('flags the word heard differently (talking vs taking)', () => {
    const r = compareSpeech('I am taking my daughter', 'I am talking my daughter');
    assert.equal(r.passed, false);
    assert.deepEqual(r.words.filter((w) => !w.ok).map((w) => w.word), ['taking']);
  });

  it('extra filler words lower the score', () => {
    assert.ok(compareSpeech('apple', 'a a a apple').percent < 90);
  });
});

describe('turn parsing', () => {
  const valid = {
    is_correct: false,
    corrected: 'I worked on a report.',
    reply: 'Nice! You worked on a report. Can you say it?',
    explanation_ar: 'الفعل في الماضي.',
    new_sentence: { en: 'I worked on a report.', ar: 'عملت على تقرير.' },
    activity: { type: 'choose_picture', target: 'apple', options: ['apple', 'dragon'] },
    hint: { starter: 'I worked', keywords: ['report'], model_sentence: 'I worked on a report.', model_sentence_ar: '' },
  };

  it('keeps picture games only on the kid track', () => {
    assert.equal(parseTurn(JSON.stringify(valid), 'free').activity.type, 'none');
  });

  it('drops unknown pictures and always offers 4 known ones including the target', () => {
    const t = parseTurn(valid, 'kid', () => 0.5);
    assert.equal(t.activity.type, 'choose_picture');
    assert.equal(t.activity.options.length, 4);
    assert.ok(t.activity.options.includes('apple'));
    assert.ok(!t.activity.options.includes('dragon'));
  });

  it('ignores a game whose target has no picture', () => {
    const t = parseTurn({ ...valid, activity: { type: 'say_picture', target: 'dragon', options: [] } }, 'kid');
    assert.equal(t.activity.type, 'none');
  });

  it('keeps repeat-after-me sentences short and talk-with-friend pictures known', () => {
    const repeat = parseTurn({ ...valid, activity: { type: 'repeat_after_me', target: 'I like red apples.', options: ['x'] } }, 'kid');
    assert.deepEqual(repeat.activity, { type: 'repeat_after_me', target: 'I like red apples.', options: [] });
    const long = parseTurn({ ...valid, activity: { type: 'repeat_after_me', target: 'one two three four five six seven eight nine', options: [] } }, 'kid');
    assert.equal(long.activity.type, 'none');
    const friend = parseTurn({ ...valid, activity: { type: 'talk_friend', target: 'x', options: ['cat', 'dragon', 'cat', 'car'] } }, 'kid');
    assert.deepEqual(friend.activity, { type: 'talk_friend', target: '', options: ['cat', 'car'] });
  });

  it('drops games the parent switched off', () => {
    const t = parseTurn(valid, 'kid', Math.random, ['say_picture']);
    assert.equal(t.activity.type, 'none');
  });

  it('rejects non-JSON, empty replies, and links on the kid track', () => {
    assert.throws(() => parseTurn('hello', 'free'), InvalidTurnError);
    assert.throws(() => parseTurn({ ...valid, reply: '' }, 'free'), InvalidTurnError);
    assert.throws(() => parseTurn({ ...valid, reply: 'Visit www.games.com!' }, 'kid'), InvalidTurnError);
  });
});

describe('prompts', () => {
  const kid: Profile = {
    id: 1, name: 'Sara', track: 'kid', avatar: 'girl', level: 'A1', age: 7,
    dailyMinutes: 10, allowedFrom: 16, allowedTo: 20, topics: ['animals', 'food'],
    games: ['choose_picture', 'repeat_after_me'], noHintStreak: 0, reminders: null,
  };

  it('lists only the games the parent allows', () => {
    const p = buildSystemPrompt({ profile: kid, dueSentences: [], recentMistakes: [] });
    assert.match(p, /"repeat_after_me"/);
    assert.doesNotMatch(p, /"talk_friend"/);
    const none = buildSystemPrompt({ profile: { ...kid, games: [] }, dueSentences: [], recentMistakes: [] });
    assert.match(none, /keep activity type "none"/);
  });

  it('keeps the kid conversation to the chosen topics and the known pictures', () => {
    const p = buildSystemPrompt({ profile: kid, dueSentences: ['It is a cat.'], recentMistakes: [] });
    assert.match(p, /Only talk about these topics: animals, food/);
    assert.match(p, /apple, banana, car, cat/);
    assert.match(p, /"It is a cat\."/);
    assert.doesNotMatch(p, /\{due\}|\{mistakes\}/);
  });

  it('beginner prompts ask for a repeatable model sentence', () => {
    const p = buildSystemPrompt({ profile: { ...kid, track: 'beginner' }, dueSentences: [], recentMistakes: [] });
    assert.match(p, /3 to 5 words/);
    assert.doesNotMatch(p, /Polly/);
  });
});

describe('time helpers', () => {
  it('uses the family timezone for the local date and hour', () => {
    assert.deepEqual(localParts(new Date('2026-12-10T22:30:00Z'), 'Asia/Riyadh'), { date: '2026-12-11', hour: 1 });
  });

  it('handles normal and overnight allowed windows', () => {
    assert.equal(withinHours(17, 16, 20), true);
    assert.equal(withinHours(20, 16, 20), false);
    assert.equal(withinHours(23, 22, 6), true);
    assert.equal(withinHours(0, 0, 24), true);
    assert.equal(withinHours(10, 5, 5), false);
  });
});
