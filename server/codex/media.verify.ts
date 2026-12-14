import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaPage, parseMediaRequest, mediaDisplayName, mediaReceiptLabel, publicToolArgs } from '../../shared/codex-media.ts';
import { seedKeystore } from '../keystore.ts';
import { ffmpegBin } from '../media-binaries.ts';
import { mediaReply, mediaTarget, openMediaRead, prepareMediaRead } from './media-delivery.ts';
import { readMedia } from './media-read.ts';

const frames = parseMediaRequest({ assetId: 'clip', modalities: ['frames'] });
const overview = mediaPage(frames, 0, 60_000);
assert.equal(overview.timesMs.length, 8);
assert.equal(overview.timesMs.at(-1), 59_900);
assert.equal(overview.nextStart, undefined);
assert.deepEqual(mediaPage(frames, 0, 50).timesMs, [0]);
const first = mediaPage(parseMediaRequest({ assetId: 'clip', fps: 2 }), 1_000, 10_000);
assert.deepEqual(first.timesMs, [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500]);
assert.equal(first.nextStart, 5);
const next = mediaPage(parseMediaRequest({ assetId: 'clip', start: first.nextStart, fps: 2 }), 1000, 10000);
assert.equal(next.startMs, first.endMs);
assert.equal(next.timesMs[0], first.endMs);
assert.equal(mediaPage(parseMediaRequest({ assetId: 'clip', modalities: ['audio'] }), 250, 20_000).nextStart, 12.25);
assert.throws(() => mediaPage(parseMediaRequest({ assetId: 'clip', start: 4 }), 0, 4000));
for (const fps of [1, 5, 29.97, 60]) {
  let start = 0, pages = 0;
  const times: number[] = [];
  while (start < 60) {
    const page = mediaPage(parseMediaRequest({ assetId: 'clip', fps, start }), 0, 60_000);
    assert.equal(page.startMs, Math.round(start * 1000));
    assert.ok(page.timesMs.length <= 8 && page.endMs > page.startMs);
    times.push(...page.timesMs);
    pages++;
    start = page.nextStart ?? page.endMs / 1000;
  }
  assert.equal(start, 60);
  assert.equal(pages, Math.ceil(60 * fps / 8));
  assert.deepEqual(times, Array.from({ length: Math.ceil(60 * fps) }, (_, i) => Math.round(i * 1000 / fps)));
}
assert.throws(() => parseMediaRequest({}));
for (const invalid of [{ start: -1 }, { end: 0 }, { fps: 61 }, { fps: NaN }, { resolution: 4096 },
  { src: '/tmp/not-project-media' }, { modalities: [] }, { modalities: ['speech'] },
  { itemId: 'a', assetId: 'b' }, { cuts: true, fps: 4 }, { cuts: true, assetId: 'id' }]) {
  assert.throws(() => parseMediaRequest({ assetId: 'clip', ...invalid }));
}
assert.throws(() => mediaTarget({ timelineId: 'active' }, new Map([['view_asset_frames', null]])));
assert.throws(() => mediaTarget({ assetId: 'clip' }, new Map([['view_timeline_frames', null]])));
const controller = new AbortController();
const signal = controller.signal;
const dir = await mkdtemp(join(tmpdir(), 'occ-media-test-'));
try {
  seedKeystore({ MEDIA_DIR: dir });
  const file = join(dir, 'test.mp4');
  execFileSync(ffmpegBin(), ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=10:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-c:a', 'aac', file]);
  const request = parseMediaRequest({ assetId: 'example', start: 0.25, end: 0.75, fps: 4, resolution: 160 });
  const ticket = openMediaRead(request, signal);
  const body = { key: ticket.key, src: '/media/uploads/test.mp4', kind: 'video', lowerMs: 0, upperMs: 2000 };
  const receipt = await prepareMediaRead(body, signal);
  assert.deepEqual(receipt.frameTimesMs, [250, 500]);
  assert.equal(receipt.audioDurationSeconds, 0.5);
  assert.doesNotMatch(JSON.stringify(receipt), /base64|uploads|test.mp4/);
  await assert.rejects(prepareMediaRead(body, signal));
  const result = ticket.close()!;
  assert.equal(ticket.close(), undefined);
  const args = { assetId: 'example', codexMediaTicket: ticket.key };
  assert.equal(mediaDisplayName('view_asset_frames', args), 'view_media');
  assert.equal(mediaDisplayName('read_project', args), 'read_project');
  assert.deepEqual(publicToolArgs(args), { assetId: 'example' });
  assert.equal(mediaReceiptLabel({ ...receipt, targetName: 'demo' }), 'demo · 0.25–0.75 s · 2 × JPEG · 🎧 0.5 s');
  const bytes = Buffer.from(result.audio!.audioUrl.split(',')[1]!, 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.readUInt32LE(40), 16_000);
  assert.equal(bytes.length, 16_044);
  assert.deepEqual(mediaReply(result).contentItems.map(item => item.type),
    ['inputText', 'inputText', 'inputImage', 'inputText', 'inputImage', 'inputAudio']);
  assert.equal(mediaReply({ ...result, audio: null }).success, true);
  assert.match(JSON.stringify(mediaReply({ ...result, audio: null })), /No sound was delivered/);
  for (const src of ['/media/uploads/..%2Ftest.mp4', file, 'https://example.org/test.mp4']) {
    await assert.rejects(readMedia(request, { ...body, src }, signal));
  }
  // Repeated AAC packets can produce more samples than the presentation
  // window. The decoder should preserve timing without dropping the page.
  execFileSync(ffmpegBin(), ['-v', 'error', '-stream_loop', '5', '-i', file,
    '-c', 'copy', join(dir, 'loop.mp4')]);
  const loop = await readMedia(parseMediaRequest({ assetId: 'loop', modalities: ['audio'] }),
    { ...body, src: '/media/uploads/loop.mp4', upperMs: 12_000 }, signal);
  assert.equal(loop.audio?.durationSeconds, 12);
  const quiet = join(dir, 'quiet.mp4');
  execFileSync(ffmpegBin(), ['-v', 'error', '-i', file, '-an', '-c:v', 'copy', quiet]);
  const silent = await readMedia(request, { ...body, src: '/media/uploads/quiet.mp4' }, signal);
  assert.equal(silent.images.length, 2);
  assert.equal(silent.audio, null);
  assert.match(JSON.stringify(mediaReply(silent)), /No sound was delivered/);
  const short = openMediaRead(parseMediaRequest({ assetId: 'clip', modalities: ['audio'], start: 1, end: 3 }), signal);
  const partial = await prepareMediaRead({ ...body, key: short.key, upperMs: 3000 }, signal);
  assert.ok(partial.audioDurationSeconds >= 1 && partial.audioDurationSeconds < 1.1);
  assert.match(String(partial.gaps), /ended before/);
  short.close();
  const tail = await readMedia(parseMediaRequest({ assetId: 'clip', start: 1.993, modalities: ['audio'] }), body, signal);
  assert.equal(tail.audio?.durationSeconds, 0.007);
  const cancelled = openMediaRead(request, signal);
  controller.abort();
  await assert.rejects(prepareMediaRead({ ...body, key: cancelled.key }, signal));
  assert.equal(cancelled.close(), undefined);
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log('Codex media: paged sampling, interval alignment, WAV, image blocks and one-time delivery passed');
