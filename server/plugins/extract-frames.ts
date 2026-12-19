import { frameFocus, focusFilter, type FrameFocus } from '../../shared/frame-focus.ts';
// POST /api/extract-frames — ffmpeg contact sheet for a local /media/uploads video.
// view_asset_frames fast path: sample sourceTimesMs (or evenly spaced midpoints),
// stamp labels, and tile them into one image without invoking Remotion.
import { frameMime } from '../../shared/observation-grid.ts';
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isSafeUploadName, resolveUploadFile } from '../media-dir.ts';
import { formatTimeLabel } from '../frame-grid.ts';
import { readVideoSample } from '../last-video-frame.ts';
import { observationSheet, refineAssetFrames } from '../observation-grid.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { resolveHwDecodeArgs } from '../media-acceleration.ts';
import { ffmpegThreadArgs, spawnMediaProcess } from '../media-process.ts';

const MAX_JSON = 32 * 1024;
const MAX_SAMPLES = 20;
const DEFAULT_SAMPLES = 12;
const FFMPEG_TIMEOUT_MS = 10 * 60_000;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage, max = MAX_JSON): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function uploadNameFromSrc(src: string): string | null {
  const clean = decodeURIComponent((src.split('?')[0] ?? '').trim());
  const m = clean.match(/^\/media\/uploads\/([^/]+)$/);
  if (!m) return null;
  return isSafeUploadName(m[1]) ? m[1] : null;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnMediaProcess(cmd, [...ffmpegThreadArgs(), ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${cmd} timed out`));
    }, timeoutMs);
    child.stderr?.on('data', (c: Buffer) => {
      stderr += String(c);
      if (stderr.length > 8000) stderr = stderr.slice(-4000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exit ${code}: ${stderr.slice(-400)}`));
    });
  });
}

async function probeDurationMs(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawnMediaProcess(ffprobeBin(), [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=nw=1:nk=1',
      path,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout?.on('data', (c: Buffer) => { out += String(c); });
    child.on('error', reject);
    child.on('close', (code) => {
      const sec = Number(out.trim());
      if (code === 0 && Number.isFinite(sec) && sec > 0) resolve(Math.round(sec * 1000));
      else reject(new Error('ffprobe duration failed'));
    });
  });
}

/** Midpoints of N equal blocks in [fromMs, toMs). */
export function sampleTimesMs(fromMs: number, toMs: number, count: number): number[] {
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(count)));
  const lo = Math.max(0, fromMs);
  const hi = Math.max(lo + 1, toMs);
  const span = hi - lo;
  return Array.from({ length: n }, (_, i) => Math.min(Math.ceil(hi) - 1, Math.round(lo + ((i + 0.5) / n) * span)));
}

// ── Remove nearly duplicates ───────────────────────────────────────────────────────
// Uniform sampling will result in N almost identical pictures on fixed-camera asset, and burning visual tokens in vain will not help.
// position. First use ffmpeg scene detection to pick out the moments when "the picture really changes", and then use uniform sampling to fill in the gaps.
// Analysis is done at scaled down to 160 width, 2fps, at a bounded cost; any failure silently falls back to uniform sampling.

/** Scene difference threshold (0..1): low enough to capture the action changes in the camera, not just hard cuts.*/
const SCENE_THRESHOLD = 0.08;
const SCENE_ANALYSIS_TIMEOUT_MS = 20_000;

/** The moment when the picture changes significantly (milliseconds, ascending order). Returns empty array on failure = caller falls back to uniform sampling.*/
function sceneChangeTimesMs(input: string, fromMs: number, toMs: number): Promise<number[]> {
  return (async () => {
    const hwDecode = await resolveHwDecodeArgs(ffmpegBin(), undefined);
    return new Promise((resolve) => {
      const times: number[] = [];
    const child = spawnMediaProcess(ffmpegBin(), [
      '-nostdin', '-hide_banner', ...ffmpegThreadArgs(),
      ...hwDecode,
      '-ss', String(Math.max(0, fromMs) / 1000),
      '-t', String(Math.max(0, toMs - fromMs) / 1000),
      '-i', input,
      '-an', '-sn',
      '-vf', `scale=160:-2,fps=2,select='gt(scene,${SCENE_THRESHOLD})',showinfo`,
      '-f', 'null', '-',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let tail = '';
    const done = (): void => { child.kill('SIGKILL'); resolve(times); };
    const timer = setTimeout(done, SCENE_ANALYSIS_TIMEOUT_MS);
    child.stderr?.on('data', (chunk: Buffer) => {
      // Streaming analysis of pts_time avoids storing the entire showinfo in memory
      tail += String(chunk);
      const lines = tail.split('\n');
      tail = lines.pop() ?? '';
      for (const line of lines) {
        const m = /pts_time:([0-9.]+)/.exec(line);
        if (m) times.push(Math.round(fromMs + Number(m[1]) * 1000));
      }
    });
    child.on('error', () => { clearTimeout(timer); resolve([]); });
    child.on('close', () => { clearTimeout(timer); resolve(times); });
    });
  })();
}

/**
 * The change time is given priority, and the samples are evenly sampled to complete count sampling points (in ascending order, not too close to each other).
 * Pure function, easy to test.
 */
export function pickDistinctTimes(
  candidates: readonly number[],
  fromMs: number,
  toMs: number,
  count: number,
): number[] {
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(count)));
  const lo = Math.max(0, fromMs);
  const hi = Math.max(lo + 1, toMs);
  const minGap = (hi - lo) / (n * 2); // Those that are too close together will be counted as being in the same place and will not occupy the same space again.
  const picked: number[] = [];
  const tryPush = (t: number): void => {
    if (picked.length >= n || t < lo || t >= hi) return;
    if (picked.some((p) => Math.abs(p - t) < minGap)) return;
    picked.push(t);
  };
  // When there are more candidates than places, they will be divided evenly in order to avoid only taking the first pile.
  const sorted = [...candidates].filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  const stride = sorted.length > n ? sorted.length / n : 1;
  for (let i = 0; i < sorted.length && picked.length < n; i += 1) {
    if (stride > 1 && Math.floor(i % stride) !== 0) continue;
    tryPush(sorted[i]!);
  }
  for (const t of sampleTimesMs(lo, hi, n)) tryPush(t);
  return picked.sort((a, b) => a - b);
}

export function frameSeekArgs(timeMs: number): string[] {
  const seconds = Math.max(0, timeMs / 1000);
  // Images have a single frame: putting `-ss 0` before `-i` can consume it.
  return seconds > 0 ? ['-ss', String(seconds)] : [];
}

async function extractOneFrame(input: string, timeMs: number, outPath: string, resolution?: number, focus?: FrameFocus): Promise<void> {
  await run(ffmpegBin(), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    ...(await resolveHwDecodeArgs(ffmpegBin(), undefined)),
    ...frameSeekArgs(timeMs),
    '-i', input,
    '-frames:v', '1',
    ...(resolution ? ['-vf', focus ? focusFilter({ focus, edge: resolution }) : `scale=${resolution}:${resolution}:force_original_aspect_ratio=decrease`] : []),
    '-q:v', '4',
    outPath,
  ], FFMPEG_TIMEOUT_MS);
}

export function extractFramesPlugin(): Plugin {
  return {
    name: 'openchatcut-extract-frames',
    configureServer(server) {
      server.middlewares.use('/api/extract-frames', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        const work = await mkdtemp(join(tmpdir(), 'cc-frames-'));
        try {
          const body = (await readJson(req)) as {
            src?: string;
            sourceTimesMs?: unknown;
            count?: number;
            fromMs?: number;
            toMs?: number;
            cols?: number;
            focus?: unknown;
            resolution?: number;
            individual?: boolean;
            adaptive?: boolean;
          };
          const src = String(body.src ?? '').trim();
          const name = uploadNameFromSrc(src);
          if (!name) {
            sendJson(res, 400, { error: 'src must be /media/uploads/<safe-name>' });
            return;
          }
          const inputPath = resolveUploadFile(name);
          if (!inputPath || !existsSync(inputPath)) {
            sendJson(res, 404, { error: `media not found: ${name}` });
            return;
          }

          let times: number[];
          let overview: { fromMs: number; toMs: number } | undefined;
          if (Array.isArray(body.sourceTimesMs) && body.sourceTimesMs.length) {
            times = body.sourceTimesMs
              .map((t) => Number(t))
              .filter((t) => Number.isFinite(t) && t >= 0)
              .slice(0, MAX_SAMPLES);
          } else {
            const durationMs = await probeDurationMs(inputPath);
            const fromMs = typeof body.fromMs === 'number' && body.fromMs >= 0 ? body.fromMs : 0;
            const toMs = typeof body.toMs === 'number' && body.toMs > fromMs
              ? Math.min(body.toMs, durationMs)
              : durationMs;
            const count = typeof body.count === 'number' ? body.count : DEFAULT_SAMPLES;
            if (body.adaptive === true && count === 6 && !body.individual && body.resolution === undefined && body.cols === undefined) {
              overview = { fromMs, toMs };
            }
            // Changes are given priority (the fixed camera position will not return N pictures of the same image); analysis failure automatically returns to uniform sampling
            const scenes = await sceneChangeTimesMs(inputPath, fromMs, toMs);
            times = scenes.length
              ? pickDistinctTimes(scenes, fromMs, toMs, count)
              : sampleTimesMs(fromMs, toMs, count);
          }
          if (!times.length) {
            sendJson(res, 400, { error: 'no sample times' });
            return;
          }

          let focus: FrameFocus | undefined;
          try {
            focus = frameFocus(body.focus);
            if (focus && !body.individual) throw new Error();
          } catch {
            sendJson(res, 400, { error: 'Invalid focus or layout' });
            return;
          }
          const size = body.resolution;
          if (size !== undefined && (!Number.isInteger(size) || size < 160 || size > 1024)) {
            sendJson(res, 400, { error: 'Invalid resolution' });
            return;
          }
          let cells: { jpeg: Buffer; label: string; timeMs: number }[] = [];
          const decoded = new Map<number, Buffer>();
          let attempt = 0;
          const read = async (t: number) => {
            const framePath = join(work, `f-${attempt++}.jpg`);
            const jpeg = decoded.get(t) ?? await readVideoSample(inputPath, framePath, t / 1000,
              at => extractOneFrame(inputPath, at * 1000, framePath, size ?? (body.individual ? 640 : undefined), focus));
            decoded.set(t, jpeg);
            return { timeMs: t, jpeg, label: formatTimeLabel(t) };
          };
          for (const t of times) {
            try {
              cells.push(await read(t));
            } catch (err) {
              server.config.logger.info(
                `[extract-frames] skip t=${t}ms: ${err instanceof Error ? err.message : String(err)}`,
              );
            }
          }
          if (!cells.length) {
            sendJson(res, 422, { error: 'could not extract any frames (codec/corrupt?)' });
            return;
          }

          if (body.individual === true) {
            sendJson(res, 200, { samples: cells.map(({ jpeg, timeMs }) => ({ timeMs, base64: jpeg.toString('base64') })) });
            return;
          }
          let detail = false;
          if (overview) {
            const refined = await refineAssetFrames(cells, overview.fromMs, overview.toMs, read);
            cells = refined.samples;
            detail = refined.detail;
          }
          const cols = typeof body.cols === 'number' && body.cols > 0
            ? Math.min(8, Math.round(body.cols))
            : undefined;
          const sheet = await observationSheet(cells, {
            cellWidth: cells.length > 9 ? 280 : 320,
            cols, detail,
          });

          const base64 = sheet.toString('base64');
          sendJson(res, 200, {
            ok: true,
            base64,
            mediaType: frameMime(base64),
            sampleCount: cells.length,
            sourceTimesMs: cells.map(cell => cell.timeMs),
            labels: cells.map((c) => c.label),
            renderedBy: 'ffmpeg',
            note: `contact sheet · ${cells.length} samples from ${name}`,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          server.config.logger.error(`[extract-frames] ${message}`);
          const status = /ENOENT|spawn ffmpeg|spawn ffprobe/i.test(message) ? 503 : 500;
          sendJson(res, status, { error: message });
        } finally {
          await rm(work, { recursive: true, force: true }).catch(() => {});
        }
      });
    },
  };
}
