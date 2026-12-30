/** Scripts written without spaces: an ASR token there can be part of a word or a whole sentence. */
export const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Arabic short vowels and tatweel are optional in writing (شكرا / شكراً), so they must not decide
// a match. Emoji variation selectors and keycaps are marks that belong to no letter.
const OPTIONAL_MARKS = /\u0640|[\u064b-\u0652\u0670]|\p{Variation_Selector}|\p{Enclosing_Mark}/gu;

/**
 * Comparable form of transcript text: lowercase letters and digits of any script. Combining
 * marks stay, because Hindi, Thai and others write vowels with them. Every other run of
 * characters becomes `separator`.
 */
export function normalizeTranscriptText(text: string, separator = ''): string {
  return text.normalize('NFC').toLowerCase()
    .replace(OPTIONAL_MARKS, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, separator);
}
