import { mediaPage, type MediaRequest, type MediaPage } from '../../shared/codex-media.ts';
import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import { extractMediaAudio, extractMediaFrames, type TimedImage } from './media-extract.ts';

type Audio = Awaited<ReturnType<typeof extractMediaAudio>>;
export type MediaResult = {
  page: MediaPage;
  request: MediaRequest;
  audioOnly?: boolean;
  images: TimedImage[];
  audio: Audio | null;
  space: 'source';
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

export async function readMedia(request: MediaRequest, body: Record<string, unknown>, signal: AbortSignal) {
  const result = await readSource(request, body, signal);
  signal.throwIfAborted();
  return result;
}
