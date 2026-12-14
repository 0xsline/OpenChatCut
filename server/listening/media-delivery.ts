import { randomUUID } from 'node:crypto';
import { parseMediaRequest, type MediaRequest } from '../../shared/listening.ts';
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
  const { space, page, audio } = result;
  const gaps: string[] = [];
  if (!audio) gaps.push('No sound was delivered. The track is missing or audio extraction failed.');
  else if (audio.durationSeconds * 1000 + 1 < page.endMs - page.startMs) gaps.push('Audio ended before the page boundary.');
  return {
    coordinateSpace: space, start: page.startMs / 1000, end: page.endMs / 1000,
    format: '16 kHz mono WAV',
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
  if (result.audio) return info;
  return { ...info, error: info.gaps?.join(' ') || 'No media delivered. Check the track, interval or source.' };
}

export function mediaReply(result: MediaResult) {
  return { success: !!result.audio, contentItems: [
    { type: 'inputText', text: JSON.stringify(summary(result)) },
    ...(result.audio ? [{ type: 'inputAudio', audioUrl: result.audio.audioUrl }] : []),
  ] };
}
