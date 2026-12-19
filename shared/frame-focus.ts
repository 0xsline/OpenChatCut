export type FrameFocus = [number, number, number, number];

export function frameFocus(value: unknown): FrameFocus | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length !== 4 ||
    !value.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) ||
    value[2] < 0.02 || value[3] < 0.02 || value[0] + value[2] > 1 || value[1] + value[3] > 1) {
    throw new Error('focus: expected normalized [x, y, width, height] inside frame, minimum side 0.02');
  }
  return value as FrameFocus;
}

export function focusFilter({ focus, edge }: { focus: FrameFocus; edge: number }) {
  const [x, y, width, height] = frameFocus(focus)!;
  // FFmpeg crops decoded pixels before scaling. Do not inflate a tiny region.
  return `crop=w=max(1\\,ceil(iw*${width})):h=max(1\\,ceil(ih*${height})):x=floor(iw*${x}):y=floor(ih*${y}):exact=1,` +
    `scale='min(iw,${edge})':'min(ih,${edge})':force_original_aspect_ratio=decrease`;
}

// Preserve every original timestamp (including both sides of cuts and the last frame).
// First inspect a changed background under a persistent overlay, then settled entrances.
export function supplementFrames({ times, cuts, layers, fps, start, end, limit }: {
  times: number[]; cuts: number[]; layers: [number,number][]; fps: number;
  start: number; end: number; limit: number;
}) {
  const added: number[] = [];
  const consider = (at: number, until: number) => {
    if (added.length >= 2 || times.length + added.length >= limit) return;
    if (at < start || at >= end || until - at < 2 / fps) return;
    const t = Math.round((at + Math.min(0.25, (until - at) / 2)) * fps) / fps;
    if (t >= end || t >= until || t <= at || [...times,...added].some(v => Math.abs(v - t) < 0.08)) return;
    added.push(t);
  };
  const points = [...new Set(cuts)].sort((a,b) => a-b);
  for (const [i, cut] of points.entries()) {
    if (added.length >= 2 || times.length + added.length >= limit) break;
    const layer = layers.find(([s,e]) => s < cut && e > cut);
    if (layer) consider(cut, Math.min(layer[1], points[i+1] ?? end, end));
  }
  for (const [s,e] of layers) if (e - s >= 0.6) consider(s, Math.min(e, end));
  return [...times, ...added].sort((a,b) => a-b);
}
