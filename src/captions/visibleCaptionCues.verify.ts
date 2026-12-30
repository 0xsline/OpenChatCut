import assert from 'node:assert/strict';
import { visibleCaptionCues } from './visibleCaptionCues';

const cue = (start: number, end: number, laneId = 'a') => ({ laneId, page: { start, end } });
const cues = Array.from({ length: 3000 }, (_, i) => cue(i * 2400, i * 2400 + 2000));
const DEFAULT_PX = 52 / (12 * 30); // The zoom an empty project opens with at 30 fps.

// Without a window every cue is drawn, as before.
assert.equal(visibleCaptionCues(cues, 30, 1.2).size, 3000);
// Zoomed in: only the visible cues, all of them.
assert.deepEqual([...visibleCaptionCues(cues, 30, 1.2, { startFrame: 720, endFrame: 935 })], [10, 11, 12]);
// At the default zoom, no cue of the window is missing.
const atDefault = [...visibleCaptionCues(cues, 30, DEFAULT_PX, { startFrame: 7200, endFrame: 14_400 })];
assert.deepEqual(atDefault, Array.from({ length: atDefault.length }, (_, i) => atDefault[0]! + i));
assert.ok(atDefault.includes(100) && atDefault.includes(200));
// Two hours in one viewport: bounded by the width.
const far = 1000 / 216_000;
assert.ok(visibleCaptionCues(cues, 30, far, { startFrame: 0, endFrame: 216_000 }).size <= 334);
// Scrolling never changes which cues are picked.
const left = visibleCaptionCues(cues, 30, far, { startFrame: 0, endFrame: 100_000 });
const right = visibleCaptionCues(cues, 30, far, { startFrame: 4_321, endFrame: 104_321 });
for (let i = 100; i < 1300; i++) assert.equal(left.has(i), right.has(i), `cue ${i} changed while scrolling`);
// Cues of two lanes that start together are both drawn, and a long cue is never hidden by a short one.
assert.equal(visibleCaptionCues([cue(0, 4000), cue(0, 2000, 'b')], 30, far, { startFrame: 0, endFrame: 900 }).size, 2);
assert.equal(visibleCaptionCues([cue(0, 100), cue(120, 600_000)], 30, far, { startFrame: 0, endFrame: 900 }).size, 2);
// Of two stacked cues the later one is drawn: it is painted on top, so it is the one that can be clicked.
assert.deepEqual([...visibleCaptionCues([cue(0, 500), cue(600, 1100)], 30, DEFAULT_PX, { startFrame: 0, endFrame: 900 })], [1]);
// A cue is drawn as long as a part of it, or of its minimum width, is in the window, at any frame rate.
assert.deepEqual([...visibleCaptionCues([cue(0, 60_000)], 30, 1.2, { startFrame: 1500, endFrame: 1600 })], [0]);
assert.deepEqual([...visibleCaptionCues([cue(1000, 1100)], 30, 0.5, { startFrame: 60, endFrame: 200 })], [0]);
assert.deepEqual([...visibleCaptionCues([cue(1000, 1100)], 30, 0.5, { startFrame: 67, endFrame: 200 })], []);
assert.deepEqual([...visibleCaptionCues([cue(10_000, 12_000)], 60, 1.2, { startFrame: 590, endFrame: 700 })], [0]);
console.log('caption cues: window, default zoom, stable thinning, lanes passed');
