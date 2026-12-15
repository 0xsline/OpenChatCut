/**
 * Server-side orchestration for `track_objects` / POST /api/track-objects.
 *
 * Flow: validate → resolve /media/uploads source → ffprobe → plan a bounded
 * range/sampling → cache lookup (keyed by file revision + normalized request)
 * → FAL_KEY check → ffmpeg trim/frame extraction → fal upload → SAM 3.1 →
 * normalize to source-time samples. The temporary directory is always removed.
 *
 * No project document schema is touched. Results are returned to the agent and
 * memoized in-process with a deterministic trackId derived from the cache key.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKey } from '../keystore.ts';
import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import {
  OBJECT_TRACKING_LIMITS as LIMITS,
  type TrackObjectsApiResponse,
} from '../../shared/object-tracking.ts';
import {
  prepareTrackingClip,
  prepareTrackingFrame,
  probeMediaFile,
  type MediaProbeInfo,
  type PreparedTrackingMedia,
} from './media.ts';
import {
  FAL_KEY_MISSING_MESSAGE,
  requireFalKey,
  runSam31ImageDetection,
  runSam31VideoTracking,
  uploadFalMedia,
  type FetchLike,
  type Sam31ImageDetectionResult,
  type Sam31VideoTrackingResult,
} from './sam31.ts';

import {
  ObjectTrackingError,
  planObjectTracking,
  round3,
  validateTrackObjectsBody,
} from './request.ts';

export {
  ObjectTrackingError,
  planObjectTracking,
  validateTrackObjectsBody,
  type NormalizedTrackRequest,
  type ObjectTrackingPlan,
} from './request.ts';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  if (isRecord(value)) {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const MAX_CACHE_ENTRIES = 24;
const defaultCache = new Map<string, TrackObjectsApiResponse>();

/** Exported for tests that need to prove cache behavior against the default store. */
export function clearObjectTrackingCache(): void {
  defaultCache.clear();
}

function storeCache(cache: Map<string, TrackObjectsApiResponse>, trackId: string, response: TrackObjectsApiResponse): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(trackId, response);
}

export interface ObjectTrackingDeps {
  getKey?: (name: 'FAL_KEY') => string;
  /** Test seam: resolve an upload name to a local path (defaults to the profile media dirs). */
  resolvePath?: (uploadName: string) => string | null;
  probe?: (inputPath: string, inputName: string) => Promise<MediaProbeInfo>;
  prepareClip?: typeof prepareTrackingClip;
  prepareFrame?: typeof prepareTrackingFrame;
  uploadMedia?: typeof uploadFalMedia;
  runVideoTracking?: typeof runSam31VideoTracking;
  runImageDetection?: typeof runSam31ImageDetection;
  fetch?: FetchLike;
  cache?: Map<string, TrackObjectsApiResponse>;
  pollIntervalMs?: number;
  queueTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Validate, prepare media and run SAM 3.1. Throws ObjectTrackingError with an
 * HTTP status + stable code on expected failures; the route translates those.
 */
export async function executeObjectTracking(
  raw: unknown,
  deps: ObjectTrackingDeps = {},
): Promise<TrackObjectsApiResponse> {
  const request = validateTrackObjectsBody(raw);
  const uploadName = uploadNameOfSource(request.src);
  if (!uploadName) {
    throw new ObjectTrackingError(400, 'src must be a persisted local upload (/media/uploads/<file>)', 'INVALID_SOURCE');
  }
  const filePath = (deps.resolvePath ?? resolveUploadFile)(uploadName);
  if (!filePath) throw new ObjectTrackingError(404, `media not found: ${uploadName}`, 'MEDIA_NOT_FOUND');
  let fileStat: Awaited<ReturnType<typeof stat>>;
  try {
    fileStat = await stat(filePath);
  } catch {
    throw new ObjectTrackingError(404, `media not found: ${uploadName}`, 'MEDIA_NOT_FOUND');
  }
  const assetRevision = `file-${createHash('sha256')
    .update(`${request.src}\u0000${fileStat.size}\u0000${Math.round(fileStat.mtimeMs)}`)
    .digest('hex')
    .slice(0, 16)}`;

  let probe: MediaProbeInfo;
  try {
    probe = await (deps.probe ?? probeMediaFile)(filePath, uploadName);
  } catch (error) {
    throw new ObjectTrackingError(400, `media probe failed: ${errorMessage(error)}`, 'MEDIA_PROBE_FAILED');
  }
  const plan = planObjectTracking(request, probe, uploadName);

  const fingerprint = {
    assetRevision,
    src: request.src,
    mode: request.mode,
    prompt: request.prompt,
    points: request.points,
    boxes: request.boxes,
    timeStart: request.timeStart,
    timeEnd: request.timeEnd,
    sampleFps: request.sampleFps,
    maxObjects: request.maxObjects,
    detectionThreshold: request.detectionThreshold,
    resolvedMode: plan.resolvedMode,
    plannedStart: plan.timeStart,
    plannedEnd: plan.timeEnd,
    plannedFps: plan.sampledFps,
  };
  const hash = createHash('sha256').update(stableStringify(fingerprint)).digest('hex');
  const trackId = `sam31-${hash.slice(0, 16)}`;
  const cache = deps.cache ?? defaultCache;
  const cached = cache.get(trackId);
  if (cached) return { ...cached, cached: true };

  // Fail before spending local ffmpeg work or a paid fal call.
  let key: string;
  try {
    key = requireFalKey(deps.getKey ?? ((name: 'FAL_KEY') => getKey(name)));
  } catch {
    throw new ObjectTrackingError(400, FAL_KEY_MISSING_MESSAGE, 'FAL_KEY_MISSING');
  }

  const tempDir = await mkdtemp(join(tmpdir(), 'occ-sam31-'));
  const fetchImpl = deps.fetch;
  const uploadMedia = deps.uploadMedia ?? uploadFalMedia;
  const notes = [...plan.notes];
  try {
    let prepared: PreparedTrackingMedia;
    let response: TrackObjectsApiResponse;
    if (plan.resolvedMode === 'track') {
      try {
        prepared = await (deps.prepareClip ?? prepareTrackingClip)({
          inputPath: filePath,
          inputName: uploadName,
          timeStart: plan.timeStart,
          durationSec: plan.timeEnd - plan.timeStart,
          sampleFps: plan.sampledFps ?? LIMITS.defaultSampleFps,
          tempDir,
        });
      } catch (error) {
        throw new ObjectTrackingError(500, `media preparation failed: ${errorMessage(error)}`, 'MEDIA_PREPARE_FAILED');
      }
      if (prepared.bytes.byteLength > LIMITS.maxUploadBytes) {
        throw new ObjectTrackingError(
          413,
          `prepared clip exceeds ${Math.round(LIMITS.maxUploadBytes / (1024 * 1024))} MB; shorten the range or lower sampleFps`,
          'MEDIA_TOO_LARGE',
        );
      }
      let tracked: Sam31VideoTrackingResult;
      try {
        const videoUrl = await uploadMedia(
          { bytes: prepared.bytes, contentType: prepared.contentType, fileName: prepared.fileName },
          key,
          fetchImpl,
        );
        tracked = await (deps.runVideoTracking ?? runSam31VideoTracking)({
          videoUrl,
          width: prepared.width,
          height: prepared.height,
          prompt: request.prompt || undefined,
          points: request.points,
          boxes: request.boxes,
          maxObjects: request.maxObjects,
          detectionThreshold: request.detectionThreshold,
          timeStart: plan.timeStart,
          timeEnd: plan.timeEnd,
          sampledFps: prepared.fps > 0 ? prepared.fps : plan.sampledFps ?? LIMITS.defaultSampleFps,
        }, {
          key,
          ...(fetchImpl ? { fetch: fetchImpl } : {}),
          ...(deps.pollIntervalMs !== undefined ? { pollIntervalMs: deps.pollIntervalMs } : {}),
          ...(deps.queueTimeoutMs !== undefined ? { queueTimeoutMs: deps.queueTimeoutMs } : {}),
          ...(deps.sleep ? { sleep: deps.sleep } : {}),
        });
      } catch (error) {
        throw new ObjectTrackingError(502, `Fal SAM 3.1 tracking failed: ${errorMessage(error)}`, 'FAL_REQUEST_FAILED');
      }
      if (tracked.frameCount > 0 && prepared.frameCount !== tracked.frameCount) {
        notes.push(
          `Prepared clip has ${prepared.frameCount} frames but SAM 3.1 returned ${tracked.frameCount}; sample times use ${round3(prepared.fps)} fps.`,
        );
      }
      if (tracked.skippedBoxes > 0) {
        notes.push(`${tracked.skippedBoxes} returned object boxes had invalid/missing geometry and were skipped.`);
      }
      if (tracked.objects.length === 0) {
        notes.push('No objects were detected; try a clearer prompt, lower detectionThreshold, or points/boxes on the first frame.');
      }
      notes.push('Prompt points/boxes refer to the first analyzed frame (timeStart); sample times are source-relative seconds.');
      response = {
        ok: true,
        trackId,
        assetRevision,
        src: request.src,
        resolvedMode: 'track',
        endpoint: tracked.endpoint,
        cached: false,
        source: {
          width: probe.width,
          height: probe.height,
          durationSec: probe.durationSec,
          fps: probe.fps,
        },
        analyzed: {
          width: prepared.width,
          height: prepared.height,
          timeStart: plan.timeStart,
          timeEnd: plan.timeEnd,
          sampledFps: round3(prepared.fps > 0 ? prepared.fps : plan.sampledFps ?? LIMITS.defaultSampleFps),
          frameCount: tracked.frameCount,
        },
        ...(request.prompt ? { prompt: request.prompt } : {}),
        samples: tracked.samples,
        objects: tracked.objects,
        notes,
      };
    } else {
      try {
        prepared = await (deps.prepareFrame ?? prepareTrackingFrame)({
          inputPath: filePath,
          inputName: uploadName,
          isStillImage: plan.isStillImage,
          timeSec: plan.timeStart,
          tempDir,
        });
      } catch (error) {
        throw new ObjectTrackingError(500, `media preparation failed: ${errorMessage(error)}`, 'MEDIA_PREPARE_FAILED');
      }
      if (prepared.bytes.byteLength > LIMITS.maxUploadBytes) {
        throw new ObjectTrackingError(
          413,
          `prepared frame exceeds ${Math.round(LIMITS.maxUploadBytes / (1024 * 1024))} MB`,
          'MEDIA_TOO_LARGE',
        );
      }
      let detected: Sam31ImageDetectionResult;
      try {
        const imageUrl = await uploadMedia(
          { bytes: prepared.bytes, contentType: prepared.contentType, fileName: prepared.fileName },
          key,
          fetchImpl,
        );
        detected = await (deps.runImageDetection ?? runSam31ImageDetection)({
          imageUrl,
          width: prepared.width,
          height: prepared.height,
          prompt: request.prompt || undefined,
          points: request.points,
          boxes: request.boxes,
          maxMasks: Math.min(request.maxObjects ?? LIMITS.defaultMaxObjects, LIMITS.maxImageMasks),
        }, {
          key,
          ...(fetchImpl ? { fetch: fetchImpl } : {}),
          ...(deps.pollIntervalMs !== undefined ? { pollIntervalMs: deps.pollIntervalMs } : {}),
          ...(deps.queueTimeoutMs !== undefined ? { queueTimeoutMs: deps.queueTimeoutMs } : {}),
          ...(deps.sleep ? { sleep: deps.sleep } : {}),
        });
      } catch (error) {
        throw new ObjectTrackingError(502, `Fal SAM 3.1 segmentation failed: ${errorMessage(error)}`, 'FAL_REQUEST_FAILED');
      }
      const time = plan.timeStart;
      if (detected.boxes.length === 0) {
        notes.push('No objects were detected; try a clearer prompt, or points/boxes on the frame.');
      }
      response = {
        ok: true,
        trackId,
        assetRevision,
        src: request.src,
        resolvedMode: 'detect',
        endpoint: detected.endpoint,
        cached: false,
        source: {
          width: probe.width,
          height: probe.height,
          durationSec: probe.durationSec,
          fps: probe.fps,
        },
        analyzed: {
          width: prepared.width,
          height: prepared.height,
          timeStart: time,
          timeEnd: time,
          frameCount: 1,
        },
        ...(request.prompt ? { prompt: request.prompt } : {}),
        samples: [{ time, boxes: detected.boxes }],
        objects: detected.boxes.map((box) => ({
          objectId: box.objectId,
          frames: 1,
          firstTime: time,
          lastTime: time,
        })),
        ...(detected.maskUrls.length ? { maskUrls: detected.maskUrls } : {}),
        notes,
      };
    }
    storeCache(cache, trackId, response);
    return response;
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
