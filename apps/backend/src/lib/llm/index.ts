import { OpenAIProvider } from './openai.js';
import { AnthropicLlmAdapter } from './anthropic.js';
import { VoyageEmbeddingProvider } from './voyage.js';
import type { LlmProviderAdapter } from './types.js';

export * from './types.js';
export { OpenAIProvider } from './openai.js';

let cachedProvider: LlmProviderAdapter | null = null;

/**
 * Resolves the configured LLM provider adapter. Only OpenAI is
 * implemented in this build; the indirection exists so routes/services
 * never import OpenAIProvider directly and a second provider can be
 * added later without touching call sites.
 */
export function getLlmProvider(): LlmProviderAdapter {
  if (!cachedProvider) {
    // OpenAI when its key is set; otherwise Anthropic, so a deployment
    // with only ANTHROPIC_API_KEY still gets agent preview and agent
    // improvement suggestions.
    const openai = new OpenAIProvider();
    const anthropic = new AnthropicLlmAdapter();
    cachedProvider = openai.isConfigured || !anthropic.isConfigured ? openai : anthropic;
  }
  return cachedProvider;
}

/** Test-only hook to inject a fake provider without touching env vars. */
export function __setLlmProviderForTests(provider: LlmProviderAdapter | null): void {
  cachedProvider = provider;
}


export { VoyageEmbeddingProvider } from './voyage.js';

let cachedEmbeddingProvider: VoyageEmbeddingProvider | null = null;

/** Dedicated RAG embedding provider; independent of the chat-completion LLM. */
export function getEmbeddingProvider(): VoyageEmbeddingProvider {
  if (!cachedEmbeddingProvider) cachedEmbeddingProvider = new VoyageEmbeddingProvider();
  return cachedEmbeddingProvider;
}

/** Test-only hook for deterministic embedding tests. */
export function __setEmbeddingProviderForTests(provider: VoyageEmbeddingProvider | null): void {
  cachedEmbeddingProvider = provider;
}
