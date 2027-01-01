import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import config from '../config/electron-builder.config.mjs';
import { checkFfmpegLicense, preparePackagedFfmpeg, verifyPackagedMedia } from '../config/desktop-ffmpeg.mjs';

assert.equal(config.afterPack, verifyPackagedMedia);
const version = 'ffmpeg version 6.0\nconfiguration: --enable-gpl';
const gpl = 'GNU General Public License';
checkFfmpegLicense(version, gpl);
checkFfmpegLicense(version, 'GNU Lesser General Public\nLicense');
assert.throws(() => checkFfmpegLicense(version + ' --enable-nonfree', gpl), /non-redistributable/);
assert.throws(() => checkFfmpegLicense(version, 'not legally redistributable'), /non-redistributable/);
assert.throws(() => checkFfmpegLicense(version, ''), /verify/);
assert.throws(() => checkFfmpegLicense('wrong executable', gpl), /verify/);

if (process.platform !== 'win32') {
  const root = mkdtempSync(join(tmpdir(), 'desktop-codec-'));
  const dir = join(root, 'app.asar.unpacked/node_modules/ffmpeg-static');
  const file = join(dir, 'ffmpeg');
  const installed = join(root, 'installed');
  const replacement = join(root, 'reviewed');
  const fixture = (flags, encoders = 'libx264 aac') => [
    '#!/bin/sh', 'case "$1" in',
    '  -version) echo "ffmpeg version test ' + flags + '";;',
    '  -L) echo "GNU General Public License";;',
    '  -v) echo "' + encoders + ' aresample concat scale overlay xfade";;',
    '  *) exit 2;;', 'esac',
  ].join('\n');
  try {
    mkdirSync(dir, { recursive: true });
    mkdirSync(join(root, 'dist/legal'), { recursive: true });
    const bad = fixture('--enable-nonfree');
    writeFileSync(installed, bad, { mode: 0o755 });
    linkSync(installed, file);
    const stage = (path) => preparePackagedFfmpeg(root, process.platform, path);
    assert.throws(() => stage(), /non-redistributable/);
    assert.throws(() => stage('relative'), /absolute/);
    writeFileSync(replacement, fixture('--enable-shared'), { mode: 0o755 });
    assert.throws(() => stage(replacement), /self-contained/);
    writeFileSync(replacement, fixture('', 'aac'));
    assert.throws(() => stage(replacement), /libx264/);
    assert.equal(readFileSync(file, 'utf8'), bad);
    writeFileSync(replacement, fixture('--enable-gpl'));
    stage(replacement);
    stage();
    assert.match(readFileSync(file, 'utf8'), /--enable-gpl/);
    assert.equal(readFileSync(installed, 'utf8'), bad);
    assert.match(readFileSync(join(root, 'dist/legal/FFmpeg-build.txt'), 'utf8'), /GNU General Public License/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
console.log('FFmpeg distribution gate checks passed');
