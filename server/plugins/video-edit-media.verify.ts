// Generative edit source slices must be able to carry the source audio so the
// provider's keep_audio / audio_setting controls have audio to preserve.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedKeystore } from '../keystore.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { materializeVideoReferences } from './video-media.ts';

const directory = await mkdtemp(join(tmpdir(), 'occ-edit-media-'));
const source = join(directory, 'master.mp4');
try {
  const generated = spawnSync(ffmpegBin(), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-shortest', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', source,
  ], { encoding: 'utf8' });
  assert.equal(generated.status, 0, generated.stderr);
  seedKeystore({ MEDIA_DIR: directory });

  const reference = {
    kind: 'timeline-slice',
    role: 'reference-video',
    assetId: 'asset-1',
    path: '/media/uploads/master.mp4',
    srcInFrame: 0,
    srcOutFrame: 30,
    playbackRate: 1,
    fps: 30,
    timelineDurationInFrames: 30,
    preserveAudio: true,
  };
  const materialized = await materializeVideoReferences({
    model: 'fal', mode: 'edit', generationReferences: [reference],
  } as never);
  const withAudio = materialized.refVideoPaths![0]!;
  const withoutAudioResult = await materializeVideoReferences({
    model: 'fal', mode: 'edit', generationReferences: [{ ...reference, preserveAudio: false }],
  } as never);
  const withoutAudio = withoutAudioResult.refVideoPaths![0]!;
  assert.notEqual(withAudio, withoutAudio, 'preserveAudio must be part of the derivative cache identity');
  assert.match(probeStreams(join(directory, withAudio.replace('/media/uploads/', ''))), /audio/);
  assert.doesNotMatch(probeStreams(join(directory, withoutAudio.replace('/media/uploads/', ''))), /audio/);
} finally {
  await rm(directory, { recursive: true, force: true });
}

function probeStreams(file: string): string {
  const probed = spawnSync(ffprobeBin(), [
    '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file,
  ], { encoding: 'utf8' });
  assert.equal(probed.status, 0, probed.stderr);
  return probed.stdout;
}

console.log('video edit source audio slice verification passed');
