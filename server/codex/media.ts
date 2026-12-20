import { findModelCapabilityOverride, parseModelCapabilityOverrides, MODEL_CAPABILITY_OVERRIDES_KEY } from '../../shared/model-capabilities.ts';
import { getKey } from '../keystore.ts';
export { listenTool as mediaTool } from '../../shared/listening.ts';
import type { CodexAppServerClient } from './app-server.ts';
import { isSupportedCodexVersion } from './installation.ts';

// Earliest CLI tested with dynamic inputAudio, not a new global minimum.
export const AUDIO_CLI_VERSION = '0.177.3';

export async function canReadMedia(client: CodexAppServerClient, model: string | undefined, signal: AbortSignal, requireImages = false) {
  if (!model || !isSupportedCodexVersion(client.version, AUDIO_CLI_VERSION)) return false;
  try {
    const response = await client.request('model/list', { limit: 100, includeHidden: false },
      { signal, timeoutMs: 3000 }) as { data?: { id?: string; model?: string; inputModalities?: unknown }[] };
    const entry = response.data?.find(row => (row.id ?? row.model) === model);
    const override = findModelCapabilityOverride(parseModelCapabilityOverrides(getKey(MODEL_CAPABILITY_OVERRIDES_KEY)),
      { backend: 'codex', provider: 'openai', modelId: model });
    return override?.supportsImages !== false && Array.isArray(entry?.inputModalities) && entry.inputModalities.includes('audio')
      && (!requireImages || entry.inputModalities.includes('image'));
  } catch {
    // No positive runtime evidence: keep the ordinary frame-only schema.
    return false;
  }
}

export function mediaInstructions(enabled: boolean) {
  if (!enabled) return '';
  return 'In Code Mode, listen_media returns newline-delimited text. Play the returned audio in the same call. Never print raw base64. '
    + 'for (const line of result.split("\\n")) { if (line.startsWith("data:audio/")) audio(line); else text(line); }';
}
