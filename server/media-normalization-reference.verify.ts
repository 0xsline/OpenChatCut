import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, appendFile, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { ffmpegBin, ffprobeBin } from './media-binaries.ts';
import { normalizeMediaFile, previewNormalizeMediaFile } from './media-normalization-runner.ts';
import { sha256File } from '../shared/node-content-hash.ts';
import { registerMediaReference } from './media-references.ts';
import { uploadDir } from './media-dir.ts';
import { isIsolatedDevProfile } from './runtime-profile.ts';
import { normalizeMediaPlugin } from './plugins/normalize-media.ts';
import { writeNormalizeCacheRecord } from './media-normalization-cache.ts';

const run = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'openchatcut-normalize-reference-'));
const source = join(root, 'external-source.avi');
const output = join(root, 'managed', 'normalized.mp4');
let server: ViteDevServer | undefined;

try {
  await mkdir(join(root, 'managed'), { recursive: true });
  await run(ffmpegBin(), [
    '-y', '-f', 'lavfi', '-i', 'color=c=red:s=160x90:d=0.2',
    '-c:v', 'mpeg4', source,
  ]);
  const sourceHash = await sha256File(source);
  const result = await normalizeMediaFile({
    inputPath: source,
    publicSrc: '/media/uploads/reference.avi',
    outputPath: output,
    preserveInput: true,
    force: true,
    publishR2: false,
    uploadsDirectory: join(root, 'managed'),
  });
  assert.equal(result.outputPath, output);
  assert.equal(result.normalized, true);
  assert.equal(await sha256File(source), sourceHash, 'normalization must never replace an external source');
  await assert.doesNotReject(access(output));

  if (!isIsolatedDevProfile()) {
    // The reference route writes into the active upload directory; without an
    // isolated profile this verify would touch the developer's real store.
    await rm(root, { recursive: true, force: true });
    console.log('media-normalization-reference.verify: skipped (requires an isolated dev profile)');
    process.exit(0);
  }
  const managed = uploadDir();
  await mkdir(managed, { recursive: true });
  const pcmSource = join(root, 'camera-original.mov');
  await run(ffmpegBin(), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=blue:s=3840x2160:r=30000/1001',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000',
    '-t', '0.14', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast',
    '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s24le', pcmSource,
  ]);
  const originalHash = await sha256File(pcmSource);
  const originalInfo = await stat(pcmSource);
  await registerMediaReference(managed, 'camera.mov', pcmSource);
  let availableBytes = 0;
  let encodes = 0;
  let spaceChecks = 0;
  server = await createServer({
    configFile: false, envDir: root, logLevel: 'silent',
    plugins: [normalizeMediaPlugin({
      readSpace: async (directory) => {
        assert.equal(directory, managed, 'reference space admission must check the managed destination, not the external source directory');
        spaceChecks++;
        return { volume: 'managed-target-volume', availableBytes };
      },
      encoderHook: async (_context, encode) => { encodes++; await encode(); },
    })],
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const address = server.httpServer?.address();
  assert.ok(address && typeof address !== 'string');
  const endpoint = `http://127.0.0.1:${address.port}/api/normalize-media`;
  const post = (body = {}) => fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ src: '/media/uploads/camera.mov', ...body }),
  });
  const before = await readdir(managed);
  for (const body of [{ preview: true }, {}]) {
    const response = await post(body);
    const data = await response.json();
    assert.equal(response.status, 507, JSON.stringify(data));
    assert.equal(data.code, 'NORMALIZE_INSUFFICIENT_SPACE');
    assert.equal(data.availableBytes, 0);
    assert.equal(data.destination, managed);
    assert.equal(data.normalization.mode, 'audio-transcode');
    assert.equal(data.normalization.sourceBytes, originalInfo.size);
    assert.match(data.normalization.reason, /pcm_s24le/);
    assert.match(data.error, /Free space or choose another media directory/);
  }
  assert.equal(encodes, 0, 'low space must reject before ffmpeg or temp-output creation');
  assert.deepEqual(await readdir(managed), before);
  assert.equal(await sha256File(pcmSource), originalHash);

  availableBytes = 1024 ** 3;
  const previewResponse = await post({ preview: true });
  const preview = await previewResponse.json();
  assert.equal(previewResponse.status, 200, JSON.stringify(preview));
  assert.equal(preview.mode, 'audio-transcode');
  assert.equal(preview.required, true);
  assert.equal(preview.sourceBytes, originalInfo.size);
  assert.ok(preview.estimatedAdditionalBytes >= originalInfo.size);
  assert.equal(encodes, 0, 'preview is read-only');
  assert.deepEqual(await readdir(managed), before);
  // Execution repeats admission even when space was sufficient at preview time.
  availableBytes = 0;
  assert.equal((await post()).status, 507);
  assert.equal(encodes, 0);
  availableBytes = 1024 ** 3;
  const normalizedResponse = await post();
  const normalized = await normalizedResponse.json();
  assert.equal(normalizedResponse.status, 200, JSON.stringify(normalized));
  assert.equal(normalized.mode, 'audio-transcode');
  assert.equal(normalized.reused, false);
  assert.deepEqual([normalized.width, normalized.height], [3840, 2160]);
  assert.ok(Math.abs(normalized.fps - 30000 / 1001) < 0.001);
  assert.equal(encodes, 1);
  const derivative = join(managed, 'camera.normalized.mp4');
  const hashVideo = async (path: string) => (await run(ffmpegBin(), [
    '-nostdin', '-v', 'error', '-i', path, '-map', '0:v:0', '-c:v', 'copy',
    '-f', 'hash', '-hash', 'sha256', '-',
  ])).stdout.trim();
  assert.equal(await hashVideo(derivative), await hashVideo(pcmSource), '4K CFR H264+PCM must preserve the video bitstream');
  const streams = JSON.parse((await run(ffprobeBin(), [
    '-v', 'error', '-show_entries', 'stream=codec_name,codec_type', '-of', 'json', derivative,
  ])).stdout).streams;
  assert.equal(streams.find((s: { codec_type: string }) => s.codec_type === 'audio')?.codec_name, 'aac');
  assert.equal(await sha256File(pcmSource), originalHash, 'reference input remains intact');

  availableBytes = 0;
  const checksBeforeCache = spaceChecks;
  const cacheResponse = await post();
  const cached = await cacheResponse.json();
  assert.equal(cacheResponse.status, 200, JSON.stringify(cached));
  assert.equal(cached.reused, true);
  assert.equal(cached.estimatedAdditionalBytes, 0);
  assert.equal(encodes, 1);
  assert.equal(spaceChecks, checksBeforeCache, 'a valid cache does not need additional derivative space');
  assert.equal((await (await post({ preview: true })).json()).reused, true);
  assert.equal((await post({ forceCfr: true, targetFps: 24 })).status, 507, 'a different processing plan must not reuse the old derivative');
  await utimes(pcmSource, originalInfo.atime, new Date(originalInfo.mtimeMs + 10_000));
  assert.equal((await post()).status, 507, 'changed reference source invalidates the cache record');
  await utimes(pcmSource, originalInfo.atime, originalInfo.mtime);
  await unlink(join(managed, `.${basename(derivative)}.normalization.json`));
  assert.equal((await post()).status, 507, 'an output without a source identity record must not bypass admission');
  await writeFile(derivative, 'broken mp4');
  assert.equal((await post()).status, 507, 'a broken existing output cannot bypass required compatibility processing');
  assert.equal(encodes, 1);

  // Replacing a source while preserving size/mtime must invalidate even a
  // fully compatible derivative. Use valid MOV free atoms to equalize sizes.
  const identitySource = join(root, 'identity-source.mov');
  const replacement = join(root, 'replacement.mov');
  for (const [path, color] of [[identitySource, 'red'], [replacement, 'blue']]) {
    await run(ffmpegBin(), [
      '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=160x90:r=30`,
      '-f', 'lavfi', '-i', 'sine=sample_rate=48000', '-t', '0.4', '-shortest',
      '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s24le', path,
    ]);
  }
  const paddedSize = Math.max((await stat(identitySource)).size, (await stat(replacement)).size) + 64;
  const fixedTime = new Date('2020-01-01T00:00:00Z');
  for (const path of [identitySource, replacement]) {
    const padding = Buffer.alloc(paddedSize - (await stat(path)).size);
    padding.writeUInt32BE(padding.length, 0);
    padding.write('free', 4, 'ascii');
    await appendFile(path, padding);
    await utimes(path, fixedTime, fixedTime);
  }
  const identityOutput = join(root, 'identity-normalized.mp4');
  const identityOptions = {
    inputPath: identitySource, outputPath: identityOutput, preserveInput: true,
    publicSrc: '/media/uploads/identity-source.mov', publishR2: false, uploadsDirectory: root,
    readSpace: async () => ({ volume: 'identity-test', availableBytes: 1024 ** 3 }),
  };
  await normalizeMediaFile(identityOptions);
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, true);
  const identityRecordPath = join(root, `.${basename(identityOutput)}.normalization.json`);
  const identityRecord = JSON.parse(await readFile(identityRecordPath, 'utf8'));
  const identityKey = JSON.parse(identityRecord.key);
  assert.equal(identityKey.version, 3);
  assert.equal(identityRecord.version, 3);
  for (const [path, record] of [[identitySource, identityKey], [identityOutput, identityRecord]] as const) {
    const info = await stat(path, { bigint: true });
    for (const field of ['size', 'dev', 'ino', 'mtimeNs', 'ctimeNs'] as const) {
      assert.equal(record[field], String(info[field]), `${field} must retain the exact bigint value`);
    }
  }
  await writeFile(identityRecordPath, JSON.stringify({ ...identityRecord, version: 2 }));
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, false, 'old sidecars must be misses');
  await writeFile(identityRecordPath, JSON.stringify({ ...identityRecord, ino: String(BigInt(identityRecord.ino) + 1n) }));
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, false, 'single-inode-unit changes must invalidate');
  await writeFile(identityRecordPath, JSON.stringify({ ...identityRecord, mtimeNs: String(BigInt(identityRecord.mtimeNs) + 1n) }));
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, false, 'single-nanosecond changes must invalidate');
  await writeNormalizeCacheRecord(identityOutput, identityRecord.key);
  await Promise.all([
    (async () => { for (let i = 0; i < 25; i++) await writeNormalizeCacheRecord(identityOutput, identityRecord.key); })(),
    (async () => {
      for (let i = 0; i < 100; i++) {
        assert.equal(JSON.parse(await readFile(identityRecordPath, 'utf8')).key, identityRecord.key,
          'readers must see a complete old or new sidecar throughout publication');
      }
    })(),
  ]);
  assert.equal((await readdir(root)).some((name) => name.startsWith('.identity-normalized.mp4.normalization.json.') && name.endsWith('.tmp')), false);
  const blockedOutput = join(root, 'blocked.mp4');
  const blockedRecord = join(root, '.blocked.mp4.normalization.json');
  await copyFile(identityOutput, blockedOutput);
  await mkdir(blockedRecord);
  await assert.rejects(writeNormalizeCacheRecord(blockedOutput, identityRecord.key),
    'failed sidecar publication must propagate and remove its unique temporary file');
  assert.equal((await readdir(root)).some((name) => name.startsWith('.blocked.mp4.normalization.json.') && name.endsWith('.tmp')), false);
  const identityBefore = await stat(identitySource);
  const movedOriginal = join(root, 'moved-original.mov');
  await rename(identitySource, movedOriginal);
  await assert.rejects(previewNormalizeMediaFile(identityOptions), /compatibility check failed/,
    'a moved-away original must not be replaced by the derivative');
  await rename(replacement, identitySource);
  const identityAfter = await stat(identitySource);
  assert.equal(identityAfter.size, identityBefore.size);
  assert.equal(identityAfter.mtimeMs, identityBefore.mtimeMs);
  assert.notEqual(identityAfter.ino, identityBefore.ino);
  assert.notEqual(await hashVideo(identitySource), await hashVideo(identityOutput));
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, false,
    'same-path, same-size, same-mtime replacement must invalidate the recorded cache');
  const refreshed = await normalizeMediaFile(identityOptions);
  assert.equal(refreshed.reused, false);
  assert.equal(await hashVideo(identitySource), await hashVideo(identityOutput));
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, true);

  // Restoring mtime must not hide intervening ctime changes when the path,
  // inode, and size are unchanged.
  await utimes(identitySource, fixedTime, new Date('2030-01-01T00:00:00Z'));
  await utimes(identitySource, fixedTime, fixedTime);
  assert.equal((await stat(identitySource)).ino, identityAfter.ino);
  assert.equal((await stat(identitySource)).mtimeMs, identityBefore.mtimeMs);
  assert.equal((await previewNormalizeMediaFile(identityOptions)).reused, false);

  await unlink(join(root, `.${basename(identityOutput)}.normalization.json`));
  const mismatched = await previewNormalizeMediaFile({ ...identityOptions, inputPath: movedOriginal });
  assert.equal(mismatched.reused, false,
    'recordless cache must miss even when another source matches codecs, dimensions, duration, and cadence');

  // Changing the source after encoding must not publish or sign the temp output.
  const midRunOutput = join(root, 'mid-run.mp4');
  await assert.rejects(normalizeMediaFile({
    ...identityOptions, outputPath: midRunOutput,
    encoderHook: async (_context, encode) => {
      await encode();
      await rename(identitySource, join(root, 'source-before-midrun-replacement.mov'));
      await copyFile(movedOriginal, identitySource);
      await utimes(identitySource, fixedTime, fixedTime);
    },
  }), /source changed during normalization/);
  await assert.rejects(access(midRunOutput), { code: 'ENOENT' });
  await assert.rejects(access(join(root, '.mid-run.mp4.normalization.json')), { code: 'ENOENT' });
  assert.equal((await readdir(root)).some((name) => name.startsWith('.mid-run.norm-')), false,
    'a rejected mid-run source replacement must clean its temp derivative');

  for (const [width, height, fps] of [[161, 91, 30], [160, 90, 240]]) {
    const source = join(root, `copy-${width}-${fps}.mov`);
    const outputPath = join(root, `copy-${width}-${fps}.mp4`);
    await run(ffmpegBin(), [
      '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=s=${width}x${height}:r=${fps}:d=0.2,format=yuv444p`,
      '-f', 'lavfi', '-i', 'sine=duration=0.2', '-shortest', '-c:v', 'libx264', '-threads', '1',
      '-pix_fmt', 'yuv444p', '-c:a', 'pcm_s16le', source,
    ]);
    let copyEncodes = 0;
    const copyOptions = {
      inputPath: source, outputPath, publicSrc: `/media/uploads/${basename(source)}`, preserveInput: true,
      uploadsDirectory: root, encoderHook: async (_context: unknown, encode: () => Promise<void>) => { copyEncodes++; await encode(); },
    };
    const result = await normalizeMediaFile(copyOptions);
    assert.equal(result.mode, 'audio-transcode');
    assert.deepEqual([result.width, result.height], [width, height]);
    assert.equal(result.sourceFps, fps);
    assert.equal(await hashVideo(source), await hashVideo(outputPath), 'copy retains the original video packets');
    const noSpaceOptions = { ...copyOptions, readSpace: async () => ({ volume: 'copy-cache', availableBytes: 0 }) };
    assert.equal((await previewNormalizeMediaFile(noSpaceOptions)).reused, true, 'copy dimensions and cadence must match the cache plan');
    assert.equal((await normalizeMediaFile(noSpaceOptions)).reused, true);
    assert.equal(copyEncodes, 1, 'valid odd-dimension/high-fps copies must not be encoded again');
  }
} finally {
  await server?.close();
  await rm(root, { recursive: true, force: true });
}

process.stdout.write('media-normalization-reference.verify: external input preserved and managed output created\n');
