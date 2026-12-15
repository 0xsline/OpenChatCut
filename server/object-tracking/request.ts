/**
 * Request validation and analysis planning for `track_objects`.
 *
 * Extracted from service.ts to keep both modules under the 500-line ceiling.
 */
import {
  OBJECT_TRACKING_LIMITS as LIMITS,
  type ObjectTrackingBoxPrompt,
  type ObjectTrackingMode,
  type ObjectTrackingPointPrompt,
} from '../../shared/object-tracking.ts';
import { isStillImageName, type MediaProbeInfo } from './media.ts';

export class ObjectTrackingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code: string) {
    super(message);
    this.name = 'ObjectTrackingError';
    this.status = status;
    this.code = code;
  }
}

function invalid(message: string): never {
  throw new ObjectTrackingError(400, message, 'INVALID_REQUEST');
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface NormalizedTrackRequest {
  src: string;
  mode: ObjectTrackingMode;
  prompt: string;
  points: ObjectTrackingPointPrompt[];
  boxes: ObjectTrackingBoxPrompt[];
  timeStart?: number;
  timeEnd?: number;
  sampleFps?: number;
  maxObjects?: number;
  detectionThreshold?: number;
}

/** Strict validation of the public API body; all coordinate limits are enforced before any paid call. */
export function validateTrackObjectsBody(raw: unknown): NormalizedTrackRequest {
  if (!isRecord(raw)) invalid('request body must be a JSON object');
  const src = typeof raw.src === 'string' ? raw.src.trim() : '';
  if (!src) invalid('src is required (a /media/uploads/<file> source)');
  const rawMode = raw.mode;
  if (rawMode !== undefined && rawMode !== 'auto' && rawMode !== 'track' && rawMode !== 'detect') {
    invalid('mode must be auto, track, or detect');
  }
  const mode = (rawMode ?? 'auto') as ObjectTrackingMode;

  if (raw.prompt !== undefined && raw.prompt !== null && typeof raw.prompt !== 'string') {
    invalid('prompt must be a string');
  }
  const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
  if (prompt.length > LIMITS.maxPromptChars) {
    invalid(`prompt is too long (max ${LIMITS.maxPromptChars} characters)`);
  }

  const points: ObjectTrackingPointPrompt[] = [];
  if (raw.points !== undefined && raw.points !== null) {
    if (!Array.isArray(raw.points)) invalid('points must be an array');
    if (raw.points.length > LIMITS.maxPoints) invalid(`too many points (max ${LIMITS.maxPoints})`);
    raw.points.forEach((entry, index) => {
      if (!isRecord(entry)) invalid(`points[${index}] must be an object`);
      const x = entry.x;
      const y = entry.y;
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
        invalid(`points[${index}] needs numeric x and y`);
      }
      if (x < 0 || x > 1 || y < 0 || y > 1) invalid(`points[${index}] must be normalized 0..1`);
      const point: ObjectTrackingPointPrompt = { x, y };
      if (entry.label !== undefined && entry.label !== null) {
        if (entry.label !== 0 && entry.label !== 1) invalid(`points[${index}].label must be 0 or 1`);
        point.label = entry.label;
      }
      if (entry.objectId !== undefined && entry.objectId !== null) {
        if (typeof entry.objectId !== 'number' || !Number.isInteger(entry.objectId) || entry.objectId < 0) {
          invalid(`points[${index}].objectId must be a non-negative integer`);
        }
        point.objectId = entry.objectId;
      }
      points.push(point);
    });
  }

  const boxes: ObjectTrackingBoxPrompt[] = [];
  if (raw.boxes !== undefined && raw.boxes !== null) {
    if (!Array.isArray(raw.boxes)) invalid('boxes must be an array');
    if (raw.boxes.length > LIMITS.maxBoxes) invalid(`too many boxes (max ${LIMITS.maxBoxes})`);
    raw.boxes.forEach((entry, index) => {
      if (!isRecord(entry)) invalid(`boxes[${index}] must be an object`);
      const { x, y, w, h } = entry;
      if (
        typeof x !== 'number' || !Number.isFinite(x)
        || typeof y !== 'number' || !Number.isFinite(y)
        || typeof w !== 'number' || !Number.isFinite(w)
        || typeof h !== 'number' || !Number.isFinite(h)
      ) {
        invalid(`boxes[${index}] needs numeric x, y, w, h`);
      }
      if (w <= 0 || h <= 0) invalid(`boxes[${index}] must have positive w and h`);
      if (x < 0 || y < 0 || x + w > 1.0001 || y + h > 1.0001) {
        invalid(`boxes[${index}] must fit inside the normalized frame (x,y,w,h in 0..1)`);
      }
      const box: ObjectTrackingBoxPrompt = { x, y, w, h };
      if (entry.objectId !== undefined && entry.objectId !== null) {
        if (typeof entry.objectId !== 'number' || !Number.isInteger(entry.objectId) || entry.objectId < 0) {
          invalid(`boxes[${index}].objectId must be a non-negative integer`);
        }
        box.objectId = entry.objectId;
      }
      boxes.push(box);
    });
  }

  if (!prompt && !points.length && !boxes.length) {
    invalid('provide at least one of prompt, points, or boxes');
  }

  const readNonNegativeTime = (key: 'timeStart' | 'timeEnd'): number | undefined => {
    const value = raw[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      invalid(`${key} must be a non-negative number of seconds`);
    }
    return value;
  };
  const timeStart = readNonNegativeTime('timeStart');
  const timeEnd = readNonNegativeTime('timeEnd');
  if (timeStart !== undefined && timeEnd !== undefined && timeEnd <= timeStart) {
    invalid('timeEnd must be greater than timeStart');
  }

  let sampleFps: number | undefined;
  if (raw.sampleFps !== undefined && raw.sampleFps !== null) {
    if (typeof raw.sampleFps !== 'number' || !Number.isFinite(raw.sampleFps)) {
      invalid('sampleFps must be a number');
    }
    if (raw.sampleFps < LIMITS.minSampleFps || raw.sampleFps > LIMITS.maxSampleFps) {
      invalid(`sampleFps must be between ${LIMITS.minSampleFps} and ${LIMITS.maxSampleFps}`);
    }
    sampleFps = raw.sampleFps;
  }

  let maxObjects: number | undefined;
  if (raw.maxObjects !== undefined && raw.maxObjects !== null) {
    if (
      typeof raw.maxObjects !== 'number' || !Number.isInteger(raw.maxObjects)
      || raw.maxObjects < 1 || raw.maxObjects > LIMITS.maxVideoObjects
    ) {
      invalid(`maxObjects must be an integer between 1 and ${LIMITS.maxVideoObjects}`);
    }
    maxObjects = raw.maxObjects;
  }

  let detectionThreshold: number | undefined;
  if (raw.detectionThreshold !== undefined && raw.detectionThreshold !== null) {
    if (
      typeof raw.detectionThreshold !== 'number' || !Number.isFinite(raw.detectionThreshold)
      || raw.detectionThreshold < 0.01 || raw.detectionThreshold > 1
    ) {
      invalid('detectionThreshold must be between 0.01 and 1');
    }
    detectionThreshold = raw.detectionThreshold;
  }

  return {
    src,
    mode,
    prompt,
    points,
    boxes,
    ...(timeStart !== undefined ? { timeStart } : {}),
    ...(timeEnd !== undefined ? { timeEnd } : {}),
    ...(sampleFps !== undefined ? { sampleFps } : {}),
    ...(maxObjects !== undefined ? { maxObjects } : {}),
    ...(detectionThreshold !== undefined ? { detectionThreshold } : {}),
  };
}

export interface ObjectTrackingPlan {
  resolvedMode: 'track' | 'detect';
  timeStart: number;
  timeEnd: number;
  sampledFps?: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceDurationSec: number;
  isStillImage: boolean;
  notes: string[];
}

/** Resolve mode + bounded range/sampling. Explicitly out-of-policy ranges are rejected, never silently extended. */
export function planObjectTracking(
  request: NormalizedTrackRequest,
  probe: MediaProbeInfo,
  inputName = '',
): ObjectTrackingPlan {
  const isStillImage = probe.isStillImage || isStillImageName(inputName);
  const notes: string[] = [];
  if (isStillImage && request.mode === 'track') {
    invalid('still images support mode=detect, not mode=track');
  }
  const resolvedMode: 'track' | 'detect' = request.mode === 'detect'
    ? 'detect'
    : request.mode === 'track'
      ? 'track'
      : isStillImage ? 'detect' : 'track';

  if (resolvedMode === 'detect') {
    if (isStillImage) {
      if (request.timeStart !== undefined && request.timeStart > 0) {
        invalid('timeStart is not applicable to still images');
      }
      return {
        resolvedMode,
        timeStart: 0,
        timeEnd: 0,
        sourceWidth: probe.width,
        sourceHeight: probe.height,
        sourceDurationSec: 0,
        isStillImage: true,
        notes,
      };
    }
    const duration = probe.durationSec;
    if (!(duration > 0) || !Number.isFinite(duration)) invalid('could not determine the video duration');
    const rawStart = request.timeStart ?? 0;
    if (rawStart >= duration) {
      invalid(`timeStart ${rawStart}s is beyond the media duration ${round3(duration)}s`);
    }
    const start = round3(rawStart);
    return {
      resolvedMode,
      timeStart: start,
      timeEnd: start,
      sourceWidth: probe.width,
      sourceHeight: probe.height,
      sourceDurationSec: duration,
      isStillImage: false,
      notes,
    };
  }

  const duration = probe.durationSec;
  if (!(duration > 0) || !Number.isFinite(duration)) invalid('could not determine the video duration');
  const rawStart = request.timeStart ?? 0;
  if (rawStart >= duration) {
    invalid(`timeStart ${rawStart}s is beyond the media duration ${round3(duration)}s`);
  }
  const start = round3(rawStart);
  let end: number;
  if (request.timeEnd !== undefined) {
    if (request.timeEnd > duration + 1e-6) {
      notes.push(`timeEnd clamped to the media duration (${round3(duration)}s).`);
    }
    end = round3(Math.min(request.timeEnd, duration));
  } else {
    end = round3(Math.min(duration, start + LIMITS.defaultDurationSeconds));
    if (start + LIMITS.defaultDurationSeconds < duration - 1e-6) {
      notes.push(
        `No timeEnd given: analyzing ${start}s–${end}s (default ${LIMITS.defaultDurationSeconds}s cap; pass timeEnd for up to ${LIMITS.maxDurationSeconds}s).`,
      );
    }
  }
  if (!(end > start)) invalid('timeEnd must be after timeStart within the media duration');
  const range = end - start;
  if (range > LIMITS.maxDurationSeconds + 1e-6) {
    invalid(
      `requested range ${round3(range)}s exceeds the ${LIMITS.maxDurationSeconds}s limit; narrow timeStart/timeEnd`,
    );
  }

  let sampledFps = request.sampleFps ?? LIMITS.defaultSampleFps;
  const sourceFps = probe.fps > 0 ? probe.fps : 30;
  if (sampledFps > sourceFps + 1e-6) {
    notes.push(`sampleFps reduced from ${sampledFps} to the source fps ${round3(sourceFps)}.`);
    sampledFps = sourceFps;
  }
  const frameBudgetFps = LIMITS.maxFrames / range;
  if (sampledFps > frameBudgetFps) {
    sampledFps = Math.floor(frameBudgetFps * 1000) / 1000;
    if (!(sampledFps > 0)) invalid('range is too long to sample within the frame budget');
    notes.push(
      `sampleFps reduced to ${sampledFps} to keep the request within ${LIMITS.maxFrames} frames (fal bills $0.01 per 16 input frames).`,
    );
  }
  return {
    resolvedMode,
    timeStart: start,
    timeEnd: end,
    sampledFps,
    sourceWidth: probe.width,
    sourceHeight: probe.height,
    sourceDurationSec: duration,
    isStillImage: false,
    notes,
  };
}
