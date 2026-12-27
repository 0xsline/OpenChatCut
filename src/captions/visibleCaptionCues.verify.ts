import assert from 'node:assert/strict';
import { visibleCaptionCues } from './visibleCaptionCues';

const cues = Array.from({ length: 3000 }, (_, i) => ({ start: i * 2400, end: i * 2400 + 2000 }));
// Without a window every cue is drawn, as before.
assert.equal(visibleCaptionCues(cues, 30, 1.2).size, 3000);
// Zoomed in: only the visible cues, all of them.
assert.deepEqual([...visibleCaptionCues(cues, 30, 1.2, { startFrame: 720, endFrame: 935 })], [10, 11, 12]);
// Two hours in one viewport: bounded by the width, never stacked.
assert.ok(visibleCaptionCues(cues, 30, 0.02, { startFrame: 0, endFrame: 216_000 }).size <= 240);
// Overlapping lanes sort by start; a cue starting earlier than the last drawn one is kept.
assert.equal(visibleCaptionCues([{ start: 5000, end: 6000 }, { start: 0, end: 1000 }], 30, 1, { startFrame: 0, endFrame: 900 }).size, 2);
console.log('caption cues: window and zoomed-out density passed');
