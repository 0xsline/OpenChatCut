import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { seedKeystore } from '../keystore.ts';
import {
  buildSam31ImageInput,
  buildSam31VideoRleInput,
  normalizeCxcywh,
  normalizeSam31ImageOutput,
  normalizeSam31ObjectFrames,
  requireFalKey,
  resolveSam31ObjectsPayload,
  runSam31ImageDetection,
  runSam31VideoTracking,
  SAM31_IMAGE_ENDPOINT,
  SAM31_VIDEO_RLE_ENDPOINT,
  type FetchLike,
} from '../object-tracking/sam31.ts';
import type { MediaProbeInfo } from '../object-tracking/media.ts';
import {
  ObjectTrackingError,
  executeObjectTracking,
  planObjectTracking,
  validateTrackObjectsBody,
  type ObjectTrackingDeps,
} from '../object-tracking/service.ts';
import { createTrackObjectsHandler } from './object-tracking.ts';

function expectTrackingError(fn: () => unknown, code: string, pattern?: RegExp): void {
  assert.throws(fn, (error: unknown) => {
    assert(error instanceof ObjectTrackingError, `expected ObjectTrackingError, got ${String(error)}`);
    assert.equal(error.code, code);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

// ── 1. Input validation ────────────────────────────────────────────────────
expectTrackingError(() => validateTrackObjectsBody(null), 'INVALID_REQUEST');
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: '   ' }),
  'INVALID_REQUEST',
  /at least one/,
);
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', mode: 'nope', prompt: 'person' }),
  'INVALID_REQUEST',
  /mode/,
);
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', points: [{ x: 1.2, y: 0.5 }] }),
  'INVALID_REQUEST',
  /normalized/,
);
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', boxes: [{ x: 0.9, y: 0.1, w: 0.2, h: 0.1 }] }),
  'INVALID_REQUEST',
  /fit inside/,
);
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: 'person', sampleFps: 60 }),
  'INVALID_REQUEST',
  /sampleFps/,
);
expectTrackingError(
  () => validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: 'person', timeStart: 5, timeEnd: 5 }),
  'INVALID_REQUEST',
  /timeEnd/,
);
const parsed = validateTrackObjectsBody({
  src: ' /media/uploads/a.mp4 ',
  prompt: ' person, cloth ',
  points: [{ x: 0.5, y: 0.25, label: 1, objectId: 2 }],
  boxes: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, objectId: 2 }],
  timeStart: 1,
  timeEnd: 2.5,
  sampleFps: 4,
  detectionThreshold: 0.3,
});
assert.equal(parsed.src, '/media/uploads/a.mp4');
assert.equal(parsed.prompt, 'person, cloth');
assert.equal(parsed.points.length, 1);
assert.equal(parsed.boxes.length, 1);

// ── 2. Request body construction against the fal OpenAPI schema ─────────────
const videoInput = buildSam31VideoRleInput({
  videoUrl: 'https://fal.media/uploaded/clip.mp4',
  width: 1000,
  height: 500,
  prompt: 'person',
  points: [{ x: 0.5, y: 0.25, label: 1, objectId: 2 }],
  boxes: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, objectId: 2 }],
  maxObjects: 8,
  detectionThreshold: 0.25,
});
assert.deepEqual(videoInput, {
  video_url: 'https://fal.media/uploaded/clip.mp4',
  prompt: 'person',
  point_prompts: [{ x: 500, y: 125, label: 1, object_id: 2, frame_index: 0 }],
  box_prompts: [{ x_min: 100, y_min: 100, x_max: 400, y_max: 300, object_id: 2, frame_index: 0 }],
  apply_mask: false,
  return_object_rles: true,
  boundingbox_zip: false,
  max_num_objects: 8,
  detection_threshold: 0.25,
});
assert.throws(
  () => buildSam31VideoRleInput({ videoUrl: 'https://fal.media/x.mp4', width: 100, height: 100, prompt: '' }),
  /needs a text prompt/,
);
const pointOnlyImage = buildSam31ImageInput({
  imageUrl: 'https://fal.media/uploaded/frame.png',
  width: 400,
  height: 200,
  points: [{ x: 0.25, y: 0.75 }],
  maxMasks: 4,
});
assert.deepEqual(pointOnlyImage, {
  image_url: 'https://fal.media/uploaded/frame.png',
  // Must be explicit empty string: fal's omitted default is "wheel".
  prompt: '',
  point_prompts: [{ x: 100, y: 150, label: 1 }],
  box_prompts: [],
  apply_mask: false,
  sync_mode: false,
  output_format: 'png',
  return_multiple_masks: true,
  max_masks: 4,
  include_scores: true,
  include_boxes: true,
});
const imageWithBox = buildSam31ImageInput({
  imageUrl: 'https://fal.media/uploaded/frame.png',
  width: 400,
  height: 200,
  prompt: 'car',
  boxes: [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }],
});
assert.deepEqual(imageWithBox.box_prompts, [{ x_min: 100, y_min: 50, x_max: 300, y_max: 150 }]);

// ── 3. Response normalization ───────────────────────────────────────────────
assert.deepEqual(normalizeCxcywh([0.95, 0.1, 0.2, 0.2]), { x: 0.85, y: 0, w: 0.15, h: 0.2 });
assert.equal(normalizeCxcywh([0.5, 0.5, 0, 0.2]), null);
assert.equal(normalizeCxcywh(['x', 0.5, 0.2, 0.2]), null);
const normalized = normalizeSam31ObjectFrames(
  [
    [
      { object_id: 3, box: [0.5, 0.5, 0.2, 0.4], rle: 'ignored' },
      { object_id: 4, box: null, rle: 'bad' },
    ],
    [{ object_id: 3, box: [0.6, 0.5, 0.2, 0.4] }],
    [],
  ],
  { timeStart: 2, timeEnd: 5, sampledFps: 4 },
);
assert.deepEqual(normalized.samples, [
  { time: 2, boxes: [{ objectId: 3, x: 0.4, y: 0.3, w: 0.2, h: 0.4 }] },
  { time: 2.25, boxes: [{ objectId: 3, x: 0.5, y: 0.3, w: 0.2, h: 0.4 }] },
  { time: 2.5, boxes: [] },
]);
assert.equal(normalized.skippedBoxes, 1);
assert.deepEqual(normalized.objects, [{ objectId: 3, frames: 2, firstTime: 2, lastTime: 2.25 }]);
assert.equal(normalized.frameCount, 3);
const imageOutput = normalizeSam31ImageOutput({
  masks: [{ url: 'https://fal.media/files/mask-0.png' }, { url: 'https://fal.media/files/mask-1.png' }],
  scores: [0.92, 0.5],
  boxes: [[0.5, 0.5, 0.4, 0.2], null],
  metadata: [
    { index: 0, score: 0.92, box: [0.5, 0.5, 0.4, 0.2] },
    { index: 1, score: 0.5, box: [0.2, 0.2, 0.1, 0.1] },
  ],
});
assert.deepEqual(imageOutput.boxes, [
  { objectId: 0, x: 0.3, y: 0.4, w: 0.4, h: 0.2, confidence: 0.92, maskUrl: 'https://fal.media/files/mask-0.png' },
  { objectId: 1, x: 0.15, y: 0.15, w: 0.1, h: 0.1, confidence: 0.5, maskUrl: 'https://fal.media/files/mask-1.png' },
]);
assert.deepEqual(imageOutput.maskUrls, ['https://fal.media/files/mask-0.png', 'https://fal.media/files/mask-1.png']);

// ── 4. Planning limits ──────────────────────────────────────────────────────
const videoProbe: MediaProbeInfo = {
  durationSec: 120, width: 1920, height: 1080, fps: 30, frameCount: 3600,
  codecName: 'h264', formatNames: 'mov,mp4', isStillImage: false,
};
const defaultPlan = planObjectTracking(
  validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: 'person' }),
  videoProbe,
);
assert.equal(defaultPlan.resolvedMode, 'track');
assert.equal(defaultPlan.timeStart, 0);
assert.equal(defaultPlan.timeEnd, 20);
assert.equal(defaultPlan.sampledFps, 4);
assert(defaultPlan.notes.some((note) => /default 20s cap/.test(note)));
expectTrackingError(
  () => planObjectTracking(
    validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: 'person', timeStart: 0, timeEnd: 61 }),
    videoProbe,
  ),
  'INVALID_REQUEST',
  /exceeds the 60s limit/,
);
const cappedPlan = planObjectTracking(
  validateTrackObjectsBody({ src: '/media/uploads/a.mp4', prompt: 'person', timeEnd: 60, sampleFps: 30 }),
  videoProbe,
);
assert.equal(cappedPlan.sampledFps, 8, '480-frame cap lowers 30fps over 60s to 8fps');
assert(cappedPlan.notes.some((note) => /480 frames/.test(note)));
const imagePlan = planObjectTracking(
  validateTrackObjectsBody({ src: '/media/uploads/a.png', prompt: 'person' }),
  { durationSec: 0, width: 800, height: 600, fps: 0, frameCount: 1, codecName: 'png', formatNames: 'image2', isStillImage: true },
);
assert.equal(imagePlan.resolvedMode, 'detect');
expectTrackingError(
  () => planObjectTracking(
    validateTrackObjectsBody({ src: '/media/uploads/a.png', prompt: 'person', mode: 'track' }),
    { durationSec: 0, width: 800, height: 600, fps: 0, frameCount: 1, codecName: 'png', formatNames: 'image2', isStillImage: true },
  ),
  'INVALID_REQUEST',
  /still images/,
);

// ── 5. Missing FAL_KEY error ────────────────────────────────────────────────
seedKeystore({});
assert.throws(() => requireFalKey(() => ''), /FAL_KEY/);
assert.throws(() => requireFalKey(() => '   '), /FAL_KEY/);
seedKeystore({ OPENAI_API_KEY: 'not-a-fal-key' });
assert.throws(() => requireFalKey(), /FAL_KEY.*fal/s);

// ── 6. fal queue + object file download (mock transport) ────────────────────
{
  const calls: Array<{ url: string; method: string; auth: string | null; body: string }> = [];
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, auth: new Headers(init?.headers).get('authorization'), body: typeof init?.body === 'string' ? init.body : '' });
    if (url === `https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}` && method === 'POST') {
      return Response.json({ request_id: 'req-file-url' });
    }
    if (url.includes('/requests/req-file-url/status')) return Response.json({ status: 'COMPLETED' });
    if (url === `https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}/requests/req-file-url`) {
      return Response.json({ objects: { url: 'https://fal.media/files/objects.json' } });
    }
    if (url === 'https://fal.media/files/objects.json') {
      return Response.json([
        [{ object_id: 0, box: [0.5, 0.5, 0.5, 0.5], rle: 'a' }],
        [{ object_id: 0, box: [0.6, 0.5, 0.5, 0.5], rle: 'b' }],
      ]);
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  };
  const tracked = await runSam31VideoTracking({
    videoUrl: 'https://fal.media/uploaded/clip.mp4',
    width: 200, height: 100, prompt: 'person',
    points: [{ x: 0.5, y: 0.5 }],
    timeStart: 1, timeEnd: 2, sampledFps: 4,
  }, { key: 'test-key', fetch: mockFetch, pollIntervalMs: 0, sleep: async () => {} });
  assert.equal(tracked.endpoint, SAM31_VIDEO_RLE_ENDPOINT);
  assert.equal(tracked.samples.length, 2);
  assert.deepEqual(tracked.samples.map((sample) => sample.time), [1, 1.25]);
  assert.deepEqual(calls.map((call) => `${call.method} ${call.url}`), [
    `POST https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}`,
    `GET https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}/requests/req-file-url/status?logs=0`,
    `GET https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}/requests/req-file-url`,
    'GET https://fal.media/files/objects.json',
  ]);
  assert(calls.slice(0, 3).every((call) => call.auth === 'Key test-key'));
  assert.equal(calls[3]!.auth, null, 'fal.media result download carries no API key');
  const submitted = JSON.parse(calls[0]!.body) as Record<string, unknown>;
  assert.equal(submitted.video_url, 'https://fal.media/uploaded/clip.mp4');
  assert.equal(submitted.prompt, 'person');
  assert.equal(submitted.return_object_rles, true);
  assert.deepEqual(submitted.point_prompts, [{ x: 100, y: 50, label: 1, frame_index: 0 }]);
  await assert.rejects(
    resolveSam31ObjectsPayload({ url: 'https://evil.example/objects.json' }, mockFetch),
    /fal-owned hosts/,
  );
  assert.deepEqual(await resolveSam31ObjectsPayload(null, mockFetch), []);
}

// ── 7. Image endpoint request (mock transport) ──────────────────────────────
{
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === `https://queue.fal.run/${SAM31_IMAGE_ENDPOINT}`) {
      calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Response.json({ request_id: 'req-image' });
    }
    if (url.includes('/requests/req-image/status')) return Response.json({ status: 'COMPLETED' });
    if (url === `https://queue.fal.run/${SAM31_IMAGE_ENDPOINT}/requests/req-image`) {
      return Response.json({
        masks: [{ url: 'https://fal.media/files/mask.png' }],
        boxes: [[0.5, 0.5, 0.2, 0.4]],
        scores: [0.8],
        metadata: [{ index: 0, score: 0.8, box: [0.5, 0.5, 0.2, 0.4] }],
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const detected = await runSam31ImageDetection({
    imageUrl: 'https://fal.media/uploaded/frame.png',
    width: 400, height: 200, prompt: 'person',
  }, { key: 'test-key', fetch: mockFetch, pollIntervalMs: 0, sleep: async () => {} });
  assert.equal(detected.endpoint, SAM31_IMAGE_ENDPOINT);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.body.prompt, 'person');
  assert.equal(calls[0]!.body.return_multiple_masks, true);
  assert.equal(detected.boxes[0]!.maskUrl, 'https://fal.media/files/mask.png');
  assert.equal(detected.boxes[0]!.confidence, 0.8);
}

// ── 8. End-to-end service with injected probe/prepare + mock fal ────────────
{
  const tempDir = await mkdtemp(join(tmpdir(), 'occ-sam31-verify-'));
  const sourcePath = join(tempDir, 'demo.mp4');
  await writeFile(sourcePath, 'stub-media-bytes');
  seedKeystore({ FAL_KEY: 'test-key-local' });
  const calls: Array<{ url: string; method: string; auth: string | null; body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const auth = new Headers(init?.headers).get('authorization');
    const rawBody = init?.body;
    const body = typeof rawBody === 'string'
      ? JSON.parse(rawBody) as unknown
      : rawBody instanceof Uint8Array ? { byteLength: rawBody.byteLength } : null;
    calls.push({ url, method, auth, body });
    if (url === 'https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3') {
      return Response.json({ upload_url: 'https://storage.fal.media/put/mock-clip', file_url: 'https://fal.media/uploaded/mock-clip.mp4' });
    }
    if (url === 'https://storage.fal.media/put/mock-clip' && method === 'PUT') {
      return new Response('', { status: 200 });
    }
    if (url === `https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}` && method === 'POST') {
      return Response.json({ request_id: 'req-track-1' });
    }
    if (url.includes('/requests/req-track-1/status')) return Response.json({ status: 'COMPLETED' });
    if (url === `https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}/requests/req-track-1`) {
      return Response.json({
        objects: [
          [{ object_id: 2, box: [0.5, 0.5, 0.2, 0.4], rle: 'abc' }],
          [{ object_id: 2, box: [0.6, 0.5, 0.2, 0.4], rle: 'def' }],
        ],
      });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;
  try {
    const deps: ObjectTrackingDeps = {
      resolvePath: (name) => (name === 'demo.mp4' ? sourcePath : null),
      probe: async () => videoProbe,
      prepareClip: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        contentType: 'video/mp4',
        fileName: 'sam31-clip.mp4',
        width: 960, height: 540, durationSec: 2, fps: 4, frameCount: 8,
      }),
      prepareFrame: async () => { throw new Error('not used in track mode'); },
      cache: new Map(),
      pollIntervalMs: 0,
      sleep: async () => {},
    };
    const response = await executeObjectTracking({
      src: '/media/uploads/demo.mp4',
      prompt: 'person',
      points: [{ x: 0.5, y: 0.5, objectId: 7 }],
      timeStart: 1,
      timeEnd: 3,
      sampleFps: 4,
    }, deps);
    assert.equal(response.ok, true);
    assert.equal(response.resolvedMode, 'track');
    assert.equal(response.endpoint, SAM31_VIDEO_RLE_ENDPOINT);
    assert.equal(response.cached, false);
    assert.match(response.trackId, /^sam31-[0-9a-f]{16}$/);
    assert.match(response.assetRevision, /^file-[0-9a-f]{16}$/);
    assert.deepEqual(response.source, { width: 1920, height: 1080, durationSec: 120, fps: 30 });
    assert.deepEqual(response.analyzed, {
      width: 960, height: 540, timeStart: 1, timeEnd: 3, sampledFps: 4, frameCount: 2,
    });
    assert.deepEqual(response.samples, [
      { time: 1, boxes: [{ objectId: 2, x: 0.4, y: 0.3, w: 0.2, h: 0.4 }] },
      { time: 1.25, boxes: [{ objectId: 2, x: 0.5, y: 0.3, w: 0.2, h: 0.4 }] },
    ]);
    assert.deepEqual(response.objects, [{ objectId: 2, frames: 2, firstTime: 1, lastTime: 1.25 }]);

    assert.equal(calls.length, 5);
    const [initiate, put, submit, status, result] = calls;
    assert.equal(initiate!.url, 'https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3');
    assert.equal(initiate!.auth, 'Key test-key-local');
    assert.deepEqual(initiate!.body, { content_type: 'video/mp4', file_name: 'sam31-clip.mp4' });
    assert.equal(put!.method, 'PUT');
    assert.deepEqual(put!.body, { byteLength: 4 });
    assert.equal(submit!.url, `https://queue.fal.run/${SAM31_VIDEO_RLE_ENDPOINT}`);
    assert.equal(submit!.auth, 'Key test-key-local');
    assert.deepEqual(submit!.body, {
      video_url: 'https://fal.media/uploaded/mock-clip.mp4',
      prompt: 'person',
      point_prompts: [{ x: 480, y: 270, label: 1, object_id: 7, frame_index: 0 }],
      box_prompts: [],
      apply_mask: false,
      return_object_rles: true,
      boundingbox_zip: false,
    });
    assert.match(status!.url, /\/requests\/req-track-1\/status\?logs=0$/);
    assert.match(result!.url, /\/requests\/req-track-1$/);

    // Same normalized request + unchanged file revision → memo hit, no new fal call.
    const before = calls.length;
    const cached = await executeObjectTracking({
      src: '/media/uploads/demo.mp4',
      prompt: 'person',
      points: [{ x: 0.5, y: 0.5, objectId: 7 }],
      timeStart: 1,
      timeEnd: 3,
      sampleFps: 4,
    }, deps);
    assert.equal(cached.cached, true);
    assert.equal(cached.trackId, response.trackId);
    assert.equal(calls.length, before);

    // No FAL key: fail with a clear error before any media preparation or fal call.
    seedKeystore({});
    let prepareCalled = false;
    const missingKeyDeps: ObjectTrackingDeps = {
      ...deps,
      cache: new Map(),
      prepareClip: async () => { prepareCalled = true; throw new Error('must not prepare without a key'); },
    };
    await assert.rejects(
      executeObjectTracking({ src: '/media/uploads/demo.mp4', prompt: 'person', timeStart: 1, timeEnd: 4 }, missingKeyDeps),
      (error: unknown) => {
        assert(error instanceof ObjectTrackingError);
        assert.equal(error.status, 400);
        assert.equal(error.code, 'FAL_KEY_MISSING');
        assert.match(error.message, /FAL_KEY/);
        return true;
      },
    );
    assert.equal(prepareCalled, false);
    assert.equal(calls.length, before, 'no network request without a Fal key');

    // Route error mapping: missing key → 400 JSON with code FAL_KEY_MISSING.
    seedKeystore({});
    const handler = createTrackObjectsHandler(missingKeyDeps);
    const req = Readable.from([Buffer.from(JSON.stringify({
      src: '/media/uploads/demo.mp4', prompt: 'person', timeStart: 1, timeEnd: 4,
    }))]) as unknown as IncomingMessage & { method?: string };
    req.method = 'POST';
    let statusCode = 0;
    let responseBody = '';
    const res = {
      writableEnded: false,
      setHeader() {},
      end(chunk: string) { responseBody = String(chunk); },
    } as unknown as ServerResponse & { statusCode: number };
    Object.defineProperty(res, 'statusCode', {
      get: () => statusCode,
      set: (value: number) => { statusCode = value; },
      configurable: true,
    });
    await handler(req, res);
    assert.equal(statusCode, 400);
    assert.equal(JSON.parse(responseBody).code, 'FAL_KEY_MISSING');
    assert.match(JSON.parse(responseBody).error, /FAL_KEY/);

    // Route method guard.
    const getReq = Readable.from([]) as unknown as IncomingMessage & { method?: string };
    getReq.method = 'GET';
    let getStatus = 0;
    let getBody = '';
    const getRes = {
      writableEnded: false,
      setHeader() {},
      end(chunk: string) { getBody = String(chunk); },
    } as unknown as ServerResponse;
    Object.defineProperty(getRes, 'statusCode', {
      get: () => getStatus,
      set: (value: number) => { getStatus = value; },
      configurable: true,
    });
    await handler(getReq, getRes);
    assert.equal(getStatus, 405);
    assert.match(JSON.parse(getBody).error, /POST/);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(tempDir, { recursive: true, force: true });
  }
}

// ── 9. Image / detect mode through the service (injected probe/prepare + mock fal) ──
{
  const tempDir = await mkdtemp(join(tmpdir(), 'occ-sam31-image-verify-'));
  const sourcePath = join(tempDir, 'demo.png');
  await writeFile(sourcePath, 'stub-png-bytes');
  seedKeystore({ FAL_KEY: 'test-key-image' });
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url === 'https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3') {
      assert.deepEqual(JSON.parse(String(init?.body)), { content_type: 'image/png', file_name: 'sam31-frame.png' });
      return Response.json({ upload_url: 'https://storage.fal.media/put/mock-frame', file_url: 'https://fal.media/uploaded/mock-frame.png' });
    }
    if (url === 'https://storage.fal.media/put/mock-frame' && method === 'PUT') {
      return new Response('', { status: 200 });
    }
    if (url === `https://queue.fal.run/${SAM31_IMAGE_ENDPOINT}` && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      assert.equal(body.image_url, 'https://fal.media/uploaded/mock-frame.png');
      // Point-only image call must not fall back to fal's omitted default prompt "wheel".
      assert.equal(body.prompt, '');
      assert.deepEqual(body.point_prompts, [{ x: 400, y: 300, label: 1 }]);
      return Response.json({ request_id: 'req-img-1' });
    }
    if (url.includes('/requests/req-img-1/status')) return Response.json({ status: 'COMPLETED' });
    if (url === `https://queue.fal.run/${SAM31_IMAGE_ENDPOINT}/requests/req-img-1`) {
      return Response.json({
        masks: [{ url: 'https://fal.media/files/mask.png' }],
        boxes: [[0.5, 0.5, 0.2, 0.4]],
        scores: [0.8],
        metadata: [{ index: 0, score: 0.8, box: [0.5, 0.5, 0.2, 0.4] }],
      });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  };
  try {
    const response = await executeObjectTracking(
      { src: '/media/uploads/demo.png', points: [{ x: 0.5, y: 0.5 }] },
      {
        resolvePath: (name) => (name === 'demo.png' ? sourcePath : null),
        probe: async () => ({
          durationSec: 0, width: 800, height: 600, fps: 0, frameCount: 1,
          codecName: 'png', formatNames: 'image2', isStillImage: true,
        }),
        prepareFrame: async () => ({
          bytes: new Uint8Array([1, 2]),
          contentType: 'image/png',
          fileName: 'sam31-frame.png',
          width: 800, height: 600, durationSec: 0, fps: 0, frameCount: 1,
        }),
        prepareClip: async () => { throw new Error('track preparation must not run for a still image'); },
        fetch: mockFetch,
        cache: new Map(),
        pollIntervalMs: 0,
        sleep: async () => {},
      },
    );
    assert.equal(response.resolvedMode, 'detect');
    assert.equal(response.endpoint, SAM31_IMAGE_ENDPOINT);
    assert.deepEqual(response.analyzed, {
      width: 800, height: 600, timeStart: 0, timeEnd: 0, frameCount: 1,
    });
    assert.deepEqual(response.samples, [{
      time: 0,
      boxes: [{
        objectId: 0, x: 0.4, y: 0.3, w: 0.2, h: 0.4,
        confidence: 0.8, maskUrl: 'https://fal.media/files/mask.png',
      }],
    }]);
    assert.deepEqual(response.maskUrls, ['https://fal.media/files/mask.png']);
    assert.deepEqual(response.objects, [{ objectId: 0, frames: 1, firstTime: 0, lastTime: 0 }]);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

console.log('object-tracking.verify: ok (validation, request bodies, normalization, key errors, mock fal queue, service cache)');
