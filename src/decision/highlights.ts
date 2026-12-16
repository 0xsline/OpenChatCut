import type { TimelineItem } from '../editor/types';
import type { Highlight } from '../agent/tools/highlight-tool';
import { JEV_MAX_CLIPS } from '../../shared/jev';
import { requestScores } from './client';
import { utterances, type Utterance } from './transcript';

interface Options {
  count: number;
  minMs?: number;
  maxMs?: number;
  topic?: string;
  instruction?: string;
  signal?: AbortSignal;
}

export interface ScoredHighlight extends Highlight {
  visibleStartMs: number;
  visibleEndMs: number;
}

function windows(parts: Utterance[], min: number, max: number) {
  const clips: Utterance[] = [];
  for (let i = 0; i < parts.length; i++) {
    const first = parts[i];
    let last = first;
    let text = first.text;
    // Extend short statements to include nearby setup or conclusions, stopping at
    // discontinuities. A cut may never bridge a deletion or a reordered section.
    for (let j = i + 1; j < parts.length && last.end - first.start < Math.min(max, Math.max(min, 6000)); j++) {
      if (last.end - first.start >= min && /[。？！!?….]$/u.test(last.text)) break;
      const next = parts[j];
      if (next.speaker !== first.speaker) break;
      if (next.indices[0] !== last.indices.at(-1)! + 1 || next.start - last.end > 2000 ||
          next.end - first.start > max || text.length + next.text.length >= 1200) break;
      text += ' ' + next.text;
      last = next;
    }
    const duration = last.end - first.start;
    if (duration >= min && duration <= max) clips.push({
      text, start: first.start, end: last.end, indices: [first.indices[0], last.indices.at(-1)!],
    });
  }
  return clips;
}

export async function selectJevHighlights(item: TimelineItem, fps: number, opts: Options) {
  const min = opts.minMs ?? Math.min(1000, opts.maxMs ?? 1000);
  const max = opts.maxMs ?? Math.max(min, 60_000);
  const pool = windows(utterances(item, fps, Math.min(15_000, max)), min, max);
  if (!pool.length) return { status: 'no_candidates', highlights: [] };
  // Sample across the whole timeline, not just the introduction. Report coverage to the caller.
  const clips = pool.length <= JEV_MAX_CLIPS ? pool : Array.from({ length: JEV_MAX_CLIPS },
    (_, i) => pool[Math.round(i * (pool.length - 1) / (JEV_MAX_CLIPS - 1))]);
  const scores = await requestScores({
    task: 'highlights', candidates: clips.map(c => c.text),
    topic: opts.topic?.trim() || undefined, request: opts.instruction?.trim() || undefined,
  }, opts.signal);
  const ranked = clips.map((clip, i) => ({ clip, ...scores[i] }))
    .filter(s => s.match >= 0.7 && s.complete! >= 0.6)
    .sort((a, b) => (b.match + b.complete! + b.engaging!) - (a.match + a.complete! + a.engaging!));
  const highlights: ScoredHighlight[] = [];
  for (const { clip } of ranked) {
    if (highlights.some(h => clip.start < h.visibleEndMs && clip.end > h.visibleStartMs)) continue;
    highlights.push({
      startWordIndex: clip.indices[0], endWordIndex: clip.indices[1],
      visibleStartMs: clip.start, visibleEndMs: clip.end,
      title: Array.from(clip.text).slice(0, 36).join(''),
    });
    if (highlights.length >= opts.count) break;
  }
  highlights.sort((a, b) => a.visibleStartMs - b.visibleStartMs);
  return {
    status: highlights.length ? 'selected' : scores.every(s => s.match <= 0.3) ? 'no_match' : 'review',
    highlights, candidates: pool.length, evaluated: clips.length,
  };
}
