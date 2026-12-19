/** Fit inside the existing preview box. Keep all samples and reserve a label
 * strip outside the source image (numbers and subtitles can touch any edge). */
export function previewSize(width: number, height: number, maxWidth: number, heightLimit?: number) {
  if (!(width > 0 && height > 0)) throw new Error('Missing preview dimensions');
  const maxHeight = heightLimit ?? (Math.round(maxWidth * 9 / 16) & ~1);
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function observationGrid(count: number, contentWidth: number, contentHeight: number, columns?: number) {
  const width = Math.max(80, contentWidth);
  const height = contentHeight + 12;
  // Minimise occupied image patches. Prefer a less elongated sheet on ties.
  const candidates = columns ? [Math.max(1, Math.min(columns, count))]
    : Array.from({ length: Math.min(count, 8) }, (_, i) => i + 1);
  const layouts = candidates.map(cols => {
    const rows = Math.ceil(count / cols);
    const w = cols * width;
    const h = rows * height;
    return { cols, rows, patches: Math.ceil(w / 32) * Math.ceil(h / 32), longest: Math.max(w, h) };
  });
  const best = layouts.sort((a, b) =>
    Number(a.longest > 1536) - Number(b.longest > 1536) ||
    a.patches - b.patches || a.longest - b.longest)[0]!;
  return { width, height, cols: best.cols, rows: best.rows };
}

// The server-run envelope is 768 KiB including base64, JSON and metadata.
export const SHEET_BASE64_LIMIT = 700 * 1024;

export function frameMime(base64: string): 'image/png' | 'image/jpeg' {
  return base64.startsWith('iVBORw0KGgo') ? 'image/png' : 'image/jpeg';
}
