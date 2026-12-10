// Speech on the server: faster-whisper (speech to text) and Kokoro (text to speech),
// both served by one "speaches" container with an OpenAI-compatible API.
// Audio is only passed through: it is never written to disk or the database.

export interface SpeechClient {
  transcribe(audio: Uint8Array, mimeType: string, lang: 'en' | 'ar'): Promise<string>;
  speak(text: string): Promise<{ audio: Uint8Array; mimeType: string }>;
}

export class SpeechUnavailableError extends Error {}

export interface SpeachesOptions {
  url: string;
  sttModel: string;
  ttsModel: string;
  voice: string;
  timeoutMs: number;
}

const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
};

export class SpeachesClient implements SpeechClient {
  private readonly o: SpeachesOptions;

  constructor(options: SpeachesOptions) {
    this.o = { ...options, url: options.url.replace(/\/+$/, '') };
  }

  private async post(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.o.url}${path}`, { ...init, method: 'POST', signal: AbortSignal.timeout(this.o.timeoutMs) });
    } catch (err) {
      throw new SpeechUnavailableError(`speech service failed: ${(err as Error).message}`);
    }
    if (!res.ok) throw new SpeechUnavailableError(`speech service returned ${res.status}: ${await res.text()}`);
    return res;
  }

  async transcribe(audio: Uint8Array, mimeType: string, lang: 'en' | 'ar'): Promise<string> {
    const form = new FormData();
    const ext = EXTENSIONS[mimeType] ?? 'wav';
    form.append('file', new Blob([audio as Uint8Array<ArrayBuffer>], { type: mimeType }), `speech.${ext}`);
    form.append('model', this.o.sttModel);
    form.append('language', lang);
    form.append('response_format', 'json');
    const res = await this.post('/v1/audio/transcriptions', { body: form });
    const body = (await res.json()) as { text?: unknown };
    return typeof body.text === 'string' ? body.text.trim() : '';
  }

  async speak(text: string): Promise<{ audio: Uint8Array; mimeType: string }> {
    const res = await this.post('/v1/audio/speech', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.o.ttsModel, voice: this.o.voice, input: text, response_format: 'mp3', speed: 0.9 }),
    });
    return { audio: new Uint8Array(await res.arrayBuffer()), mimeType: 'audio/mpeg' };
  }
}

/** Keeps recently spoken sentences so repeated "listen" taps don't re-synthesize. */
export class SpeechCache {
  private readonly max: number;
  private readonly items = new Map<string, { audio: Uint8Array; mimeType: string }>();

  constructor(max = 200) {
    this.max = max;
  }

  get(text: string): { audio: Uint8Array; mimeType: string } | undefined {
    const hit = this.items.get(text);
    if (hit) {
      this.items.delete(text);
      this.items.set(text, hit); // most recently used last
    }
    return hit;
  }

  set(text: string, value: { audio: Uint8Array; mimeType: string }): void {
    this.items.set(text, value);
    while (this.items.size > this.max) this.items.delete(this.items.keys().next().value!);
  }
}
