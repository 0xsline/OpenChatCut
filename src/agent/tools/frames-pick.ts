// Frame sampling for the view_*_frames tools, split out of frames-tool.ts
// to respect the 500-line source ceiling.
type Args = Record<string, unknown>;

export const MAX_FRAMES = 8;

/** Midpoints of n equal blocks in [0, total). */
export function evenMidpoints(total: number, count: number): number[] {
  const n = Math.max(1, Math.min(MAX_FRAMES, Math.round(count)));
  const t = Math.max(1, total);
  return Array.from({ length: n }, (_, i) => Math.min(Math.ceil(t) - 1, Math.round(((i + 0.5) / n) * t)));
}

/** Resolve which frames to render: sourceTimesMs → frames → seconds → range midpoints → full midpoints. */
export function pickFrames(
  args: Args,
  total: number,
  fps: number,
  defaultCount: number,
): number[] {
  let frames: number[];
  if (Array.isArray(args.sourceTimesMs) && args.sourceTimesMs.length) {
    frames = args.sourceTimesMs.map((ms) => Math.round((Number(ms) / 1000) * fps));
  } else if (Array.isArray(args.frames) && args.frames.length) {
    frames = args.frames.map(Number);
  } else if (Array.isArray(args.seconds) && args.seconds.length) {
    frames = args.seconds.map((s) => Math.round(Number(s) * fps));
  } else {
    const fromS = typeof args.fromSeconds === 'number' ? args.fromSeconds : null;
    const toS = typeof args.toSeconds === 'number' ? args.toSeconds : null;
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.round(Number(args.count) || defaultCount)));
    if (fromS != null && toS != null && toS > fromS) {
      const fromF = Math.max(0, Math.round(fromS * fps));
      const toF = Math.min(total, Math.round(toS * fps));
      const span = Math.max(1, toF - fromF);
      frames = evenMidpoints(span, count).map((f) => fromF + f);
    } else {
      frames = evenMidpoints(total, count);
    }
  }
  return [...new Set(
    frames.map((f) => Math.max(0, Math.min(Math.max(0, total - 1), Math.round(f)))),
  )].slice(0, MAX_FRAMES);
}
