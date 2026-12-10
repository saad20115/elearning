// The same checks run on the in-memory store and, when TEST_DATABASE_URL is
// set, on PostgreSQL (e.g. a throwaway docker container).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';
import { migrate } from '../src/db/migrate.ts';
import { applyResult, newReview } from '../src/srs.ts';
import { MemoryStore } from '../src/store/memory.ts';
import { PostgresStore } from '../src/store/postgres.ts';
import type { Store } from '../src/store/store.ts';

const NOW = new Date('2026-12-10T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const PG_URL = process.env.TEST_DATABASE_URL;

function contract(name: string, make: () => Promise<Store>, skip: string | false) {
  describe(name, { skip }, () => {
    let store: Store;
    before(async () => {
      store = await make();
    });
    after(async () => {
      await store?.close();
    });

    it('creates, lists and patches profiles', async () => {
      const p = await store.createProfile({
        name: 'Sara', track: 'kid', avatar: 'girl', level: 'A1', age: 7,
        dailyMinutes: 10, allowedFrom: 16, allowedTo: 20, topics: ['animals'], games: ['say_picture'], reminders: null,
      });
      assert.ok(p.id > 0);
      const patched = await store.updateProfile(p.id, { dailyMinutes: 15, topics: ['food', 'colors'] });
      assert.equal(patched?.dailyMinutes, 15);
      assert.deepEqual(patched?.topics, ['food', 'colors']);
      assert.equal(patched?.name, 'Sara');
      assert.deepEqual(patched?.games, ['say_picture']);
      assert.equal(patched?.noHintStreak, 0);
      assert.equal(await store.updateProfile(99999, { name: 'x' }), null);

      const reminders = { enabled: ['daily' as const], dailyAt: '20:30', days: [5, 6], quietFrom: 22, quietTo: 6, lang: 'en' as const };
      const withReminders = await store.updateProfile(p.id, { reminders, noHintStreak: 3 });
      assert.deepEqual(withReminders?.reminders, reminders);
      assert.equal(withReminders?.noHintStreak, 3);
    });

    it('stores devices, sent reminders and the model choice', async () => {
      await store.saveDeviceToken('dev-a', 'ios', null);
      assert.ok((await store.listDevices()).some((d) => d.token === 'dev-a' && d.profileId === null));
      await store.removeDevice('dev-a');
      assert.ok(!(await store.listDevices()).some((d) => d.token === 'dev-a'));

      const p = (await store.listProfiles())[0]!;
      assert.equal(await store.markReminderSent(p.id, 'daily', '2026-12-10'), true);
      assert.equal(await store.markReminderSent(p.id, 'daily', '2026-12-10'), false);

      assert.equal(await store.getLlmProvider(), 'local');
      await store.setLlmProvider('claude');
      assert.equal(await store.getLlmProvider(), 'claude');
      await store.setLlmProvider('local');
    });

    it('stores the PIN hash', async () => {
      assert.equal(await store.getPinHash(), null);
      await store.setPinHash('scrypt$aa$bb');
      assert.equal(await store.getPinHash(), 'scrypt$aa$bb');
    });

    it('rejects duplicate sentences per profile, case-insensitively', async () => {
      const p = await store.createProfile({
        name: 'Dad', track: 'free', avatar: 'dad', level: 'A2', age: null,
        dailyMinutes: 10, allowedFrom: 0, allowedTo: 24, topics: [], games: [], reminders: null,
      });
      const input = { en: 'I work as an accountant.', ar: 'ط£ط¹ظ…ظ„ ظ…ط­ط§ط³ط¨ظ‹ط§.', mistake: 'I am work accountant', topic: '', source: 'conversation' as const };
      const s = await store.addSentence(p.id, input, (id) => newReview(id, NOW));
      assert.ok(s);
      assert.equal(await store.addSentence(p.id, { ...input, en: ' i work as an ACCOUNTANT. ' }, (id) => newReview(id, NOW)), null);
      assert.equal(await store.countSentences(p.id), 1);
    });

    it('finds due items, saves reviews, and releases the import queue in order', async () => {
      const p = await store.createProfile({
        name: 'Ahmed', track: 'beginner', avatar: 'boy', level: 'A1', age: null,
        dailyMinutes: 10, allowedFrom: 0, allowedTo: 24, topics: [], games: [], reminders: null,
      });
      const a = (await store.addSentence(p.id, { en: 'Good morning.', ar: '', mistake: 'Good mornings', topic: '', source: 'conversation' }, (id) => newReview(id, NOW)))!;
      for (const en of ['One.', 'Two.', 'Three.']) {
        await store.addSentence(p.id, { en, ar: '', mistake: '', topic: '', source: 'import' }, (id) => newReview(id, NOW, true));
      }
      assert.equal((await store.dueItems(p.id, NOW)).length, 0);
      const tomorrow = new Date(NOW.getTime() + DAY);
      assert.deepEqual((await store.dueItems(p.id, tomorrow)).map((d) => d.en), ['Good morning.']);

      await store.saveReview(applyResult((await store.getReview(a.id))!, false, tomorrow));
      assert.equal((await store.getReview(a.id))!.mistakesCount, 1);
      assert.deepEqual(await store.recentMistakes(p.id, 5), ['Good mornings']);

      assert.equal(await store.releaseQueued(p.id, 2, NOW), 2);
      assert.deepEqual((await store.dueItems(p.id, NOW)).map((d) => d.en).sort(), ['One.', 'Two.']);
    });

    it('keeps sessions, messages and attempts', async () => {
      const p = (await store.listProfiles())[0]!;
      const s = await store.createSession(p.id, [1, 2], NOW);
      assert.deepEqual(s.dueSentenceIds, [1, 2]);
      const later = new Date(NOW.getTime() + 5 * 60 * 1000);
      const u = await store.updateSession(s.id, { turns: 3, lastActivityAt: later });
      assert.equal(u.turns, 3);
      assert.equal(u.lastActivityAt.getTime(), later.getTime());
      assert.equal((await store.sessionsSince(p.id, new Date(NOW.getTime() - DAY))).length, 1);
      assert.equal((await store.sessionsSince(p.id, later)).length, 0);

      for (let i = 0; i < 5; i++) await store.addMessage(s.id, i % 2 ? 'user' : 'assistant', `m${i}`);
      assert.deepEqual((await store.recentMessages(s.id, 3)).map((m) => m.content), ['m2', 'm3', 'm4']);

      await store.addAttempt({ profileId: p.id, sentenceId: null, expected: 'a', spokenText: 'b', matchPercent: 0 });
      await store.saveDeviceToken('tok', 'ios', p.id);
      await store.saveDeviceToken('tok', 'ios', null);
    });
  });
}

contract('MemoryStore', async () => new MemoryStore(), false);

contract(
  'PostgresStore',
  async () => {
    // Start from an empty schema so the test can run repeatedly.
    const c = new pg.Client({ connectionString: PG_URL });
    await c.connect();
    await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await c.end();
    await migrate(PG_URL!);
    return new PostgresStore(PG_URL!);
  },
  PG_URL ? false : 'set TEST_DATABASE_URL to run against PostgreSQL',
);
