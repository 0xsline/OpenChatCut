import { isSupportedCodexVersion } from './installation.ts';

// Earliest CLI tested with dynamic inputAudio, not a new global minimum.
export const AUDIO_CLI_VERSION = '0.177.3';

export function codexMediaCapabilities(modalities: unknown, version: string | null) {
  if (!Array.isArray(modalities)) return {};
  return {
    supportsImages: modalities.includes('image'),
    supportsToolAudio: isSupportedCodexVersion(version, AUDIO_CLI_VERSION)
      && modalities.includes('audio') && modalities.includes('image'),
  };
}
