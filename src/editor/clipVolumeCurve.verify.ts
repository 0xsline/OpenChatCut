import assert from 'node:assert/strict';
import { withClipVolume } from './reducerClipActions';
import type { TimelineItem } from './types';

const item = (volume?: number[]) => ({
  id: 'a', kind: 'audio', track: 'A1', startFrame: 0, durationInFrames: 90,
  ...(volume ? { keyframes: { volume: volume.map((value, i) => ({ frame: i * 30, value })) } } : {}),
}) as unknown as TimelineItem;

// No curve: a plain level.
assert.equal(withClipVolume(item(), 0.5).volume, 0.5);

// A curve overrides item.volume, so it is scaled: the peak lands on the new
// level and the shape (a duck to half the peak) is kept.
const scaled = withClipVolume(item([1, 0.5, 1]), 0.6);
assert.deepEqual(scaled.keyframes?.volume?.map((kf) => kf.value), [0.6, 0.3, 0.6]);
assert.equal(scaled.volume, 0.6);

// Scaling up is clamped at the reducer's 2x ceiling.
assert.deepEqual(withClipVolume(item([0.5, 1.5]), 2).keyframes?.volume?.map((kf) => kf.value), [2 / 3, 2]);

const muted = withClipVolume(scaled, 0);
assert.deepEqual(muted.keyframes?.volume?.map((kf) => kf.value), [0, 0, 0]);
const raised = withClipVolume(muted, 0.75);
assert.deepEqual(raised.keyframes?.volume?.map((kf) => [kf.frame, kf.value]), [[0, 0.75], [30, 0.75], [60, 0.75]]);

console.log('clipVolumeCurve.verify: the volume slider scales a clip volume curve');
