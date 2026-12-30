import { continuousVideoAudioGroups } from './transitionAudio';
import type { TimelineItem, TimelineState } from './types';

/** Below this size, evaluating the whole timeline per frame is cheap enough. */
export const PREVIEW_WINDOW_MIN_ITEMS = 150;
const STEP_SECONDS = 5;

/** The preview window only moves every few seconds, so clips mount in batches. */
export function previewWindowStep(frame: number, fps: number): number {
  return Math.floor(frame / Math.max(1, Math.round(fps * STEP_SECONDS)));
}

/** Items the Player needs around the playhead: one step behind, one ahead.
 *  A continuous same-source run is kept whole, because its shared media element
 *  is keyed by the first clip and would restart if the run were cut short.
 *  Both clips of a nearby transition stay: transitions look them up by id. So
 *  does the selected clip, whose status is reported wherever the playhead is. */
export function previewWindowItems(
  state: Pick<TimelineState, 'items' | 'transitions' | 'fps'>,
  step: number,
  selectedItemId?: string | null,
): TimelineItem[] {
  if (state.items.length < PREVIEW_WINDOW_MIN_ITEMS) return state.items;
  const size = Math.max(1, Math.round(state.fps * STEP_SECONDS));
  const from = (step - 1) * size;
  const to = (step + 2) * size;
  const near = new Set(state.items
    .filter((item) => item.startFrame < to && item.startFrame + item.durationInFrames > from)
    .map((item) => item.id));
  const keep = new Set(near);
  if (selectedItemId) keep.add(selectedItemId);
  for (const { outgoingItemId, incomingItemId } of state.transitions ?? []) {
    if (![outgoingItemId, incomingItemId].some((id) => near.has(id) || id === selectedItemId)) continue;
    keep.add(outgoingItemId);
    keep.add(incomingItemId);
  }
  for (const run of continuousVideoAudioGroups(state.items, state.transitions)) {
    if (run.some((item) => keep.has(item.id))) for (const item of run) keep.add(item.id);
  }
  return state.items.filter((item) => keep.has(item.id));
}
