import { JEV_MAX_CLIPS } from '../../shared/jev';
import type { Action } from '../editor/reduce';
import { reduce } from '../editor/reducerTimeline';
import { planSilenceRemoval } from '../editor/silenceRebuild';
import type { TimelineItem, TimelineState } from '../editor/types';
import { editedStreamFrames, itemEditOpts } from '../transcript/edit';
import { msToFrame, hasOperationalTranscript } from '../transcript/types';
import { requestScores } from './client';
import { utterances, type Utterance } from './transcript';

export interface CleanupReview {
  item: TimelineItem;
  fps: number;
  suggestions: Utterance[];
}

export async function reviewSpeech(item: TimelineItem, fps: number, signal: AbortSignal): Promise<CleanupReview> {
  const parts = utterances(item, fps);
  if (parts.length > JEV_MAX_CLIPS) throw new Error('too_large');
  if (!parts.length) throw new Error('no_words');
  // Use local speaker aliases. Never include real names from the speaker metadata.
  const speakers = new Map<string, number>();
  const candidates = parts.map(p => {
    if (!p.speaker) return p.text;
    if (!speakers.has(p.speaker)) speakers.set(p.speaker, speakers.size + 1);
    return 'S' + speakers.get(p.speaker) + ': ' + p.text;
  });
  const scores = await requestScores({ task: 'cleanup', candidates }, signal);
  return { item, fps, suggestions: parts.filter((_, i) => scores[i].match >= 0.65) };
}

export type ApplyCleanup = (review: CleanupReview, picks: number[], label: string) => boolean;

export function cleanupActions(state: TimelineState, review: CleanupReview, picks: number[]): Action[] {
  const { item, fps, suggestions } = review;
  if (state.fps !== fps || !state.items.includes(item) || !hasOperationalTranscript(item) ||
      state.tracks?.[item.track]?.locked || item.multicamGroupId ||
      state.linkGroups?.some(g => g.itemIds.includes(item.id))) return [];
  const selected = [...new Set(picks)].sort((a, b) => a - b).map(i => suggestions[i]);
  if (!selected.length || selected.some(p => !p)) return [];
  const deleted = new Set(selected.flatMap(p => p.indices));
  const all = utterances(item, fps);
  if (!all.some(p => p.indices.some(i => !deleted.has(i)))) return [];

  // Untrimmed audio uses the existing word-edit command. A windowed stream must
  // retain its trim boundaries, so use the same frame cuts as continuous video.
  if (item.kind === 'audio' && !item.srcInFrame &&
      item.durationInFrames === editedStreamFrames(item.transcript, new Set(item.deletedWordIdx), fps, itemEditOpts(item))) {
    const action: Action = { type: 'deleteWords', id: item.id, idxs: [...deleted] };
    const edited = reduce(state, action).items.find(it => it.id === item.id);
    if (edited && edited.durationInFrames < item.durationInFrames) return [action];
  }

  // Do not use spansToLocalCuts here: it also merges short *unselected* gaps.
  const cuts: Array<{ fromFrame: number; toFrame: number }> = [];
  for (const p of selected) {
    const fromFrame = Math.max(0, msToFrame(p.start, fps));
    const toFrame = Math.min(item.durationInFrames, msToFrame(p.end, fps));
    if (toFrame - fromFrame < 2) return [];
    const prev = cuts.at(-1);
    if (prev && fromFrame <= prev.toFrame) prev.toFrame = Math.max(toFrame, prev.toFrame);
    else cuts.push({ fromFrame, toFrame });
  }
  if (all.some(p => !deleted.has(p.indices[0]) && cuts.some(c =>
    msToFrame(p.start, fps) < c.toFrame && msToFrame(p.end, fps) > c.fromFrame))) return [];
  const plan = planSilenceRemoval(item, cuts, () => crypto.randomUUID());
  if (plan.removedFrames >= item.durationInFrames || plan.cuts.length !== cuts.length) return [];
  // A rejected split must never leave a remove operation targeting the entire source.
  let preview = state;
  for (const action of plan.actions) {
    const next = reduce(preview, action);
    if (next === preview) return [];
    if (action.type === 'split' && !next.items.some(it => it.id === action.newId)) return [];
    if (action.type === 'remove' && next.items.some(it => it.id === action.id)) return [];
    preview = next;
  }
  return plan.actions;
}
