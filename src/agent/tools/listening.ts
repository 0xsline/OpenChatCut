import type { AgentContext } from '../context';
import { resolveTimelineRenderPlan } from '../../editor/sequenceGraph';
import { prepareBrowserRenderSnapshots, type BrowserRenderSnapshotInput } from './renderSnapshotMedia';
import { resolveTimeline } from './timeline-target';
import { resolveAssetFrameTarget } from './frames-tool';

// Audio stays in the server process. Only a receipt goes into editor history.
async function prepareSound(key: string, targetName: string, source: Record<string, unknown>, draft?: BrowserRenderSnapshotInput) {
  const prepared = draft && await prepareBrowserRenderSnapshots(draft);
  try {
    const response = await fetch('/api/agent-runs/listen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(210_000),
      body: JSON.stringify({ key, ...source, state: prepared?.state, project: prepared?.project, timelineId: draft?.timelineId }),
    });
    return { ...await response.json() as Record<string, unknown>, targetName };
  } catch {
    return { error: 'Audio read failed. Retry a shorter interval.' };
  } finally {
    await prepared?.cleanup();
  }
}

export async function resolveAudioTarget(name: string, args: Record<string, unknown>, ctx: AgentContext) {
  const key = args.audioReadTicket;
  if (typeof key !== 'string') throw Error('No pending audio request.');
  const id = typeof args.timelineId === 'string' && args.timelineId !== 'active' ? args.timelineId : undefined;
  const doc = ctx.getDoc();
  const selected = resolveTimeline(ctx, id);
  const state = selected.id === doc.activeTimelineId ? resolveTimeline(ctx) : selected;
  if (name === 'view_asset_frames') {
    const target = resolveAssetFrameTarget({ ...args, timelineId: state.id === doc.activeTimelineId ? undefined : state.id }, ctx);
    if ('error' in target) return target;
    const { asset, sourceWindow, base } = target;
    if ((asset.kind !== 'audio' && asset.kind !== 'video') || !asset.src?.startsWith('/media/uploads/')) {
      return { error: 'Use a local uploaded video or audio asset.' };
    }
    return prepareSound(key, asset.name, { src: asset.src, kind: asset.kind,
      lowerMs: Math.ceil(sourceWindow.startFrame * 1000 / base.fps),
      upperMs: Math.floor(sourceWindow.endFrame * 1000 / base.fps) });
  }
  const project = { ...doc, timelines: doc.timelines.map(t => t.id === state.id ? state : t) };
  const total = resolveTimelineRenderPlan(project, state.id).durationInFrames;
  return prepareSound(key, state.name, { upperMs: Math.floor(total * 1000 / state.fps) },
    { state, project, timelineId: state.id });
}
