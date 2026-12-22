import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { VIDEO_STYLES, VIDEO_STYLE_GROUPS, getVideoStyleGroup } from '../../src/library/videoStyleCatalog.ts';
import { drawings } from '../../src/library/styledSceneArtwork.ts';

const run = promisify(execFile);
const skippedGroup = 'motion-pack';
const styles = VIDEO_STYLES.filter((style) => getVideoStyleGroup(style) !== skippedGroup);
const skipped = VIDEO_STYLES.filter((style) => getVideoStyleGroup(style) === skippedGroup);
const root = await mkdtemp(join(tmpdir(), 'openchatcut-style-catalog-render-'));
process.env.OPENCHATCUT_DEV_PROFILE_ID = randomUUID();
process.env.OPENCHATCUT_DATA_DIR = root;
const { renderStyledScenes } = await import('./local-video-generation.ts');
const illustration = Object.keys(drawings)[0];
assert.ok(illustration);
assert.equal(VIDEO_STYLES.length, 226);
assert.equal(styles.length + skipped.length, 226);
assert.equal(skipped.length, VIDEO_STYLE_GROUPS.find((group) => group.id === skippedGroup)?.count);
const uploadDir = join(root, 'media', 'uploads');
const failures: Array<{ id: string; message: string }> = [];
let passed = 0;
let cursor = 0;
const concurrency = 4;

async function verifyStyle(style: (typeof styles)[number]): Promise<void> {
  const scene = {
    title: style.name.slice(0, 65),
    caption: style.look.slice(0, 125) || style.name,
    visualDirection: ('Make this identity unmistakable: ' + style.look).slice(0, 180),
    narration: 'Style verification.',
    language: 'en',
    illustration,
    seconds: 1,
    styleId: style.id,
    sourceGroup: 'sourceGroup' in style ? style.sourceGroup : undefined,
  };
  const output = await renderStyledScenes([scene]);
  const filename = basename(output.url);
  assert.match(filename, /^styled-\d+-[a-z0-9]+\.mp4$/);
  assert.ok(output.sizeBytes > 4000, style.id + ': output is unexpectedly small');
  const path = join(uploadDir, filename);
  const bytes = await readFile(path);
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp', style.id + ': missing MP4 signature');
  const result = await run('/usr/bin/ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-show_entries', 'stream=codec_type,codec_name,width,height',
    '-of', 'json',
    path,
  ], { timeout: 30000 });
  const probe = JSON.parse(result.stdout) as {
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
    format?: { duration?: string };
  };
  const video = probe.streams?.find((stream) => stream.codec_type === 'video');
  const audio = probe.streams?.find((stream) => stream.codec_type === 'audio');
  assert.equal(video?.codec_name, 'h264', style.id + ': H.264 video missing');
  assert.equal(video?.width, 1280, style.id + ': width mismatch');
  assert.equal(video?.height, 720, style.id + ': height mismatch');
  assert.equal(audio?.codec_name, 'aac', style.id + ': AAC audio missing');
  const duration = Number(probe.format?.duration);
  assert.ok(duration >= 0.8 && duration <= 1.35, style.id + ': duration ' + duration + 's is outside tolerance');
  passed++;
}

try {
  const workers = Array.from({ length: Math.min(concurrency, styles.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= styles.length) return;
      const style = styles[index]!;
      try {
        await verifyStyle(style);
      } catch (error) {
        failures.push({ id: style.id, message: error instanceof Error ? error.message : String(error) });
      }
      if (passed > 0 && passed % 20 === 0) {
        process.stdout.write('verified ' + passed + '/' + styles.length + ' CPU-capable styles; GPU group skipped: ' + skipped.length + '\n');
      }
    }
  });
  await Promise.all(workers);
  assert.deepEqual(failures, [], 'style MP4 failures: ' + JSON.stringify(failures));
  console.log('actual CPU MP4 smoke passed for ' + passed + '/' + styles.length + ' non-GPU styles; skipped ' + skipped.length + ' GPU-only Motion Pack styles');
} finally {
  await rm(root, { recursive: true, force: true });
}

