import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaPage, type MediaRequest } from '../../shared/listening.ts';
import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import { extractMediaAudio } from './media-extract.ts';

type Audio = Awaited<ReturnType<typeof extractMediaAudio>>;
export type MediaResult = {
  page: ReturnType<typeof mediaPage>;
  audio: Audio | null;
  space: 'source' | 'timeline';
};

async function readSource(request: MediaRequest, body: Record<string, unknown>, signal: AbortSignal): Promise<MediaResult> {
  const { src, lowerMs, upperMs, kind } = body;
  const name = typeof src === 'string' && uploadNameOfSource(src);
  const path = name && resolveUploadFile(name);
  if (!path || (kind !== 'video' && kind !== 'audio') || typeof lowerMs !== 'number' || typeof upperMs !== 'number') {
    throw Error('Source unavailable');
  }
  const page = mediaPage(request, lowerMs, upperMs);
  const audio = await extractMediaAudio(path, page.startMs / 1000, page.endMs - page.startMs, signal).catch(() => null);
  return { page, audio, space: 'source' };
}

// Share the exporter's snapshot validation, nested timeline handling, media
// materialization and render permits. Never publish an export or change a draft.
async function readTimeline(request: MediaRequest, body: Record<string, unknown>, signal: AbortSignal): Promise<MediaResult> {
  const { acceptExportSubmission } = await import('../plugins/export-submission.ts');
  const { renderTimeline } = await import('../plugins/export-rendering.ts');
  const { withExportPermit } = await import('../plugins/export-runtime.ts');
  const { state, project, timelineId, upperMs } = body;
  if (typeof upperMs !== 'number' || !Number.isSafeInteger(upperMs)) throw Error('Invalid duration');
  const accepted = await acceptExportSubmission({ state, project, timelineId, format: 'audio', codec: 'wav' }, { signal });
  try {
    const plan = accepted.plan;
    const fps = plan.state.fps;
    const limit = Math.min(upperMs, Math.floor(plan.totalFrames * 1000 / fps));
    if (fps < 1 || fps > 240) throw Error('Invalid timeline fps');
    const page = mediaPage(request, 0, limit);
    const { startMs, endMs } = page;
    const start = Math.floor(startMs * fps / 1000);
    const end = Math.min(plan.totalFrames, Math.ceil(endMs * fps / 1000));
    const input = { state: plan.state, project: plan.project, timelineId: plan.timelineId, signal };
    return await withExportPermit<MediaResult>(async () => {
      let audio: Audio | null = null;
      signal.throwIfAborted();
      const directory = await mkdtemp(join(tmpdir(), 'openchatcut-listen-'));
      try {
        const outputLocation = join(directory, 'mix.wav');
        await renderTimeline({ ...input, outputLocation, codec: 'wav', frameRange: [start, end - 1] });
        audio = await extractMediaAudio(outputLocation, Math.max(0, startMs / 1000 - start / fps), endMs - startMs, signal);
      } catch {
        // Report missing audio explicitly, but propagate cancellation.
        signal.throwIfAborted();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
      return { page, audio, space: 'timeline' };
    }, signal);
  } finally {
    await accepted.cleanup();
  }
}

export async function readMedia(request: MediaRequest, body: Record<string, unknown>, signal: AbortSignal) {
  const result = request.assetId || request.itemId
    ? await readSource(request, body, signal) : await readTimeline(request, body, signal);
  signal.throwIfAborted();
  return result;
}
