import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strictSchema, SwitchableLlm, toClaudeMessages } from '../src/claude.ts';
import { LlmUnavailableError, type LlmClient } from '../src/llm.ts';
import { TURN_SCHEMA } from '../src/prompt.ts';
import { InvalidTurnError } from '../src/turn.ts';

class Fixed implements LlmClient {
  calls = 0;
  private readonly result: string | Error;
  constructor(result: string | Error) {
    this.result = result;
  }
  async chat(): Promise<string> {
    this.calls++;
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

describe('Claude backup teacher', () => {
  it('closes every object in the schema, as structured outputs require', () => {
    const s = strictSchema(TURN_SCHEMA) as any;
    assert.equal(s.additionalProperties, false);
    assert.equal(s.properties.hint.additionalProperties, false);
    assert.equal(s.properties.new_sentence.additionalProperties, false);
    assert.equal(s.properties.hint.properties.keywords.additionalProperties, undefined);
    assert.equal((TURN_SCHEMA as any).additionalProperties, undefined, 'original schema is not changed');
  });

  it('starts the history with a user message', () => {
    const m = toClaudeMessages([{ role: 'assistant', content: 'Hi!' }, { role: 'user', content: 'Hello' }]);
    assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'user']);
  });

  it('uses Claude when the local model is down, or when the parent picks it', async () => {
    const down = new Fixed(new LlmUnavailableError('refused'));
    const claude = new Fixed('{"from":"claude"}');
    let provider: 'local' | 'claude' = 'local';
    const llm = new SwitchableLlm(down, claude, async () => provider);
    assert.equal(await llm.chat('s', [], {}), '{"from":"claude"}');

    const local = new Fixed('{"from":"local"}');
    const picked = new SwitchableLlm(local, claude, async () => provider);
    assert.equal(await picked.chat('s', [], {}), '{"from":"local"}');
    provider = 'claude';
    assert.equal(await picked.chat('s', [], {}), '{"from":"claude"}');
    assert.equal(local.calls, 1);
  });

  it('without a key, errors from the local model pass through', async () => {
    const llm = new SwitchableLlm(new Fixed(new LlmUnavailableError('down')), null, async () => 'claude');
    await assert.rejects(llm.chat('s', [], {}), LlmUnavailableError);
    const bad = new SwitchableLlm(new Fixed(new InvalidTurnError('bad')), new Fixed('{}'), async () => 'local');
    await assert.rejects(bad.chat('s', [], {}), InvalidTurnError);
  });
});
