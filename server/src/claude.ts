// Claude Haiku as the backup teacher (section 3 of the plan). The API key stays on
// the server (ANTHROPIC_API_KEY in .env) and is never sent to the app.
import Anthropic from '@anthropic-ai/sdk';
import { InvalidTurnError } from './turn.ts';
import { LlmUnavailableError, type LlmClient } from './llm.ts';
import type { Message } from './types.ts';

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

/** Structured outputs require `additionalProperties: false` on every object. */
export function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) out[k] = strictSchema(v);
  if (out.type === 'object') out.additionalProperties = false;
  return out;
}

/** The conversation must start with a user message; a stored history starts with the teacher's greeting. */
export function toClaudeMessages(messages: Message[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = messages.map((m) => ({ role: m.role, content: m.content }));
  if (out[0]?.role !== 'user') out.unshift({ role: 'user', content: '[SESSION START]' });
  return out;
}

export class ClaudeClient implements LlmClient {
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(apiKey: string, model = DEFAULT_CLAUDE_MODEL, timeoutMs = 60000) {
    this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1 });
    this.model = model;
  }

  async chat(system: string, messages: Message[], schema: object): Promise<string> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: 2000,
        system,
        messages: toClaudeMessages(messages),
        // Short conversational turns: low effort keeps replies fast.
        output_config: { effort: 'low', format: { type: 'json_schema', schema: strictSchema(schema) as Record<string, unknown> } },
      });
    } catch (err) {
      if (err instanceof Anthropic.BadRequestError) throw new InvalidTurnError(`Claude rejected the request: ${err.message}`);
      if (err instanceof Anthropic.APIError) throw new LlmUnavailableError(`Claude API error ${err.status ?? ''}: ${err.message}`);
      throw new LlmUnavailableError(`Claude request failed: ${(err as Error).message}`);
    }
    if (response.stop_reason === 'refusal') throw new InvalidTurnError('Claude declined this turn');
    if (response.stop_reason === 'max_tokens') throw new InvalidTurnError('Claude reply was cut off');
    const text = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text;
    if (!text) throw new InvalidTurnError('Claude reply had no text');
    return text;
  }
}

/**
 * Picks the teacher on each turn: the parent's choice from the settings, and
 * Claude automatically when the local model is down (if a key is configured).
 */
export class SwitchableLlm implements LlmClient {
  private readonly local: LlmClient;
  private readonly claude: LlmClient | null;
  private readonly provider: () => Promise<'local' | 'claude'>;

  constructor(local: LlmClient, claude: LlmClient | null, provider: () => Promise<'local' | 'claude'>) {
    this.local = local;
    this.claude = claude;
    this.provider = provider;
  }

  get claudeAvailable(): boolean {
    return this.claude !== null;
  }

  async chat(system: string, messages: Message[], schema: object): Promise<string> {
    if (this.claude && (await this.provider()) === 'claude') return this.claude.chat(system, messages, schema);
    try {
      return await this.local.chat(system, messages, schema);
    } catch (err) {
      if (this.claude && err instanceof LlmUnavailableError) return this.claude.chat(system, messages, schema);
      throw err;
    }
  }
}
