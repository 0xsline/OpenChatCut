import { JEV_MAX_CLIPS, MAX_SEARCH_CANDIDATES, type JevRequest } from '../../shared/jev';
import { jevEnabled, requestScores } from './client';
import { joinTranscriptWords, packTranscriptPhrases } from '../transcript/phrases';
import type { TranscriptWord } from '../transcript/types';

// These are optional hints. A failed review cannot consume a partial answer or authorize an edit.
export async function optionalScores(input: JevRequest, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!jevEnabled(input.task) || !input.candidates.length) return;
  const deadline = AbortSignal.timeout(input.task === 'translation' ? 8000 : 3200);
  try {
    return await requestScores(input, signal ? AbortSignal.any([signal, deadline]) : deadline);
  } catch {
    signal?.throwIfAborted();
    return;
  }
}

/** Only reorder described items in this page. Never give the model a URL, provider ID or edit handle. */
export async function rankAssets<T>(
  query: string, rows: T[], describe: (row: T) => string | undefined, signal?: AbortSignal,
): Promise<T[]> {
  signal?.throwIfAborted();
  if (!jevEnabled('catalog') || !query.trim() || rows.length < 2) return rows;
  const pool: { text: string; index: number }[] = [];
  for (let index = 0; index < rows.length && pool.length < MAX_SEARCH_CANDIDATES; index++) {
    const text = describe(rows[index])?.trim();
    if (text && text.length <= 600 && !/(?:https?|file):\/\//i.test(text)) pool.push({ text, index });
  }
  const candidates = pool.map(p => p.text);
  if (new Set(candidates).size < 2) return rows;
  const scores = await optionalScores({ task: 'catalog', request: query, candidates }, signal);
  if (!scores || !scores.some(s => s.match >= 0.75)) return rows;
  const ranked = pool.map((p, i) => ({ ...p, score: scores[i].match }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const result = rows.slice();
  pool.forEach((p, i) => { result[p.index] = rows[ranked[i].index]; });
  return result;
}

export async function reviewTranslations(sources: string[], translations: string[], lang: string, signal?: AbortSignal) {
  if (!jevEnabled('translation') || !sources.length || sources.length !== translations.length ||
      sources.length > JEV_MAX_CLIPS) return;
  const candidates = sources.map((source, i) => JSON.stringify({ source, translation: translations[i] }));
  if (candidates.some(c => c.length > 1200)) return;
  const scores = await optionalScores({ task: 'translation', request: lang, candidates }, signal);
  if (!scores) return;
  return scores.flatMap(({ match }, i) => (match >= 0.85 || !translations[i].trim()) ? [i + 1] : []);
}

// Translation variants attach text to source word indices; judge whole phrases, never isolated words.
export async function reviewVariant(words: TranscriptWord[], translations: string[], lang: string, signal?: AbortSignal) {
  if (!jevEnabled('translation') || translations.length !== words.length) return;
  const phrases = packTranscriptPhrases(words, { sourceItemId: '' });
  const sources: string[] = [], targets: string[] = [];
  for (const phrase of phrases) {
    const [start, end] = phrase.wordRanges[0];
    sources.push(phrase.text);
    targets.push(joinTranscriptWords(translations.slice(start, end).map(text => ({ text }))));
  }
  const lines = await reviewTranslations(sources, targets, lang, signal);
  return lines?.map(line => {
    const phrase = phrases[line - 1];
    return { sourceStartMs: phrase.start, sourceEndMs: phrase.end, wordRanges: phrase.wordRanges };
  });
}

export async function reviewPublishCopy(title: unknown, description: unknown, signal?: AbortSignal) {
  if (!jevEnabled('publish') || typeof title !== 'string' || !title.trim()) return;
  const text = JSON.stringify({ title, description: typeof description === 'string' ? description : '' });
  if (text.length > 6500) return;
  const scores = await optionalScores({ task: 'publish', candidates: [text] }, signal);
  if (scores && scores[0].match >= 0.85) return 'Check the title and description for unfinished placeholders, internal notes or contradictory claims before asking for approval.';
}
