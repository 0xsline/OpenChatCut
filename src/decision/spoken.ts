import type { MediaAsset } from '../editor/types';
import type { SpokenMediaSearchHit } from '../media/searchMedia';
import { sourceRevisionOf } from '../editor/mediaSourceRevision';
import { hasOperationalTranscript } from '../transcript/types';
import { joinTranscriptWords } from '../transcript/phrases';
import { MAX_SEARCH_CANDIDATES } from '../../shared/jev';
import { jevEnabled } from './client';
import { optionalScores } from './editor';

// Only used after an exact spoken lookup misses. Search raw source time, never timeline time.
export async function semanticSpeech(query: string, assets: readonly MediaAsset[], signal?: AbortSignal) {
  if (!jevEnabled('spoken')) return;
  const pool: SpokenMediaSearchHit[] = [];
  for (const asset of assets as readonly (MediaAsset & { transcriptSourceRevision?: string })[]) {
    if (!hasOperationalTranscript(asset)) continue;
    const sourceRevision = sourceRevisionOf(asset);
    if (asset.transcriptSourceRevision !== undefined && asset.transcriptSourceRevision !== sourceRevision) continue;
    const words = asset.transcript;
    let start = 0;
    for (let i = 0; i < words.length; i++) {
      const word = words[i], next = words[i + 1];
      if (next && next.speaker === word.speaker && next.start - word.end < 700 &&
          next.end - words[start].start <= 10000 && i - start < 55 && !/[。？！!?…]|\.$/u.test(word.text.trim())) continue;
      const text = joinTranscriptWords(words.slice(start, i + 1)).trim();
      const from = words[start].start;
      start = i + 1;
      if (text && text.length <= 600 && from >= 0 && Number.isFinite(word.end) && word.end > from) {
        pool.push({ assetId: asset.id, sourceRevision, sourceStartMs: from, sourceEndMs: word.end,
          score: 0, modality: 'spoken', text });
      }
    }
  }
  const sample = pool.length <= MAX_SEARCH_CANDIDATES ? pool : Array.from({ length: MAX_SEARCH_CANDIDATES },
    (_, i) => pool[Math.round(i * (pool.length - 1) / (MAX_SEARCH_CANDIDATES - 1))]);
  const scores = await optionalScores({ task: 'spoken', request: query, candidates: sample.map(s => s.text) }, signal);
  if (!scores) return;
  return {
    pool: pool.length, evaluated: sample.length,
    hits: sample.flatMap((hit, i) => scores[i].match >= 0.8 ? [{ ...hit, score: scores[i].match }] : []),
  };
}
