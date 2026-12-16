import type { TimelineItem } from '../editor/types';
import { itemEditOpts, itemWindow, projectMediaWindowWords, projectRetimedWords } from '../transcript/edit';
import { joinTranscriptWords } from '../transcript/phrases';
import { hasOperationalTranscript, msToFrame } from '../transcript/types';

export interface Utterance {
  text: string;
  indices: number[];
  start: number;
  end: number;
  speaker?: string | null;
}

// Keep original word identities alongside clip-local, visible playback times.
// Never derive edit targets from the text or times returned by a model.
export function utterances(item: TimelineItem, fps: number, maxMs = 15_000): Utterance[] {
  if (!hasOperationalTranscript(item)) return [];
  const deleted = new Set(item.deletedWordIdx);
  const { words, indices } = item.kind === 'video'
    ? projectMediaWindowWords(item.transcript, fps, { ...item, startFrame: 0 })
    : projectRetimedWords(item.transcript, deleted, fps, 0,
      { ...itemEditOpts(item), window: itemWindow(item) });
  // Caption projection may retain a boundary word as a 1ms display marker.
  // Never score text for which there is no playable frame inside the trim.
  const visible = (i: number) => !deleted.has(indices[i]) &&
    msToFrame(words[i].end, fps) > msToFrame(words[i].start, fps) &&
    msToFrame(words[i].start, fps) < item.durationInFrames;
  const result: Utterance[] = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = words[i + 1];
    if (!visible(i)) { start = i + 1; continue; }
    if (next && visible(i + 1) && indices[i + 1] === indices[i] + 1 &&
        next.speaker === word.speaker && next.start - word.end < 550 &&
        next.end - words[start].start <= maxMs && i - start < 59 &&
        !/[。？！!?…]|\.$/u.test(word.text.trim())) continue;
    const text = joinTranscriptWords(words.slice(start, i + 1)).trim();
    if (text) result.push({
      text, indices: indices.slice(start, i + 1), speaker: word.speaker,
      start: words[start].start, end: word.end,
    });
    start = i + 1;
  }
  return result;
}
