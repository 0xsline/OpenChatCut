import { randomUUID } from 'node:crypto';
import { parseMediaRequest, type MediaRequest } from '../../shared/codex-media.ts';
import { readMedia, type MediaResult } from './media-read.ts';

// A ticket exists only while this read is pending. The editor resolves its
// target but cannot change the model's modalities, sampling budget or range.
interface Ticket {
  request: MediaRequest;
  signal: AbortSignal;
  result?: MediaResult;
}
const outstanding = new Map<string, Ticket>();

export function mediaTarget(args: Record<string, unknown>, tools: ReadonlyMap<string, unknown>) {
  const request = parseMediaRequest(args);
  const name = request.assetId || request.itemId ? 'view_asset_frames' : 'view_timeline_frames';
  if (!tools.has(name)) throw Error('The requested media target is unavailable in this session.');
  return { request, name };
}

export function openMediaRead(request: MediaRequest, signal: AbortSignal) {
  signal.throwIfAborted();
  const key = randomUUID();
  const ticket: Ticket = { request, signal };
  outstanding.set(key, ticket);
  const close = () => {
    outstanding.delete(key);
    signal.removeEventListener('abort', close);
    const result = ticket.result;
    delete ticket.result;
    return result;
  };
  signal.addEventListener('abort', close, { once: true });
  return { key, close };
}

function summary(result: MediaResult) {
  const { space, page, images, audio, request } = result;
  const gaps: string[] = [];
  if (request.modalities.includes('audio')) {
    if (!audio) gaps.push('No sound was delivered. The track is missing or audio extraction failed.');
    else if (audio.durationSeconds * 1000 + 1 < page.endMs - page.startMs) gaps.push('Audio ended before the page boundary.');
  }
  if (request.modalities.includes('frames')) {
    if (result.audioOnly) gaps.push('Audio-only source has no frames.');
    else if (request.cuts && !page.timesMs.length) gaps.push('No visible cuts in this window.');
    else if (images.length < page.timesMs.length) gaps.push('Some samples were unavailable or fell on the same frame.');
  }
  return {
    coordinateSpace: space, start: page.startMs / 1000, end: page.endMs / 1000,
    requested: request.modalities,
    frameTimesMs: images.map(image => image.timeMs),
    ...(images.length ? { frameTiming: space === 'source' ? 'seek targets' : 'rendered frames' } : {}),
    ...(gaps.length ? { gaps } : {}),
    audioDurationSeconds: audio?.durationSeconds ?? 0,
    ...(page.nextStart === undefined ? {} : { nextStart: page.nextStart }),
  };
}

export async function prepareMediaRead(body: Record<string, unknown>, signal: AbortSignal) {
  const ticket = typeof body.key === 'string' ? outstanding.get(body.key) : undefined;
  if (!ticket) throw Error('Expired or invalid media request');
  outstanding.delete(body.key as string);
  const combined = AbortSignal.any([ticket.signal, signal, AbortSignal.timeout(210_000)]);
  const result = await readMedia(ticket.request, body, combined);
  combined.throwIfAborted();
  ticket.result = result;
  const info = summary(result);
  if (result.images.length || result.audio) return info;
  return { ...info, error: info.gaps?.join(' ') || 'No media delivered. Check the track, interval or source.' };
}

export function mediaReply(result: MediaResult) {
  const { audio, images, space, page } = result;
  const note = [
    JSON.stringify(summary(result)),
    audio ? `${space === 'source' ? 'Original source' : 'Composed timeline mix'} audio starts at ${page.startMs / 1000}s. Mono, 16 kHz.`
      : '',
  ].filter(Boolean).join(' ');
  return { success: Boolean(audio || images.length), contentItems: [
    { type: 'inputText', text: note },
    ...images.flatMap(({ timeMs, base64 }) => [
      { type: 'inputText', text: `${space} frame ${space === 'source' ? 'requested at' : 'at'} ${timeMs / 1000}s` },
      { type: 'inputImage', imageUrl: 'data:image/jpeg;base64,' + base64 },
    ]),
    ...(audio ? [{ type: 'inputAudio', audioUrl: audio.audioUrl }] : []),
  ] };
}
