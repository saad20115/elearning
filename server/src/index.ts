import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate } from './db/migrate.ts';
import { ClaudeClient, SwitchableLlm } from './claude.ts';
import { FcmPusher } from './fcm.ts';
import { OllamaClient } from './llm.ts';
import { ReminderScheduler } from './reminders.ts';
import { SpeachesClient } from './speech.ts';
import { MemoryStore } from './store/memory.ts';
import { PostgresStore } from './store/postgres.ts';
import type { Store } from './store/store.ts';

const config = loadConfig();

let store: Store;
if (config.store === 'postgres') {
  await migrate(config.databaseUrl);
  store = new PostgresStore(config.databaseUrl);
} else {
  console.warn('STORE=memory: data is kept in memory and lost on restart');
  store = new MemoryStore();
}

const llm = new SwitchableLlm(
  new OllamaClient(config.ollamaUrl, config.ollamaModel, config.llmTimeoutMs),
  config.anthropicApiKey ? new ClaudeClient(config.anthropicApiKey, config.claudeModel, config.llmTimeoutMs) : null,
  () => store.getLlmProvider(),
);

const app = buildApp({
  store,
  llm,
  claudeAvailable: llm.claudeAvailable,
  speech: config.speechUrl
    ? new SpeachesClient({
        url: config.speechUrl,
        sttModel: config.sttModel,
        ttsModel: config.ttsModel,
        voice: config.ttsVoice,
        timeoutMs: config.llmTimeoutMs,
      })
    : null,
  familyToken: config.familyToken,
  timeZone: config.timeZone,
  logger: true,
});

let stopReminders = () => {};
if (config.firebaseServiceAccount) {
  const pusher = await FcmPusher.fromFile(config.firebaseServiceAccount);
  stopReminders = new ReminderScheduler(store, pusher, config.timeZone).start((err) => app.log.error(err));
} else {
  app.log.info('FIREBASE_SERVICE_ACCOUNT is not set: reminders are off');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stopReminders();
    await app.close();
    await store.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
