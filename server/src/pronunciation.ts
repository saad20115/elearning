// Word-level comparison of what the learner said against the expected
// sentence (section 6 of the plan). It flags words, not sounds.

export const PASS_PERCENT = 90;

export interface WordResult {
  word: string;
  ok: boolean;
}

export interface MatchResult {
  percent: number;
  passed: boolean;
  /** Expected words, each marked heard (ok) or missed/different. */
  words: WordResult[];
}

const CONTRACTIONS: Readonly<Record<string, string>> = {
  "it's": 'it is',
  "i'm": 'i am',
  "you're": 'you are',
  "he's": 'he is',
  "she's": 'she is',
  "we're": 'we are',
  "they're": 'they are',
  "that's": 'that is',
  "what's": 'what is',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'can not',
  "cannot": 'can not',
  "isn't": 'is not',
  "aren't": 'are not',
  "i've": 'i have',
  "i'll": 'i will',
  "let's": 'let us',
};

export function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.flatMap((w) => (CONTRACTIONS[w] ?? w).split(' '));
}

/** Indexes of expected tokens that appear, in order, in the spoken tokens (LCS). */
function matchedIndexes(expected: string[], spoken: string[]): Set<number> {
  const n = expected.length;
  const m = spoken.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = dp[i]!;
      row[j] = expected[i] === spoken[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, row[j + 1]!);
    }
  }
  const hit = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (expected[i] === spoken[j]) {
      hit.add(i);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  return hit;
}

export function compareSpeech(expected: string, spoken: string): MatchResult {
  const exp = tokenize(expected);
  const spk = tokenize(spoken);
  if (exp.length === 0) return { percent: 0, passed: false, words: [] };
  const hit = matchedIndexes(exp, spk);
  // Extra spoken words lower the score too, so "a a a apple" is not a pass.
  const extra = Math.max(0, spk.length - hit.size);
  const percent = Math.round((100 * hit.size) / (exp.length + extra));
  return {
    percent,
    passed: percent >= PASS_PERCENT,
    words: exp.map((word, i) => ({ word, ok: hit.has(i) })),
  };
}
