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

assert.ok(previewWindowItems({ items: cut, fps }, 3).every((item) => item.id.startsWith('r')), 'the next run of the same source is not kept');

// One recording with its silences cut out: clips touch but the source jumps, so each stands alone.
const jumpCuts = Array.from({ length: 1000 }, (_, i) => clip(`j${i}`, 'V1', i * 150, 150, 'x', i * 200));
assert.ok(previewWindowItems({ items: jumpCuts, fps }, 50).length <= 5);

// A transition on every cut: both clips of the nearby ones stay, the others do not.
const transitions = long.slice(1).map((item, i) => ({ id: `t${i}`, trackId: 'V1', type: 'cross-dissolve' as const, durationInFrames: 12, outgoingItemId: long[i]!.id, incomingItemId: item.id }));
const dissolves = previewWindowItems({ items: long, fps, transitions }, 100).map((item) => item.id);
assert.deepEqual(dissolves, ['c98', 'c99', 'c100', 'c101', 'c102']);
// The selected clip stays: its effect status is shown away from the playhead.
assert.ok(previewWindowItems({ items: long, fps }, 0, 'c900').some((item) => item.id === 'c900'));
// So does the clip it dissolves into, which the transition looks up by id.
assert.ok(previewWindowItems({ items: long, fps, transitions }, 0, 'c900').some((item) => item.id === 'c901'));
// An audio transition splits a continuous run: the far half is not kept.
const crossfade = [{ id: 'x', trackId: 'V1', type: 'audio-cross-fade' as const, durationInFrames: 12, outgoingItemId: 'r99', incomingItemId: 'r100' }];
assert.equal(previewWindowItems({ items: run, fps, transitions: crossfade }, 3).length, 100);
// The window applies from 150 clips on.
assert.equal(previewWindowItems({ items: long.slice(0, 149), fps }, 0).length, 149);
assert.ok(previewWindowItems({ items: long.slice(0, 150), fps }, 0).length <= 5);
console.log('preview window: visible clips, stable runs, jump cuts, transition partners, selection passed');
