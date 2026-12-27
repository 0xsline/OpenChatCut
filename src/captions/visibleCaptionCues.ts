import type { TimelineFrameWindow } from '../components/timeline/timelineUtil';

/** Cue blocks are never drawn narrower than this, so closer cues would hide each other. */
export const MIN_CUE_PX = 18;

/** Indexes of the cues worth drawing: inside the visible window, and not stacked
 *  under the previous one when a long timeline is zoomed out. */
export function visibleCaptionCues(
  cues: ReadonlyArray<{ start: number; end: number }>,
  fps: number,
  px: number,
  window?: TimelineFrameWindow,
): Set<number> {
  const drawn = new Set<number>();
  let last = -Infinity;
  cues.forEach((cue, index) => {
    const from = cue.start * fps / 1000;
    const to = Math.max(from + MIN_CUE_PX / px, cue.end * fps / 1000);
    if (window && (to < window.startFrame || from > window.endFrame)) return;
    if (window && from * px >= last && from * px - last < MIN_CUE_PX) return;
    drawn.add(index);
    last = from * px;
  });
  return drawn;
}
