export { FRAMES_TOOL_SCHEMAS, FRAMES_TOOL_NAMES } from './schemas/frames-tool';
import type { AgentContext } from '../context';
import type { MediaAsset, ProjectDoc, Timeline, TimelineItem, TimelineState, TrackId } from '../../editor/types';
import { defaultTrackId } from '../../editor/types';
import { resolveTimelineRenderPlan } from '../../editor/sequenceGraph';
import { sourceWindowForTimelineRange } from '../../editor/sourceLimit';
import type { SourceFrameWindow } from '../../editor/sourceLimit';
import { extractBlobContactSheet, extractBlobImagePreview, isBlobishSrc } from './blob-frames';
import { prepareBrowserRenderSnapshots } from './renderSnapshotMedia';
import { resolveTimeline } from './timeline-target';
import { maybeDescribeFramesResult } from '../vision';
import { allTimelineCutTimesSeconds } from '../../export/quality';
import { overviewFrames, framePage, finishFramePage, type FramePage } from './frame-sampling';
import { MAX_FRAMES, pickFrames } from './frames-pick';

// view_timeline_frames + view_asset_frames provide visual inspection tools.
//
// - view_asset_frames: media contact sheet (up to 8 samples in source-time order)
// - view_timeline_frames: COMPOSED timeline stills (draft edits included)
// Both return labeled image evidence the model can SEE (multimodal tool_result).
//
// Local paths:
// - Asset videos under /media/uploads → fast ffmpeg /api/extract-frames (contact sheet)
// - Timeline / MG / images → Remotion /render-still (reused Chrome) + optional grid tile

type Args = Record<string, unknown>;

/** Default sample count for a broad media scan. */
const DEFAULT_ASSET_SCAN = 6;
const DEFAULT_TIMELINE_SCAN = 4;

/** Normalize explicit source coordinates once so every renderer honors the same cap. */
export function explicitSourceTimesMs(args: Args, fps: number): number[] | undefined {
  const values = Array.isArray(args.sourceTimesMs) && args.sourceTimesMs.length
    ? args.sourceTimesMs.map(Number)
    : Array.isArray(args.seconds) && args.seconds.length
      ? args.seconds.map((seconds) => Number(seconds) * 1000)
      : Array.isArray(args.frames) && args.frames.length
        ? args.frames.map((frame) => (Number(frame) / fps) * 1000)
        : undefined;
  const normalized = values
    ?.filter((value) => Number.isFinite(value) && value >= 0)
    .slice(0, MAX_FRAMES)
    .map(Math.round);
  return normalized?.length ? normalized : undefined;
}

/** Clamp source-coordinate arguments to a half-open visible source window. */
export function constrainSourceFrameArgs(
  args: Args,
  window: SourceFrameWindow,
  fps: number,
): Args {
  const firstFrame = Math.max(0, Math.ceil(window.startFrame));
  const lastFrame = Math.max(firstFrame, Math.ceil(window.endFrame) - 1);
  const clampFrame = (value: number) => Math.max(firstFrame, Math.min(lastFrame, value));
  const constrained = { ...args };
  if (Array.isArray(args.sourceTimesMs) && args.sourceTimesMs.length) {
    constrained.sourceTimesMs = args.sourceTimesMs.map((value) =>
      Math.round((clampFrame((Number(value) / 1000) * fps) / fps) * 1000));
  } else if (Array.isArray(args.frames) && args.frames.length) {
    constrained.frames = args.frames.map((value) => clampFrame(Number(value)));
  } else if (Array.isArray(args.seconds) && args.seconds.length) {
    constrained.seconds = args.seconds.map((value) => clampFrame(Number(value) * fps) / fps);
  } else {
    const requestedFrom = typeof args.fromSeconds === 'number'
      ? args.fromSeconds * fps
      : window.startFrame;
    const requestedTo = typeof args.toSeconds === 'number'
      ? args.toSeconds * fps
      : window.endFrame;
    constrained.fromSeconds = Math.max(window.startFrame, requestedFrom) / fps;
    constrained.toSeconds = Math.max(
      Math.max(window.startFrame, requestedFrom) + 1,
      Math.min(window.endFrame, requestedTo),
    ) / fps;
  }
  return constrained;
}

interface AssetFrameTarget {
  asset: MediaAsset;
  item?: TimelineItem;
  base: Timeline;
  sourceWindow: SourceFrameWindow;
}

export function resolveAssetFrameTarget(args: Args, ctx: AgentContext): AssetFrameTarget | { error: string } {
  const assetQuery = typeof args.assetId === 'string' ? args.assetId.trim() : '';
  const itemQuery = typeof args.itemId === 'string' ? args.itemId.trim() : '';
  if (!assetQuery && !itemQuery) {
    return { error: 'view_asset_frames requires assetId or itemId' };
  }
  const doc = ctx.getDoc();
  let base: Timeline;
  try {
    base = resolveTimeline(ctx, typeof args.timelineId === 'string' && args.timelineId !== 'active' ? args.timelineId : undefined);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  let item: TimelineItem | undefined;
  if (itemQuery) {
    const exact = base.items.find((candidate) => candidate.id === itemQuery);
    const matches = exact ? [exact] : base.items.filter((candidate) => candidate.id.startsWith(itemQuery));
    if (matches.length !== 1) {
      return { error: matches.length ? `ambiguous item prefix "${itemQuery}"` : `no item ${itemQuery}` };
    }
    item = matches[0]!;
  }

  const itemAsset = item
    ? doc.assets.find((asset) =>
      (item!.src && asset.src === item!.src) || (item!.templateId && asset.id === item!.templateId))
    : undefined;
  const exactAsset = assetQuery
    ? doc.assets.find((asset) => asset.id === assetQuery)
    : itemAsset;
  const assetMatches = exactAsset
    ? [exactAsset]
    : assetQuery
      ? doc.assets.filter((asset) => asset.id.startsWith(assetQuery))
      : [];
  if (assetMatches.length !== 1) {
    return {
      error: assetMatches.length
        ? `ambiguous asset prefix "${assetQuery}"`
        : item
          ? `item ${item.id} has no matching media-pool source asset`
          : `no asset ${assetQuery}`,
    };
  }
  const asset = assetMatches[0]!;
  if (item && itemAsset?.id !== asset.id) {
    return { error: `asset ${asset.id} is not the source of item ${item.id}` };
  }
  const rawWindow = item
    ? sourceWindowForTimelineRange(item, 0, item.durationInFrames)
    : { startFrame: 0, endFrame: Math.max(1, asset.durationInFrames) };
  const sourceWindow = {
    startFrame: Math.min(Math.max(0, asset.durationInFrames), rawWindow.startFrame),
    endFrame: Math.min(Math.max(0, asset.durationInFrames), rawWindow.endFrame),
  };
  if (sourceWindow.endFrame <= sourceWindow.startFrame) {
    return { error: `item ${item?.id ?? asset.id} has no visible source frames` };
  }
  return { asset, item, base, sourceWindow };
}


type ImagePayload = {
  __images: { frame: number; base64: string }[];
  frames: number[];
  layout: 'contact_sheet' | 'individual';
  note: string;
  coordinateSpace?: 'timeline' | 'source';
  timelineId?: string;
  assetId?: string;
  itemId?: string;
  sourceWindow?: SourceFrameWindow;
  renderedBy?: string;
  sampleCount?: number;
  sourceTimesMs?: number[];
};

/** Prefer a single contact-sheet image for multi-frame vision. */
function packImages(
  frames: { frame: number; base64: string }[],
  gridBase64: string | undefined,
  note: string,
  extra?: Partial<ImagePayload>,
): ImagePayload {
  if (gridBase64 && frames.length >= 2) {
    const map = frames.map((f, i) => `[${i + 1}]f${f.frame}`).join(' ');
    return {
      __images: [{ frame: frames[0]!.frame, base64: gridBase64 }],
      frames: frames.map((frame) => frame.frame),
      layout: 'contact_sheet',
      note: `${note} · contact sheet ${frames.length} cells L→R T→B: ${map}`,
      ...extra,
    };
  }
  return {
    __images: frames,
    frames: frames.map((frame) => frame.frame),
    layout: 'individual',
    note,
    ...extra,
  };
}

async function renderStills(
  state: TimelineState,
  frames: number[],
  note: string,
  project?: ProjectDoc,
  timelineId?: string,
  page?: FramePage,
): Promise<ImagePayload | { error: string }> {
  let prepared: Awaited<ReturnType<typeof prepareBrowserRenderSnapshots>> | undefined;
  try {
    prepared = await prepareBrowserRenderSnapshots({ state, project, timelineId });
    // Bound the render so a composition that never settles (very large source
    // images, a stuck decoder) returns an error instead of pinning the agent
    // call; the server's request-abort binding stops the render too.
    const res = await fetch('/render-still', {
      method: 'POST',
      signal: AbortSignal.timeout(renderStillBudgetMs(frames.length)),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: prepared.state,
        frames,
        focus: page?.focus, grid: page?.grid ?? true, longEdge: page?.resolution,
        fps: prepared.state.fps,
        ...(prepared.project && timelineId ? { project: prepared.project, timelineId } : {}),
      }),
    });
    if (!res.ok) {
      const info = (await res.json().catch(() => null)) as { error?: string } | null;
      return { error: info?.error ?? `render-still failed (${res.status})` };
    }
    const data = (await res.json()) as {
      frames: { frame: number; base64: string }[];
      gridBase64?: string;
      renderedBy?: string;
    };
    return packImages(data.frames, data.gridBase64, note, { renderedBy: data.renderedBy ?? 'remotion' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError') {
      return {
        error: `render-still timed out after ${Math.round(renderStillBudgetMs(frames.length) / 1000)}s for ${frames.length} frame(s). `
          + 'Request fewer frames per call; very large source images (e.g. >4K photos) render slowly, so downscale them before placing them.',
      };
    }
    return { error: `render-still 请求失败: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    await prepared?.cleanup();
  }
}

/** Time budget for one /render-still request: 60s plus 15s per frame, capped at 4 minutes. */
export function renderStillBudgetMs(frameCount: number): number {
  return Math.min(240_000, 60_000 + Math.max(1, frameCount) * 15_000);
}

/** Fast path: ffmpeg contact sheet for uploaded video masters. */
async function extractAssetContactSheet(
  src: string,
  args: Args,
  asset: MediaAsset,
  fps: number,
  metadata: Pick<ImagePayload, 'coordinateSpace' | 'assetId' | 'itemId' | 'sourceWindow'>,
  page?: FramePage,
): Promise<ImagePayload | { error: string } | null> {
  if (!src.startsWith('/media/uploads/')) return null;
  if (asset.kind !== 'video' && asset.kind !== 'gif') return null;

  const body: Record<string, unknown> = { src, focus: page?.focus, resolution: page?.resolution, individual: page && !page.grid };
  const sourceTimesMs = page?.times ?? explicitSourceTimesMs(args, fps);
  if (sourceTimesMs) {
    body.sourceTimesMs = sourceTimesMs;
  } else {
    if (args.count === undefined) body.adaptive = true;
    body.count = Math.max(1, Math.min(MAX_FRAMES, Math.round(Number(args.count) || DEFAULT_ASSET_SCAN)));
    if (typeof args.fromSeconds === 'number') body.fromMs = Math.round(args.fromSeconds * 1000);
    if (typeof args.toSeconds === 'number') body.toMs = Math.round(args.toSeconds * 1000);
  }

  try {
    const res = await fetch('/api/extract-frames', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      // Fall through to Remotion path
      return null;
    }
    const data = (await res.json()) as {
      samples?: { timeMs: number; base64: string }[];
      base64?: string;
      sampleCount?: number;
      sourceTimesMs?: number[];
      labels?: string[];
      renderedBy?: string;
      note?: string;
    };
    if (data.samples?.length) {
      const images = data.samples.map(s => ({ frame: Math.round(s.timeMs * fps / 1000), base64: s.base64 }));
      return packImages(images, undefined, '', { ...metadata, renderedBy: 'ffmpeg',
        sourceTimesMs: data.samples.map(s => s.timeMs) });
    }
    if (!data.base64) return null;
    const labels = data.labels ?? [];
    const labelLine = labels.length
      ? `cells L→R T→B: ${labels.map((l, i) => `[${i + 1}]${l}`).join(' ')}`
      : '';
    const sourceTimesMs = data.sourceTimesMs ?? [];
    return {
      __images: [{ frame: 0, base64: data.base64 }],
      frames: sourceTimesMs.length ? sourceTimesMs.map((ms) => Math.round((ms / 1000) * fps)) : [0],
      layout: (data.sampleCount ?? 1) > 1 ? 'contact_sheet' : 'individual',
      note: [
        `源资产「${asset.name}」contact sheet`,
        data.sampleCount ? `${data.sampleCount} samples` : '',
        labelLine,
        '（未进时间线合成；按素材时间顺序排列）',
      ].filter(Boolean).join(' · '),
      renderedBy: data.renderedBy ?? 'ffmpeg',
      sampleCount: data.sampleCount,
      sourceTimesMs,
      ...metadata,
    };
  } catch {
    return null;
  }
}

/** Build a one-item timeline that renders `asset` alone. */
function assetPreviewState(base: TimelineState, asset: MediaAsset, track: TrackId): TimelineState {
  const common = {
    id: `preview_${asset.id}`,
    track,
    startFrame: 0,
    durationInFrames: Math.max(1, asset.durationInFrames),
    name: asset.name,
  };
  let item: TimelineItem;
  if (asset.kind === 'motion-graphic') {
    item = {
      ...common,
      kind: 'motion-graphic',
      templateId: asset.id,
      code: asset.code,
      props: asset.props ?? {},
      width: asset.width,
      height: asset.height,
    };
  } else if (asset.kind === 'image' || asset.kind === 'svg') {
    item = { ...common, kind: 'image', src: asset.src, width: asset.width, height: asset.height };
  } else {
    item = { ...common, kind: 'video', src: asset.src, width: asset.width, height: asset.height };
  }
  return {
    ...base,
    width: asset.width ?? base.width,
    height: asset.height ?? base.height,
    items: [item],
    transitions: [],
    markers: [],
    selectedId: null,
  };
}

async function viewTimelineFrames(args: Args, ctx: AgentContext): Promise<unknown> {
  let state: Timeline;
  let total: number;
  let project = ctx.getDoc();
  try {
    state = resolveTimeline(ctx, typeof args.timelineId === 'string' && args.timelineId !== 'active' ? args.timelineId : undefined);
    if (state.id === project.activeTimelineId) state = resolveTimeline(ctx);
    project = { ...project, timelines: project.timelines.map(t => t.id === state.id ? state : t) };
    total = resolveTimelineRenderPlan(project, state.id).durationInFrames;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  if (total <= 0 || !state.items.length) {
    return { error: 'timeline is empty — nothing to render' };
  }
  const cuts = args.cuts ? [...new Set(allTimelineCutTimesSeconds(state).flatMap(time => {
    const frame = Math.round(time * state.fps);
    return [frame - 1, frame];
  }))].sort((a, b) => a - b) : undefined;
  const page = framePage(args, state.fps, 0, total, DEFAULT_TIMELINE_SCAN, cuts, undefined, true);
  const frames = page ? [...new Set(page.frames)] : overviewFrames(args, state, total, DEFAULT_TIMELINE_SCAN);
  if (!frames.length) return { note: 'No visible cuts in this interval.', frames: [] };
  const note = `时间线「${state.name}」${frames.length} 帧（绝对时间线坐标 f${frames.join(', f')}，共 ${total} @${state.fps}fps）——目标时间线草稿合成画面（含未提交编辑）`;
  const rendered = await renderStills(state, frames, note, project, state.id, page);
  if (page && !('error' in rendered)) return { ...finishFramePage(rendered, page, state.fps),
    coordinateSpace: 'timeline', timelineId: state.id };
  return 'error' in rendered
    ? rendered
    : { ...rendered, coordinateSpace: 'timeline', timelineId: state.id };
}

async function viewAssetFrames(args: Args, ctx: AgentContext): Promise<unknown> {
  const target = resolveAssetFrameTarget(args, ctx);
  if ('error' in target) return target;
  const { asset, item, base, sourceWindow } = target;
  if (asset.kind === 'audio') {
    return { error: `asset "${asset.name}" is audio — it has no frames to render` };
  }

  const fps = base.fps || 30;
  const constrainedArgs = constrainSourceFrameArgs(args, sourceWindow, fps);
  const metadata: Pick<ImagePayload, 'coordinateSpace' | 'assetId' | 'itemId' | 'sourceWindow'> = {
    coordinateSpace: 'source',
    assetId: asset.id,
    itemId: item?.id,
    sourceWindow,
  };
  const windowNote = item
    ? `item ${item.id} 可见源窗口 [${sourceWindow.startFrame}, ${sourceWindow.endFrame})`
    : `完整源窗口 [${sourceWindow.startFrame}, ${sourceWindow.endFrame})`;

  const page = framePage(args, fps, sourceWindow.startFrame, sourceWindow.endFrame,
    asset.kind === 'video' || asset.kind === 'gif' ? DEFAULT_ASSET_SCAN : 1, undefined,
    explicitSourceTimesMs(constrainedArgs, fps));
  // Upload-in-progress placeholder: sample from blob: in the browser (no server path yet).
  if (!page && isBlobishSrc(asset.src)) {
    if (asset.kind === 'image' || asset.kind === 'svg') {
      const base64 = await extractBlobImagePreview(asset.src);
      if (base64) {
        return {
          __images: [{ frame: 0, base64 }],
          frames: [0],
          layout: 'individual',
          note: `源资产「${asset.name}」blob 预览 · ${windowNote}`,
          renderedBy: 'browser-blob',
          ...metadata,
        };
      }
    }
    if (asset.kind === 'video' || asset.kind === 'gif') {
      const count = Math.max(
        1,
        Math.min(MAX_FRAMES, Math.round(Number(constrainedArgs.count) || DEFAULT_ASSET_SCAN)),
      );
      const sourceTimesMs = explicitSourceTimesMs(constrainedArgs, fps);
      const sheet = await extractBlobContactSheet(asset.src, {
        sourceTimesMs,
        adaptive: constrainedArgs.count === undefined && !sourceTimesMs,
        count,
        fromMs: typeof constrainedArgs.fromSeconds === 'number'
          ? Math.round(constrainedArgs.fromSeconds * 1000)
          : undefined,
        toMs: typeof constrainedArgs.toSeconds === 'number'
          ? Math.round(constrainedArgs.toSeconds * 1000)
          : undefined,
      });
      if (sheet) {
        const labelLine = sheet.labels.map((label, index) => `[${index + 1}]${label}`).join(' ');
        return {
          __images: [{ frame: 0, base64: sheet.base64 }],
          frames: sheet.sourceTimesMs.map((ms) => Math.round((ms / 1000) * fps)),
          layout: sheet.sampleCount > 1 ? 'contact_sheet' : 'individual',
          note: `源资产「${asset.name}」blob contact sheet · ${sheet.sampleCount} samples · cells L→R T→B: ${labelLine} · ${windowNote}`,
          renderedBy: 'browser-blob',
          sampleCount: sheet.sampleCount,
          sourceTimesMs: sheet.sourceTimesMs,
          ...metadata,
        };
      }
    }
  }

  // Prefer fast ffmpeg contact sheet for uploaded video/gif masters.
  if (asset.src) {
    const sheet = await extractAssetContactSheet(
      asset.src,
      constrainedArgs,
      asset,
      fps,
      metadata, page,
    );
    if (sheet && !('error' in sheet)) {
      if (page) return finishFramePage(sheet, page, fps);
      return { ...sheet, note: `${sheet.note} · ${windowNote}` };
    }
  }

  const track = defaultTrackId(base, 'video');
  if (!track) return { error: 'no video track to render the asset preview on' };
  const total = Math.max(1, asset.durationInFrames);
  const frames = page ? [...new Set(page.frames)] : pickFrames(
    constrainedArgs,
    total,
    fps,
    asset.kind === 'video' || asset.kind === 'gif' ? DEFAULT_ASSET_SCAN : 1,
  );
  const state = assetPreviewState(base, asset, track);
  const note = `源资产「${asset.name}」${frames.length} 帧（源坐标 f${frames.join(', f')}，共 ${total}）——单独预览，未合成到时间线 · ${windowNote}`;
  const rendered = await renderStills(state, frames, note, undefined, undefined, page);
  if (page && !('error' in rendered)) return { ...finishFramePage(rendered, page, fps), ...metadata };
  return 'error' in rendered ? rendered : { ...rendered, ...metadata };
}

export async function execFramesTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  const result = await (name === 'view_timeline_frames'
    ? viewTimelineFrames(args, ctx)
    : name === 'view_asset_frames'
      ? viewAssetFrames(args, ctx)
      : Promise.resolve({ error: `unknown tool ${name}` })).catch(error => ({ error: String(error) }));
  return await maybeDescribeFramesResult(
    result,
    name === 'view_asset_frames' ? 'asset-frames' : 'timeline-frames',
  );
}
