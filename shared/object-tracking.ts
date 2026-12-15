/**
 * Shared contract between the `track_objects` agent tool (browser) and the
 * `/api/track-objects` route (server) that calls Meta SAM 3.1 on fal.
 *
 * All box coordinates are normalized to the analyzed frame: origin top-left,
 * x/y/w/h in 0..1. The fal endpoints themselves use normalized cxcywh boxes and
 * pixel coordinates for point/box prompts — conversion lives on the server.
 */

export type ObjectTrackingMode = 'auto' | 'track' | 'detect';
export type ObjectTrackingResolvedMode = 'track' | 'detect';

export interface ObjectTrackingPointPrompt {
  /** Normalized 0..1 (left → right). */
  x: number;
  /** Normalized 0..1 (top → bottom). */
  y: number;
  /** 1 = foreground (default), 0 = background. */
  label?: 0 | 1;
  /** Prompts sharing an objectId refine the same object. */
  objectId?: number;
}

export interface ObjectTrackingBoxPrompt {
  /** Normalized top-left corner and size, all 0..1. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Boxes sharing an objectId refine the same object. */
  objectId?: number;
}

/** Body accepted by POST /api/track-objects. */
export interface TrackObjectsApiRequest {
  /** Persisted local media source: /media/uploads/<name>. */
  src: string;
  mode?: ObjectTrackingMode;
  prompt?: string;
  points?: ObjectTrackingPointPrompt[];
  boxes?: ObjectTrackingBoxPrompt[];
  /** Source-relative seconds (0 = start of the asset file). */
  timeStart?: number;
  timeEnd?: number;
  sampleFps?: number;
  maxObjects?: number;
  detectionThreshold?: number;
}

export interface TrackedBox {
  /** Stable within one call (video: fal object_id; image: mask index). */
  objectId: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Image-mode mask confidence (fal video object boxes carry no score). */
  confidence?: number;
  /** Image-mode mask URL (fal-hosted PNG). */
  maskUrl?: string;
}

export interface TrackedSample {
  /** Source-relative seconds. */
  time: number;
  boxes: TrackedBox[];
}

export interface TrackedObjectSummary {
  objectId: number;
  frames: number;
  firstTime: number;
  lastTime: number;
}

/** Successful response from POST /api/track-objects. */
export interface TrackObjectsApiResponse {
  ok: true;
  trackId: string;
  assetRevision: string;
  src: string;
  resolvedMode: ObjectTrackingResolvedMode;
  endpoint: string;
  cached: boolean;
  source: {
    width: number;
    height: number;
    durationSec: number;
    fps: number;
  };
  analyzed: {
    width: number;
    height: number;
    timeStart: number;
    timeEnd: number;
    sampledFps?: number;
    frameCount: number;
  };
  prompt?: string;
  samples: TrackedSample[];
  objects: TrackedObjectSummary[];
  maskUrls?: string[];
  notes?: string[];
}

export const OBJECT_TRACKING_LIMITS = {
  /** Range used when timeEnd is omitted. */
  defaultDurationSeconds: 20,
  /** Hard range cap; wider explicit ranges are rejected. */
  maxDurationSeconds: 60,
  defaultSampleFps: 4,
  minSampleFps: 0.5,
  maxSampleFps: 30,
  /** Hard per-call frame cap (fal bills $0.01 per 16 input frames). */
  maxFrames: 480,
  maxPromptChars: 300,
  maxPoints: 32,
  maxBoxes: 16,
  defaultMaxObjects: 16,
  maxVideoObjects: 128,
  maxImageMasks: 32,
  maxUploadBytes: 50 * 1024 * 1024,
  videoMaxSide: 1280,
  imageMaxSide: 1920,
} as const;
