import type { TimelineItem, TimelineState } from './types';

/** Below this size, evaluating the whole timeline per frame is cheap enough. */
export const PREVIEW_WINDOW_MIN_ITEMS = 150;
const STEP_SECONDS = 5;

/** The preview window only moves every few seconds, so clips mount in batches. */
export function previewWindowStep(frame: number, fps: number): number {
  return Math.floor(frame / Math.max(1, Math.round(fps * STEP_SECONDS)));
}

function continues(previous: TimelineItem, next: TimelineItem): boolean {
  return previous.kind === 'video' && next.kind === 'video' && !!previous.src && previous.src === next.src
    && previous.startFrame + previous.durationInFrames === next.startFrame;
}

/** Items the Player needs around the playhead: one step behind, one ahead.
 *  A continuous same-source run is kept whole, because its shared media element
 *  is keyed by the first clip and would restart if the run were cut short.
 *  Transition partners stay too: transitions look their clips up by id. So does
 *  the selected clip, whose preview status is reported wherever the playhead is. */
export function previewWindowItems(
  state: Pick<TimelineState, 'items' | 'transitions' | 'fps'>,
  step: number,
  selectedItemId?: string | null,
): TimelineItem[] {
  if (state.items.length < PREVIEW_WINDOW_MIN_ITEMS) return state.items;
  const size = Math.max(1, Math.round(state.fps * STEP_SECONDS));
  const from = (step - 1) * size;
  const to = (step + 2) * size;
  const keep = new Set<string>();
  if (selectedItemId) keep.add(selectedItemId);
  for (const transition of state.transitions ?? []) {
    keep.add(transition.outgoingItemId);
    keep.add(transition.incomingItemId);
  }
  const byTrack = new Map<string, TimelineItem[]>();
  for (const item of state.items) {
    const lane = byTrack.get(item.track);
    if (lane) lane.push(item);
    else byTrack.set(item.track, [item]);
  }
  for (const lane of byTrack.values()) {
    lane.sort((a, b) => a.startFrame - b.startFrame);
    let run: TimelineItem[] = [];
    const flush = (): void => {
      if (run.some((item) => item.startFrame < to && item.startFrame + item.durationInFrames > from)) {
        for (const item of run) keep.add(item.id);
      }
    };
    for (const item of lane) {
      if (run.length && !continues(run[run.length - 1]!, item)) { flush(); run = []; }
      run.push(item);
    }
    flush();
  }
  return state.items.filter((item) => keep.has(item.id));
}
