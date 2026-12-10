import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate } from './db/migrate.ts';
import { OllamaClient } from './llm.ts';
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

const app = buildApp({
  store,
  llm: new OllamaClient(config.ollamaUrl, config.ollamaModel, config.llmTimeoutMs),
  familyToken: config.familyToken,
  timeZone: config.timeZone,
  logger: true,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await store.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
