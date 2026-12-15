import assert from 'node:assert/strict';
import type { AgentContext } from '../context';
import type { TrackObjectsApiResponse } from '../../../shared/object-tracking';
import { OBJECT_TRACKING_TOOL_NAMES, OBJECT_TRACKING_TOOL_SCHEMAS } from './schemas/object-tracking';
import { execObjectTrackingTool } from './object-tracking-tools';
import { routedToolNames } from '../tool-routing';

assert(OBJECT_TRACKING_TOOL_NAMES.has('track_objects'));
assert.equal(OBJECT_TRACKING_TOOL_SCHEMAS[0]?.name, 'track_objects');
assert(routedToolNames('锁定对象并跟踪人物', false).has('track_objects'));
assert(routedToolNames('object tracking for the red car', false).has('track_objects'));

const videoItem = {
  id: 'item_video',
  track: 'v1',
  startFrame: 100,
  durationInFrames: 90,
  name: 'trimmed video',
  kind: 'video' as const,
  src: '/media/uploads/source.mp4',
  srcInFrame: 30,
  playbackRate: 1,
  width: 1920,
  height: 1080,
  zoom: {
    reframeCurve: {
      version: 1 as const,
      timebase: 'effect-frame' as const,
      coordinateSpace: 'composition-normalized' as const,
      keyframes: [{ frame: 5, focalPointX: 0.5, focalPointY: 0.5, magnification: 1 }],
    },
  },
};
const imageItem = {
  id: 'item_image',
  track: 'v1',
  startFrame: 0,
  durationInFrames: 30,
  name: 'still image',
  kind: 'image' as const,
  src: '/media/uploads/pic.png',
};
const state = {
  fps: 30,
  width: 720,
  height: 1280,
  items: [videoItem, imageItem],
  selectedId: null,
  tracks: { v1: { kind: 'video' as const } },
  trackOrder: ['v1'],
};
const doc = {
  assets: [
    {
      id: 'asset_video', name: 'source.mp4', kind: 'video' as const, src: videoItem.src,
      durationInFrames: 600, width: 1920, height: 1080,
    },
    {
      id: 'asset_image', name: 'pic.png', kind: 'image' as const, src: imageItem.src,
      durationInFrames: 30, width: 800, height: 600,
    },
  ],
};
const calls: Array<{ kind: string; id?: string; frame?: number; x?: number; y?: number; mag?: number }> = [];
const ctx = {
  getState: () => state,
  getDoc: () => doc,
  commands: {
    setReframeKeyframe: (id: string, frame: number, focalPointX: number, focalPointY: number, magnification: number) => {
      calls.push({ kind: 'set', id, frame, x: focalPointX, y: focalPointY, mag: magnification });
    },
    removeReframeKeyframe: (id: string, frame: number) => {
      calls.push({ kind: 'remove', id, frame });
    },
  },
  templates: [],
  audio: [],
  getCreativeMode: () => null,
} as unknown as AgentContext;

type ToolResult = Record<string, unknown>;

// ── Input validation (no network) ───────────────────────────────────────────
{
  const missingTarget = await execObjectTrackingTool('track_objects', { prompt: 'person' }, ctx) as ToolResult;
  assert.match(String(missingTarget.error), /assetId and\/or itemId/);
  const missingPrompt = await execObjectTrackingTool('track_objects', { assetId: 'asset_video' }, ctx) as ToolResult;
  assert.match(String(missingPrompt.error), /prompt, points, or boxes/);
  const badPoint = await execObjectTrackingTool('track_objects', {
    assetId: 'asset_video', points: [{ x: 1.5, y: 0.2 }],
  }, ctx) as ToolResult;
  assert.match(String(badPoint.error), /normalized/);
  const imageTrack = await execObjectTrackingTool('track_objects', {
    assetId: 'asset_image', mode: 'track', prompt: 'person',
  }, ctx) as ToolResult;
  assert.match(String(imageTrack.error), /still images/);
  const reframeWithoutItem = await execObjectTrackingTool('track_objects', {
    assetId: 'asset_video', prompt: 'person', applyReframe: true,
  }, ctx) as ToolResult;
  assert.match(String(reframeWithoutItem.error), /requires itemId/);
  const badSmooth = await execObjectTrackingTool('track_objects', {
    itemId: 'item_video', prompt: 'person', applyReframe: true, smooth: 1.5,
  }, ctx) as ToolResult;
  assert.match(String(badSmooth.error), /smooth/);
  const unknown = await execObjectTrackingTool('not_track_objects', {}, ctx) as ToolResult;
  assert.match(String(unknown.error), /unknown tool/);
}

const baseResponse: TrackObjectsApiResponse = {
  ok: true,
  trackId: 'sam31-0123456789abcdef',
  assetRevision: 'file-abc',
  src: '/media/uploads/source.mp4',
  resolvedMode: 'track',
  endpoint: 'fal-ai/sam-3-1/video-rle',
  cached: false,
  source: { width: 1920, height: 1080, durationSec: 20, fps: 30 },
  analyzed: { width: 960, height: 540, timeStart: 1, timeEnd: 4, sampledFps: 4, frameCount: 12 },
  prompt: 'person',
  samples: [
    {
      time: 1,
      boxes: [
        { objectId: 1, x: 0.2, y: 0.4, w: 0.2, h: 0.2 },
        { objectId: 2, x: 0.8, y: 0.8, w: 0.1, h: 0.1 },
      ],
    },
    { time: 1.5, boxes: [{ objectId: 1, x: 0.4, y: 0.4, w: 0.2, h: 0.2 }] },
    { time: 2, boxes: [{ objectId: 1, x: 0.6, y: 0.4, w: 0.2, h: 0.2 }] },
  ],
  objects: [
    { objectId: 1, frames: 3, firstTime: 1, lastTime: 2 },
    { objectId: 2, frames: 1, firstTime: 1, lastTime: 1 },
  ],
  notes: ['Prompt points/boxes refer to the first analyzed frame (timeStart).'],
};

let lastBody: Record<string, unknown> | null = null;
let responseMode: 'track' | 'missing-key' = 'track';
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  assert.equal(String(input), '/api/track-objects');
  lastBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
  if (responseMode === 'missing-key') {
    return Response.json({
      error: 'Fal is not configured: set FAL_KEY in Settings → Agent models (or .env.local) and restart. track_objects runs Meta SAM 3.1 through fal.',
      code: 'FAL_KEY_MISSING',
    }, { status: 400 });
  }
  return Response.json(baseResponse);
}) as typeof fetch;

try {
  // ── Default range from item, prompt mapping, reframe application ──────────
  const result = await execObjectTrackingTool('track_objects', {
    itemId: 'item_video',
    prompt: 'person',
    points: [{ x: '0.5', y: 0.5, label: 1, objectId: 1 }],
    boxes: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, objectId: 1 }],
    sampleFps: 4,
    applyReframe: true,
    smooth: 0,
  }, ctx) as ToolResult;
  assert.equal(result.ok, true);
  assert.equal(result.trackId, baseResponse.trackId);
  assert.equal(result.assetId, 'asset_video');
  assert.equal(result.itemId, 'item_video');
  assert.equal(result.mode, 'track');
  assert.equal(result.objectCount, 2);
  assert.equal((result.samples as unknown[]).length, 3);
  assert.deepEqual(lastBody, {
    src: '/media/uploads/source.mp4',
    prompt: 'person',
    points: [{ x: 0.5, y: 0.5, label: 1, objectId: 1 }],
    boxes: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, objectId: 1 }],
    // itemId without a range → the clip's source window: frame 30..120 at 30fps.
    timeStart: 1,
    timeEnd: 4,
    sampleFps: 4,
  });
  const reframe = result.reframe as Record<string, unknown>;
  assert.equal(reframe.applied, true);
  assert.equal(reframe.objectId, 1, 'defaults to the most persistent tracked object');
  assert.equal(reframe.keyframeCount, 3);
  assert.equal(reframe.firstFrame, 0);
  assert.equal(reframe.lastFrame, 30);
  assert.equal(reframe.replacedKeyframes, 1);
  const expectedMag = (1920 / 1080) / (720 / 1280);
  assert(Math.abs(Number(reframe.magnification) - expectedMag) < 0.001);
  assert.deepEqual(calls[0], { kind: 'remove', id: 'item_video', frame: 5 });
  const setCalls = calls.filter((call) => call.kind === 'set');
  assert.deepEqual(setCalls.map((call) => call.frame), [0, 15, 30]);
  const expectedCenters = [[0.3, 0.5], [0.5, 0.5], [0.7, 0.5]];
  setCalls.forEach((call, index) => {
    assert(Math.abs(Number(call.x) - expectedCenters[index]![0]!) < 1e-9);
    assert(Math.abs(Number(call.y) - expectedCenters[index]![1]!) < 1e-9);
  });
  assert(setCalls.every((call) => Math.abs(Number(call.mag) - expectedMag) < 0.001));

  // ── Explicit objectId selection ────────────────────────────────────────────
  calls.length = 0;
  const second = await execObjectTrackingTool('track_objects', {
    itemId: 'item_video', prompt: 'person', applyReframe: true, objectId: 2, smooth: 0,
  }, ctx) as ToolResult;
  const secondReframe = second.reframe as Record<string, unknown>;
  assert.equal(secondReframe.applied, true);
  assert.equal(secondReframe.objectId, 2);
  assert.equal(secondReframe.keyframeCount, 1);
  assert(Math.abs(Number(calls.filter((call) => call.kind === 'set')[0]?.x) - 0.85) < 1e-9);
  assert(Math.abs(Number(calls.filter((call) => call.kind === 'set')[0]?.y) - 0.85) < 1e-9);

  // ── Missing FAL key error from the route is surfaced with a hint ───────────
  responseMode = 'missing-key';
  const failed = await execObjectTrackingTool('track_objects', {
    itemId: 'item_video', prompt: 'person',
  }, ctx) as ToolResult;
  assert.match(String(failed.error), /FAL_KEY/);
  assert.equal(failed.code, 'FAL_KEY_MISSING');
  assert.match(String(failed.hint), /Fal API key/);
  assert.equal(failed.ok, undefined);

  console.log('object-tracking-tools.verify: ok (schema, validation, body, reframe keyframes, key error)');
} finally {
  globalThis.fetch = originalFetch;
}
