import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaPage, type MediaRequest, type MediaPage } from '../../shared/codex-media.ts';
import { allTimelineCutTimesSeconds } from '../../src/export/quality.ts';
import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import { extractMediaAudio, extractMediaFrames, type TimedImage } from './media-extract.ts';

type Audio = Awaited<ReturnType<typeof extractMediaAudio>>;
export type MediaResult = {
  page: MediaPage;
  request: MediaRequest;
  audioOnly?: boolean;
  images: TimedImage[];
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
  const audioOnly = kind === 'audio';
  const page = mediaPage(audioOnly && request.modalities.includes('audio')
    ? { ...request, modalities: ['audio'] } : request, lowerMs, upperMs);
  const { startMs, endMs, timesMs } = page;
  const images = kind === 'video' ? await extractMediaFrames(path, timesMs, request.resolution, signal) : [];
  const audio = request.modalities.includes('audio')
    ? await extractMediaAudio(path, startMs / 1000, endMs - startMs, signal).catch(() => null) : null;
  return { request, audioOnly, page, images, audio, space: 'source' };
}

// Share the exporter's snapshot validation, nested timeline handling, media
// materialization and render permits. Never publish an export or change a draft.
async function readTimeline(request: MediaRequest, body: Record<string, unknown>, signal: AbortSignal): Promise<MediaResult> {
  const { acceptExportSubmission } = await import('../plugins/export-submission.ts');
  const { renderTimeline, renderTimelineStills } = await import('../plugins/export-rendering.ts');
  const { withExportPermit } = await import('../plugins/export-runtime.ts');
  const { state, project, timelineId, upperMs } = body;
  if (typeof upperMs !== 'number' || !Number.isSafeInteger(upperMs)) throw Error('Invalid duration');
  const accepted = await acceptExportSubmission({ state, project, timelineId, format: 'audio', codec: 'wav' }, { signal });
  try {
    const plan = accepted.plan;
    const fps = plan.state.fps;
    const limit = Math.min(upperMs, Math.floor(plan.totalFrames * 1000 / fps));
    if (fps < 1 || fps > 240) throw Error('Invalid timeline fps');
    // Sample adjacent frames around visible cuts using the editor QA convention.
    const cutTimes = request.cuts ? [...new Set(allTimelineCutTimesSeconds(plan.state)
      .flatMap(t => [Math.round(t * fps) - 1, Math.round(t * fps)])
      .map(frame => Math.round(frame * 1000 / fps)))] : undefined;
    const page = mediaPage(request, 0, limit, cutTimes);
    const { startMs, endMs } = page;
    const start = Math.floor(startMs * fps / 1000);
    const end = Math.min(plan.totalFrames, Math.ceil(endMs * fps / 1000));
    const frames = [...new Set(page.timesMs.map(ms => Math.max(start, Math.min(end - 1, Math.round(ms * fps / 1000)))))];
    const input = { state: plan.state, project: plan.project, timelineId: plan.timelineId, signal };
    return await withExportPermit<MediaResult>(async () => {
      const images: TimedImage[] = [];
      if (frames.length) {
        const stills: { frame: number; base64: string }[] = await renderTimelineStills({
          ...input, frames, longEdge: request.resolution,
        }).catch(() => []);
        for (const { frame, base64 } of stills) images.push({ timeMs: Math.round(frame * 1000 / fps), base64 });
      }
      let audio: Audio | null = null;
      signal.throwIfAborted();
      if (request.modalities.includes('audio')) {
        const directory = await mkdtemp(join(tmpdir(), 'openchatcut-listen-'));
        try {
          const outputLocation = join(directory, 'mix.wav');
          await renderTimeline({ ...input, outputLocation, codec: 'wav', frameRange: [start, end - 1] });
          audio = await extractMediaAudio(outputLocation, Math.max(0, startMs / 1000 - start / fps), endMs - startMs, signal);
        } catch {
          // A composition without audio can still supply visual evidence.
          signal.throwIfAborted();
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      }
      return { request, page, images, audio, space: 'timeline' };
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
