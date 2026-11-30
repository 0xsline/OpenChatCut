import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions,
  type SpawnOptionsWithStdioTuple,
  type SpawnOptionsWithoutStdio,
  type StdioNull,
  type StdioPipe,
} from 'node:child_process';
import { availableParallelism, constants, setPriority } from 'node:os';

const activeMediaProcesses = new Set<ChildProcess>();
let mediaStartsPaused = false;
/** Refuse shutdown while a child could outlive Electron and keep writing media. */
export function pauseMediaProcessesForRestart(): () => void {
  if (activeMediaProcesses.size) throw new Error('媒体处理仍在运行，请等待转码或导出完成后再迁移。');
  mediaStartsPaused = true;
  return () => { mediaStartsPaused = false; };
}

/** Cap ffmpeg worker threads so a single encode cannot saturate the whole
 * machine and starve the editor or other Node/Electron applications. */
export function ffmpegThreadCount(cores: number = availableParallelism()): number {
  const override = Number(process.env.OPENCHATCUT_FFMPEG_THREADS);
  if (Number.isFinite(override) && override >= 1) {
    return Math.max(1, Math.min(Math.floor(override), Math.max(1, cores)));
  }
  return Math.max(1, Math.ceil(cores * 0.75));
}

/** Codec-scoped thread option. Place it in each input or output option group
 * that should be capped; an option before `-i` does not limit output encoders. */
export function ffmpegThreadArgs(cores: number = availableParallelism()): string[] {
  return ['-threads', String(ffmpegThreadCount(cores))];
}

/** Merge spawn options with windowsHide: the packaged desktop app is a GUI
 * process with no console, so every unhidden ffmpeg/ffprobe child would pop
 * its own console window. */
export function withWindowsHide(options: SpawnOptions = {}): SpawnOptions {
  return { ...options, windowsHide: true };
}

/**
 * Spawn a media tool (ffmpeg/ffprobe) at below-normal OS priority so import,
 * normalization, preview derivatives and export never compete with the user's
 * foreground applications for CPU time. Best-effort on every platform.
 */
export function spawnMediaProcess(
  command: string,
  args: string[],
  options: SpawnOptionsWithoutStdio,
): ChildProcessWithoutNullStreams;
export function spawnMediaProcess(
  command: string,
  args: string[],
  options: SpawnOptionsWithStdioTuple<StdioNull, StdioPipe, StdioPipe>,
): ChildProcessWithoutNullStreams;
export function spawnMediaProcess(
  command: string,
  args: string[],
  options: SpawnOptionsWithStdioTuple<StdioNull, StdioNull, StdioPipe>,
): ChildProcessWithoutNullStreams;
export function spawnMediaProcess(
  command: string,
  args: string[],
  options: SpawnOptions,
): ChildProcess;
export function spawnMediaProcess(
  command: string,
  args: string[],
  options: SpawnOptions = {},
): ChildProcess {
  if (mediaStartsPaused) throw new Error('存储迁移重启中，已暂停新的媒体处理。');
  const child = spawn(command, args, withWindowsHide(options));
  activeMediaProcesses.add(child);
  child.once('close', () => activeMediaProcesses.delete(child));
  child.once('error', () => activeMediaProcesses.delete(child));
  if (child.pid !== undefined) {
    try {
      setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Priority adjustment is best-effort; the child still runs.
    }
  }
  return child;
}
