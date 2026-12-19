import type { Ask } from './review';
import { getActiveAgentModelChoice } from '../model-selection';

export function teamModel(projectId: string): Ask | null {
  const choice = getActiveAgentModelChoice();
  if (!choice || !['codex', 'api'].includes(choice.backend)) return null;
  return async ({ system, prompt, signal }) => {
    signal.throwIfAborted();
    if (choice.backend === 'codex') {
      const { runCodexSummary } = await import('../codex/summary');
      return runCodexSummary({ system, prompt, projectId, signal, maxOutputTokens: 2000,
        model: choice.requestModel ?? choice.model, reasoningEffort: choice.reasoningEffort });
    }
    const [{ generateText }, { getLanguageModel, getLanguageModelProviderOptions }] =
      await Promise.all([import('ai'), import('../client')]);
    const { provider, model, openAiApiMode } = choice;
    const options = getLanguageModelProviderOptions(provider, openAiApiMode);
    const reply = await generateText({
      system, prompt, abortSignal: signal, maxOutputTokens: 2000, maxRetries: 0,
      model: await getLanguageModel(provider, model, openAiApiMode),
      ...(options ? { providerOptions: options } : {}),
    });
    return reply.text;
  };
}
