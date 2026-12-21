import { createMediaSourceRevision, sourceRevisionOf } from '../../editor/mediaSourceRevision';
import type { AgentContext } from '../context';

// This is a derived pool asset. Keep the original and its timeline placements intact.
export async function isolatePerson(
  args: Record<string, unknown>, ctx: AgentContext, signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const id = String(args.sourceAssetId ?? '').trim();
  const color = String(args.backgroundColor ?? '');
  if (!/^#[\da-f]{6}$/i.test(color)) return { error: 'Choose a solid backgroundColor in #RRGGBB format.' };
  const project = ctx.getProjectId?.();
  const { activeTimelineId } = ctx.getDoc();
  const fps = ctx.getState().fps;
  const assets = ctx.getDoc().assets ?? [];
  const matches = assets.filter(a => id && a.id.startsWith(id));
  const source = assets.find(a => a.id === id) ?? (matches.length === 1 ? matches[0] : undefined);
  if (!source || source.kind !== 'video' || !source.src?.startsWith('/media/uploads/')) {
    return { error: 'Use a unique, fully imported local video sourceAssetId.' };
  }
  if (typeof document === 'undefined') return { error: 'Open the project in the editor to isolate people.' };
  const url = new URL(source.src, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/media/uploads/')) {
    return { error: 'Expected a local media upload.' };
  }
  const revision = createMediaSourceRevision(source);
  const original = sourceRevisionOf(source);
  const check = () => {
    signal?.throwIfAborted();
    const doc = ctx.getDoc();
    const live = doc.assets?.find(a => a.id === source.id);
    if (!live || live.src !== source.src || sourceRevisionOf(live) !== original || createMediaSourceRevision(live) !== revision
      || ctx.getProjectId?.() !== project || doc.activeTimelineId !== activeTimelineId || ctx.getState().fps !== fps) {
      throw new Error('Source or project changed while isolating the person.');
    }
  };
  try {
    check();
    const { renderMatte } = await import('../../geometry/render-person-matte');
    const { file, emptyFrames, frames } = await renderMatte(url.href, color, check, signal, ctx.onToolProgress);
    check();
    const { importMedia } = await import('../../media/upload');
    check();
    const asset = await importMedia(file, fps);
    check();
    ctx.commands.addAsset(asset);
    return {
      ok: true, assetId: asset.id, name: asset.name, frames, emptyFrames, durationInFrames: asset.durationInFrames,
      width: asset.width, height: asset.height, backgroundColor: color,
      next: 'Pool draft only. Compare representative poses with the original in one batch. If limbs are missing or props remain, report that. Do not compound the loss with a static crop or keep tweaking the same settings.',
    };
  } catch (error) {
    signal?.throwIfAborted();
    return { error: error instanceof Error ? error.message : 'Local person segmentation failed.' };
  }
}
