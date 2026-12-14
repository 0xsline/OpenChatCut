// Runnable check: `npx tsx src/agent/tools/frames-tool.verify.ts`.
import assert from 'node:assert/strict';
import { sourceWindowForTimelineRange } from '../../editor/sourceLimit';
import type { AgentContext } from '../context';
import { execFramesTool, constrainSourceFrameArgs, explicitSourceTimesMs, renderStillBudgetMs } from './frames-tool';
import { FRAMES_TOOL_SCHEMAS } from './schemas/frames-tool';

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

const clip = { id: 'placed', src: '/media/uploads/test.mp4', srcInFrame: 30, durationInFrames: 45, playbackRate: 2 };
const timeline = { id: 't1', name: 'draft', fps: 30, items: [clip] };
const ctx = {
  getDoc: () => ({ timelines: [timeline], assets: [
    { id: 'asset', name: 'video', kind: 'video', src: clip.src, durationInFrames: 300 },
    { id: 'music', name: 'audio', kind: 'audio', src: '/media/uploads/song.wav', durationInFrames: 300 },
    { id: 'remote', name: 'external', kind: 'video', src: 'https://example.org/remote.mp4', durationInFrames: 300 },
  ] }),
  getState: () => timeline,
} as unknown as AgentContext;

const originalFetch = globalThis.fetch;
const posts: Record<string, unknown>[] = [];
globalThis.fetch = async (url, init) => {
  assert.equal(url, '/api/codex/media');
  posts.push(JSON.parse(String(init?.body)));
  return Response.json({ audioDurationSeconds: 3 });
};
try {
  const listen = async (args: Record<string, unknown>) => await execFramesTool('view_asset_frames',
    { codexMediaTicket: 'one-call', ...args }, ctx) as Record<string, unknown>;
  await listen({ itemId: 'placed', src: '/media/uploads/unrelated.wav' });
  assert.deepEqual(posts[0], { key: 'one-call', src: clip.src, kind: 'video', lowerMs: 1000, upperMs: 4000 });
  await listen({ assetId: 'music' });
  assert.deepEqual(posts[1], { key: 'one-call', src: '/media/uploads/song.wav', kind: 'audio', lowerMs: 0, upperMs: 10000 });
  assert.ok((await listen({ assetId: 'remote' })).error);
  assert.ok((await listen({ assetId: 'music', itemId: 'placed' })).error);
  assert.ok((await listen({ assetId: 'music', codexMediaTicket: undefined })).error);
  assert.equal(posts.length, 2);
  const draft = { ...timeline, items: [{ ...clip, kind: 'video', startFrame: 0, durationInFrames: 90 }] };
  const draftContext = {
    getDoc: () => ({ timelines: [{ ...timeline, items: [] }], activeTimelineId: 't1', assets: [] }),
    getState: () => draft,
  } as unknown as AgentContext;
  await execFramesTool('view_timeline_frames', { codexMediaTicket: 'draft', timelineId: 't1' }, draftContext);
  await execFramesTool('view_timeline_frames', { codexMediaTicket: 'draft', timelineId: 'active' }, draftContext);
  assert.deepEqual(posts[3], posts[2]);
  assert.equal(posts[2]?.upperMs, 3000, 'measure the live draft instead of the previous empty root');
  assert.deepEqual((posts[2]!.project as { timelines: { items: unknown[] }[] }).timelines[0].items, draft.items);
} finally {
  globalThis.fetch = originalFetch;
}
