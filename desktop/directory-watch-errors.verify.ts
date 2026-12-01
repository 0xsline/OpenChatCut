import { DirectoryScanLimitError } from '../shared/directory-scan.ts';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ffmpegBin } from '../server/media-binaries.ts';
import { normalizeMediaFile } from '../server/media-normalization-runner.ts';
import {
  invokeDirectoryWatch,
  reportDirectoryWatchError,
  publicDirectoryWatchError,
} from './directory-watch-errors.ts';

const secretPath = '/Users/private/never-expose/watched-media';
const warnings: string[] = [];
reportDirectoryWatchError(new Error(`ENOENT: ${secretPath}`), {
  emitWarning(message, options) {
    warnings.push(`${options.code}:${message}`);
  },
});
assert.deepEqual(warnings, [
  'OPENCHATCUT_DIRECTORY_WATCH:directory watch operation failed',
]);
assert.equal(warnings.join('\n').includes(secretPath), false);

let reported = '';
await assert.rejects(
  invokeDirectoryWatch(
    'start',
    async () => { throw new Error(`failed to scan ${secretPath}`); },
    (error) => { reported = error instanceof Error ? error.message : String(error); },
  ),
  (error: unknown) => error instanceof Error
    && error.message === 'unable to start directory watch'
    && !error.message.includes(secretPath),
);
assert.equal(reported.includes(secretPath), true, 'internal reporting may receive the original error');
assert.equal(warnings.join('\n').includes(secretPath), false, 'warning output must remain sanitized');

await assert.rejects(
  invokeDirectoryWatch(
    'start',
    async () => { throw new Error('the media destination cannot overlap the import directory'); },
    () => undefined,
  ),
  /selected folder overlaps the media storage directory/,
);

await assert.rejects(
  invokeDirectoryWatch(
    'start',
    async () => { throw Object.assign(new Error(`EACCES: permission denied, scandir '${secretPath}'`), { code: 'EACCES' }); },
    () => undefined,
  ),
  (error: unknown) => error instanceof Error
    && error.message === 'selected folder is not readable'
    && !error.message.includes(secretPath),
);

process.stdout.write('directory-watch-errors.verify: warning and public error redaction passed\n');

for (const kind of ['files', 'entries', 'depth'] as const) {
  const original = new DirectoryScanLimitError(kind, kind === 'depth' ? 32 : 10000);
  await assert.rejects(invokeDirectoryWatch('start', async () => { throw original; }, () => undefined),
    (error) => error instanceof Error && error.message === original.message);
}

assert.equal(publicDirectoryWatchError(new Error(secretPath)), 'unable to continue directory watch');
const fixtureRoot = await mkdtemp(join(tmpdir(), 'watch-public-errors-'));
try {
  const inputPath = join(fixtureRoot, 'fixture.mov');
  const options = {
    inputPath, publicSrc: '/media/uploads/fixture.mov',
    outputPath: join(fixtureRoot, 'derivative.mp4'), preserveInput: true,
    readSpace: async () => ({ volume: 'public-error-test', availableBytes: 0 }),
  };
  await promisify(execFile)(ffmpegBin(), [
    '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=16x16:r=30:d=0.1',
    '-f', 'lavfi', '-i', 'sine=duration=0.1', '-shortest', '-c:v', 'libx264', '-threads', '1',
    '-c:a', 'pcm_s16le', inputPath,
  ]);
  await assert.rejects(invokeDirectoryWatch('start', () => normalizeMediaFile(options), () => {}), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Not enough destination space/);
    assert.match(error.message, /0 bytes available/);
    assert.equal(error.message.includes(fixtureRoot), false);
    return true;
  });
  await writeFile(inputPath, 'broken video');
  try {
    await normalizeMediaFile(options);
    assert.fail('a broken video must fail probe');
  } catch (error) {
    const message = publicDirectoryWatchError(error);
    assert.match(message, /video compatibility check failed/);
    assert.equal(message.includes(fixtureRoot), false, 'ffprobe diagnostics may contain a private path');
    await assert.rejects(invokeDirectoryWatch('start', async () => { throw error; }, () => {}),
      (publicError: unknown) => publicError instanceof Error && publicError.message === message);
  }
} finally {
  await rm(fixtureRoot, { recursive: true, force: true });
}
console.log('directory-watch-errors.verify: real low-space and failed-probe errors remain actionable and redacted');
