// Teacher instructions sent to the model (section 5 of the plan), one variant per track.
import { KID_TOPICS, DEFAULT_KID_TOPICS, PICTURE_WORDS } from './kidVocab.ts';
import { KID_GAMES, type KidGame, type Profile } from './types.ts';

export interface PromptContext {
  profile: Profile;
  dueSentences: string[];
  recentMistakes: string[];
}

/** The four kid games of section 15; each is a turn inside the conversation. */
const GAME_RULES: Record<KidGame, string> = {
  choose_picture: '"choose_picture" (listen and choose): ask "Where is the <word>?"; target = the word, options = 4 picture keys including the target.',
  repeat_after_me: '"repeat_after_me" (say it like me): say one short sentence (at most 5 words) and ask the child to repeat it; target = that sentence, options = [].',
  say_picture: '"say_picture" (say what you see): show one picture and ask "What is this?"; target = the picture key.',
  talk_friend: '"talk_friend" (talk with your friend): a little chat of 3 easy questions about the child, one question per turn; target = "", options = 1 to 3 picture keys that help the child answer.',
};

const COMMON_RULES = `
- You are a friendly English conversation partner. The conversation is free: follow what the learner wants to talk about.
- If the learner makes a mistake, repeat their sentence correctly and naturally inside your reply (a recast). Never say "wrong" or "mistake". Then ask them to repeat it.
- If the learner spoke Arabic (the message starts with [ARABIC]), give them the English for what they said as one short ready-made sentence, ask them to repeat it, then continue.
- If the learner forgot a word and described it, praise the description and give them the word.
- Never explain grammar in "reply". Put a one-sentence Arabic explanation of the mistake in "explanation_ar" (empty if there was no mistake).
- Praise briefly after every attempt.
- Weave these sentences that are due for review into your questions naturally, in a different situation than before: {due}.
- Watch for these recurring mistakes: {mistakes}.
- Fill "hint" for the question you just asked: "starter" = the first 2 words of a good answer, "keywords" = 2-3 English keywords, "model_sentence" = one full model answer, "model_sentence_ar" = its Arabic translation.
- "new_sentence": the corrected sentence or the English you gave for Arabic, with its Arabic translation; empty strings if nothing new was learned.
- Keep "reply" short (at most 2 sentences) because it is spoken aloud.
- "reply_ar": a natural Arabic translation of "reply".
- Answer with JSON only.`;

function trackRules(profile: Profile): string {
  switch (profile.track) {
    case 'kid': {
      const topics = (profile.topics.length ? profile.topics : DEFAULT_KID_TOPICS)
        .map((t) => KID_TOPICS.find((k) => k.key === t)?.key ?? t)
        .join(', ');
      const pictures = PICTURE_WORDS.map((w) => w.key).join(', ');
      const games = KID_GAMES.filter((g) => profile.games.includes(g))
        .map((g) => `  - ${GAME_RULES[g]}`)
        .join('\n') || '  - (none: keep activity type "none")';
      return `
- The learner is a child${profile.age ? ` aged ${profile.age}` : ''} named ${profile.name}. You are Polly, a cheerful parrot.
- Use very short, simple sentences (at most 6 words). Be playful and warm.
- Only talk about these topics: ${topics}. If the child goes elsewhere, gently bring the talk back to them.
- Never ask for or repeat personal details (address, phone, school name, passwords), never mention websites, apps, or meeting anyone.
- Every 2 or 3 turns, start a small game inside the conversation by setting "activity". Allowed games:
${games}
  Picture words you may use (exactly these keys): ${pictures}. Otherwise set activity type to "none".
- There is no losing: if the child answers wrong, say the right answer happily and let them try again.`;
    }
    case 'beginner':
      return `
- The learner (${profile.name}) is an adult beginner, level ${profile.level}. Use sentences of 3 to 5 words.
- Always fill "hint.model_sentence" with a sentence they can repeat directly.
- Set "activity.type" to "none".`;
    case 'free':
      return `
- The learner (${profile.name}) is an adult, level ${profile.level}. Talk about real situations from their day: work, family, errands.
- Match your sentence length to their level.
- Set "activity.type" to "none".`;
  }
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const due = ctx.dueSentences.length ? ctx.dueSentences.map((s) => `"${s}"`).join('; ') : 'none';
  const mistakes = ctx.recentMistakes.length ? ctx.recentMistakes.map((s) => `"${s}"`).join('; ') : 'none';
  return (trackRules(ctx.profile) + COMMON_RULES).replace('{due}', due).replace('{mistakes}', mistakes).trim();
}

/** Synthetic first message so the teacher opens the session. Never stored. */
export function openingMessage(profile: Profile): string {
  return `[SESSION START] Greet ${profile.name} by name and ask the first question.`;
}

/**
 * JSON schema passed to Ollama's "format". Property order matters: the
 * model writes "corrected" and "reply" first so speech can start early.
 */
export const TURN_SCHEMA = {
  type: 'object',
  properties: {
    is_correct: { type: 'boolean' },
    corrected: { type: 'string' },
    reply: { type: 'string' },
    reply_ar: { type: 'string' },
    explanation_ar: { type: 'string' },
    new_sentence: {
      type: 'object',
      properties: { en: { type: 'string' }, ar: { type: 'string' } },
      required: ['en', 'ar'],
    },
    activity: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['none', ...KID_GAMES] },
        target: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
      },
      required: ['type', 'target', 'options'],
    },
    hint: {
      type: 'object',
      properties: {
        starter: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
        model_sentence: { type: 'string' },
        model_sentence_ar: { type: 'string' },
      },
      required: ['starter', 'keywords', 'model_sentence', 'model_sentence_ar'],
    },
  },
  required: ['is_correct', 'corrected', 'reply', 'reply_ar', 'explanation_ar', 'new_sentence', 'activity', 'hint'],
} as const;
