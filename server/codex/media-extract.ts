import { ffmpegBin } from '../media-binaries.ts';
import { ffmpegThreadArgs, spawnMediaProcess } from '../media-process.ts';
import { MAX_MEDIA_AUDIO_SECONDS } from '../../shared/codex-media.ts';

const SAMPLE_RATE = 16000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2;

// Bound the pipe as well as the request. Media bytes never enter browser
// storage, recovery checkpoints, chat history or the editor's upload library.
function decode(path: string, offset: number, options: string[], limit: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawnMediaProcess(ffmpegBin(), [
      '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', ...ffmpegThreadArgs(),
      '-ss', String(offset), '-i', path, ...options, 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'], signal, timeout: 20_000, killSignal: 'SIGKILL' });
    const chunks: Buffer[] = [];
    let bytes = 0;
    child.stdout?.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limit) child.kill('SIGKILL');
      else chunks.push(chunk);
    });
    child.once('error', reject);
    child.once('close', code => {
      if (code !== 0 || bytes > limit || !bytes) reject(new Error('Media unavailable'));
      else resolve(Buffer.concat(chunks));
    });
  });
}

export async function extractMediaAudio(path: string, offset: number, durationMs: number, signal: AbortSignal) {
  if (!Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > MAX_MEDIA_AUDIO_SECONDS * 1000
    || !Number.isFinite(offset) || offset < 0) throw Error('Invalid audio window');
  // Respect delayed tracks and timestamp discontinuities in concatenated AAC.
  // Bound the samples after resampling as well as the presentation interval.
  const samples = durationMs * SAMPLE_RATE / 1000;
  const wav = await decode(path, offset, [
    '-t', String(durationMs / 1000), '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE),
    '-af', `aresample=${SAMPLE_RATE}:async=1:first_pts=0,atrim=end_sample=${samples}`,
    '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-bitexact', '-f', 'wav',
  ], durationMs * BYTES_PER_SECOND / 1000 + 44, signal);
  if (wav.length <= 44 || wav.toString('ascii', 36, 40) !== 'data') {
    throw Error('Audio unavailable');
  }
  // Piped WAV has unknown RIFF/data lengths. Patch them for audio consumers.
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  return { audioUrl: 'data:audio/wav;base64,' + wav.toString('base64'),
    durationSeconds: (wav.length - 44) / BYTES_PER_SECOND };
}

export interface TimedImage { timeMs: number; base64: string }

// Like the review extractor, seek each requested position independently.
// Label each returned JPEG separately so dropped samples cannot shift labels.
export async function extractMediaFrames(path: string, times: number[], size: number, signal: AbortSignal) {
  const images: TimedImage[] = [];
  for (const timeMs of times) {
    signal.throwIfAborted();
    const data = await decode(path, timeMs / 1000, [
      '-frames:v', '1', '-an', '-vf', `scale=${size}:${size}:force_original_aspect_ratio=decrease`,
      '-q:v', '5', '-c:v', 'mjpeg', '-f', 'image2pipe',
    ], 512 * 1024, signal).catch(() => null);
    if (data) images.push({ timeMs, base64: data.toString('base64') });
  }
  return images;
}
