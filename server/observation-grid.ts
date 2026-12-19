import { DETAIL_HEIGHT, narrowPreview, refineOverview } from '../shared/observation-detail.ts';
import { createRequire } from 'node:module';
import { observationGrid, previewSize, SHEET_BASE64_LIMIT } from '../shared/observation-grid.ts';
import { tileContactSheet, type GridCell, type TileOptions } from './frame-grid.ts';

const loadSharp = () => createRequire(import.meta.url)('sharp') as typeof import('sharp').default;

export async function refineAssetFrames<T extends GridCell & { timeMs: number }>(
  cells: T[], fromMs: number, toMs: number, read: (timeMs: number) => Promise<T>,
) {
  const original = { samples: cells, detail: false };
  if (!cells.length) return original;
  try {
    const sharp = loadSharp();
    const { width, height } = await sharp(cells[0]!.jpeg).metadata();
    if (!narrowPreview(width, height)) return original;
    const size = previewSize(width, height, 320, DETAIL_HEIGHT);
    return await refineOverview(cells, fromMs, toMs, async cell => ({
      width: size.width,
      pixels: await sharp(cell.jpeg).resize(size.width, size.height, { fit: 'fill' }).greyscale().raw().toBuffer(),
    }), read);
  } catch {
    // If pixel inspection is unavailable, keep the original overview.
    return original;
  }
}

/** Render once from the source JPEGs. Keep the old FFmpeg backend for desktop
 * packages without native image support. Single-image callers include scopes. */
export async function observationSheet(cells: GridCell[], opts: TileOptions & { detail?: boolean } = {}): Promise<Buffer> {
  if (cells.length < 2) return tileContactSheet(cells, opts);
  try {
    const sharp = loadSharp();
    const maxWidth = Math.max(120, Math.min(640, opts.cellWidth ?? 320)) & ~1;
    const sizes = await Promise.all(cells.map(async cell => {
      const { width, height } = await sharp(cell.jpeg).metadata();
      return previewSize(width, height, maxWidth, opts.detail && narrowPreview(width, height) ? DETAIL_HEIGHT : undefined);
    }));
    const grid = observationGrid(cells.length, Math.max(...sizes.map(s => s.width)),
      Math.max(...sizes.map(s => s.height)), opts.cols);
    const overlays: import('sharp').OverlayOptions[] = [];
    const width = grid.cols * grid.width;
    const height = grid.rows * grid.height;
    const labels: string[] = [];
    for (const [index, cell] of cells.entries()) {
      const size = sizes[index]!;
      const x = (index % grid.cols) * grid.width;
      const y = Math.floor(index / grid.cols) * grid.height;
      const pixels = await sharp(cell.jpeg).resize(size.width, size.height, { fit: 'fill' })
        .removeAlpha().toColourspace('srgb').raw().toBuffer();
      overlays.push({
        input: pixels, raw: { ...size, channels: 3 },
        left: x + Math.floor((grid.width - size.width) / 2),
        top: y + Math.floor((grid.height - 12 - size.height) / 2),
      });
      const text = cell.label.replace(/[^a-zA-Z0-9 .:·#-]/g, '');
      const label = text && text.length * 7 + 4 <= grid.width ? text : '#' + (index + 1);
      labels.push(`<text x="${x + 2}" y="${y + grid.height - 2}">${label}</text>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g font-family="monospace" font-size="10" fill="white">${labels.join('')}</g></svg>`;
    overlays.push({ input: Buffer.from(svg) });
    const output = sharp({ create: { width, height, channels: 3, background: 'black' } }).composite(overlays);
    const png = await output.clone().png().toBuffer();
    if (png.length * 4 / 3 <= SHEET_BASE64_LIMIT) return png;
    for (const quality of [94, 84, 72]) {
      const jpeg = await output.clone().jpeg({ quality }).toBuffer();
      if (jpeg.length * 4 / 3 <= SHEET_BASE64_LIMIT) return jpeg;
    }
  } catch {
    // Missing sharp or SVG rendering support must not prevent visual review.
  }
  return tileContactSheet(cells, opts);
}

export async function cropStill(base64: string, [x,y,w,h]: number[], edge: number) {
  const image = loadSharp()(Buffer.from(base64, 'base64'));
  const { width, height } = await image.metadata();
  const left = Math.floor(x * width);
  const top = Math.floor(y * height);
  const rect = { left, top, width: Math.min(width-left, Math.ceil(w*width)),
    height: Math.min(height-top, Math.ceil(h*height)) };
  return (await image.extract(rect).resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 }).toBuffer()).toString('base64');
}
