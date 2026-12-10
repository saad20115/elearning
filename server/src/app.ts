// HTTP API. Every route except /health needs the family token; parent routes also need the PIN.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { hashPin, isValidPin, PinGuard, tokensMatch, verifyPin } from './auth.ts';
import { DEFAULT_KID_TOPICS, KID_TOPICS } from './kidVocab.ts';
import { Service, ServiceError, type ImportItem } from './service.ts';
import type { Store } from './store/store.ts';
import type { LlmClient } from './llm.ts';
import { AVATARS, TRACKS, type NewProfile, type Profile } from './types.ts';

export interface AppDeps {
  store: Store;
  llm: LlmClient;
  familyToken: string;
  timeZone: string;
  now?: () => Date;
  logger?: boolean;
}

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

function int(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : null;
}

function idParam(req: FastifyRequest): number {
  const id = int((req.params as Record<string, unknown>).id);
  if (id === null || id < 1) throw new ServiceError('invalid_input', 400, 'invalid id');
  return id;
}

function body(req: FastifyRequest): Record<string, unknown> {
  const b = req.body;
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
}

/** Validates the editable profile fields; `partial` allows omitting any of them. */
function profileFields(b: Record<string, unknown>, partial: boolean): Partial<NewProfile> {
  const out: Partial<NewProfile> = {};
  const bad = (field: string) => new ServiceError('invalid_input', 400, `invalid ${field}`);
  const has = (k: string) => b[k] !== undefined;

  if (has('name') || !partial) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 40) throw bad('name');
    out.name = name;
  }
  if (has('track') || !partial) {
    if (!TRACKS.includes(b.track as never)) throw bad('track');
    out.track = b.track as Profile['track'];
  }
  if (has('avatar')) {
    if (!AVATARS.includes(b.avatar as never)) throw bad('avatar');
    out.avatar = b.avatar as Profile['avatar'];
  }
  if (has('level')) {
    if (!LEVELS.includes(b.level as string)) throw bad('level');
    out.level = b.level as string;
  }
  if (has('age')) {
    const age = b.age === null ? null : int(b.age);
    if (age !== null && (age < 3 || age > 99)) throw bad('age');
    if (b.age !== null && age === null) throw bad('age');
    out.age = age;
  }
  if (has('dailyMinutes')) {
    const m = int(b.dailyMinutes);
    if (m === null || m < 1 || m > 180) throw bad('dailyMinutes');
    out.dailyMinutes = m;
  }
  for (const key of ['allowedFrom', 'allowedTo'] as const) {
    if (has(key)) {
      const h = int(b[key]);
      if (h === null || h < 0 || h > 24) throw bad(key);
      out[key] = h;
    }
  }
  if (has('topics')) {
    const known = new Set(KID_TOPICS.map((t) => t.key));
    if (!Array.isArray(b.topics) || !b.topics.every((t) => typeof t === 'string' && known.has(t))) throw bad('topics');
    out.topics = [...new Set(b.topics as string[])];
  }
  return out;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 256 * 1024 });
  const service = new Service(deps.store, deps.llm, deps.timeZone);
  const now = deps.now ?? (() => new Date());
  const pinGuard = new PinGuard();

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof ServiceError) {
      return reply.status(err.status).send({ error: err.code, message: err.message });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: 'invalid_input', message: e.message });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'internal error' });
  });

  app.addHook('onRequest', async (req, reply) => {
    if (req.url === '/health') return;
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !tokensMatch(token, deps.familyToken)) {
      return reply.status(401).send({ error: 'unauthorized', message: 'missing or wrong family token' });
    }
  });

  /** Parent routes: require a correct x-parent-pin header. */
  async function requireParent(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    const lockedMs = pinGuard.lockedFor(now().getTime());
    if (lockedMs > 0) {
      reply.status(429).send({ error: 'pin_locked', message: 'too many wrong PINs', retryAfterSeconds: Math.ceil(lockedMs / 1000) });
      return false;
    }
    const stored = await deps.store.getPinHash();
    if (!stored) {
      reply.status(409).send({ error: 'pin_not_set', message: 'set a parent PIN first' });
      return false;
    }
    const pin = req.headers['x-parent-pin'];
    if (typeof pin !== 'string' || !(await verifyPin(pin, stored))) {
      pinGuard.recordFailure(now().getTime());
      reply.status(403).send({ error: 'wrong_pin', message: 'wrong parent PIN' });
      return false;
    }
    pinGuard.recordSuccess();
    return true;
  }

  app.get('/health', async () => ({ ok: true }));

  app.get('/meta', async () => ({ topics: KID_TOPICS, levels: LEVELS, avatars: AVATARS, pinSet: !!(await deps.store.getPinHash()) }));

  // ---- parent PIN ----
  app.post('/parent/pin', async (req, reply) => {
    const b = body(req);
    if (!isValidPin(b.newPin)) throw new ServiceError('invalid_input', 400, 'PIN must be 4 digits');
    if (await deps.store.getPinHash()) {
      // Changing the PIN requires the current one.
      if (!(await requireParent(req, reply))) return reply;
    }
    await deps.store.setPinHash(await hashPin(b.newPin));
    return { ok: true };
  });

  app.post('/parent/verify', async (req, reply) => {
    if (!(await requireParent(req, reply))) return reply;
    return { ok: true };
  });

  // ---- profiles ----
  app.get('/profiles', async () => ({ profiles: await deps.store.listProfiles() }));

  app.post('/profiles', async (req, reply) => {
    // First run: the app sets the PIN (allowed while none exists), then creates profiles with it.
    if (!(await requireParent(req, reply))) return reply;
    const f = profileFields(body(req), false) as Pick<NewProfile, 'name' | 'track'> & Partial<NewProfile>;
    const profile = await deps.store.createProfile({
      avatar: f.track === 'kid' ? 'girl' : 'boy',
      level: 'A1',
      age: null,
      dailyMinutes: 10,
      allowedFrom: 0,
      allowedTo: 24,
      topics: f.track === 'kid' ? [...DEFAULT_KID_TOPICS] : [],
      ...f,
    });
    return reply.status(201).send({ profile });
  });

  app.patch('/profiles/:id', async (req, reply) => {
    if (!(await requireParent(req, reply))) return reply;
    const profile = await deps.store.updateProfile(idParam(req), profileFields(body(req), true));
    if (!profile) throw new ServiceError('not_found', 404, 'profile not found');
    return { profile };
  });

  app.get('/profiles/:id/dashboard', async (req, reply) => {
    if (!(await requireParent(req, reply))) return reply;
    return service.dashboard(idParam(req), now());
  });

  app.get('/profiles/:id/status', async (req) => {
    const id = idParam(req);
    const profile = await deps.store.getProfile(id);
    if (!profile) throw new ServiceError('not_found', 404, 'profile not found');
    let minutesLeft: number | null = null;
    let blocked: string | null = null;
    try {
      minutesLeft = await service.checkAccess(profile, now());
    } catch (err) {
      if (!(err instanceof ServiceError)) throw err;
      blocked = err.code;
    }
    return { minutesLeft, blocked, streakDays: await service.streakDays(id, now()) };
  });

  app.post('/profiles/:id/import', async (req, reply) => {
    if (!(await requireParent(req, reply))) return reply;
    const items = body(req).sentences;
    if (!Array.isArray(items) || items.length > 500) {
      throw new ServiceError('invalid_input', 400, 'sentences must be an array of at most 500 items');
    }
    return service.importSentences(idParam(req), items as ImportItem[], now());
  });

  // ---- sessions ----
  app.post('/profiles/:id/sessions', async (req, reply) => {
    const result = await service.startSession(idParam(req), now());
    return reply.status(201).send(result);
  });

  app.post('/sessions/:id/turns', async (req) => {
    const b = body(req);
    if (typeof b.text !== 'string') throw new ServiceError('invalid_input', 400, 'text is required');
    const hint = int(b.hintLevel) ?? 0;
    return service.takeTurn(
      idParam(req),
      { text: b.text, lang: b.lang === 'ar' ? 'ar' : 'en', hintLevel: Math.min(Math.max(hint, 0), 4) },
      now(),
    );
  });

  app.post('/sessions/:id/attempts', async (req) => {
    const b = body(req);
    if (typeof b.expected !== 'string' || typeof b.spoken !== 'string') {
      throw new ServiceError('invalid_input', 400, 'expected and spoken are required');
    }
    const hint = int(b.hintLevel) ?? 0;
    return service.recordAttempt(
      idParam(req),
      { expected: b.expected, spoken: b.spoken, sentenceId: int(b.sentenceId), hintLevel: Math.min(Math.max(hint, 0), 4) },
      now(),
    );
  });

  app.get('/sessions/:id/review-round', async (req) => ({ sentences: await service.reviewRound(idParam(req), now()) }));

  app.post('/sessions/:id/end', async (req) => service.endSession(idParam(req), now()));

  // ---- push notifications ----
  app.post('/devices', async (req) => {
    const b = body(req);
    if (typeof b.token !== 'string' || !b.token || b.token.length > 4096) {
      throw new ServiceError('invalid_input', 400, 'token is required');
    }
    const platform = b.platform === 'ios' || b.platform === 'android' ? b.platform : 'unknown';
    await deps.store.saveDeviceToken(b.token, platform, int(b.profileId));
    return { ok: true };
  });

  return app;
}
