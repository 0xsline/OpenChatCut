// Run with: npx tsx server/observation-grid.verify.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { hasFinePrint, narrowPreview, refineOverview } from '../shared/observation-detail.ts';
import { frameMime, observationGrid, previewSize, SHEET_BASE64_LIMIT } from '../shared/observation-grid.ts';
import { ffmpegBin } from './media-binaries.ts';
import { lastDisplayTime, readVideoSample } from './last-video-frame.ts';
import { observationSheet, refineAssetFrames } from './observation-grid.ts';
import { sampleTimesMs } from './plugins/extract-frames.ts';

const size = previewSize(1080, 1920, 320);
assert.deepEqual(size, { width: 101, height: 180 });
assert.deepEqual(observationGrid(6, 320, 180), { cols: 2, rows: 3, width: 320, height: 192 });
assert.equal(observationGrid(8, 101, 180, 2).cols, 2, 'preserve cut pairs');
assert.deepEqual(sampleTimesMs(8, 9, 3), [8, 8, 8], 'end is exclusive, including repeated samples');

const cells = await Promise.all(Array.from({ length: 6 }, async (_, index) => ({
  label: String(index),
  jpeg: await sharp({ create: {
    ...size, channels: 3, background: { r: index * 40, g: 100, b: 200 - index * 30 },
  } }).jpeg().toBuffer(),
})));
const sheet = await observationSheet(cells);
const base64 = sheet.toString('base64');
assert.equal(frameMime(base64), 'image/png');
assert.ok(base64.length <= SHEET_BASE64_LIMIT);
assert.equal(frameMime(cells[0]!.jpeg.toString('base64')), 'image/jpeg');
const { width, height } = await sharp(sheet).metadata();
assert.deepEqual([width, height], [606, 192]);
for (const [index, cell] of cells.entries()) {
  const pixels = await sharp(sheet).extract({ top: 0, left: index * size.width, ...size })
    .removeAlpha().raw().toBuffer();
  assert.ok(pixels.equals(await sharp(cell.jpeg).raw().toBuffer()), 'preserve every pixel and frame order');
}

// Simulate a short opening card that changes wording before the first cut.
// The second card shares a background but has distinct stroke positions.
const plain = { width: 96, pixels: new Uint8Array(96 * 180) };
function card(row: number, background = 0) {
  const pixels = new Uint8Array(plain.pixels.length).fill(background);
  for (let y = row; y < row + 9; y++) {
    for (let x = 18; x < 78; x += 4) pixels.fill(235, y * 96 + x, y * 96 + x + 2);
  }
  return { width: 96, pixels };
}
assert.equal(narrowPreview(1080, 1920), true);
assert.equal(narrowPreview(1920, 1080), false);
assert.equal(hasFinePrint(plain), false);
assert.equal(hasFinePrint(card(45)), true);
const base = [6000, 7000, 8200, 9500, 11000, 12400].map(timeMs => ({ timeMs, preview: plain }));
const overview = (read: (timeMs: number) => Promise<typeof base[number]>) =>
  refineOverview(base, 4000, 14000, async sample => sample.preview, read);
const cards = await overview(async timeMs => ({ timeMs, preview: card(timeMs < 5000 ? 45 : 90) }));
assert.deepEqual(cards.samples.map(s => s.timeMs), [4400, 5200, ...base.map(s => s.timeMs)]);
assert.equal(cards.detail, true);
const sameTitle = await overview(async timeMs => ({
  timeMs, preview: timeMs < 6000 ? card(45, timeMs < 5000 ? 0 : 100) : card(100),
}));
assert.deepEqual(sameTitle.samples.map(s => s.timeMs), [4400, ...base.map(s => s.timeMs), 13700],
  'do not spend a second slot on a background fade with the same title');
const noTitle = await overview(async timeMs => ({ timeMs, preview: plain }));
assert.strictEqual(noTitle.samples, base);
assert.equal(noTitle.detail, false);
const failed = await overview(async () => { throw Error('unreadable candidate'); });
assert.strictEqual(failed.samples, base);
const duplicate = await refineOverview([{ timeMs: 3 }, { timeMs: 3 }], 3, 4,
  async () => plain, async () => { throw Error('no room'); });
assert.deepEqual(duplicate.samples.map(s => s.timeMs), [3, 3]);
const basic = cells.map((c, i) => ({ ...c, timeMs: base[i]!.timeMs }));
const fallback = await refineAssetFrames(basic, 4000, 14000, async () => { throw Error('unexpected'); });
assert.strictEqual(fallback.samples, basic, 'small source frames must not be upscaled for refinement');
const high = await sharp({ create: { width: 540, height: 960, channels: 3, background: 'black' } }).jpeg().toBuffer();
const portrait = basic.map(c => ({ ...c, jpeg: high }));
const refined = await refineAssetFrames(portrait, 4000, 14000, async timeMs => {
  const image = card(timeMs === 4400 ? 45 : 90);
  const jpeg = await sharp(image.pixels, { raw: { width: image.width, height: 180, channels: 1 } })
    .resize(540, 960, { fit: 'fill' }).jpeg().toBuffer();
  return { timeMs, jpeg, label: 'title' };
});
assert.equal(refined.samples.length, 8);
const expanded = await observationSheet(refined.samples, { detail: refined.detail });
const metadata = await sharp(expanded).metadata();
assert.deepEqual([metadata.width, metadata.height], [476, 448]);
assert.ok(expanded.toString('base64').length <= SHEET_BASE64_LIMIT);

const tail = {
  format: { start_time: '2' },
  streams: [{ start_time: '2', duration: '1' }],
  frames: [{ best_effort_timestamp_time: '2.875', duration_time: '0.125' }],
};
assert.equal(lastDisplayTime(tail, 0.999), 0.875);
assert.equal(lastDisplayTime(tail, 1.25), undefined, 'an audio-only tail is not a video frame');
assert.equal(lastDisplayTime({ ...tail, streams: [{ duration: '3' }] }, 1.25), undefined);
assert.equal(lastDisplayTime({ frames: [] }, 1), undefined);

const dir = await mkdtemp(join(tmpdir(), 'frame-observation-'));
try {
  const input = join(dir, 'motion.mp4');
  const output = join(dir, 'frame.jpg');
  const run = (...args: string[]) => execFileSync(ffmpegBin(), ['-nostdin', '-v', 'error', '-y', ...args]);
  run('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=15:duration=1', '-c:v', 'libx264', input);
  const reference = run('-i', input, '-vf', 'reverse', '-frames:v', '1', '-q:v', '4',
    '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1');
  const recovered = await readVideoSample(input, output, 0.999, async seconds => {
    run('-ss', String(seconds), '-i', input, '-frames:v', '1', '-q:v', '4', output);
  });
  assert.ok((await sharp(reference).raw().toBuffer()).equals(await sharp(recovered).raw().toBuffer()),
    'seeking inside the last frame must return the same pixels as sequential decoding');
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log('observation-grid.verify: contact sheet, ordering, pixel integrity and EOF OK');
