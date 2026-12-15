/**
 * Meta SAM 3.1 (fal-hosted) object tracking / segmentation client.
 *
 * Verified against the live fal OpenAPI schema on 2026-12-14:
 *   https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/sam-3-1/video-rle
 *   https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/sam-3-1/image
 *
 * Why `video-rle` instead of `video`: `fal-ai/sam-3-1/video` only returns a
 * segmented video plus a zip of rendered bounding-box overlays (images, not
 * machine-readable boxes). `fal-ai/sam-3-1/video-rle` with
 * `return_object_rles: true` returns `objects`: per-frame arrays of
 * `{ object_id, box: [cx, cy, w, h], rle }`, where `box` is normalized cxcywh and
 * `object_id` stays stable across frames. That is the data this module consumes.
 *
 * This file is independent of server/plugins/fal-*.ts so parallel work there
 * cannot collide. It talks to the official REST hosts directly with FAL_KEY:
 *   queue submit: POST https://queue.fal.run/<endpoint>
 *   status:       GET  https://queue.fal.run/<endpoint>/requests/<id>/status
 *   result:       GET  https://queue.fal.run/<endpoint>/requests/<id>
 *   upload:       POST https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3
 */
import { getKey } from '../keystore.ts';
import {
  OBJECT_TRACKING_LIMITS,
  type ObjectTrackingBoxPrompt,
  type ObjectTrackingPointPrompt,
  type TrackedBox,
  type TrackedObjectSummary,
  type TrackedSample,
} from '../../shared/object-tracking.ts';

import {
  proxyFetch,
  readErrorSnippet,
  runSam31Queue,
  type FalQueueOptions,
  type FetchLike,
} from './sam31-http.ts';

export {
  FAL_QUEUE_ORIGIN,
  FAL_REST_ORIGIN,
  runSam31Queue,
  uploadFalMedia,
  type FalQueueOptions,
  type FalUploadMedia,
  type FetchLike,
} from './sam31-http.ts';

export const SAM31_VIDEO_RLE_ENDPOINT = 'fal-ai/sam-3-1/video-rle';
export const SAM31_IMAGE_ENDPOINT = 'fal-ai/sam-3-1/image';
export const FAL_KEY_MISSING_MESSAGE =
  'Fal is not configured: set FAL_KEY in Settings → Agent models (or .env.local) and restart. track_objects runs Meta SAM 3.1 through fal.';

export function requireFalKey(
  readKey: (name: 'FAL_KEY') => string = (name) => getKey(name),
): string {
  const key = String(readKey('FAL_KEY') ?? '').trim();
  if (!key) throw new Error(FAL_KEY_MISSING_MESSAGE);
  return key;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function integerOrNull(value: unknown): number | null {
  const number = finiteNumber(value);
  if (number === null || !Number.isInteger(number) || number < 0 || number > 1_000_000) return null;
  return number;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pixelPoint(
  point: ObjectTrackingPointPrompt,
  width: number,
  height: number,
  frameIndex: number | null,
): Record<string, unknown> {
  const result: Record<string, unknown> = {
    x: clamp(Math.round(point.x * width), 0, Math.max(0, width - 1)),
    y: clamp(Math.round(point.y * height), 0, Math.max(0, height - 1)),
    label: point.label === 0 ? 0 : 1,
  };
  const objectId = integerOrNull(point.objectId);
  if (objectId !== null) result.object_id = objectId;
  if (frameIndex !== null) result.frame_index = frameIndex;
  return result;
}

function pixelBox(
  box: ObjectTrackingBoxPrompt,
  width: number,
  height: number,
  frameIndex: number | null,
): Record<string, unknown> {
  let xMin = clamp(Math.round(box.x * width), 0, width);
  let xMax = clamp(Math.round((box.x + box.w) * width), 0, width);
  let yMin = clamp(Math.round(box.y * height), 0, height);
  let yMax = clamp(Math.round((box.y + box.h) * height), 0, height);
  if (xMax <= xMin) {
    xMax = Math.min(width, xMin + 1);
    if (xMax <= xMin) xMin = Math.max(0, xMax - 1);
  }
  if (yMax <= yMin) {
    yMax = Math.min(height, yMin + 1);
    if (yMax <= yMin) yMin = Math.max(0, yMax - 1);
  }
  const result: Record<string, unknown> = { x_min: xMin, y_min: yMin, x_max: xMax, y_max: yMax };
  const objectId = integerOrNull(box.objectId);
  if (objectId !== null) result.object_id = objectId;
  if (frameIndex !== null) result.frame_index = frameIndex;
  return result;
}

export interface Sam31PromptArgs {
  prompt?: string;
  points?: ObjectTrackingPointPrompt[];
  boxes?: ObjectTrackingBoxPrompt[];
}

export interface Sam31VideoRleInputArgs extends Sam31PromptArgs {
  videoUrl: string;
  /** Frame dimensions of the uploaded clip; prompt coordinates are mapped to pixels with these. */
  width: number;
  height: number;
  maxObjects?: number;
  detectionThreshold?: number;
}

/** Build the exact request body for `fal-ai/sam-3-1/video-rle`. */
export function buildSam31VideoRleInput(args: Sam31VideoRleInputArgs): Record<string, unknown> {
  if (!(args.width > 0) || !(args.height > 0)) throw new Error('SAM 3.1 input requires positive frame dimensions');
  const prompt = (args.prompt ?? '').trim();
  const points = args.points ?? [];
  const boxes = args.boxes ?? [];
  const pointPrompts = points.map((point) => pixelPoint(point, args.width, args.height, 0));
  const boxPrompts = boxes.map((box) => pixelBox(box, args.width, args.height, 0));
  if (!prompt && !pointPrompts.length && !boxPrompts.length) {
    throw new Error('SAM 3.1 tracking needs a text prompt, point prompts, or box prompts');
  }
  const input: Record<string, unknown> = {
    video_url: args.videoUrl,
    prompt,
    point_prompts: pointPrompts,
    box_prompts: boxPrompts,
    apply_mask: false,
    return_object_rles: true,
    boundingbox_zip: false,
  };
  if (args.maxObjects !== undefined) {
    input.max_num_objects = clamp(
      Math.round(args.maxObjects),
      1,
      OBJECT_TRACKING_LIMITS.maxVideoObjects,
    );
  }
  if (args.detectionThreshold !== undefined) {
    input.detection_threshold = clamp(args.detectionThreshold, 0.01, 1);
  }
  return input;
}

export interface Sam31ImageInputArgs extends Sam31PromptArgs {
  imageUrl: string;
  width: number;
  height: number;
  /** 1..32; fal's max_masks. */
  maxMasks?: number;
}

/** Build the exact request body for `fal-ai/sam-3-1/image`. */
export function buildSam31ImageInput(args: Sam31ImageInputArgs): Record<string, unknown> {
  if (!(args.width > 0) || !(args.height > 0)) throw new Error('SAM 3.1 input requires positive frame dimensions');
  const prompt = (args.prompt ?? '').trim();
  const points = args.points ?? [];
  const boxes = args.boxes ?? [];
  const pointPrompts = points.map((point) => pixelPoint(point, args.width, args.height, null));
  const boxPrompts = boxes.map((box) => pixelBox(box, args.width, args.height, null));
  if (!prompt && !pointPrompts.length && !boxPrompts.length) {
    throw new Error('SAM 3.1 segmentation needs a text prompt, point prompts, or box prompts');
  }
  return {
    // Always send prompt: fal defaults an omitted image prompt to "wheel",
    // which would silently segment wheels for point/box-only calls.
    image_url: args.imageUrl,
    prompt,
    point_prompts: pointPrompts,
    box_prompts: boxPrompts,
    apply_mask: false,
    sync_mode: false,
    output_format: 'png',
    return_multiple_masks: true,
    max_masks: clamp(
      Math.round(args.maxMasks ?? OBJECT_TRACKING_LIMITS.defaultMaxObjects),
      1,
      OBJECT_TRACKING_LIMITS.maxImageMasks,
    ),
    include_scores: true,
    include_boxes: true,
  };
}

/** Normalize a fal `[cx, cy, w, h]` box (0..1) into top-left `{x, y, w, h}`; null when unusable. */
export function normalizeCxcywh(rawBox: unknown): { x: number; y: number; w: number; h: number } | null {
  if (!Array.isArray(rawBox) || rawBox.length < 4) return null;
  const cx = finiteNumber(rawBox[0]);
  const cy = finiteNumber(rawBox[1]);
  const w = finiteNumber(rawBox[2]);
  const h = finiteNumber(rawBox[3]);
  if (cx === null || cy === null || w === null || h === null) return null;
  if (!(w > 0) || !(h > 0)) return null;
  const x0 = clamp(cx - w / 2, 0, 1);
  const y0 = clamp(cy - h / 2, 0, 1);
  const x1 = clamp(cx + w / 2, 0, 1);
  const y1 = clamp(cy + h / 2, 0, 1);
  const nw = x1 - x0;
  const nh = y1 - y0;
  if (!(nw > 0) || !(nh > 0)) return null;
  return { x: round(x0, 5), y: round(y0, 5), w: round(nw, 5), h: round(nh, 5) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface NormalizedObjectTracks {
  samples: TrackedSample[];
  objects: TrackedObjectSummary[];
  frameCount: number;
  skippedBoxes: number;
  timeStart: number;
  timeEnd: number;
  sampledFps: number;
}

/**
 * Turn the video-rle `objects` payload (array of per-frame ObjectRLE arrays)
 * into normalized samples at `timeStart + frameIndex / sampledFps` seconds.
 */
export function normalizeSam31ObjectFrames(
  objectsPayload: unknown,
  options: { timeStart: number; timeEnd: number; sampledFps: number },
): NormalizedObjectTracks {
  if (!Array.isArray(objectsPayload)) {
    throw new Error('SAM 3.1 returned an unrecognized objects payload (expected per-frame arrays)');
  }
  if (!(options.sampledFps > 0)) throw new Error('sampledFps must be positive');
  const samples: TrackedSample[] = [];
  const summaries = new Map<number, TrackedObjectSummary>();
  let skippedBoxes = 0;
  for (let frameIndex = 0; frameIndex < objectsPayload.length; frameIndex += 1) {
    const rawFrame = objectsPayload[frameIndex];
    const rawObjects = Array.isArray(rawFrame) ? rawFrame : [];
    const time = round(
      Math.min(options.timeEnd, options.timeStart + frameIndex / options.sampledFps),
      3,
    );
    const boxes: TrackedBox[] = [];
    for (const rawObject of rawObjects) {
      if (!isRecord(rawObject)) {
        skippedBoxes += 1;
        continue;
      }
      const objectId = integerOrNull(rawObject.object_id);
      const box = normalizeCxcywh(rawObject.box);
      if (objectId === null || !box) {
        skippedBoxes += 1;
        continue;
      }
      boxes.push({ objectId, ...box });
      const summary = summaries.get(objectId);
      if (summary) {
        summary.frames += 1;
        summary.lastTime = time;
      } else {
        summaries.set(objectId, { objectId, frames: 1, firstTime: time, lastTime: time });
      }
    }
    samples.push({ time, boxes });
  }
  return {
    samples,
    objects: [...summaries.values()].sort((a, b) => a.objectId - b.objectId),
    frameCount: objectsPayload.length,
    skippedBoxes,
    timeStart: options.timeStart,
    timeEnd: options.timeEnd,
    sampledFps: options.sampledFps,
  };
}

function isAllowedFalResultUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (host === 'fal.media' || host.endsWith('.fal.media')) return url;
  if (host === 'fal.run' || host.endsWith('.fal.run')) return url;
  // Legacy fal storage bucket used by some serverless endpoints.
  if (host === 'storage.googleapis.com' && url.pathname.startsWith('/falserverless/')) return url;
  return null;
}

/**
 * `objects` is either an inline per-frame array or a File `{ url }` pointing to
 * the JSON payload in fal URL mode. Download it with the same authenticated
 * transport safety boundary (fal-owned HTTPS hosts only).
 */
export async function resolveSam31ObjectsPayload(
  objects: unknown,
  fetchImpl: FetchLike = proxyFetch,
): Promise<unknown> {
  // The schema allows `objects: null` (URL mode can be null); treat it like
  // "no tracked objects" so an empty detection is not reported as a fal failure.
  if (objects === null || objects === undefined) return [];
  if (Array.isArray(objects)) return objects;
  if (isRecord(objects) && typeof objects.url === 'string') {
    const url = isAllowedFalResultUrl(objects.url);
    if (!url) throw new Error('SAM 3.1 returned an objects file URL outside fal-owned hosts');
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      throw new Error(`SAM 3.1 objects download failed (${response.status}): ${await readErrorSnippet(response)}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.text());
    } catch {
      throw new Error('SAM 3.1 objects file was not valid JSON');
    }
    if (isRecord(parsed) && Array.isArray(parsed.objects)) return parsed.objects;
    if (Array.isArray(parsed)) return parsed;
    throw new Error('SAM 3.1 objects file has an unrecognized shape');
  }
  throw new Error(
    'SAM 3.1 returned an unrecognized objects payload. Try a clearer prompt or explicit points/boxes.',
  );
}

/** Normalize `fal-ai/sam-3-1/image` output (masks + boxes/scores/metadata) into TrackedBoxes. */
export function normalizeSam31ImageOutput(output: unknown): { boxes: TrackedBox[]; maskUrls: string[] } {
  if (!isRecord(output)) throw new Error('SAM 3.1 image endpoint returned an unexpected response');
  const rawMasks = Array.isArray(output.masks) ? output.masks : [];
  const masks = rawMasks
    .map((mask) => (isRecord(mask) && typeof mask.url === 'string' ? mask : null))
    .filter((mask): mask is Record<string, unknown> & { url: string } => mask !== null);
  const metadata = Array.isArray(output.metadata) ? output.metadata : [];
  const rawBoxes = Array.isArray(output.boxes) ? output.boxes : [];
  const rawScores = Array.isArray(output.scores) ? output.scores : [];
  const count = Math.max(metadata.length, rawBoxes.length, rawScores.length, masks.length);
  const boxes: TrackedBox[] = [];
  for (let index = 0; index < count; index += 1) {
    const meta = isRecord(metadata[index]) ? metadata[index] as Record<string, unknown> : null;
    const objectId = integerOrNull(meta?.index) ?? index;
    const rawBox = meta && meta.box !== undefined && meta.box !== null ? meta.box : rawBoxes[index];
    const normalized = normalizeCxcywh(rawBox);
    if (!normalized) continue;
    const rawScore = meta && meta.score !== undefined && meta.score !== null ? meta.score : rawScores[index];
    const score = finiteNumber(rawScore);
    const mask = masks[index];
    const box: TrackedBox = { objectId, ...normalized };
    if (score !== null) box.confidence = round(clamp(score, 0, 1), 4);
    if (mask) box.maskUrl = mask.url;
    boxes.push(box);
  }
  return { boxes, maskUrls: masks.map((mask) => mask.url) };
}

export interface Sam31VideoTrackingArgs extends Sam31PromptArgs {
  videoUrl: string;
  width: number;
  height: number;
  maxObjects?: number;
  detectionThreshold?: number;
  timeStart: number;
  timeEnd: number;
  sampledFps: number;
}

export interface Sam31VideoTrackingResult {
  endpoint: string;
  input: Record<string, unknown>;
  samples: TrackedSample[];
  objects: TrackedObjectSummary[];
  frameCount: number;
  skippedBoxes: number;
}

export interface Sam31RuntimeDeps extends FalQueueOptions {
  key: string;
}

/** Run SAM 3.1 video object tracking and normalize the result to source-time samples. */
export async function runSam31VideoTracking(
  args: Sam31VideoTrackingArgs,
  deps: Sam31RuntimeDeps,
): Promise<Sam31VideoTrackingResult> {
  const input = buildSam31VideoRleInput(args);
  const output = await runSam31Queue(SAM31_VIDEO_RLE_ENDPOINT, input, deps.key, deps);
  const objectsPayload = await resolveSam31ObjectsPayload(
    isRecord(output) ? output.objects : undefined,
    deps.fetch ?? proxyFetch,
  );
  const normalized = normalizeSam31ObjectFrames(objectsPayload, {
    timeStart: args.timeStart,
    timeEnd: args.timeEnd,
    sampledFps: args.sampledFps,
  });
  return {
    endpoint: SAM31_VIDEO_RLE_ENDPOINT,
    input,
    samples: normalized.samples,
    objects: normalized.objects,
    frameCount: normalized.frameCount,
    skippedBoxes: normalized.skippedBoxes,
  };
}

export interface Sam31ImageDetectionArgs extends Sam31PromptArgs {
  imageUrl: string;
  width: number;
  height: number;
  maxMasks?: number;
}

export interface Sam31ImageDetectionResult {
  endpoint: string;
  input: Record<string, unknown>;
  boxes: TrackedBox[];
  maskUrls: string[];
}

/** Run SAM 3.1 single-frame segmentation for an image / extracted video frame. */
export async function runSam31ImageDetection(
  args: Sam31ImageDetectionArgs,
  deps: Sam31RuntimeDeps,
): Promise<Sam31ImageDetectionResult> {
  const input = buildSam31ImageInput(args);
  const output = await runSam31Queue(SAM31_IMAGE_ENDPOINT, input, deps.key, deps);
  const normalized = normalizeSam31ImageOutput(output);
  return {
    endpoint: SAM31_IMAGE_ENDPOINT,
    input,
    boxes: normalized.boxes,
    maskUrls: normalized.maskUrls,
  };
}
