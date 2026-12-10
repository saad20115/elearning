export interface Config {
  port: number;
  host: string;
  familyToken: string;
  store: 'memory' | 'postgres';
  databaseUrl: string;
  ollamaUrl: string;
  ollamaModel: string;
  llmTimeoutMs: number;
  timeZone: string;
  /** Optional backup teacher. Empty = Claude is not used. */
  anthropicApiKey: string;
  claudeModel: string;
  /** speaches server (Whisper + Kokoro). Empty = the app uses the phone's speech. */
  speechUrl: string;
  sttModel: string;
  ttsModel: string;
  ttsVoice: string;
  /** Path to the Firebase service-account JSON. Empty = no reminders are sent. */
  firebaseServiceAccount: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const familyToken = env.FAMILY_TOKEN ?? '';
  if (familyToken.length < 16) {
    throw new Error('FAMILY_TOKEN must be set to a random value of at least 16 characters (see .env.example)');
  }
  const store = env.STORE === 'memory' ? 'memory' : 'postgres';
  const databaseUrl = env.DATABASE_URL ?? '';
  if (store === 'postgres' && !databaseUrl) throw new Error('DATABASE_URL is required when STORE=postgres');
  const timeZone = env.TIMEZONE ?? 'Asia/Riyadh';
  // Throws a RangeError early if the timezone name is wrong.
  new Intl.DateTimeFormat('en', { timeZone });
  return {
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    familyToken,
    store,
    databaseUrl,
    ollamaUrl: env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
    ollamaModel: env.OLLAMA_MODEL ?? 'qwen2.5:7b',
    llmTimeoutMs: Number(env.LLM_TIMEOUT_MS ?? 60000),
    timeZone,
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
    claudeModel: env.CLAUDE_MODEL || 'claude-haiku-5-5',
    speechUrl: env.SPEECH_URL ?? '',
    sttModel: env.STT_MODEL || 'Systran/faster-whisper-small',
    ttsModel: env.TTS_MODEL || 'speaches-ai/Kokoro-82M-v1.0-ONNX',
    ttsVoice: env.TTS_VOICE || 'af_heart',
    firebaseServiceAccount: env.FIREBASE_SERVICE_ACCOUNT ?? '',
  };
}
