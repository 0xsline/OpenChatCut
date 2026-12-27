import assert from 'node:assert/strict';
import type { TimelineItem } from './types';
import { continuousVideoAudioGroups } from './transitionAudio';
import { previewWindowItems, previewWindowStep } from './previewWindow';

const clip = (id: string, track: string, startFrame: number, durationInFrames: number, src: string, srcInFrame = startFrame): TimelineItem => ({
  id, track, startFrame, durationInFrames, src, srcInFrame, name: id, kind: 'video',
});
const fps = 30;

// Short projects are untouched (same reference, so nothing re-renders).
const small = [clip('a', 'V1', 0, 30, 'x')];
assert.equal(previewWindowItems({ items: small, fps }, 0), small);

// 2 h alternating between two sources: every frame keeps all the clips it shows, plus one second ahead.
const long = Array.from({ length: 1440 }, (_, i) => clip(`c${i}`, 'V1', i * 150, 150, i % 2 ? 'x' : 'y'));
for (let frame = 0; frame < 216_000; frame += 997) {
  const kept = new Set(previewWindowItems({ items: long, fps }, previewWindowStep(frame, fps)).map((item) => item.id));
  for (const item of long) {
    if (item.startFrame <= frame + fps && item.startFrame + item.durationInFrames > frame) assert.ok(kept.has(item.id), `${item.id} missing at ${frame}`);
  }
  assert.ok(kept.size <= 5, `${kept.size} clips kept at ${frame}`);
}

// A continuous run keeps the same members at every step: its shared audio player must not restart.
const run = Array.from({ length: 200 }, (_, i) => clip(`r${i}`, 'V1', i * 150, 150, 'x'));
const cut = [...run, ...Array.from({ length: 200 }, (_, i) => clip(`s${i}`, 'V1', 30_000 + i * 150, 150, 'x', 40_000 + i * 150))];
const groupKey = (step: number, id: string): string | undefined => continuousVideoAudioGroups(previewWindowItems({ items: cut, fps }, step))
  .find((group) => group.some((item) => item.id === id))?.map((item) => item.id).join();
assert.equal(groupKey(3, 'r3'), groupKey(90, 'r90'));

// Transition partners stay available far from the playhead.
const far = previewWindowItems({ items: long, fps, transitions: [{ id: 't', trackId: 'V1', type: 'cross-dissolve', durationInFrames: 12, outgoingItemId: 'c1000', incomingItemId: 'c1001' }] }, 0);
assert.ok(far.some((item) => item.id === 'c1000') && far.some((item) => item.id === 'c1001'));
// So does the selected clip: its effect status is shown away from the playhead.
assert.ok(previewWindowItems({ items: long, fps }, 0, 'c900').some((item) => item.id === 'c900'));
console.log('preview window: visible clips, stable runs, transition partners, selection passed');
