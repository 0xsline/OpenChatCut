// Draft-timeline timing helpers for the JianYing exporter, split out of
// jianying-export.ts to respect the 500-line source ceiling.
import { execFile } from 'node:child_process';
import { ffprobeBin } from '../media-binaries.ts';
import type { JianyingExportClip } from './jianying-export.ts';

export const MICROS_PER_SECOND = 1_000_000;

/** capcut-cli keeps whole microseconds; rounding each frame boundary once keeps
 * back-to-back clips edge to edge instead of overlapping by a rounding step. */
export function framesToMicros(frames: number, fps: number): number {
  if (!Number.isFinite(frames) || frames <= 0) return 0;
  return Math.round((frames / (fps || 30)) * MICROS_PER_SECOND);
}

/** capcut-cli's parseTimeInput reads a bare number as seconds. */
export function secondsArg(micros: number): string {
  return String(micros / MICROS_PER_SECOND);
}

export function finiteAtLeast(value: unknown, min: number, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= min ? number : fallback;
}

/** Where a clip lands on the draft timeline and which media span it plays (µs). */
export interface ClipTiming {
  start: number;
  duration: number;
  sourceStart: number;
  sourceDuration: number;
  rate: number;
  /** Source cut off because it lay past the end of the file. */
  overrun: number;
}

/** Stills have no source window; only file media is trimmed or retimed. */
export function isRetimable(kind: string): boolean {
  return kind === 'video' || kind === 'audio';
}

/** A file's container duration in µs — the figure capcut-cli checks a requested
 * length against — or null when ffprobe cannot read it. */
export function probeMediaMicros(file: string): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file],
      { timeout: 30_000 }, (error, stdout) => {
        const seconds = error ? Number.NaN : Number(String(stdout).trim());
        resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * MICROS_PER_SECOND) : null);
      });
  });
}

/** null when the clip's in-point lies past the end of its file. */
export function clipTiming(clip: JianyingExportClip, fps: number, mediaLength: number | null): ClipTiming | null {
  const startFrame = finiteAtLeast(clip.startFrame, 0, 0);
  const start = framesToMicros(startFrame, fps);
  const duration = Math.max(0, framesToMicros(startFrame + finiteAtLeast(clip.durationInFrames, 0, 0), fps) - start);
  const retimable = isRetimable(clip.kind);
  const requestedRate = retimable ? finiteAtLeast(clip.playbackRate, 0.01, 1) : 1;
  const rate = Math.abs(requestedRate - 1) < 1e-6 ? 1 : requestedRate;
  const sourceStart = retimable ? framesToMicros(finiteAtLeast(clip.srcInFrame, 0, 0), fps) : 0;
  const sourceDuration = Math.round(duration * rate);
  if (mediaLength === null) return { start, duration, sourceStart, sourceDuration, rate, overrun: 0 };
  // Frame counts are rounded from the file's duration, so a clip that runs to
  // its end can overshoot it by up to half a frame. capcut-cli rejects a length
  // more than 10 ms past its own probe, and CapCut replays a source range that
  // overruns its material from 0, so the window stops at the file's end.
  const available = mediaLength - sourceStart;
  if (available <= 0) return null;
  const clamped = Math.min(sourceDuration, available);
  const overrun = sourceDuration - clamped;
  return { start, duration: overrun ? Math.round(clamped / rate) : duration, sourceStart, sourceDuration: clamped, rate, overrun };
}

export function isVideoKind(kind: string): boolean {
  return kind === 'video' || kind === 'image' || kind === 'gif';
}

export function isAudioKind(kind: string): boolean {
  return kind === 'audio';
}

