// Browser-side contact sheet for blob:/data: sources (upload-in-progress placeholders).
// view_asset_frames can use editor-local bytes before remoteUrl exists; this is
// Browser fallback: <video> seek + canvas → tile via /api is unavailable for
// blob URLs, so we assemble a simple grid with Canvas 2D in the page.
import { observationGrid, previewSize, SHEET_BASE64_LIMIT } from '../../../shared/observation-grid';
import type { MediaAsset } from '../../editor/types';

const MAX_SAMPLES = 16;

function sampleTimesMs(durationMs: number, count: number, fromMs = 0, toMs?: number): number[] {
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(count)));
  const lo = Math.max(0, fromMs);
  const hi = Math.max(lo + 1, Math.min(durationMs, toMs ?? durationMs));
  const span = hi - lo;
  return Array.from({ length: n }, (_, i) => Math.min(Math.ceil(hi) - 1, Math.round(lo + ((i + 0.5) / n) * span)));
}

function formatLabel(ms: number): string {
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function loadVideo(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    const onErr = () => reject(new Error('video load failed'));
    v.addEventListener('error', onErr, { once: true });
    v.addEventListener('loadeddata', () => {
      v.removeEventListener('error', onErr);
      resolve(v);
    }, { once: true });
    v.src = src;
  });
}

async function seekTo(v: HTMLVideoElement, timeSec: number): Promise<void> {
  // HTML video displays the frame covering the requested instant. A fixed
  // 50ms margin skips up to three frames at 60fps.
  const target = Math.min(timeSec, Math.max(0, v.duration - 0.000001));
  if (v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - target) < 0.000001) return;
  const events = new AbortController();
  try {
    await new Promise<void>((resolve, reject) => {
      v.addEventListener('seeked', () => resolve(), { signal: events.signal });
      v.addEventListener('error', () => reject(new Error('seek failed')), { signal: events.signal });
      v.currentTime = target;
    });
  } finally {
    events.abort();
  }
}

/**
 * Build a labeled contact sheet from a blob:/data: video URL.
 * Returns a base64 image (no data: prefix) + labels, or null if not in browser / not video.
 */
export async function extractBlobContactSheet(
  src: string,
  opts: {
    sourceTimesMs?: number[];
    count?: number;
    fromMs?: number;
    toMs?: number;
  } = {},
): Promise<{ base64: string; labels: string[]; sourceTimesMs: number[]; sampleCount: number } | null> {
  if (typeof document === 'undefined') return null;
  if (!src.startsWith('blob:') && !src.startsWith('data:')) return null;

  let video: HTMLVideoElement;
  try {
    video = await loadVideo(src);
  } catch {
    return null;
  }

  try {
    const durationMs = Math.round(video.duration * 1000);
    if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
    const times = opts.sourceTimesMs?.length
      ? opts.sourceTimesMs.filter(t => Number.isFinite(t) && t >= 0).slice(0, MAX_SAMPLES)
      : sampleTimesMs(durationMs, opts.count ?? 12, opts.fromMs ?? 0, opts.toMs);
    const samples: { ms: number; image: HTMLCanvasElement }[] = [];
    const decoded = new Map<number, HTMLCanvasElement>();
    for (const ms of times) {
      if (ms > durationMs) continue;
      let image = decoded.get(ms);
      if (!image) {
        try {
          await seekTo(video, ms / 1000);
          const size = previewSize(video.videoWidth, video.videoHeight, times.length > 9 ? 280 : 320);
          image = document.createElement('canvas');
          image.width = size.width;
          image.height = size.height;
          const ctx = image.getContext('2d');
          if (!ctx) continue;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(video, 0, 0, size.width, size.height);
          decoded.set(ms, image);
        } catch {
          continue;
        }
      }
      samples.push({ ms, image });
    }
    if (!samples.length) return null;
    const grid = observationGrid(samples.length, Math.max(...samples.map(s => s.image.width)),
      Math.max(...samples.map(s => s.image.height)));
    const canvas = document.createElement('canvas');
    canvas.width = grid.cols * grid.width;
    canvas.height = grid.rows * grid.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '10px monospace';
    const labels = samples.map(({ ms, image }, i) => {
      const x = (i % grid.cols) * grid.width;
      const y = Math.floor(i / grid.cols) * grid.height;
      ctx.drawImage(image, x + Math.floor((grid.width - image.width) / 2),
        y + Math.floor((grid.height - 12 - image.height) / 2));
      const label = formatLabel(ms);
      ctx.fillText(label, x + 2, y + grid.height - 2, grid.width - 4);
      return label;
    });
    let base64 = canvas.toDataURL('image/png').split(',')[1]!;
    for (const quality of [0.94, 0.84, 0.72]) {
      if (base64.length <= SHEET_BASE64_LIMIT) break;
      base64 = canvas.toDataURL('image/jpeg', quality).split(',')[1]!;
    }
    return { base64, labels, sourceTimesMs: samples.map(s => s.ms), sampleCount: samples.length };
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export async function extractBlobImagePreview(src: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  if (!src.startsWith('blob:') && !src.startsWith('data:')) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 640;
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) { resolve(null); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', 0.88).replace(/^data:image\/jpeg;base64,/, ''));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function isBlobishSrc(src: string | undefined): boolean {
  return !!src && (src.startsWith('blob:') || src.startsWith('data:'));
}

export type { MediaAsset };
