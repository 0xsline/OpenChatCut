import { buildCues } from '../../captions/captionCues';
import { captionTrackEntries } from '../../editor/timelineTypes';
import { frameFocus, supplementFrames, type FrameFocus } from '../../../shared/frame-focus';
import type { TimelineState } from '../../editor/types';
import { MAX_FRAMES, pickFrames } from './frames-pick';
import { MAX_SERVER_RUN_TOOL_RESULT_BYTES } from '../serverRunToolResult';

type Args = Record<string, unknown>;
export interface FramePage {
  focus?: FrameFocus;
  times: number[];
  frames: number[];
  grid: boolean;
  resolution: number;
  nextStart?: number;
  // Keep the exact cadence across pages, including a shorter page due to byte limits.
  positions: number[];
  continuous: boolean;
}

export function framePage(
  args: Args, rate: number, lower: number, upper: number, defaultCount: number,
  cuts?: number[], explicitMs?: number[], timeline = false,
): FramePage | undefined {
  const focus = frameFocus(args.focus);
  const { fps, resolution = focus ? 1024 : 640, layout, fromSeconds = 0, toSeconds = upper / rate } = args;
  if (focus && layout === 'contact_sheet') throw Error('focus requires individual frames');
  if (!focus && fps === undefined && args.resolution === undefined && layout === undefined && !args.cuts) return;
  if (typeof resolution !== 'number' || !Number.isInteger(resolution) || resolution < 160 || resolution > 1024
    || (layout !== undefined && layout !== 'individual' && layout !== 'contact_sheet')
    || (fps !== undefined && (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 0.01 || fps > 60))
    || (args.cuts !== undefined && typeof args.cuts !== 'boolean')) throw Error('Invalid frame sampling options.');
  const continuous = fps !== undefined || !!args.cuts;
  if ((args.cuts && (!cuts || fps !== undefined)) || (continuous &&
    [args.frames, args.seconds, args.sourceTimesMs, args.count].some(v => v !== undefined))) {
    throw Error('Choose one of fps, timeline cuts, count or explicit coordinates.');
  }
  if (typeof fromSeconds !== 'number' || typeof toSeconds !== 'number' || fromSeconds < 0 ||
    !Number.isFinite(fromSeconds) || !Number.isFinite(toSeconds)) throw Error('Invalid sampling range.');
  const start = Math.max(lower / rate, fromSeconds);
  const end = Math.min(upper / rate, toSeconds);
  if (start >= end) throw Error('No visible frames in that range.');
  const first = Math.max(Math.ceil(lower), Math.floor(start * rate + 1e-7));
  const last = Math.ceil(end * rate - 1e-7) - 1;
  if (first > last && !explicitMs) throw Error('No frame starts in that interval.');
  const positions: number[] = [];
  if (args.cuts) {
    for (const frame of cuts!) {
      if (frame / rate >= start - 1e-9 && frame <= last) positions.push(frame / rate);
      if (positions.length > MAX_FRAMES) break;
    }
  } else if (fps !== undefined) {
    const cadence = timeline ? Math.min(fps, rate) : fps;
    for (let i = 0; i <= MAX_FRAMES; i++) {
      const time = Number((start + i / cadence).toFixed(9));
      if (Math.round(time * 1000) >= Math.round(end * 1000)) break;
      positions.push(time);
    }
  } else if (explicitMs) {
    positions.push(...explicitMs.map(ms => ms / 1000));
  } else {
    const selected = pickFrames({ ...args, fromSeconds: start, toSeconds: end }, upper, rate, defaultCount);
    positions.push(...selected.map(frame => Math.min(last, Math.max(first, frame)) / rate));
  }
  const nextStart = positions[MAX_FRAMES];
  positions.length = Math.min(MAX_FRAMES, positions.length);
  const frames = positions.map(t => Math.max(first, Math.min(last, Math.round(t * rate))));
  return {
    focus, times: positions.map(t => Math.round(t * 1000)), positions, frames, resolution, nextStart, continuous,
    grid: layout === 'contact_sheet',
  };
}

interface FrameResult {
  __images: { frame: number; base64: string }[];
  frames: number[];
  layout: string;
  note: string;
  sourceTimesMs?: number[];
}

// Leave space for labels, tool metadata and the transport envelope. Keep the
// leading samples so the first withheld timestamp is also the retry cursor.
export function finishFramePage(result: FrameResult, page: FramePage, rate: number) {
  const sheet = result.layout === 'contact_sheet';
  const times = result.sourceTimesMs ?? result.frames.map(frame => Math.round(frame * 1000 / rate));
  const requested = result.sourceTimesMs ? page.times : page.frames;
  const delivered = result.sourceTimesMs ?? result.frames;
  let budget = MAX_SERVER_RUN_TOOL_RESULT_BYTES - 16 * 1024;
  const images = [];
  for (const image of result.__images) {
    budget -= image.base64.length;
    if (budget < 0) break;
    images.push(image);
  }
  if (!images.length) return { error: 'Frame unavailable or too large. Request fewer samples or lower resolution.' };
  const count = sheet ? times.length : images.length;
  const withheld = delivered[count];
  const stop = withheld === undefined ? requested.length : requested.indexOf(withheld);
  const nextStart = withheld !== undefined && page.continuous ? page.positions[stop] : page.nextStart;
  const frameTimesMs = times.slice(0, count);
  const missing = [...new Set(requested.slice(0, stop))].filter(t => !delivered.includes(t));
  const retry = withheld !== undefined && !page.continuous ? times.slice(count) : undefined;
  const note = [
    result.sourceTimesMs ? 'Source seek targets (ms)' : 'Rendered frames (ms)',
    page.focus ? 'Detail only, normalized xywh ' + JSON.stringify(page.focus) : '',
    frameTimesMs.join(', '), result.layout,
    missing.length ? `${missing.length} unavailable` : '',
    nextStart !== undefined ? `Continue with fromSeconds=${nextStart} and the same end.` : '',
    retry ? `Byte limit. Request remaining times (ms): ${retry.join(', ')}.` : '',
  ].filter(Boolean).join(' · ');
  return {
    ...result, __images: images, frames: result.frames.slice(0, count), sampleCount: count,
    ...(result.sourceTimesMs ? { sourceTimesMs: frameTimesMs } : {}),
    ...(page.focus ? { focus: page.focus } : {}), frameTimesMs, nextStart, note, missingCount: missing.length,
  };
}

export function overviewFrames(args: Args, state: TimelineState, total: number, count: number) {
  const frames = pickFrames(args, total, state.fps, count);
  if (['frames','seconds','sourceTimesMs','count'].some(k => args[k] !== undefined)) return frames;
  const fps = state.fps;
  const visual = state.items.filter(it => it.kind !== 'audio' && !state.tracks?.[it.track]?.hidden);
  const videoTracks = new Set(visual.filter(it => it.kind === 'video').map(it => it.track));
  const layers: [number, number][] = [];
  for (const it of visual) {
    if (it.kind === 'video' && videoTracks.size < 2) continue;
    if (state.captionsHidden && (it.kind === 'text' || it.kind === 'motion-graphic')) continue;
    layers.push([it.startFrame / fps, (it.startFrame + it.durationInFrames) / fps]);
  }
  if (!state.captionsHidden) {
    for (const { id, captions } of captionTrackEntries(state)) {
      if (!captions?.enabled || state.tracks?.[id]?.hidden) continue;
      for (const cue of buildCues(captions, state.items, fps)) layers.push([cue.start / 1000, cue.end / 1000]);
    }
  }
  if (!layers.length) return frames;
  return supplementFrames({
    times: frames.map(f => f / fps), fps, limit: MAX_FRAMES,
    start: Math.max(0, Number(args.fromSeconds ?? 0)), end: Math.min(total / fps, Number(args.toSeconds ?? total / fps)),
    layers,
    cuts: visual.filter(it => it.kind === 'video').map(it => it.startFrame / fps),
  }).map(t => Math.round(t * fps));
}
