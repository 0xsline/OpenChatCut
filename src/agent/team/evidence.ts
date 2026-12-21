// Browser only. Keep source handles and bytes out of the tool result and plan.
export type SourceRole = 'vision' | 'listen';
export type Sample = { id: string; also?: string[]; at: number; seconds?: number; rmsDb?: number; peakDb?: number; data: string };
export type Evidence = { samples: Sample[]; missing: string[]; grid?: { slots: number[]; jpeg: string } };
export type Coverage = { samples: Omit<Sample, 'data'>[]; missing: string[] };
export type Interval = { from: number; to: number };
export type Reader = (role: SourceRole, ids: string[], signal: AbortSignal, range?: Interval) => Promise<Evidence>;
export interface Source {
  key?: string;
  start: number;
  end: number;
  open: () => Promise<{ source: Blob | string; release?: () => Promise<void> }>;
}
export const sourceRole = (role: string): role is SourceRole => role === 'vision' || role === 'listen';

export function sampleTimes(start: number, end: number, count: number) {
  if (!(end > start) || !Number.isFinite(end)) return [];
  const n = Math.max(1, Math.min(count, Math.ceil((end - start) * 2)));
  const last = Math.max(start, end - 0.000002);
  return Array.from({ length: n }, (_, i) => n === 1 ? start : start + i * (last - start) / (n - 1));
}

const fixed = (s: number) => Math.round(s * 1000000) / 1000000;

function pcmWave(samples: Float32Array) {
  const bytes = new Uint8Array(44 + 2 * samples.length);
  const view = new DataView(bytes.buffer);
  const word = (i: number, n: number) => view.setUint16(i, n, true);
  const dword = (i: number, n: number) => view.setUint32(i, n, true);
  bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '));
  dword(4, bytes.length - 8);
  dword(16, 16);
  word(20, 1);
  word(22, 1);
  dword(24, 16000);
  dword(28, 32000);
  word(32, 2);
  word(34, 16);
  bytes.set(new TextEncoder().encode('data'), 36);
  dword(40, bytes.length - 44);
  let peak = 0, energy = 0;
  samples.forEach((s, i) => {
    peak = Math.max(peak, Math.abs(s));
    energy += s * s;
    view.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true);
  });
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const db = (x: number) => Math.round(200 * Math.log10(Math.max(0.000001, x))) / 10;
  return { data: btoa(raw), peakDb: db(peak), rmsDb: db(Math.sqrt(energy / samples.length)), seconds: samples.length / 16000 };
}

// Never decode a whole long recording just to listen to a short interval.
async function sound(input: import('mediabunny').Input, id: string, start: number, end: number, signal: AbortSignal) {
  const { AudioBufferSink } = await import('mediabunny');
  const track = await input.getPrimaryAudioTrack();
  if (!track || !await track.canDecode()) return [];
  const sink = new AudioBufferSink(track);
  const blocks: { buffer: AudioBuffer; timestamp: number }[] = [];
  let begin = Infinity, finish = -Infinity;
  for await (const { buffer, timestamp } of sink.buffers(start, end)) {
    signal.throwIfAborted();
    if (timestamp >= end || timestamp + buffer.duration <= start) continue;
    if (blocks.length >= 2048 || buffer.duration > 16) throw new Error('Audio budget exceeded');
    blocks.push({ buffer, timestamp });
    begin = Math.min(begin, Math.max(start, timestamp));
    finish = Math.max(finish, Math.min(end, timestamp + buffer.duration));
  }
  const length = Math.floor((finish - begin) * 16000);
  if (!(length > 0) || length > 192000) return [];
  const context = new OfflineAudioContext(1, length, 16000);
  for (const { buffer, timestamp } of blocks) {
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    node.start(Math.max(0, timestamp - begin), Math.max(0, begin - timestamp));
  }
  signal.throwIfAborted();
  const audio = await context.startRendering();
  return [{ id, at: fixed(begin), ...pcmWave(audio.getChannelData(0)) }];
}

async function frames(input: import('mediabunny').Input, id: string, start: number, end: number, count: number, signal: AbortSignal) {
  const { VideoSampleSink } = await import('mediabunny');
  const track = await input.getPrimaryVideoTrack();
  if (!track || !await track.canDecode()) return [];
  const sink = new VideoSampleSink(track);
  const result: Sample[] = [];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  try {
    const times = sampleTimes(Math.max(start, await track.getFirstTimestamp()), end, count);
    for await (const frame of sink.samplesAtTimestamps(times)) {
      try {
        signal.throwIfAborted();
        if (!frame || frame.timestamp >= end || frame.timestamp + frame.duration <= start ||
          result.at(-1)?.at === fixed(frame.timestamp)) continue;
        const scale = Math.min(1, 640 / Math.max(frame.displayWidth, frame.displayHeight));
        canvas.width = Math.max(1, Math.round(frame.displayWidth * scale));
        canvas.height = Math.max(1, Math.round(frame.displayHeight * scale));
        frame.draw(ctx, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
        if (data && data.length < 300000) result.push({ id, at: fixed(frame.timestamp), data });
      } finally { frame?.close(); }
    }
  } finally { canvas.width = canvas.height = 0; }
  return result;
}

// The media reader interprets the shared interval in timeline seconds first.
export function sourceBounds(clip: { start: number; duration: number }, range: Interval | undefined, toSource: (offset: number) => number) {
  const first = range ? Math.max(0, range.from - clip.start) : 0;
  const last = range ? Math.min(clip.duration, range.to - clip.start) : clip.duration;
  if (!(last > first)) return;
  return { start: toSource(first), end: toSource(last) };
}

export function sourceReader(resolve: (id: string, range?: Interval) => Source | undefined, current: () => boolean): Reader {
  return async (role, ids, signal, range) => {
    const { Input, ALL_FORMATS, UrlSource, BlobSource } = await import('mediabunny');
    const check = () => {
      signal.throwIfAborted();
      if (!current()) throw new Error('Stale source');
    };
    const samples: Sample[] = [];
    const scope = ids.slice(0, 3);
    const decoded = new Map<string, Sample[]>();
    for (const id of scope) {
      check();
      const source = resolve(id, range);
      if (
        !source ||
        !Number.isFinite(source.start) ||
        source.start < 0 ||
        !Number.isFinite(source.end) ||
        !(source.end > source.start)
      )
        continue;
      // Repeated placements of the very same source interval share one decode and attachment.
      const key = source.key && JSON.stringify([source.key, source.start, source.end]);
      const existing = key && decoded.get(key);
      if (existing) {
        for (const sample of existing) (sample.also ??= []).push(id);
        continue;
      }
      const offset = samples.length;
      try {
        const lease = await source.open();
        try {
          check();
          const input = new Input({
            formats: ALL_FORMATS,
            source: typeof lease.source === 'string' ? new UrlSource(lease.source) : new BlobSource(lease.source),
          });
          const stop = () => input.dispose();
          signal.addEventListener('abort', stop, { once: true });
          try {
            samples.push(
              ...(await (role === 'vision'
                ? frames(input, id, source.start, source.end, Math.floor(9 / scope.length), signal)
                : sound(input, id, source.start, Math.min(source.end, source.start + 12 / scope.length), signal))),
            );
          } finally {
            signal.removeEventListener('abort', stop);
            input.dispose();
          }
        } finally {
          await lease.release?.();
          if (key && samples.length > offset) decoded.set(key, samples.slice(offset));
        }
      } catch {
        check();
      } // Unavailable media is never evidence of silence or a blank picture.
    }
    check();
    return {
      samples,
      missing: ids.filter(id => !samples.some(sample => sample.id === id || sample.also?.includes(id))),
    };
  };
}
