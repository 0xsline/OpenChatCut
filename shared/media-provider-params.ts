/** Official MiniMax T2A `language_boost` enum. Shared by tool schema and server validation. */
export const MINIMAX_LANGUAGE_BOOSTS = [
  'Chinese', 'Chinese,Yue', 'English', 'Arabic', 'Russian', 'Spanish', 'French', 'Portuguese',
  'German', 'Turkish', 'Dutch', 'Ukrainian', 'Vietnamese', 'Indonesian', 'Japanese', 'Italian',
  'Korean', 'Thai', 'Polish', 'Romanian', 'Greek', 'Czech', 'Finnish', 'Hindi', 'Bulgarian',
  'Danish', 'Hebrew', 'Malay', 'Persian', 'Slovak', 'Swedish', 'Croatian', 'Filipino', 'Hungarian',
  'Norwegian', 'Slovenian', 'Catalan', 'Nynorsk', 'Tamil', 'Afrikaans', 'auto',
] as const;

export type MinimaxLanguageBoost = typeof MINIMAX_LANGUAGE_BOOSTS[number];

// MiMo overloads voiceId with a full audio sample for a single clone request.
// Only short preset identifiers may be saved or copied into agent-visible metadata.
export function isXiaomiVoiceId(value: string): boolean {
  return /^[\p{L}\p{N}_-]{1,64}$/u.test(value);
}

export const XIAOMI_TTS_DEFAULT_MODEL = 'mimo-v2.5-tts';
export const XIAOMI_TTS_VOICECLONE_MODEL = 'mimo-v2.5-tts-voiceclone';
export const XIAOMI_CLONE_MAX_BASE64 = 10_000_000;
