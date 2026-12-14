// The provider decides whether to expose this tool. All times are absolute
// seconds in the selected coordinate space, windows are half-open.
export const MAX_MEDIA_FRAMES = 8;
export const MAX_MEDIA_AUDIO_SECONDS = 12;

export interface MediaRequest {
  assetId?: string;
  itemId?: string;
  timelineId?: string;
  start: number;
  end?: number;
  fps?: number;
  resolution: number;
  modalities: ('frames' | 'audio')[];
  cuts?: boolean;
}

export function parseMediaRequest(args: Record<string, unknown>): MediaRequest {
  const { assetId, itemId, timelineId, start = 0, end, fps, resolution = 640,
    modalities = ['frames', 'audio'], cuts = false } = args;
  const validId = (id: unknown): id is string =>
    typeof id === 'string' && !!id.trim() && id.length <= 256;
  if ([assetId, itemId, timelineId].some(id => id !== undefined && !validId(id))
    || (!assetId && !itemId && !timelineId) || (assetId && (itemId || timelineId))
    || Object.keys(args).some(k => !['assetId', 'itemId', 'timelineId', 'start', 'end', 'fps', 'resolution', 'modalities', 'cuts'].includes(k))) {
    throw Error('Use assetId, itemId (optional timelineId), or timelineId="active" for the composed draft. Paths are not accepted.');
  }
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0
    || (end !== undefined && (typeof end !== 'number' || !Number.isFinite(end) || end <= start))) {
    throw Error('Use a positive interval in seconds with 0 <= start < end.');
  }
  if (!Array.isArray(modalities) || !modalities.length || modalities.length > 2
    || new Set(modalities).size !== modalities.length || modalities.some(m => m !== 'frames' && m !== 'audio')) {
    throw Error('Request frames, audio, or both.');
  }
  if (typeof resolution !== 'number' || !Number.isInteger(resolution) || resolution < 160 || resolution > 1024
    || (fps !== undefined && (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 0.01 || fps > 60))
    || typeof cuts !== 'boolean' || (cuts && (assetId || itemId || fps !== undefined || !modalities.includes('frames')))) {
    throw Error('Use fps 0.01–60 and resolution 160–1024. cuts requires timeline frames without fps.');
  }
  return { assetId: assetId as string | undefined, itemId: itemId as string | undefined,
    timelineId: timelineId as string | undefined, start, end, fps, resolution, modalities, cuts };
}

export interface MediaPage {
  startMs: number;
  endMs: number;
  timesMs: number[];
  nextStart?: number;
}

// Adapted from the review sampler. An overview spreads the frame budget
// across the whole interval. Explicit cadence pages instead of dropping frames.
export function mediaPage(request: MediaRequest, lowerMs: number, upperMs: number, cutTimesMs?: number[]): MediaPage {
  const { start, end, fps, modalities } = request;
  const startMs = Math.max(lowerMs, Math.round(start * 1000));
  const limit = Math.min(upperMs, end === undefined ? upperMs : Math.round(end * 1000));
  const audio = modalities.includes('audio');
  if (![startMs, limit].every(Number.isSafeInteger) || startMs < 0 || limit <= startMs) {
    throw Error('No usable media in that interval.');
  }
  let endMs = audio ? Math.min(limit, startMs + MAX_MEDIA_AUDIO_SECONDS * 1000) : limit;
  let timesMs: number[] = [];
  let continuation: number | undefined;
  if (modalities.includes('frames')) {
    if (request.cuts) {
      // The caller supplies the adjacent frame pairs for visible cuts.
      const times = (cutTimesMs ?? []).filter(t => t >= startMs && t < endMs);
      if (times.length > MAX_MEDIA_FRAMES) endMs = times[MAX_MEDIA_FRAMES]!;
      timesMs = times.slice(0, MAX_MEDIA_FRAMES);
    } else if (fps) {
      // Carry fractional cadence across page boundaries. Round only at decode time.
      const anchor = Math.max(lowerMs / 1000, start);
      const boundary = anchor + MAX_MEDIA_FRAMES / fps;
      if (Math.round(boundary * 1000) < endMs) {
        endMs = Math.round(boundary * 1000);
        continuation = Number(boundary.toFixed(9));
      }
      for (let i = 0; i < MAX_MEDIA_FRAMES; i++) {
        const time = Math.round((anchor + i / fps) * 1000);
        if (time >= endMs) break;
        timesMs.push(time);
      }
    } else {
      const span = endMs - startMs;
      const count = Math.min(MAX_MEDIA_FRAMES, Math.max(1, Math.ceil(span / 1000)));
      const last = Math.max(0, span - 100);
      timesMs = Array.from({ length: count }, (_, i) =>
        startMs + Math.round(count === 1 ? last / 2 : i * last / (count - 1)));
    }
  }
  return { startMs, endMs, timesMs, ...(endMs < limit ? { nextStart: continuation ?? endMs / 1000 } : {}) };
}

// The editor uses existing frame tools for authorization and project lookup.
// Keep that internal alias and the one-use ticket out of user-facing records.
export function mediaDisplayName(name: string, args: unknown): string {
  return (name === 'view_asset_frames' || name === 'view_timeline_frames')
    && args && typeof args === 'object' && 'codexMediaTicket' in args ? 'view_media' : name;
}

export function publicToolArgs(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('codexMediaTicket' in value)) return value;
  const { codexMediaTicket: _ticket, ...args } = value;
  return args;
}

export function mediaReceiptLabel(result?: Record<string, unknown>): string {
  if (!result || typeof result.start !== 'number' || typeof result.end !== 'number') return '';
  const { targetName, start, end, frameTimesMs, audioDurationSeconds, nextStart } = result;
  return [typeof targetName === 'string' ? targetName : '', `${start}–${end} s`,
    Array.isArray(frameTimesMs) && frameTimesMs.length ? `${frameTimesMs.length} × JPEG` : '',
    typeof audioDurationSeconds === 'number' && audioDurationSeconds ? `🎧 ${+audioDurationSeconds.toFixed(3)} s` : '',
    result.gaps ? '⚠' : '', typeof nextStart === 'number' ? `→ ${+nextStart.toFixed(3)} s` : '',
  ].filter(Boolean).join(' · ');
}
