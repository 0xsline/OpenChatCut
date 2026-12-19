// Import chat-only catalogs. Importing providers/all in shared code would pull
// authentication, transports and unrelated providers into the renderer.
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import type { Api, Model } from '@earendil-works/pi-ai';
import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models';
import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models';
import { GOOGLE_MODELS } from '@earendil-works/pi-ai/providers/google.models';
import { MINIMAX_CN_MODELS } from '@earendil-works/pi-ai/providers/minimax-cn.models';
import { MISTRAL_MODELS } from '@earendil-works/pi-ai/providers/mistral.models';
import { MOONSHOTAI_MODELS } from '@earendil-works/pi-ai/providers/moonshotai.models';
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models';
import { OPENAI_CODEX_MODELS } from '@earendil-works/pi-ai/providers/openai-codex.models';
import { OPENROUTER_MODELS } from '@earendil-works/pi-ai/providers/openrouter.models';
import { XAI_MODELS } from '@earendil-works/pi-ai/providers/xai.models';
import { XIAOMI_MODELS } from '@earendil-works/pi-ai/providers/xiaomi.models';
import type { LlmProvider } from './llm-providers.js';

type Catalog = Readonly<Record<string, Model<Api>>>;
const catalogs: Partial<Record<LlmProvider, Catalog>> = {
  anthropic: ANTHROPIC_MODELS, openai: OPENAI_MODELS, gemini: GOOGLE_MODELS,
  kimi: MOONSHOTAI_MODELS, deepseek: DEEPSEEK_MODELS, minimax: MINIMAX_CN_MODELS,
  xiaomi: XIAOMI_MODELS, mistral: MISTRAL_MODELS, xai: XAI_MODELS,
  'xai-oauth': XAI_MODELS, openrouter: OPENROUTER_MODELS,
};

export function piModels(provider: LlmProvider): Catalog {
  return catalogs[provider] ?? {};
}

export function piModelFacts(provider: LlmProvider, id: string, codex: boolean) {
  const catalog: Catalog = codex ? OPENAI_CODEX_MODELS : piModels(provider);
  if (!Object.hasOwn(catalog, id)) return undefined;
  const model = catalog[id]!;
  return {
    contextWindowTokens: model.contextWindow,
    maxOutputTokens: model.maxTokens,
    maxInputTokens: null,
    input: model.input,
    reasoning: model.reasoning,
    reasoningEfforts: getSupportedThinkingLevels(model).filter(level => level !== 'off'),
    // Only infer tools from positive SDK signals. Leave gateways with no
    // explicit capability on the application's conservative fallback.
    supportsTools: model.compat && (
      ('supportsAdditionalTools' in model.compat && model.compat.supportsAdditionalTools)
      || ('supportsToolSearch' in model.compat && model.compat.supportsToolSearch)
    ) ? true : null,
  };
}
