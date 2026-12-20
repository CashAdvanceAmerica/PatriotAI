import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicLlmAdapter, AnthropicTextProvider } from './anthropic.js';
import { getLlmProvider, __setLlmProviderForTests } from './index.js';

describe('Anthropic LLM fallback', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    __setLlmProviderForTests(null);
  });

  it('uses Anthropic when only ANTHROPIC_API_KEY is set', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    __setLlmProviderForTests(null);
    expect(getLlmProvider().name).toBe('anthropic');
  });

  it('prefers OpenAI when its key is set', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    __setLlmProviderForTests(null);
    expect(getLlmProvider().name).toBe('openai');
  });

  it('maps non-Claude model names to the Claude fallback model', async () => {
    const inner = new AnthropicTextProvider('test-key');
    const spy = vi.spyOn(inner, 'generateText').mockResolvedValue({ text: 'hi', model: 'x' });
    const adapter = new AnthropicLlmAdapter(inner);
    await adapter.generateText({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hello' }] });
    expect(spy.mock.calls[0][0].model).toMatch(/^claude-/);
    await adapter.generateText({ model: 'claude-sonnet-4-5', messages: [{ role: 'user', content: 'hello' }] });
    expect(spy.mock.calls[1][0].model).toBe('claude-sonnet-4-5');
  });
});
