import assert from 'node:assert/strict';
import type { TimelineItem } from './types';
import { continuousAudioPlayerRuns, continuousVideoAudioGroups } from './transitionAudio';
import { previewTransitionType } from './transitionPreview';

assert.equal(previewTransitionType('cross-dissolve'), 'cross-dissolve');
assert.equal(previewTransitionType('clean-line-wipe'), 'soft-wipe');
assert.equal(previewTransitionType('impact-shake'), 'whip-pan');
assert.equal(previewTransitionType('page-curl'), 'soft-wipe');
assert.equal(previewTransitionType('custom-shader'), 'cross-dissolve');

const outgoing = { id: 'out', kind: 'video', track: 'v1', src: '/x.mp4', startFrame: 0, durationInFrames: 30, srcInFrame: 0 } as unknown as TimelineItem;
const incoming = { id: 'in', kind: 'video', track: 'v1', src: '/x.mp4', startFrame: 30, durationInFrames: 30, srcInFrame: 30 } as unknown as TimelineItem;
assert.deepEqual(continuousVideoAudioGroups([incoming, outgoing]).map((group) => group.map((item) => item.id)), [['out', 'in']]);
assert.deepEqual(continuousVideoAudioGroups([outgoing, { ...incoming, srcInFrame: 31 }]), []);
assert.deepEqual(continuousVideoAudioGroups([outgoing, incoming], [{
  type: 'audio-cross-fade', outgoingItemId: 'out', incomingItemId: 'in', durationInFrames: 5,
}] as never), []);

// A short muted piece between two cuts of the same recording: the picture keeps
// one shared run, the sound gets one player per volume stretch and none while
// muted (one shared player only muted on frames the preview drew inside it).
const muted = { id: 'mute', kind: 'video', track: 'v1', src: '/x.mp4', startFrame: 60, durationInFrames: 11, srcInFrame: 60, volume: 0 } as unknown as TimelineItem;
const after = { id: 'after', kind: 'video', track: 'v1', src: '/x.mp4', startFrame: 71, durationInFrames: 30, srcInFrame: 71, volume: 1 } as unknown as TimelineItem;
const run = continuousVideoAudioGroups([outgoing, incoming, muted, after]);
assert.deepEqual(run.map((group) => group.map((item) => item.id)), [['out', 'in', 'mute', 'after']],
  'a volume change keeps the shared picture run');
assert.deepEqual(continuousAudioPlayerRuns(run[0]!).map((group) => group.map((item) => item.id)), [['out', 'in'], ['after']],
  'the muted piece gets no audio player and the next stretch starts its own');
const keyframed = { ...muted, keyframes: { volume: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] } } as unknown as TimelineItem;
assert.equal(continuousAudioPlayerRuns([outgoing, keyframed]).length, 2, 'a volume curve still plays');

console.log('transitionPreview.verify: ok');
