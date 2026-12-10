import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { LlmUnavailableError, type LlmClient } from '../src/llm.ts';
import type { SpeechClient } from '../src/speech.ts';
import { MemoryStore } from '../src/store/memory.ts';
import type { Message } from '../src/types.ts';

const TOKEN = 'test-family-token-0123456789';
const AUTH = { authorization: `Bearer ${TOKEN}` };
const PIN = '4821';
const PARENT = { ...AUTH, 'x-parent-pin': PIN };

/** Scripted model: returns queued replies and records what it was sent. */
class FakeLlm implements LlmClient {
  queue: (object | string | Error)[] = [];
  calls: { system: string; messages: Message[] }[] = [];
  async chat(system: string, messages: Message[]): Promise<string> {
    this.calls.push({ system, messages });
    const next = this.queue.shift() ?? turn({});
    if (next instanceof Error) throw next;
    return typeof next === 'string' ? next : JSON.stringify(next);
  }
}

function turn(over: Record<string, unknown>) {
  return {
    is_correct: true,
    corrected: '',
    reply: 'Hello! What did you do today?',
    explanation_ar: '',
    new_sentence: { en: '', ar: '' },
    activity: { type: 'none', target: '', options: [] },
    hint: { starter: 'Today I', keywords: ['work'], model_sentence: 'Today I worked.', model_sentence_ar: 'اليوم عملت.' },
    ...over,
  };
}

let clock: Date;
let store: MemoryStore;
let llm: FakeLlm;
let app: FastifyInstance;

async function req(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object, headers: Record<string, string> = AUTH) {
  const res = await app.inject({ method, url, payload, headers });
  return { status: res.statusCode, body: res.body ? (res.json() as Record<string, any>) : {} };
}

async function setup(track: 'kid' | 'beginner' | 'free', extra: Record<string, unknown> = {}) {
  await req('POST', '/parent/pin', { newPin: PIN });
  const res = await req('POST', '/profiles', { name: 'Sara', track, ...extra }, PARENT);
  assert.equal(res.status, 201);
  return res.body.profile.id as number;
}

beforeEach(() => {
  // 15:00 in Riyadh
  clock = new Date('2026-12-10T12:00:00Z');
  store = new MemoryStore();
  llm = new FakeLlm();
  app = buildApp({ store, llm, familyToken: TOKEN, timeZone: 'Asia/Riyadh', now: () => clock });
});

describe('auth', () => {
  it('health is open; everything else needs the family token', async () => {
    assert.equal((await req('GET', '/health', undefined, {})).status, 200);
    assert.equal((await req('GET', '/profiles', undefined, {})).status, 401);
    assert.equal((await req('GET', '/profiles', undefined, { authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await req('GET', '/profiles')).status, 200);
  });

  it('profiles can only be created with the parent PIN, once a PIN is set', async () => {
    assert.equal((await req('POST', '/profiles', { name: 'A', track: 'free' })).body.error, 'pin_not_set');
    await req('POST', '/parent/pin', { newPin: PIN });
    assert.equal((await req('POST', '/profiles', { name: 'A', track: 'free' })).status, 403);
    assert.equal((await req('POST', '/profiles', { name: 'A', track: 'free' }, PARENT)).status, 201);
  });

  it('changing the PIN needs the current one', async () => {
    await req('POST', '/parent/pin', { newPin: PIN });
    assert.equal((await req('POST', '/parent/pin', { newPin: '1111' })).status, 403);
    assert.equal((await req('POST', '/parent/pin', { newPin: '1111' }, PARENT)).status, 200);
    assert.equal((await req('POST', '/parent/verify', {}, { ...AUTH, 'x-parent-pin': '1111' })).status, 200);
  });

  it('locks the PIN for 5 minutes after 5 wrong tries', async () => {
    await req('POST', '/parent/pin', { newPin: PIN });
    const wrong = { ...AUTH, 'x-parent-pin': '0000' };
    for (let i = 0; i < 5; i++) assert.equal((await req('POST', '/parent/verify', {}, wrong)).status, 403);
    const locked = await req('POST', '/parent/verify', {}, PARENT);
    assert.equal(locked.status, 429);
    clock = new Date(clock.getTime() + 5 * 60 * 1000 + 1);
    assert.equal((await req('POST', '/parent/verify', {}, PARENT)).status, 200);
  });

  it('validates profile fields', async () => {
    await req('POST', '/parent/pin', { newPin: PIN });
    assert.equal((await req('POST', '/profiles', { name: 'A', track: 'robot' }, PARENT)).status, 400);
    assert.equal((await req('POST', '/profiles', { name: 'A', track: 'kid', topics: ['weapons'] }, PARENT)).status, 400);
  });
});

describe('conversation', () => {
  it('opens a session with a greeting and keeps history for the next turn', async () => {
    const id = await setup('free');
    llm.queue = [turn({ reply: 'Hi Sara! How was work?' })];
    const start = await req('POST', `/profiles/${id}/sessions`);
    assert.equal(start.status, 201);
    assert.equal(start.body.turn.reply, 'Hi Sara! How was work?');
    assert.equal(start.body.minutesLeft, null);

    llm.queue = [turn({
      is_correct: false,
      corrected: 'I worked on a report.',
      reply: 'Nice! You worked on a report. Say it with me?',
      new_sentence: { en: 'I worked on a report.', ar: 'عملت على تقرير.' },
    })];
    const t = await req('POST', `/sessions/${start.body.sessionId}/turns`, { text: 'I am work on a report' });
    assert.equal(t.status, 200);
    assert.equal(t.body.turn.corrected, 'I worked on a report.');
    assert.ok(t.body.savedSentenceId);

    const sent = llm.calls.at(-1)!.messages;
    assert.deepEqual(sent.map((m) => m.role), ['assistant', 'user']);
    assert.equal(sent[1]!.content, 'I am work on a report');
  });

  it('marks Arabic-bridge turns for the model and counts them', async () => {
    const id = await setup('beginner');
    const { body: s } = await req('POST', `/profiles/${id}/sessions`);
    await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'وصلت بنتي للمدرسة', lang: 'ar' });
    assert.equal(llm.calls.at(-1)!.messages.at(-1)!.content, '[ARABIC] وصلت بنتي للمدرسة');
    assert.equal((await store.getSession(s.sessionId))!.arabicBridgeCount, 1);
  });

  it('returns 503 when the model is down and 502 after two malformed answers', async () => {
    const id = await setup('free');
    llm.queue = [new LlmUnavailableError('connection refused')];
    assert.equal((await req('POST', `/profiles/${id}/sessions`)).status, 503);
    llm.queue = ['not json', 'still not json'];
    assert.equal((await req('POST', `/profiles/${id}/sessions`)).body.error, 'bad_model_output');
    // Failed starts leave no session behind (they would count against a kid's minutes).
    assert.equal((await store.sessionsSince(id, new Date(0))).length, 0);
  });

  it('kid sessions get picture games limited to known pictures', async () => {
    const id = await setup('kid', { topics: ['food'] });
    llm.queue = [turn({ reply: 'Where is the apple?', activity: { type: 'choose_picture', target: 'apple', options: ['apple', 'pizza'] } })];
    const { body } = await req('POST', `/profiles/${id}/sessions`);
    assert.equal(body.turn.activity.type, 'choose_picture');
    assert.equal(body.turn.activity.options.length, 4);
    assert.ok(!body.turn.activity.options.includes('pizza'));
    assert.match(llm.calls[0]!.system, /Only talk about these topics: food/);
  });

  it('ending a session reports stars and the streak', async () => {
    const id = await setup('kid');
    const { body: s } = await req('POST', `/profiles/${id}/sessions`);
    await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'It is a cat' });
    clock = new Date(clock.getTime() + 3 * 60 * 1000);
    const end = await req('POST', `/sessions/${s.sessionId}/end`);
    assert.equal(end.status, 200);
    assert.equal(end.body.stars, 1);
    assert.equal(end.body.streakDays, 1);
    assert.equal((await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'hi' })).status, 409);
  });
});

describe('parental limits', () => {
  it('blocks a kid outside the allowed hours', async () => {
    // 15:00 local; allowed 16:00-20:00
    const id = await setup('kid', { allowedFrom: 16, allowedTo: 20 });
    const res = await req('POST', `/profiles/${id}/sessions`);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'outside_hours');
    assert.equal((await req('GET', `/profiles/${id}/status`)).body.blocked, 'outside_hours');
  });

  it('stops a kid when the daily minutes are used up', async () => {
    const id = await setup('kid', { dailyMinutes: 5 });
    const { body: s } = await req('POST', `/profiles/${id}/sessions`);
    assert.equal(s.minutesLeft, 5);
    clock = new Date(clock.getTime() + 6 * 60 * 1000);
    const res = await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'hello' });
    // The turn before this one was at minute 0; the limit counts time between turns.
    assert.equal(res.status, 200);
    clock = new Date(clock.getTime() + 60 * 1000);
    assert.equal((await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'hello' })).body.error, 'time_up');
  });

  it('adults have no limits', async () => {
    const id = await setup('free', { allowedFrom: 16, allowedTo: 20, dailyMinutes: 1 });
    assert.equal((await req('POST', `/profiles/${id}/sessions`)).status, 201);
  });

  it('dashboard and settings need the PIN', async () => {
    const id = await setup('kid');
    assert.equal((await req('GET', `/profiles/${id}/dashboard`)).status, 403);
    const dash = await req('GET', `/profiles/${id}/dashboard`, undefined, PARENT);
    assert.equal(dash.status, 200);
    assert.equal(dash.body.week.length, 7);
    const patched = await req('PATCH', `/profiles/${id}`, { dailyMinutes: 20, topics: ['animals'] }, PARENT);
    assert.equal(patched.body.profile.dailyMinutes, 20);
    assert.deepEqual(patched.body.profile.topics, ['animals']);
  });
});

describe('memory', () => {
  it('pronunciation attempts move a saved sentence through the boxes', async () => {
    const id = await setup('free');
    const { body: s } = await req('POST', `/profiles/${id}/sessions`);
    llm.queue = [turn({ new_sentence: { en: 'I took my daughter to school.', ar: '' } })];
    const t = await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'I take my daughter school' });
    const sentenceId = t.body.savedSentenceId as number;

    const ok = await req('POST', `/sessions/${s.sessionId}/attempts`, {
      expected: 'I took my daughter to school.', spoken: 'I took my daughter to school', sentenceId,
    });
    assert.equal(ok.body.passed, true);
    assert.equal((await store.getReview(sentenceId))!.box, 2);

    const bad = await req('POST', `/sessions/${s.sessionId}/attempts`, {
      expected: 'I took my daughter to school.', spoken: 'I talk my daughter', sentenceId,
    });
    assert.equal(bad.body.passed, false);
    assert.equal((await store.getReview(sentenceId))!.box, 1);
    assert.equal(store.attempts.length, 2);
  });

  it('imports wait in a queue and are released a few per day into the next sessions', async () => {
    const id = await setup('free');
    const sentences = Array.from({ length: 8 }, (_, i) => ({ en: `Sentence number ${i}.`, ar: '' }));
    const imp = await req('POST', `/profiles/${id}/import`, { sentences: [...sentences, { en: 'Sentence number 0.' }] }, PARENT);
    assert.deepEqual(imp.body, { added: 8, skipped: 1 });

    const { body: s } = await req('POST', `/profiles/${id}/sessions`);
    const round = await req('GET', `/sessions/${s.sessionId}/review-round`);
    assert.equal(round.body.sentences.length, 5);
    // The due sentences are woven into the teacher's instructions.
    assert.match(llm.calls[0]!.system, /Sentence number 0\./);
  });
});

describe('server speech', () => {
  class FakeSpeech implements SpeechClient {
    heard: { bytes: number; mime: string; lang: string }[] = [];
    spoken = 0;
    async transcribe(audio: Uint8Array, mimeType: string, lang: 'en' | 'ar') {
      this.heard.push({ bytes: audio.length, mime: mimeType, lang });
      return 'I went to work';
    }
    async speak(text: string) {
      this.spoken++;
      return { audio: new TextEncoder().encode(`mp3:${text}`), mimeType: 'audio/mpeg' };
    }
  }

  it('is off unless configured', async () => {
    assert.equal((await req('GET', '/meta')).body.speech, false);
    assert.equal((await req('POST', '/speech/speak', { text: 'Hi' })).status, 404);
  });

  it('transcribes uploaded audio and speaks text, caching repeats', async () => {
    const speech = new FakeSpeech();
    app = buildApp({ store, llm, familyToken: TOKEN, timeZone: 'Asia/Riyadh', now: () => clock, speech });
    assert.equal((await req('GET', '/meta')).body.speech, true);

    const res = await app.inject({
      method: 'POST',
      url: '/speech/transcribe?lang=ar',
      payload: Buffer.from([1, 2, 3, 4]),
      headers: { ...AUTH, 'content-type': 'audio/mp4' },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().text, 'I went to work');
    assert.deepEqual(speech.heard, [{ bytes: 4, mime: 'audio/mp4', lang: 'ar' }]);

    const tts = await app.inject({ method: 'POST', url: '/speech/speak', payload: { text: 'Hello Sara' }, headers: AUTH });
    assert.equal(tts.headers['content-type'], 'audio/mpeg');
    assert.equal(tts.body, 'mp3:Hello Sara');
    await app.inject({ method: 'POST', url: '/speech/speak', payload: { text: 'Hello Sara' }, headers: AUTH });
    assert.equal(speech.spoken, 1);
  });

  it('still needs the family token', async () => {
    app = buildApp({ store, llm, familyToken: TOKEN, timeZone: 'Asia/Riyadh', speech: new FakeSpeech() });
    const res = await app.inject({ method: 'POST', url: '/speech/transcribe', payload: Buffer.from([1]), headers: { 'content-type': 'audio/wav' } });
    assert.equal(res.statusCode, 401);
  });
});

describe('model choice', () => {
  it('parents can pick Claude only when the server has a key', async () => {
    await setup('free');
    assert.equal((await req('PUT', '/parent/settings', { llmProvider: 'claude' }, PARENT)).status, 400);
    app = buildApp({ store, llm, familyToken: TOKEN, timeZone: 'Asia/Riyadh', now: () => clock, claudeAvailable: true });
    const res = await req('PUT', '/parent/settings', { llmProvider: 'claude' }, PARENT);
    assert.deepEqual(res.body, { llmProvider: 'claude', claudeAvailable: true });
    assert.equal(await store.getLlmProvider(), 'claude');
    assert.equal((await req('GET', '/parent/settings')).status, 403);
  });
});

describe('tracks and settings', () => {
  it('a beginner moves to free talk after 100 sentences and 5 unaided answers', async () => {
    const id = await setup('beginner');
    const many = Array.from({ length: 100 }, (_, i) => ({ en: `Saved sentence ${i}.` }));
    await req('POST', `/profiles/${id}/import`, { sentences: many }, PARENT);
    const { body: s } = await req('POST', `/profiles/${id}/sessions`);

    // A hint resets the streak.
    for (let i = 0; i < 4; i++) await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'I am fine' });
    await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'I am fine', hintLevel: 3 });
    assert.equal((await store.getProfile(id))!.noHintStreak, 0);

    let last: Record<string, any> = {};
    for (let i = 0; i < 5; i++) last = (await req('POST', `/sessions/${s.sessionId}/turns`, { text: 'I am fine' })).body;
    assert.equal(last.promoted, true);
    assert.equal((await store.getProfile(id))!.track, 'free');
  });

  it('parents switch kid games on and off', async () => {
    const id = await setup('kid');
    assert.equal((await store.getProfile(id))!.games.length, 4);
    const res = await req('PATCH', `/profiles/${id}`, { games: ['say_picture'] }, PARENT);
    assert.deepEqual(res.body.profile.games, ['say_picture']);
    assert.equal((await req('PATCH', `/profiles/${id}`, { games: ['chess'] }, PARENT)).status, 400);
  });

  it('adults set their own reminders; a kid\'s need the PIN', async () => {
    const adult = await setup('free');
    const kid = (await req('POST', '/profiles', { name: 'Omar', track: 'kid' }, PARENT)).body.profile.id;
    const settings = { enabled: ['daily', 'weekly'], dailyAt: '20:00', days: [0, 1, 2, 3, 4], lang: 'ar' };
    const own = await req('PUT', `/profiles/${adult}/reminders`, settings);
    assert.equal(own.status, 200);
    assert.equal(own.body.reminders.quietFrom, 23);
    assert.equal((await req('PUT', `/profiles/${kid}/reminders`, settings)).status, 403);
    assert.equal((await req('PUT', `/profiles/${kid}/reminders`, settings, PARENT)).status, 200);
    assert.equal((await req('PUT', `/profiles/${adult}/reminders`, { ...settings, dailyAt: '25:00' })).status, 400);
  });
});
