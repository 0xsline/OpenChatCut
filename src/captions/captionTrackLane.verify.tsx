import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TimelineState } from '../editor/types';
import { CaptionTrackLane } from './CaptionTrackLane';
import { newManualCaptions, newManualEntry } from './manualCaptions';
import type { CaptionsData } from './types';

// Two hours of manual cues, one every 2.4 s.
const words = Array.from({ length: 3000 }, (_, i) => ({ id: `cue_${i}`, text: `cue ${i}`, start: i * 2400, end: i * 2400 + 2000 }));
const entry = { ...newManualEntry(1), words };
const captions: CaptionsData = { ...newManualCaptions(), sourceEntries: [entry] };
const state: TimelineState = { items: [], fps: 30, width: 1920, height: 1080, tracks: { C1: { kind: 'caption', captions } }, trackOrder: ['C1'] } as unknown as TimelineState;
const noop = (): void => {};
const drawn = (props: Partial<Parameters<typeof CaptionTrackLane>[0]>): string[] => renderToStaticMarkup(
  <CaptionTrackLane state={state} captions={captions} trackId="C1" playheadFrame={0} px={1.2} rowHeight={48}
    hidden={false} locked={false} snapping={false} trackFromClientY={() => 'C1'}
    onUpdate={noop} onMove={noop} onDelete={noop} {...props} />,
).match(/title="cue \d+"/g) ?? [];

const all = drawn({}).length;
assert.equal(all, 3000, 'without a window the lane draws every cue');
const near = drawn({ visibleWindow: { startFrame: 0, endFrame: 1500 } });
assert.ok(near.length >= 20 && near.length <= 25, `${near.length} cues drawn for a 50 s window`);
const selected = drawn({
  visibleWindow: { startFrame: 0, endFrame: 1500 },
  selectedCaptions: [{ trackId: 'C1', kind: 'manual', laneId: entry.id, cueId: 'cue_2000' }],
});
assert.ok(selected.includes('title="cue 2000"'), 'the selected cue stays mounted outside the window');
console.log('caption track lane: windowed cues and mounted selection passed');
