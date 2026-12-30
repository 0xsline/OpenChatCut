import type { TimelineFrameWindow } from '../components/timeline/timelineUtil';
import type { CaptionPageIdentity } from './captionPages';

/** Cue blocks are never drawn narrower than this. */
export const MIN_CUE_PX = 18;
/** Minimum-width blocks of one lane starting in the same slot cover each other
 *  almost entirely, so only the last one, painted on top, is drawn. */
const SLOT_PX = 3;

type Cue = Pick<CaptionPageIdentity, 'laneId'> & { page: Pick<CaptionPageIdentity['page'], 'start' | 'end'> };

/** Indexes of the cues worth drawing: inside the visible window, and not stacked
 *  under another one when a long timeline is zoomed far out. Slots are fixed on
 *  the timeline, so scrolling never changes which cues are picked. */
export function visibleCaptionCues(
  cues: ReadonlyArray<Cue>,
  fps: number,
  px: number,
  window?: TimelineFrameWindow,
): Set<number> {
  const drawn = new Set<number>();
  const lastSlot = new Map<string, { slot: number; index: number }>();
  cues.forEach(({ laneId, page }, index) => {
    const from = page.start * fps / 1000;
    const to = Math.max(from + MIN_CUE_PX / px, page.end * fps / 1000);
    if (window && (page.end - page.start) * fps / 1000 * px <= MIN_CUE_PX) {
      const slot = Math.floor(from * px / SLOT_PX);
      const covered = lastSlot.get(laneId);
      if (covered?.slot === slot) drawn.delete(covered.index);
      lastSlot.set(laneId, { slot, index });
    }
    if (window && (to < window.startFrame || from > window.endFrame)) return;
    drawn.add(index);
  });
  return drawn;
}
