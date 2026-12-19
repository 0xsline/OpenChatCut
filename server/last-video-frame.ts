import { readFile } from 'node:fs/promises';
import { ffprobeBin } from './media-binaries.ts';
import { spawnMediaProcess } from './media-process.ts';

interface TailProbe {
  frames?: { best_effort_timestamp_time?: string; duration_time?: string; pkt_duration_time?: string }[];
  streams?: { duration?: string; start_time?: string }[];
  format?: { start_time?: string; duration?: string };
}

/** A request in the display interval of the final frame can be past its PTS.
 * Reject other misses, including requests in an audio-only tail. */
export function lastDisplayTime(probe: TailProbe, seconds: number): number | undefined {
  const frame = probe.frames?.at(-1);
  const stream = probe.streams?.[0];
  if (!frame || !stream) return;
  const start = Number(probe.format?.start_time ?? 0);
  const pts = Number(frame.best_effort_timestamp_time) - start;
  const end = Number(stream.duration) + Number(stream.start_time ?? start) - start;
  const displayEnd = pts + Number(frame.duration_time ?? frame.pkt_duration_time);
  const limit = Number.isFinite(end) ? end : displayEnd;
  // Requests arrive rounded to milliseconds. Never invent a frame in a gap.
  if (!Number.isFinite(limit) || !Number.isFinite(pts) || pts < 0 || pts >= seconds ||
    seconds > limit + 0.0005 || (Number.isFinite(displayEnd) && seconds > displayEnd + 0.0005)) return;
  return pts;
}

async function probeTail(file: string, seconds: number): Promise<number | undefined> {
  return new Promise(resolve => {
    const child = spawnMediaProcess(ffprobeBin(), [
      '-v', 'error', '-select_streams', 'v:0',
      '-read_intervals', `${Math.max(0, seconds - 1)}%${seconds + 1}`,
      '-show_entries', 'format=start_time:stream=duration,start_time:frame=best_effort_timestamp_time,pkt_duration_time,duration_time',
      '-of', 'json', file,
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10_000);
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      output += String(chunk);
      if (output.length > 1024 * 1024) child.kill('SIGKILL');
    });
    child.once('error', () => { clearTimeout(timeout); resolve(undefined); });
    child.once('close', code => {
      clearTimeout(timeout);
      if (code !== 0) return resolve(undefined);
      try { resolve(lastDisplayTime(JSON.parse(output), seconds)); }
      catch { resolve(undefined); }
    });
  });
}

/** FFmpeg can exit successfully with no output file at EOF. Only in that
 * case pay for a bounded tail probe and retry once at the real frame start. */
export async function readVideoSample(
  input: string, output: string, seconds: number, extract: (at: number) => Promise<void>,
): Promise<Buffer> {
  await extract(seconds);
  const bytes = await readFile(output).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (bytes?.length) return bytes;
  const last = seconds > 0 ? await probeTail(input, seconds) : undefined;
  if (last === undefined) throw new Error('No frame at requested time');
  await extract(Math.max(0, last - 0.000001));
  const tail = await readFile(output);
  if (!tail.length) throw new Error('Could not decode final frame');
  return tail;
}
