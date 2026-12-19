import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { uploadDir } from '../media-dir.ts';
import { renderStyledScenes } from './local-video-generation.ts';
import { styledSceneSvg, validateStyledScenes } from './styled-video-render.ts';

const scenes = validateStyledScenes([
  { title: 'Bản đồ kết nối', caption: 'Một câu chuyện bắt đầu bằng sự tôn trọng.', illustration: 'globe', seconds: 5, styleId: 'colored-pencil-atlas' },
  { title: 'Bản đồ kết nối', caption: 'Một câu chuyện bắt đầu bằng sự tôn trọng.', illustration: 'globe', seconds: 5, styleId: 'ink-and-wash' },
]);
assert.equal(scenes.length, 2);
const pencil = styledSceneSvg(scenes[0]!);
const ink = styledSceneSvg(scenes[1]!);
assert.match(pencil, /COLORED PENCIL ATLAS/);
assert.match(pencil, /FIELD NOTE 01/);
assert.match(pencil, /url\(#surface\)/);
assert.notEqual(pencil, ink, 'styles in the same category receive distinct visual treatments');
assert.match(ink, /INK &amp; WASH/);
assert.throws(() => validateStyledScenes([{ title: 'x', caption: 'y', illustration: 'unknown', seconds: 5, styleId: 'ink-and-wash' }]), /Invalid styled scene/);
const rendered = await renderStyledScenes([
  { title: 'Nối nhịp sống', caption: 'Tôn trọng ngôn ngữ và khác biệt văn hóa.', illustration: 'conversation', seconds: 3, styleId: 'colored-pencil-atlas' },
  { title: 'Cùng một hành trình', caption: 'Hai người cùng chuẩn bị tương lai chung.', illustration: 'rings', seconds: 3, styleId: 'colored-pencil-atlas' },
]);
const outputPath = join(uploadDir(), basename(rendered.url));
try {
  const bytes = await readFile(outputPath);
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp', 'rendered output is an MP4');
  assert.ok((await stat(outputPath)).size > 10_000, 'render has encoded video content');
  assert.ok(rendered.durationSeconds >= 5.9 && rendered.durationSeconds <= 6.1, 'scene durations add up to the final video');
  const frameHash = (time: string) => execFileSync('/usr/bin/ffmpeg', [
    '-nostdin', '-v', 'error', '-ss', time, '-i', outputPath, '-frames:v', '1', '-f', 'md5', '-',
  ], { encoding: 'utf8' }).trim();
  assert.notEqual(frameHash('0'), frameHash('1'), 'camera movement changes frames over time');
} finally {
  await rm(outputPath, { force: true });
}
console.log('styled video renderer checks passed');
