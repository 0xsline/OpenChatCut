// A 9:16 frame in the normal 320x180 box is only 101px wide. Use up to
// 212px of height (224 with its label) when small, contrasting strokes are
// present. Measure on the source preview, before drawing any grid labels.
export const DETAIL_HEIGHT = 212;

export function narrowPreview(width: number, height: number): boolean {
  return height > 180 && width > 0 && width / height <= 0.75;
}

export interface LumaPreview {
  width: number;
  pixels: Uint8Array;
}

// Look for compact bands of repeated horizontal transitions. This is a
// readability heuristic, not OCR or a confidence score from the model.
export function hasFinePrint({ width, pixels }: LumaPreview): boolean {
  if (width < 2) return false;
  const required = Math.max(8, Math.ceil(width / 12));
  let band = 0;
  for (let row = 0; row < pixels.length; row += width) {
    let edges = 0;
    for (let x = 1; x < width; x++) {
      if (Math.abs(pixels[row + x]! - pixels[row + x - 1]!) >= 48) edges++;
    }
    band = edges >= required ? band + 1 : 0;
    if (band >= 3) return true;
  }
  return false;
}

function similar(a: LumaPreview, b: LumaPreview): boolean {
  if (a.width !== b.width || a.pixels.length !== b.pixels.length) return false;
  // Background fades and word-by-word highlights can move many pixels
  // while leaving the same title in place. Compare stroke positions too.
  let changed = 0;
  let edges = 0;
  let shared = 0;
  for (let i = 1; i < a.pixels.length; i++) {
    if (Math.abs(a.pixels[i]! - b.pixels[i]!) >= 40) changed++;
    if (i % a.width === 0) continue;
    const left = Math.abs(a.pixels[i]! - a.pixels[i - 1]!) >= 48;
    const right = Math.abs(b.pixels[i]! - b.pixels[i - 1]!) >= 48;
    edges += Number(left) + Number(right);
    if (left && right) shared++;
  }
  return changed < a.pixels.length * 0.006 || (edges > 0 && shared * 3 >= edges);
}

/** Scene-change sampling can start after a title card. Probe both parts of
 * the opening gap (titles may change in place), then an uncovered ending.
 * Never displace requested samples, including duplicates. */
export async function refineOverview<T extends { timeMs: number }>(
  samples: T[], fromMs: number, toMs: number,
  inspect: (sample: T) => Promise<LumaPreview>,
  read: (timeMs: number) => Promise<T>,
): Promise<{ samples: T[]; detail: boolean }> {
  if (!samples.length || samples.length > 6) return { samples, detail: false };
  const first = samples[0]!.timeMs;
  const last = samples[samples.length - 1]!.timeMs;
  const candidates: number[] = [];
  if (first - fromMs >= 450) {
    candidates.push(fromMs + Math.min(400, (first - fromMs) * 0.3));
    if (first - fromMs >= 900) candidates.push(fromMs + Math.min(1200, (first - fromMs) * 0.7));
  }
  if (toMs - last >= 450) candidates.push(toMs - Math.min(300, (toMs - last) / 3));
  const previews: LumaPreview[] = [];
  for (const sample of samples) previews.push(await inspect(sample));
  const added: T[] = [];
  for (const target of candidates) {
    if (added.length >= 2) break;
    const ms = Math.round(target);
    if (ms < fromMs || ms >= toMs) continue;
    try {
      const sample = await read(ms);
      const image = await inspect(sample);
      if (!hasFinePrint(image) || previews.some(p => similar(p, image))) continue;
      previews.push(image);
      added.push(sample);
    } catch {
      // Optional probes should not invalidate usable frames.
    }
  }
  return {
    samples: added.length ? [...samples, ...added].sort((a, b) => a.timeMs - b.timeMs) : samples,
    detail: added.length > 0 || previews.filter(hasFinePrint).length >= 2,
  };
}
