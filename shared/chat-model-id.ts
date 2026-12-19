// Untyped gateways can also return speech, image and embedding endpoints.
// Match known endpoint families only. Keep arbitrary local aliases usable.
const mediaFamily = /^(?:text-embedding|whisper|tts-|dall-e|sora-|omni-moderation|imagen-|veo-|lyria-|grok-imagine-|chatgpt-image-|gemini-nano-banana)/i;
const nonChatVariant = /(?:^|[-.])(?:realtime|transcribe|tts|asr|embed|embedding|rerank|live-translate)(?:-|$)/i;

export function isChatModelId(id: string): boolean {
  if (!id || id.length > 256 || [...id].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return false;
  const family = id.slice(id.lastIndexOf('/') + 1).split(':')[0]!;
  return !mediaFamily.test(family) && !nonChatVariant.test(family)
    && !/^(?:gpt|gemini)-.*?\bimage(?:-|$)/i.test(family);
}
