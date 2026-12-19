import type { AtomicAction } from '../../editor/reducerActions';
import type { MediaAsset, TimelineItem, TimelineState } from '../../editor/types';
import { sourceSpanForSpeed } from '../../editor/sourceLimit';

/** A baked clip starts at source frame zero. Timeline timing, transform,
 * filters, volume and keyframes remain on the original item identity. */
export function screenActions(state: TimelineState, item: TimelineItem, asset: MediaAsset): AtomicAction[] {
  if (item.kind !== 'video' || !state.items.includes(item) || state.tracks?.[item.track]?.locked ||
    !asset.src || asset.kind !== 'video' || Math.abs(asset.durationInFrames - sourceSpanForSpeed(item)) > Math.max(1, state.fps * 0.05)) return [];
  const next: TimelineItem = {
    ...item, src: asset.src, sourceAssetId: asset.id, sourceFilename: asset.sourceFilename,
    sourceRevision: asset.sourceRevision, sourceContentHash: asset.sourceContentHash,
    originalFilePath: undefined, srcInFrame: 0, width: asset.width, height: asset.height,
    transcriptStale: item.transcript?.length ? true : item.transcriptStale,
  };
  return [
    { type: 'addAsset', asset, durationFps: state.fps },
    { type: 'setFullState', state: { ...state, items: state.items.map(it => it === item ? next : it) } },
  ];
}
