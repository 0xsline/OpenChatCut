import type { AgentToolSchema } from '../../tool-schema';

const sampling = {
  focus: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number', minimum: 0, maximum: 1 },
    description: 'After an overview, inspect a product or small text with normalized [left, top, width, height] (min side .02). Individual crops only. Cross-check conflicting evidence at a second time.' },
  fps: { type: 'number', minimum: 0.01, maximum: 60, description: 'Sample a focused range at this cadence instead of count or exact times. Repeat with fromSeconds=nextStart and the same end for more.' },
  resolution: { type: 'integer', minimum: 160, maximum: 1024, description: 'Long edge of individual frames in pixels (default 640). Sheets use smaller cells.' },
  layout: { type: 'string', enum: ['individual', 'contact_sheet'], description: 'Start with a cheap overview sheet. fps, cuts or resolution default to individual images. Up to 8 per page, fewer if large.' },
};

export const FRAMES_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'view_timeline_frames',
    description: [
      'Render still frames of one timeline composition (pending/draft edits included).',
      'frames and seconds are ABSOLUTE TIMELINE coordinates, not source-media positions.',
      'Use after visual edits (MG/text, transitions, zoom, filters, aspect, captions) to verify the composed result.',
      'Provide exact coordinates or count; with neither, samples evenly (default 4 plus up to two overlay checks, max 8). Default overview is a labeled contact sheet.',
    ].join(' '),
    input_schema: {
      type: 'object',
      properties: {
        ...sampling,
        cuts: { type: 'boolean', description: 'Inspect adjacent frames across timeline cuts, instead of fps, count or exact times.' },
        frames: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'Absolute timeline frame numbers to render.' },
        seconds: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'Absolute timeline seconds (converted by timeline fps).' },
        count: { type: 'number', minimum: 1, maximum: 8, description: 'Even midpoints across the timeline/range (default 4, max 8).' },
        fromSeconds: { type: 'number', description: 'Absolute timeline range start (use with toSeconds).' },
        toSeconds: { type: 'number', description: 'Absolute timeline range end (use with fromSeconds).' },
        timelineId: { type: 'string', description: 'Timeline id/prefix; omit for the active timeline in this agent session.' },
      },
    },
  },
  {
    name: 'view_asset_frames',
    description: [
      'Inspect SOURCE media as a labeled sheet or individual frames; these coordinates never refer to the composed timeline.',
      'Pass assetId for the full pool source, or itemId to constrain sampling to that placed clip’s visible source window (srcInFrame + playbackRate aware).',
      'sourceTimesMs, frames, seconds, and fromSeconds/toSeconds are all SOURCE-MEDIA coordinates. With itemId, samples are clamped to its visible source window.',
      'Use for source selection/quality inspection; use view_timeline_frames for composed timeline proof. Audio has no frames.',
      'Default scan takes 6 video samples and may add up to 2 distinct title or ending frames for narrow portrait footage. Set count for a fixed budget. Reuse the contact sheet instead of repeatedly sampling the same range. Finalized uploaded video prefers ffmpeg; blob/image/MG paths use browser or Remotion rendering.',
    ].join(' '),
    input_schema: {
      type: 'object',
      properties: {
        ...sampling,
        assetId: { type: 'string', description: 'Media-pool asset id (prefix ok).' },
        itemId: { type: 'string', description: 'Placed clip id/prefix. Uses its exact visible source window; alternative to assetId.' },
        timelineId: { type: 'string', description: 'Timeline containing itemId; omit for the active timeline.' },
        sourceTimesMs: {
          type: 'array',
          items: { type: 'number' },
          maxItems: 8,
          description: 'Millisecond offsets in source-media time. Accepts 1–8 values.',
        },
        frames: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'Source-media frame numbers (project/source timebase).' },
        seconds: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'Source-media seconds.' },
        count: { type: 'number', minimum: 1, maximum: 8, description: 'Source sample budget (1–8). Omit for an adaptive video overview.' },
        fromSeconds: { type: 'number', description: 'Source-media range start; intersected with the clip window when itemId is used.' },
        toSeconds: { type: 'number', description: 'Source-media range end; intersected with the clip window when itemId is used.' },
      },
    },
  },
];

export const FRAMES_TOOL_NAMES = new Set(FRAMES_TOOL_SCHEMAS.map((t) => t.name));
