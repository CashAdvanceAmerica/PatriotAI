import {
  type EmbedTextResult,
  type GenerateTextOptions,
  type GenerateTextResult,
  type LlmProviderAdapter,
  LlmNotConfiguredError,
  LlmProviderError,
} from './types.js';

/** Claude model used when a caller asks for a non-Claude model (e.g. an
 * agent configured with gpt-4o-mini) and Anthropic is the only LLM
 * provider configured. */
export const DEFAULT_ANTHROPIC_FALLBACK_MODEL =
  process.env.ANTHROPIC_FALLBACK_MODEL ?? 'claude-haiku-4-5-20251001';

/** Minimal Anthropic Messages API client used for generated call summaries. */
export class AnthropicTextProvider {
  readonly name = 'anthropic';
  private readonly apiKey: string | undefined;

  constructor(apiKey: string | undefined = process.env.ANTHROPIC_API_KEY) {
    this.apiKey = apiKey?.trim() || undefined;
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    if (!this.apiKey) {
      throw new LlmNotConfiguredError(
        'ANTHROPIC_API_KEY is not configured. Set it in the backend environment to enable call summaries.',
      );
    }

    const system = options.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const messages = options.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({ role: message.role, content: message.content }));

    let response: Response;
    try {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: options.maxTokens ?? 700,
          ...(system ? { system } : {}),
          messages,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        }),
      });
    } catch (error) {
      throw new LlmProviderError('Failed to reach the Anthropic API.', error);
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new LlmProviderError(`Anthropic message request failed (${response.status}): ${body.slice(0, 500)}`);
    }

    const payload = (await response.json()) as {
      model?: string;
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (payload.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('');

    if (!text) throw new LlmProviderError('Anthropic returned an empty message.');
    return { text, model: payload.model ?? options.model };
  }
}

/** Adapts AnthropicTextProvider to the general LlmProviderAdapter, so
 * features written against getLlmProvider() (agent preview, agent
 * improvement suggestions) work on an Anthropic key alone. Model names
 * that aren't Claude models are mapped to DEFAULT_ANTHROPIC_FALLBACK_MODEL.
 * Embeddings are not offered here: knowledge-base embeddings use Voyage
 * (getEmbeddingProvider()), never this adapter. */
export class AnthropicLlmAdapter implements LlmProviderAdapter {
  readonly name = 'anthropic';
  constructor(private readonly inner: AnthropicTextProvider = new AnthropicTextProvider()) {}

  get isConfigured(): boolean {
    return this.inner.isConfigured;
  }

  generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    const model = options.model?.startsWith('claude-') ? options.model : DEFAULT_ANTHROPIC_FALLBACK_MODEL;
    return this.inner.generateText({ ...options, model });
  }

  async embedText(): Promise<EmbedTextResult> {
    throw new LlmNotConfiguredError('The Anthropic provider does not offer embeddings; configure VOYAGE_API_KEY.');
  }
}
