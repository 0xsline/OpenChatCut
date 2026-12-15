/**
 * Local media preparation for SAM 3.1 object tracking.
 *
 * Large source videos are never uploaded whole: the requested source range is
 * trimmed with the bundled ffmpeg, optionally resampled to `sampleFps` and
 * downscaled to a bounded side (keeping aspect ratio) before it reaches fal.
 * Still images / single frames are extracted as one bounded PNG/JPEG.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { spawnMediaProcess } from '../media-process.ts';
import { OBJECT_TRACKING_LIMITS } from '../../shared/object-tracking.ts';

type ProbeStream = {
  codec_type?: unknown;
  codec_name?: unknown;
  width?: unknown;
  height?: unknown;
  avg_frame_rate?: unknown;
  r_frame_rate?: unknown;
  duration?: unknown;
  nb_frames?: unknown;
};

type ProbeDocument = {
  streams?: unknown;
  format?: { duration?: unknown; format_name?: unknown };
};

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  /** Source fps (rational parsed); 0 for still images / unknown. */
  fps: number;
  frameCount: number | null;
  codecName: string;
  formatNames: string;
  isStillImage: boolean;
}

const STILL_IMAGE_EXTENSION = /\.(png|jpe?g|webp|bmp|avif|tiff?)$/i;
const MAX_TOOL_OUTPUT_CHARS = 1_000_000;

function runMediaTool(command: string, args: string[], timeoutMs: number, label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnMediaProcess(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(stdout);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += String(chunk);
      if (stdout.length > MAX_TOOL_OUTPUT_CHARS) stdout = stdout.slice(-MAX_TOOL_OUTPUT_CHARS);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += String(chunk);
      if (stderr.length > 8_000) stderr = stderr.slice(-4_000);
    });
    child.on('error', (error) => finish(new Error(`${label} failed to start: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) finish();
      else finish(new Error(`${label} exited ${code}: ${stderr.trim().slice(-800) || 'unknown error'}`));
    });
  });
}

function finiteNonNegative(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function positiveInteger(value: unknown): number | null {
  const number = finiteNonNegative(value);
  return number !== null && number > 0 ? Math.round(number) : null;
}

function parseFrameRate(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const [numerator, denominator] = value.split('/');
  if (denominator !== undefined) {
    const n = Number(numerator);
    const d = Number(denominator);
    return Number.isFinite(n) && Number.isFinite(d) && d > 0 && n > 0 ? n / d : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function isStillImageName(name: string): boolean {
  return STILL_IMAGE_EXTENSION.test(name);
}

/** ffprobe a local media file into the bounded slice of information planning needs. */
export async function probeMediaFile(inputPath: string, inputName = ''): Promise<MediaProbeInfo> {
  const stdout = await runMediaTool(
    ffprobeBin(),
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', inputPath],
    30_000,
    'ffprobe',
  );
  let parsed: ProbeDocument;
  try {
    parsed = JSON.parse(stdout) as ProbeDocument;
  } catch {
    throw new Error('ffprobe returned invalid JSON');
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams as ProbeStream[] : [];
  const video = streams.find((stream) => stream && stream.codec_type === 'video');
  if (!video) throw new Error('media has no video stream; track_objects needs a video or image source');
  const width = positiveInteger(video.width);
  const height = positiveInteger(video.height);
  if (!width || !height) throw new Error('could not read media dimensions with ffprobe');
  const fps = parseFrameRate(video.avg_frame_rate) || parseFrameRate(video.r_frame_rate);
  const codecName = typeof video.codec_name === 'string' ? video.codec_name : '';
  const formatNames = typeof parsed.format?.format_name === 'string' ? parsed.format.format_name : '';
  const frameCount = positiveInteger(video.nb_frames);
  const isStillImage = isStillImageName(inputName)
    || (formatNames.split(',').includes('image2') && (frameCount === null || frameCount <= 1));
  const rawDuration = finiteNonNegative(parsed.format?.duration)
    ?? finiteNonNegative(video.duration)
    ?? (frameCount && fps ? frameCount / fps : 0);
  return {
    durationSec: isStillImage ? 0 : rawDuration,
    width,
    height,
    fps: isStillImage ? 0 : fps,
    frameCount,
    codecName,
    formatNames,
    isStillImage,
  };
}

function formatRate(value: number): string {
  return String(Math.round(value * 10_000) / 10_000);
}

function boundedScaleFilter(maxSide: number): string {
  return `scale='min(${maxSide},iw)':'min(${maxSide},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

export interface PreparedTrackingMedia {
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  frameCount: number;
}

/** Trim → resample → downscale the requested source range into a bounded MP4. */
export async function prepareTrackingClip(args: {
  inputPath: string;
  inputName: string;
  timeStart: number;
  durationSec: number;
  sampleFps: number;
  tempDir: string;
}): Promise<PreparedTrackingMedia> {
  if (!(args.durationSec > 0)) throw new Error('tracking clip duration must be positive');
  if (!(args.sampleFps > 0)) throw new Error('sampleFps must be positive');
  const outputPath = join(args.tempDir, 'sam31-clip.mp4');
  const filter = [
    `fps=${formatRate(args.sampleFps)}`,
    boundedScaleFilter(OBJECT_TRACKING_LIMITS.videoMaxSide),
  ].join(',');
  await runMediaTool(
    ffmpegBin(),
    [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', args.timeStart.toFixed(3),
      '-t', args.durationSec.toFixed(3),
      '-i', args.inputPath,
      '-map', '0:v:0', '-an',
      '-vf', filter,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      outputPath,
    ],
    5 * 60_000,
    'ffmpeg (SAM 3.1 clip preparation)',
  );
  const probe = await probeMediaFile(outputPath, 'sam31-clip.mp4');
  const fps = probe.fps > 0 ? probe.fps : args.sampleFps;
  const frameCount = probe.frameCount ?? Math.max(1, Math.round((probe.durationSec || args.durationSec) * fps));
  return {
    bytes: await readFile(outputPath),
    contentType: 'video/mp4',
    fileName: 'sam31-clip.mp4',
    width: probe.width,
    height: probe.height,
    durationSec: probe.durationSec || args.durationSec,
    fps,
    frameCount,
  };
}

/** Extract one bounded frame for image-mode segmentation (still image as PNG, video frame as JPEG). */
export async function prepareTrackingFrame(args: {
  inputPath: string;
  inputName: string;
  isStillImage: boolean;
  timeSec: number;
  tempDir: string;
}): Promise<PreparedTrackingMedia> {
  const isPng = args.isStillImage;
  const fileName = isPng ? 'sam31-frame.png' : 'sam31-frame.jpg';
  const outputPath = join(args.tempDir, fileName);
  const ffmpegArgs = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];
  if (!isPng && args.timeSec > 0) ffmpegArgs.push('-ss', args.timeSec.toFixed(3));
  ffmpegArgs.push(
    '-i', args.inputPath,
    '-map', '0:v:0', '-frames:v', '1',
    '-vf', boundedScaleFilter(OBJECT_TRACKING_LIMITS.imageMaxSide),
  );
  if (!isPng) ffmpegArgs.push('-q:v', '2');
  ffmpegArgs.push(outputPath);
  await runMediaTool(ffmpegBin(), ffmpegArgs, 120_000, 'ffmpeg (SAM 3.1 frame extraction)');
  const probe = await probeMediaFile(outputPath, fileName);
  return {
    bytes: await readFile(outputPath),
    contentType: isPng ? 'image/png' : 'image/jpeg',
    fileName,
    width: probe.width,
    height: probe.height,
    durationSec: 0,
    fps: 0,
    frameCount: 1,
  };
}
