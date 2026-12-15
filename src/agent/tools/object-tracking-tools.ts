export { OBJECT_TRACKING_TOOL_SCHEMAS, OBJECT_TRACKING_TOOL_NAMES } from './schemas/object-tracking';
// track_objects — SAM 3.1 object tracking / segmentation through the local
// /api/track-objects route. Video returns per-frame normalized boxes keyed by a
// stable objectId; optionally turns one tracked object into reframe keyframes
// on the target clip (the same setReframeKeyframe path auto_reframe uses).
import type { AgentContext } from '../context';
import type { MediaAsset, TimelineItem, TimelineState } from '../../editor/types';
import {
  OBJECT_TRACKING_LIMITS as LIMITS,
  type ObjectTrackingBoxPrompt,
  type ObjectTrackingMode,
  type ObjectTrackingPointPrompt,
  type TrackObjectsApiRequest,
  type TrackObjectsApiResponse,
  type TrackedBox,
} from '../../../shared/object-tracking';
import { DEFAULT_REFRAME_SMOOTH, magnificationForAspect, smoothFocalPath } from '../../reframe/detect';

type Args = Record<string, unknown>;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function numeric(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findUnique<T extends { id: string }>(
  items: readonly T[],
  query: unknown,
): { value: T } | { error: string } {
  const id = typeof query === 'string' ? query.trim() : '';
  if (!id) return { error: 'missing id' };
  const exact = items.find((item) => item.id === id);
  if (exact) return { value: exact };
  const matches = items.filter((item) => item.id.startsWith(id));
  if (matches.length === 1) return { value: matches[0]! };
  if (!matches.length) return { error: `not found: ${id}` };
  return {
    error: `ambiguous prefix ${id}: ${matches.slice(0, 5).map((item) => item.id).join(', ')}`,
  };
}

type ResolvedTarget = {
  asset: MediaAsset | null;
  item: TimelineItem | null;
  kind: MediaAsset['kind'];
  src: string;
};

function resolveTarget(ctx: AgentContext, args: Args): ResolvedTarget | { error: string } {
  const state: TimelineState = ctx.getState();
  const assets = (ctx.getDoc().assets ?? []) as MediaAsset[];
  const hasItem = typeof args.itemId === 'string' && args.itemId.trim() !== '';
  const hasAsset = typeof args.assetId === 'string' && args.assetId.trim() !== '';
  if (!hasItem && !hasAsset) return { error: 'track_objects requires assetId and/or itemId' };

  let item: TimelineItem | null = null;
  let asset: MediaAsset | null = null;
  if (hasItem) {
    const found = findUnique(state.items ?? [], args.itemId);
    if ('error' in found) return { error: `itemId: ${found.error}` };
    item = found.value;
  }
  if (hasAsset) {
    const found = findUnique(assets, args.assetId);
    if ('error' in found) return { error: `assetId: ${found.error}` };
    asset = found.value;
  }
  if (item && !asset) asset = assets.find((candidate) => candidate.src === item!.src) ?? null;
  if (item && asset && item.src && asset.src && item.src !== asset.src) {
    return { error: 'itemId and assetId refer to different media sources' };
  }
  const kind = asset?.kind ?? item?.kind;
  const src = asset?.src ?? item?.src ?? '';
  if (!kind) return { error: 'could not resolve the target media kind' };
  if (kind !== 'video' && kind !== 'gif' && kind !== 'image') {
    return { error: `track_objects supports video, gif, and image sources; target is ${kind}` };
  }
  if (!src) return { error: `target media ${asset?.id ?? item?.id ?? ''} has no source file` };
  if (!src.startsWith('/media/uploads/')) {
    return {
      error: 'track_objects needs a persisted local media source under /media/uploads; finish uploading/importing the asset first',
    };
  }
  return { asset, item, kind, src };
}

interface PromptInputs {
  prompt?: string;
  points?: ObjectTrackingPointPrompt[];
  boxes?: ObjectTrackingBoxPrompt[];
}

function parsePromptInputs(args: Args): PromptInputs | { error: string } {
  let prompt: string | undefined;
  if (args.prompt !== undefined && args.prompt !== null) {
    if (typeof args.prompt !== 'string') return { error: 'prompt must be a string' };
    const trimmed = args.prompt.trim();
    if (trimmed.length > LIMITS.maxPromptChars) {
      return { error: `prompt is too long (max ${LIMITS.maxPromptChars} characters)` };
    }
    if (trimmed) prompt = trimmed;
  }

  const points: ObjectTrackingPointPrompt[] = [];
  if (args.points !== undefined && args.points !== null) {
    if (!Array.isArray(args.points)) return { error: 'points must be an array' };
    if (args.points.length > LIMITS.maxPoints) return { error: `too many points (max ${LIMITS.maxPoints})` };
    for (let index = 0; index < args.points.length; index += 1) {
      const raw = args.points[index];
      if (!isRecord(raw)) return { error: `points[${index}] must be an object` };
      const x = numeric(raw.x);
      const y = numeric(raw.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        return { error: `points[${index}] needs normalized x and y in 0..1` };
      }
      const point: ObjectTrackingPointPrompt = { x, y };
      if (raw.label !== undefined && raw.label !== null) {
        const label = numeric(raw.label);
        if (label !== 0 && label !== 1) return { error: `points[${index}].label must be 0 or 1` };
        point.label = label;
      }
      if (raw.objectId !== undefined && raw.objectId !== null) {
        const objectId = numeric(raw.objectId);
        if (!Number.isInteger(objectId) || objectId < 0) {
          return { error: `points[${index}].objectId must be a non-negative integer` };
        }
        point.objectId = objectId;
      }
      points.push(point);
    }
  }

  const boxes: ObjectTrackingBoxPrompt[] = [];
  if (args.boxes !== undefined && args.boxes !== null) {
    if (!Array.isArray(args.boxes)) return { error: 'boxes must be an array' };
    if (args.boxes.length > LIMITS.maxBoxes) return { error: `too many boxes (max ${LIMITS.maxBoxes})` };
    for (let index = 0; index < args.boxes.length; index += 1) {
      const raw = args.boxes[index];
      if (!isRecord(raw)) return { error: `boxes[${index}] must be an object` };
      const x = numeric(raw.x);
      const y = numeric(raw.y);
      const w = numeric(raw.w);
      const h = numeric(raw.h);
      if (![x, y, w, h].every(Number.isFinite)) return { error: `boxes[${index}] needs numeric x, y, w, h` };
      if (w <= 0 || h <= 0) return { error: `boxes[${index}] must have positive w and h` };
      if (x < 0 || y < 0 || x + w > 1.0001 || y + h > 1.0001) {
        return { error: `boxes[${index}] must fit inside the normalized frame (x,y,w,h in 0..1)` };
      }
      const box: ObjectTrackingBoxPrompt = { x, y, w, h };
      if (raw.objectId !== undefined && raw.objectId !== null) {
        const objectId = numeric(raw.objectId);
        if (!Number.isInteger(objectId) || objectId < 0) {
          return { error: `boxes[${index}].objectId must be a non-negative integer` };
        }
        box.objectId = objectId;
      }
      boxes.push(box);
    }
  }

  if (!prompt && !points.length && !boxes.length) {
    return { error: 'track_objects needs at least one of prompt, points, or boxes' };
  }
  return {
    ...(prompt ? { prompt } : {}),
    ...(points.length ? { points } : {}),
    ...(boxes.length ? { boxes } : {}),
  };
}

function describeReframeFailure(reason: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { applied: false, reason, ...extra };
}

function applyTrackedReframe(
  ctx: AgentContext,
  item: TimelineItem,
  data: TrackObjectsApiResponse,
  options: { objectId?: number; smooth: number; sourceWidth: number; sourceHeight: number },
): Record<string, unknown> {
  if (data.resolvedMode !== 'track') {
    return describeReframeFailure(`tracking resolved to ${data.resolvedMode} mode; reframe needs temporal track boxes`);
  }
  const counts = new Map<number, number>();
  for (const sample of data.samples) {
    for (const box of sample.boxes) counts.set(box.objectId, (counts.get(box.objectId) ?? 0) + 1);
  }
  let chosen = options.objectId;
  if (chosen === undefined) {
    let bestId = -1;
    let bestCount = 0;
    for (const [id, count] of counts) {
      if (count > bestCount || (count === bestCount && bestId >= 0 && id < bestId)) {
        bestId = id;
        bestCount = count;
      }
    }
    if (bestCount === 0) return describeReframeFailure('the tracking result contains no object boxes');
    chosen = bestId;
  }
  const samples = data.samples
    .map((sample) => ({
      time: sample.time,
      box: sample.boxes.find((box) => box.objectId === chosen),
    }))
    .filter((entry): entry is { time: number; box: TrackedBox } => Boolean(entry.box))
    .sort((a, b) => a.time - b.time);
  if (!samples.length) {
    return describeReframeFailure(`objectId ${chosen} was not found in the tracking result`, {
      availableObjectIds: [...counts.keys()].sort((a, b) => a - b),
    });
  }

  const state = ctx.getState();
  const fps = state.fps > 0 ? state.fps : 30;
  const rate = Math.max(0.01, item.playbackRate ?? 1);
  const srcInFrame = Math.max(0, item.srcInFrame ?? 0);
  const points = new Map<number, { x: number; y: number }>();
  for (const sample of samples) {
    // Existing reframe timing treats source frames at the timeline rate (same
    // convention as focalFramesFromGeometry): local = (source - srcIn)/rate.
    const localFrame = Math.round((sample.time * fps - srcInFrame) / rate);
    if (localFrame < 0 || localFrame >= item.durationInFrames) continue;
    points.set(localFrame, {
      x: clamp01(sample.box.x + sample.box.w / 2),
      y: clamp01(sample.box.y + sample.box.h / 2),
    });
  }
  if (!points.size) {
    return describeReframeFailure('no tracked samples fall inside the clip timing window', { objectId: chosen });
  }
  const ordered = [...points.entries()].sort((a, b) => a[0] - b[0]);
  const smoothed = smoothFocalPath(ordered.map(([, point]) => point), options.smooth);
  const sourceWidth = options.sourceWidth > 0 && options.sourceHeight > 0 ? options.sourceWidth : item.width ?? 0;
  const sourceHeight = options.sourceWidth > 0 && options.sourceHeight > 0 ? options.sourceHeight : item.height ?? 0;
  const dstAspect = state.width > 0 && state.height > 0 ? state.width / state.height : 16 / 9;
  const magnification = magnificationForAspect(sourceWidth, sourceHeight, dstAspect);

  const existing = item.zoom?.reframeCurve?.keyframes ?? [];
  for (const keyframe of existing) ctx.commands.removeReframeKeyframe(item.id, keyframe.frame);
  for (let index = 0; index < ordered.length; index += 1) {
    const [frame, raw] = ordered[index]!;
    const focal = smoothed[index] ?? raw;
    ctx.commands.setReframeKeyframe(item.id, frame, focal.x, focal.y, magnification);
  }
  return {
    applied: true,
    itemId: item.id,
    objectId: chosen,
    keyframeCount: ordered.length,
    firstFrame: ordered[0]![0],
    lastFrame: ordered[ordered.length - 1]![0],
    magnification: Number(magnification.toFixed(4)),
    smooth: options.smooth,
    replacedKeyframes: existing.length,
    note: 'Reframe keyframes written through setReframeKeyframe (builtin:zoom __openchatcutReframeCurve); inspect the crop with view_timeline_frames.',
  };
}

export async function execObjectTrackingTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  if (name !== 'track_objects') return { error: `unknown tool ${name}` };

  const target = resolveTarget(ctx, args);
  if ('error' in target) return { error: target.error };
  const inputs = parsePromptInputs(args);
  if ('error' in inputs) return { error: inputs.error };

  const rawMode = args.mode;
  if (rawMode !== undefined && rawMode !== 'auto' && rawMode !== 'track' && rawMode !== 'detect') {
    return { error: 'mode must be auto, track, or detect' };
  }
  const mode = rawMode as ObjectTrackingMode | undefined;
  if (target.kind === 'image' && mode === 'track') {
    return { error: 'still images support mode=auto or detect, not track' };
  }
  const applyReframe = args.applyReframe === true;
  if (applyReframe) {
    if (!target.item) return { error: 'applyReframe requires itemId (the video clip whose reframe curve should be written)' };
    if (target.kind !== 'video') return { error: `applyReframe supports video clips only; target is ${target.kind}` };
    if (mode === 'detect') return { error: 'applyReframe requires temporal tracking; it cannot be combined with mode=detect' };
  }

  const readSeconds = (key: 'timeStart' | 'timeEnd'): number | undefined | null => {
    const raw = args[key];
    if (raw === undefined || raw === null) return undefined;
    const value = numeric(raw);
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
  };
  let timeStart = readSeconds('timeStart');
  let timeEnd = readSeconds('timeEnd');
  if (timeStart === null || timeEnd === null) {
    return { error: 'timeStart/timeEnd must be non-negative numbers of source seconds' };
  }
  if (timeStart !== undefined && timeEnd !== undefined && timeEnd <= timeStart) {
    return { error: 'timeEnd must be greater than timeStart' };
  }
  if (target.item && target.kind !== 'image' && timeStart === undefined && timeEnd === undefined) {
    const state = ctx.getState();
    const fps = state.fps > 0 ? state.fps : 30;
    const rate = Math.max(0.01, target.item.playbackRate ?? 1);
    const sourceIn = Math.max(0, target.item.srcInFrame ?? 0);
    timeStart = sourceIn / fps;
    timeEnd = (sourceIn + target.item.durationInFrames * rate) / fps;
  }

  let sampleFps: number | undefined;
  if (args.sampleFps !== undefined && args.sampleFps !== null) {
    const value = numeric(args.sampleFps);
    if (!Number.isFinite(value) || value < LIMITS.minSampleFps || value > LIMITS.maxSampleFps) {
      return { error: `sampleFps must be between ${LIMITS.minSampleFps} and ${LIMITS.maxSampleFps}` };
    }
    sampleFps = value;
  }
  let maxObjects: number | undefined;
  if (args.maxObjects !== undefined && args.maxObjects !== null) {
    const value = numeric(args.maxObjects);
    if (!Number.isInteger(value) || value < 1 || value > LIMITS.maxVideoObjects) {
      return { error: `maxObjects must be an integer between 1 and ${LIMITS.maxVideoObjects}` };
    }
    maxObjects = value;
  }
  let detectionThreshold: number | undefined;
  if (args.detectionThreshold !== undefined && args.detectionThreshold !== null) {
    const value = numeric(args.detectionThreshold);
    if (!Number.isFinite(value) || value < 0.01 || value > 1) {
      return { error: 'detectionThreshold must be between 0.01 and 1' };
    }
    detectionThreshold = value;
  }
  let reframeObjectId: number | undefined;
  if (args.objectId !== undefined && args.objectId !== null) {
    const value = numeric(args.objectId);
    if (!Number.isInteger(value) || value < 0) return { error: 'objectId must be a non-negative integer' };
    reframeObjectId = value;
  }
  let smooth = DEFAULT_REFRAME_SMOOTH;
  if (args.smooth !== undefined && args.smooth !== null) {
    const value = numeric(args.smooth);
    if (!Number.isFinite(value) || value < 0 || value > 1) return { error: 'smooth must be between 0 and 1' };
    smooth = value;
  }

  const body: TrackObjectsApiRequest = {
    src: target.src,
    ...(mode ? { mode } : {}),
    ...inputs,
    ...(timeStart !== undefined ? { timeStart } : {}),
    ...(timeEnd !== undefined ? { timeEnd } : {}),
    ...(sampleFps !== undefined ? { sampleFps } : {}),
    ...(maxObjects !== undefined ? { maxObjects } : {}),
    ...(detectionThreshold !== undefined ? { detectionThreshold } : {}),
  };

  let response: Response;
  try {
    response = await fetch('/api/track-objects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'track_objects request failed' };
  }
  const payload = (await response.json().catch(() => ({}))) as Partial<TrackObjectsApiResponse> & {
    error?: string;
    code?: string;
  };
  if (!response.ok) {
    return {
      error: typeof payload.error === 'string' ? payload.error : `track_objects failed (${response.status})`,
      ...(payload.code ? { code: payload.code } : {}),
      ...(payload.code === 'FAL_KEY_MISSING'
        ? { hint: 'Add a Fal API key in Settings → Agent models (FAL_KEY) or .env.local, then restart the app.' }
        : {}),
    };
  }
  if (!Array.isArray(payload.samples)) {
    return { error: 'track_objects route returned an unexpected response' };
  }
  const data = payload as TrackObjectsApiResponse;

  const result: Record<string, unknown> = {
    ok: true,
    trackId: data.trackId,
    assetId: target.asset?.id ?? null,
    itemId: target.item?.id ?? null,
    mode: data.resolvedMode,
    endpoint: data.endpoint,
    cached: data.cached === true,
    source: data.source,
    analyzed: data.analyzed,
    ...(data.prompt ? { prompt: data.prompt } : {}),
    objectCount: Array.isArray(data.objects) ? data.objects.length : 0,
    objects: data.objects ?? [],
    samples: data.samples,
    ...(data.maskUrls?.length ? { maskUrls: data.maskUrls } : {}),
    ...(data.notes?.length ? { notes: data.notes } : {}),
  };

  if (applyReframe && target.item) {
    result.reframe = applyTrackedReframe(ctx, target.item, data, {
      ...(reframeObjectId !== undefined ? { objectId: reframeObjectId } : {}),
      smooth,
      sourceWidth: data.source?.width ?? 0,
      sourceHeight: data.source?.height ?? 0,
    });
  }

  return result;
}
