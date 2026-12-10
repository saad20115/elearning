// Model access. The app talks to an LlmClient so the free local model can be
// swapped for a hosted fallback (Claude Haiku) later without touching routes.
import type { Message } from './types.ts';

export interface LlmClient {
  /** Returns the raw JSON text the model produced for the given schema. */
  chat(system: string, messages: Message[], schema: object): Promise<string>;
}

export class LlmUnavailableError extends Error {}

export class OllamaClient implements LlmClient {
  private readonly url: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(url: string, model: string, timeoutMs: number) {
    this.url = url.replace(/\/+$/, '');
    this.model = model;
    this.timeoutMs = timeoutMs;
  }

  async chat(system: string, messages: Message[], schema: object): Promise<string> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: schema,
          options: { temperature: 0.4 },
          messages: [{ role: 'system', content: system }, ...messages],
        }),
      });
    } catch (err) {
      throw new LlmUnavailableError(`Ollama request failed: ${(err as Error).message}`);
    }
    if (!res.ok) throw new LlmUnavailableError(`Ollama returned ${res.status}: ${await res.text()}`);
    const body = (await res.json()) as { message?: { content?: string } };
    const content = body.message?.content;
    if (typeof content !== 'string') throw new LlmUnavailableError('Ollama response had no message content');
    return content;
  }
}
