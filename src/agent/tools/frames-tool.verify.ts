// Runnable check: `npx tsx src/agent/tools/frames-tool.verify.ts`.
import assert from 'node:assert/strict';
import { sourceWindowForTimelineRange } from '../../editor/sourceLimit';
import { constrainSourceFrameArgs, explicitSourceTimesMs, renderStillBudgetMs } from './frames-tool';
import { pickFrames } from './frames-pick';
import { FRAMES_TOOL_SCHEMAS } from './schemas/frames-tool';

assert.deepEqual(
  pickFrames({ fromSeconds: 1, toSeconds: 16 / 15, count: 4 }, 90, 15, 4),
  [15],
  'the last midpoint of a one-frame window cannot cross a cut',
);

const window = sourceWindowForTimelineRange(
  { srcInFrame: 10, playbackRate: 2 },
  0,
  15,
);
assert.deepEqual(window, { startFrame: 10, endFrame: 40 });
assert.deepEqual(
  constrainSourceFrameArgs({ frames: [0, 20, 99] }, window, 30).frames,
  [10, 20, 39],
  'source-frame requests are clamped to the speed/trim-aware visible window',
);
assert.deepEqual(
  constrainSourceFrameArgs({ seconds: [0, 1, 2] }, window, 30).seconds,
  [10 / 30, 1, 39 / 30],
  'source seconds stay source coordinates rather than timeline-local coordinates',
);
const ranged = constrainSourceFrameArgs({}, window, 30);
assert.equal(ranged.fromSeconds, 10 / 30);
assert.equal(ranged.toSeconds, 40 / 30);
assert.deepEqual(
  explicitSourceTimesMs({ seconds: [0, 1, 2, 3, 4, 5, 6, 7, 8, Number.NaN] }, 30),
  [0, 1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000],
  'every renderer enforces the eight-frame context budget for explicit coordinates',
);

const timelineSchema = FRAMES_TOOL_SCHEMAS.find((schema) => schema.name === 'view_timeline_frames')!;
const assetSchema = FRAMES_TOOL_SCHEMAS.find((schema) => schema.name === 'view_asset_frames')!;
assert.match(timelineSchema.description ?? '', /ABSOLUTE TIMELINE/);
assert.match(assetSchema.description ?? '', /SOURCE-MEDIA/);
assert.ok('itemId' in (assetSchema.input_schema.properties ?? {}));
const sourceTimesSchema = assetSchema.input_schema.properties?.sourceTimesMs as { maxItems?: number };
assert.equal(sourceTimesSchema.maxItems, 8);

// Still renders are bounded so a composition that never settles returns an error.
assert.equal(renderStillBudgetMs(1), 75_000);
assert.ok(renderStillBudgetMs(8) > renderStillBudgetMs(1), 'more frames get more time');
assert.equal(renderStillBudgetMs(100), 240_000, 'the budget is capped');

console.log('frames-tool.verify: explicit coordinate spaces and visible source-window clamping ok');

import { framePage, finishFramePage, overviewFrames } from './frame-sampling';
import { projectServerRunToolResult } from '../serverRunToolResult';
import { execFramesTool } from './frames-tool';

assert.equal(framePage({}, 30, 0, 1800, 6), undefined, 'legacy path unchanged');
for (const fps of [1, 5, 29.97, 60]) {
  let fromSeconds = 0;
  const seen: number[] = [];
  do {
    const page = framePage({ fps, fromSeconds }, 30, 0, 1800, 6)!;
    seen.push(...page.times);
    if (page.nextStart === undefined) break;
    assert(page.nextStart > fromSeconds);
    fromSeconds = page.nextStart;
  } while (fromSeconds < 60);
  assert.deepEqual(seen, Array.from({ length: Math.ceil(60 * fps) }, (_, i) => Math.round(i * 1000 / fps)));
}
for (const invalid of [{ fps: 0 }, { fps: 61 }, { resolution: 1025 }, { layout: 'all' },
  { fps: 5, count: 4 }, { fps: 5, cuts: true }, { fps: 1, fromSeconds: 6 }]) {
  assert.throws(() => framePage(invalid, 30, 0, 180, 4));
}
const cutPage = framePage({ cuts: true }, 30, 0, 180, 4, [29, 30, 59, 60])!;
assert.deepEqual(cutPage.frames, [29, 30, 59, 60]);
const dense = framePage({ fps: 5 }, 30, 30, 180, 6)!;
assert.equal(dense.nextStart, 2.6);
const bounded = finishFramePage({
  __images: dense.frames.map(frame => ({ frame, base64: 'a'.repeat(120000) })),
  frames: dense.frames, sourceTimesMs: dense.times, layout: 'individual', note: '',
}, dense, 30);
assert('nextStart' in bounded);
assert.equal(bounded.nextStart, 2.2);
assert.equal(bounded.__images.length, 6);
assert.strictEqual(projectServerRunToolResult(bounded), bounded);

const fetchBeforeFrames = globalThis.fetch;
try {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/extract-frames');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.resolution, 420);
    assert.equal(body.individual, true);
    assert.deepEqual(body.sourceTimesMs, [1000, 1250, 1500, 1750]);
    return Response.json({ samples: [{ timeMs: 1000, base64: 'eA==' }, { timeMs: 1500, base64: 'eQ==' }] });
  };
  const state = { fps: 30, items: [], tracks: [] };
  const doc = { activeTimelineId: 't', timelines: [{ ...state, id: 't' }], assets: [
    { id: 'a', kind: 'video', src: '/media/uploads/a.mp4', durationInFrames: 180 },
  ] };
  const result = await execFramesTool('view_asset_frames',
    { assetId: 'a', fps: 4, fromSeconds: 1, toSeconds: 2, resolution: 420 },
    { getDoc: () => doc, getState: () => state } as unknown as Parameters<typeof execFramesTool>[2]) as Record<string, unknown>;
  assert.deepEqual(result.frameTimesMs, [1000, 1500]);
  assert.equal(result.missingCount, 2);
  const requests: Record<string, unknown>[] = [];
  globalThis.fetch = async (_, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ base64: 'eA==', sampleCount: 1, sourceTimesMs: [500] });
  };
  for (const extra of [{}, { count: 6 }, { seconds: [0, 1] }]) {
    await execFramesTool('view_asset_frames', { assetId: 'a', ...extra },
      { getDoc: () => doc, getState: () => state } as unknown as Parameters<typeof execFramesTool>[2]);
  }
  assert.deepEqual(requests.map(r => r.adaptive), [true, undefined, undefined]);
  assert.deepEqual(requests.map(r => r.count), [6, 6, undefined]);
  assert.deepEqual(requests[2]!.sourceTimesMs, [0, 1000]);
} finally {
  globalThis.fetch = fetchBeforeFrames;
}

import type { TimelineState } from '../../editor/types';
import { frameFocus } from '../../../shared/frame-focus';
const focused = { focus: [0.2, 0.3, 0.6, 0.7] };
assert.equal(framePage(focused, 30, 0, 90, 1)?.resolution, 1024);
assert.throws(() => framePage({ ...focused, layout: 'contact_sheet' }, 30, 0, 90, 1));
for (const bad of [[], [0, 0, 0, 1], [0.8, 0, 0.4, 1], [NaN, 0, 1, 1], ['0', 0, 1, 1]]) {
  assert.throws(() => frameFocus(bad));
}
const layered = { fps: 20, items: [
  { kind: 'video', startFrame: 0, durationInFrames: 60, track: 'V1' },
  { kind: 'video', startFrame: 60, durationInFrames: 180, track: 'V1' },
  { kind: 'text', startFrame: 20, durationInFrames: 180, track: 'V2' },
] } as TimelineState;
assert.deepEqual(overviewFrames({}, layered, 240, 4), [25, 30, 65, 90, 150, 210]);
assert.deepEqual(overviewFrames({ frames: [59, 60, 239] }, layered, 240, 4), [59,60,239]);
assert.deepEqual(overviewFrames({ count: 2 }, layered, 240, 4), [60,180]);
