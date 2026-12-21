import type { Ask } from './review';
import { apiReviewAudioEnabled, getActiveAgentModelChoice } from '../model-selection';

export function teamModel(projectId: string): Ask | null {
  const choice = getActiveAgentModelChoice();
  if (!choice || !['codex', 'api'].includes(choice.backend)) return null;
  const ask: Ask = async ({ role, system, prompt, media, sound, signal }) => {
    const data = media?.grid ? [media.grid.jpeg] : media?.samples.map(sample => sample.data);
    const audio = sound?.samples.map(sample => sample.data);
    if (role === 'vision' && !choice.capabilities.supportsImages.value) throw new Error('Images unsupported');
    const reviewInput = data && (role === 'listen' || role === 'vision') ? { kind: role, data, audio } : undefined;
    signal.throwIfAborted();
    if (choice.backend === 'codex') {
      const { runCodexSummary } = await import('../codex/summary');
      return runCodexSummary({
        system,
        prompt,
        reviewInput,
        projectId,
        signal,
        maxOutputTokens: 2000,
        model: choice.requestModel ?? choice.model,
        reasoningEffort: choice.reasoningEffort,
      });
    }
    const [{ generateText }, { getLanguageModel, getLanguageModelProviderOptions }] = await Promise.all([
      import('ai'),
      import('../client'),
    ]);
    const { provider, model, openAiApiMode } = choice;
    const options = getLanguageModelProviderOptions(provider, openAiApiMode);
    if (role === 'listen' && !apiReviewAudioEnabled(choice)) throw new Error('Audio input unavailable');
    const content: Exclude<import('ai').UserContent, string> = [{ type: 'text', text: prompt }];
    for (const item of data ?? []) {
      content.push(
        role === 'listen'
          ? { type: 'file', data: item, mediaType: 'audio/wav' }
          : { type: 'image', image: item, mediaType: 'image/jpeg' },
      );
    }
    for (const item of audio ?? []) content.push({ type: 'file', data: item, mediaType: 'audio/wav' });
    const reply = await generateText({
      system,
      messages: [{ role: 'user', content }],
      abortSignal: signal,
      maxOutputTokens: 2000,
      maxRetries: 0,
      model: await getLanguageModel(provider, model, openAiApiMode),
      ...(options ? { providerOptions: options } : {}),
    });
    return reply.text;
  };
  ask.profile = {
    key: JSON.stringify([choice.id, choice.requestModel, choice.reasoningEffort, choice.openAiApiMode]),
    joint: choice.capabilities.supportsImages.value && (choice.backend === 'codex' || apiReviewAudioEnabled(choice)),
  };
  return ask;
}
