import type { AgentToolSchema } from '../../tool-schema';

export const OBJECT_TRACKING_TOOL_SCHEMAS: AgentToolSchema[] = [{
  name: 'track_objects',
  description: [
    'Lock onto / track objects across video frames, or segment objects in a single still image, using Meta SAM 3.1 hosted on fal.',
    'Video tracking calls fal-ai/sam-3-1/video-rle with return_object_rles and returns per-frame normalized boxes grouped by a stable objectId; image/detect mode calls fal-ai/sam-3-1/image and additionally returns mask URLs with confidence scores.',
    'Specify the target with assetId and/or itemId (prefix ids accepted; needs a persisted local /media/uploads source) and at least one prompt: text prompt, normalized points, and/or normalized boxes. Coordinates are 0..1 in the frame (x/y top-left, w/h size); for video, point/box prompts anchor on the first analyzed frame (timeStart).',
    'Ranges are SOURCE seconds: timeStart/timeEnd are relative to the asset file. With itemId and no range, the clip\'s source window is used. Analysis is bounded: default 20s (max 60s), sampleFps default 4 (max 30), hard cap 480 frames per call (fal bills $0.01 per 16 input frames). Only the trimmed, downscaled clip is uploaded to fal.',
    'Returns { trackId, assetId, itemId, mode, endpoint, sampledFps, samples:[{ time, boxes:[{ objectId, x, y, w, h, confidence?, maskUrl? }] }], objects:[{ objectId, frames, firstTime, lastTime }], maskUrls? }. For a still image / detect mode there is exactly one sample.',
    'Set applyReframe=true with a video itemId to write reframe keyframes (builtin:zoom __openchatcutReframeCurve) that follow one tracked object: objectId picks the track (default = most persistent), smooth 0..1 smooths the focal path. Existing reframe keyframes on the clip are replaced. Requires FAL_KEY to be configured.',
  ].join(' '),
  input_schema: {
    type: 'object',
    properties: {
      assetId: { type: 'string', description: 'Media-pool asset id (prefix accepted). Provide assetId and/or itemId.' },
      itemId: { type: 'string', description: 'Timeline clip id (prefix accepted). Resolves the source; required for applyReframe.' },
      prompt: { type: 'string', description: 'Text prompt, e.g. "person", "red car". For video, commas select multiple concepts (fal tracks each as objects). Required when points and boxes are empty.' },
      points: {
        type: 'array',
        description: 'Point prompts, normalized 0..1. label 1 = foreground (default), 0 = background. Prompts sharing objectId refine the same object.',
        items: {
          type: 'object',
          properties: {
            x: { type: 'number', description: 'Normalized x (0..1 from left).' },
            y: { type: 'number', description: 'Normalized y (0..1 from top).' },
            label: { type: 'number', enum: [0, 1], description: '1 foreground (default), 0 background.' },
            objectId: { type: 'number', description: 'Optional object grouping id (non-negative integer).' },
          },
          required: ['x', 'y'],
        },
      },
      boxes: {
        type: 'array',
        description: 'Box prompts, normalized top-left x,y,w,h in 0..1. Boxes sharing objectId refine the same object.',
        items: {
          type: 'object',
          properties: {
            x: { type: 'number', description: 'Normalized left (0..1).' },
            y: { type: 'number', description: 'Normalized top (0..1).' },
            w: { type: 'number', description: 'Normalized width (0..1).' },
            h: { type: 'number', description: 'Normalized height (0..1).' },
            objectId: { type: 'number', description: 'Optional object grouping id (non-negative integer).' },
          },
          required: ['x', 'y', 'w', 'h'],
        },
      },
      mode: {
        type: 'string',
        enum: ['auto', 'track', 'detect'],
        description: 'auto (default): video/gif → track, still image → detect. track: video temporal object tracking. detect: single-frame segmentation (still image, or video frame at timeStart).',
      },
      timeStart: { type: 'number', description: 'Source-relative start time in seconds (default 0; with itemId and no range, the clip source in-point).' },
      timeEnd: { type: 'number', description: 'Source-relative end time in seconds. Default min(media end, timeStart + 20s). Ranges over 60s are rejected.' },
      sampleFps: { type: 'number', description: 'Video tracking sampling rate 0.5..30 (default 4). Auto-reduced to the source fps and to the 480-frame cap. Lower = cheaper, higher = smoother.' },
      maxObjects: { type: 'number', description: 'Video: maximum tracked objects (default 16, max 128). Image: maximum masks (max 32).' },
      detectionThreshold: { type: 'number', description: 'Video detection confidence threshold 0.01..1 (fal default 0.5). Lower detects more objects with less precision.' },
      applyReframe: { type: 'boolean', description: 'Video tracking only: write reframe keyframes on itemId following the tracked object; replaces the clip\'s existing reframe curve. Requires itemId.' },
      objectId: { type: 'number', description: 'With applyReframe: choose which tracked objectId to follow. Default: the object present in the most samples.' },
      smooth: { type: 'number', description: 'With applyReframe: temporal focal-path smoothing 0..1 (default 0.45; 0 = raw track).' },
    },
  },
}];

export const OBJECT_TRACKING_TOOL_NAMES = new Set(OBJECT_TRACKING_TOOL_SCHEMAS.map((tool) => tool.name));
