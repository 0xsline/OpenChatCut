import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ASR_MODELS, asrModelEntry, asrModelFile, type AsrModelEntry } from '../../shared/asr-models';
import { ggmlCachePath, legacyGgmlCachePath, resolveGgmlPath } from '../../shared/asr-ggml-cache';
import {
  __asrCatalogForVerify, __resetAsrTasks, handleAsrModelsRequest, inspectAsrModel,
} from './asr-models';
import {
  clearCustomGgmlConfig,
  customGgmlConfigPath,
  inspectCustomGgmlConfig,
  normalizeCustomGgmlPath,
  saveCustomGgmlConfig,
  validateCustomGgmlFile,
  validateGgmlHeader,
} from './asr-models-custom';
import {
  CUSTOM_GGML_MAGIC,
  CUSTOM_GGML_MIN_BYTES,
  GGUF_MAGIC,
} from '../../shared/asr-models-custom';
import { LOCAL_ASR_ENGINES } from '../../shared/asr-models-engine';

const server = createServer((req, res) => {
  const pathname = (req.url ?? '').split('?')[0] ?? '';
  void handleAsrModelsRequest(req, res, pathname).catch((error) => {
    res.statusCode = 500;
    res.end(error instanceof Error ? error.message : String(error));
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;
const mutationPaths = ['/api/asr-models/download', '/api/asr-models/delete', '/api/asr-models/custom'] as const;

async function post(path: string, headers: HeadersInit, id = 'not-in-fixed-catalog'): Promise<Response> {
  return fetch(`${origin}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ id }),
  });
}

try {
  for (const path of mutationPaths) {
    assert.equal((await post(path, {
      'Content-Type': 'application/json',
    })).status, 401, `${path} must reject a request without Origin`);
    assert.equal((await post(path, {
      Origin: 'http://evil.example',
      'Content-Type': 'application/json',
    })).status, 401, `${path} must require a trusted same-origin request`);
    assert.equal((await post(path, {
      Origin: origin,
      'Content-Type': 'text/plain',
    })).status, 415, `${path} must reject non-JSON content`);
    assert.equal((await post(path, {
      Origin: origin,
      'Content-Type': 'application/json',
    })).status, 400, `${path} must pass authorization and reject IDs outside the fixed catalog`);
  }
} finally {
  server.close();
  await once(server, 'close');
}

assert.deepEqual(ASR_MODELS.map((entry) => entry.revision), [
  '5332fcc35e32a33b86612b9a57a89be7906102b1',
  '608c49e61301901684bc36cac8f74b95ff6b5a8e',
  '2d67713f236afa48a18992566e7647f6ca848e13',
  '8c5b90880ab9f79487ab33613413431bf661d595',
  'b3f77bf9a8c4d5ea3415827033d1ffea7955fd9a',
]);
for (const model of ASR_MODELS) {
  // tiny/base/small carry WebGPU fp16/fp32 variants (7 q8 files + encoder
  // fp16 + decoder fp16 + encoder fp32); medium and large-v3-turbo stay at
  // the plain q8 set (their fp32 encoders are 1.2GB / 2.5GB).
  const expectedFiles = model.id === 'medium' || model.id === 'large-v3-turbo' ? 7 : 10;
  assert.equal(model.files.length, expectedFiles);
  for (const file of model.files) {
    assert(file.sizeBytes > 0);
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
    assert.equal(asrModelFile(model.modelId, model.revision, file.path), file);
  }
}

const tiny = asrModelEntry('tiny');
assert(tiny);
assert.equal(tiny.revision, '5332fcc35e32a33b86612b9a57a89be7906102b1');
assert.equal(
  asrModelFile(tiny.modelId, tiny.revision, 'config.json')?.sha256,
  '2b2e4e519084e0ea028b19b153f95202735a971870d6844aa26e559edd292e94',
);
assert.equal(asrModelFile(tiny.modelId, 'main', 'config.json'), undefined);
assert.equal(asrModelFile(tiny.modelId, tiny.revision, '../config.json'), undefined);

const root = await mkdtemp(join(tmpdir(), 'openchatcut-asr-integrity-'));
const expectedContent = Buffer.from('good');
const entry: AsrModelEntry = {
  id: 'tiny',
  modelId: 'test/asr-integrity',
  revision: 'a'.repeat(40),
  files: [{
    path: 'config.json',
    sizeBytes: expectedContent.length,
    sha256: createHash('sha256').update(expectedContent).digest('hex'),
  }],
  label: 'Test',
  sizeLabel: '4B',
  language: 'Test',
  note: 'Test',
};
try {
  const modelRoot = join(root, entry.modelId);
  await mkdir(modelRoot, { recursive: true });
  await writeFile(join(modelRoot, entry.files[0]!.path), 'baad');
  assert.deepEqual(await inspectAsrModel(entry, root), {
    onnxDownloaded: false, ggmlDownloaded: false, downloaded: false, bytes: 0,
  }, 'same-size corrupted files must not count as downloaded');
  await writeFile(join(modelRoot, entry.files[0]!.path), expectedContent);
  __resetAsrTasks();
  assert.deepEqual(await inspectAsrModel(entry, root), {
    onnxDownloaded: true, ggmlDownloaded: false, downloaded: true, bytes: expectedContent.length,
  }, 'a tier without a companion is complete once its ONNX export verifies');
  const canceledInspection = new AbortController();  canceledInspection.abort(new DOMException('canceled', 'AbortError'));
  await assert.rejects(
    inspectAsrModel(entry, root, canceledInspection.signal),
    (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
    'an aborted inspection must reject even when an integrity result is cached',
  );
} finally {
  await rm(root, { recursive: true, force: true });
}

// Each engine is judged on its own files (#168): desktop whisper.cpp loads only
// the companion and the browser engine only the ONNX export, so either half can
// be ready without the other. `downloaded` still means the complete pack.
{
  const cacheDir = await mkdtemp(join(tmpdir(), 'openchatcut-asr-engines-'));
  const ggmlBytes = Buffer.from('ggml');
  const ggmlEntry: AsrModelEntry = {
    ...entry,
    ggmlFile: {
      fileName: 'ggml-test.bin',
      sizeBytes: ggmlBytes.length,
      sha256: createHash('sha256').update(ggmlBytes).digest('hex'),
      revision: 'b'.repeat(40),
    },
  };
  const onnxPath = join(cacheDir, ggmlEntry.modelId, ggmlEntry.files[0]!.path);
  const ggmlPath = ggmlCachePath(cacheDir, ggmlEntry.ggmlFile!.fileName);
  const onnxOnly = {
    onnxDownloaded: true, ggmlDownloaded: false, downloaded: false, bytes: expectedContent.length,
  };
  try {
    await mkdir(dirname(ggmlPath), { recursive: true });
    await writeFile(ggmlPath, ggmlBytes);
    assert.deepEqual(await inspectAsrModel(ggmlEntry, cacheDir), {
      onnxDownloaded: false, ggmlDownloaded: true, downloaded: false, bytes: ggmlBytes.length,
    }, 'a verified companion alone is ready for the desktop engine');

    await mkdir(dirname(onnxPath), { recursive: true });
    await writeFile(onnxPath, expectedContent);
    assert.deepEqual(await inspectAsrModel(ggmlEntry, cacheDir), {
      onnxDownloaded: true, ggmlDownloaded: true, downloaded: true,
      bytes: expectedContent.length + ggmlBytes.length,
    }, 'onnx + ggml is the complete pack');

    await writeFile(ggmlPath, 'gg!l');
    __resetAsrTasks();
    assert.deepEqual(await inspectAsrModel(ggmlEntry, cacheDir), onnxOnly,
      'a same-size corrupted companion is not ready and does not affect the browser engine');
    await rm(ggmlPath);
    assert.deepEqual(await inspectAsrModel(ggmlEntry, cacheDir), onnxOnly,
      'a missing companion leaves the browser engine ready');
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
}

// GET /api/asr-models reports both engines for every tier, so each client can
// check the engine it is about to run.
{
  const cacheDir = await mkdtemp(join(tmpdir(), 'openchatcut-asr-catalog-'));
  try {
    const rows = await __asrCatalogForVerify(cacheDir);
    assert.deepEqual(rows.map((row) => row.id), ASR_MODELS.map((model) => model.id));
    for (const row of rows) {
      assert.deepEqual(
        [row.onnxDownloaded, row.ggmlDownloaded, row.downloaded, row.bytes],
        [false, false, false, 0],
        `${row.id}: an empty cache reports every engine as not downloaded`,
      );
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
}

// The GGML companion is written by the downloader and read by inspection and
// by the desktop whisper.cpp worker. Those must name the same file: a download
// that lands anywhere else leaves every GGML-bearing tier permanently
// "not downloaded" and silently disables the desktop native engine.
{
  const cacheDir = await mkdtemp(join(tmpdir(), 'asr-ggml-'));
  try {
    const fileName = 'ggml-companion-test.bin';
    assert.equal(
      ggmlCachePath(cacheDir, fileName),
      join(cacheDir, 'ggml', fileName),
      'the canonical companion path is <cache>/ggml/<file>',
    );
    assert.notEqual(
      legacyGgmlCachePath(cacheDir, fileName),
      ggmlCachePath(cacheDir, fileName),
      'the pre-fix hf-proxy layout is a different directory',
    );

    // A stranded legacy download is adopted in place rather than re-fetched.
    const legacy = legacyGgmlCachePath(cacheDir, fileName);
    await mkdir(dirname(legacy), { recursive: true });
    await writeFile(legacy, 'ggml-bytes');
    const adopted = resolveGgmlPath(cacheDir, fileName);
    assert.equal(adopted, ggmlCachePath(cacheDir, fileName));
    assert.equal(existsSync(adopted), true, 'the legacy companion is moved to the canonical path');
    assert.equal(existsSync(legacy), false, 'the legacy copy is not left behind');
    assert.equal(await readFile(adopted, 'utf8'), 'ggml-bytes', 'adoption preserves the bytes');
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
}

// Every catalog companion must be a real whisper.cpp artifact name. A tier
// that names a file the upstream repo does not publish can never load
// natively, which is how `ggml-medium-q5_1.bin` disabled the medium tier.
for (const entry of ASR_MODELS) {
  if (!entry.ggmlFile) continue;
  const { fileName, sizeBytes, sha256, revision } = entry.ggmlFile;
  assert.match(fileName, /^ggml-[a-z0-9._-]+\.bin$/, `${entry.id}: implausible ggml file name ${fileName}`);
  assert.ok(sizeBytes > 0, `${entry.id}: ggml size must be positive`);
  assert.match(sha256, /^[a-f0-9]{64}$/, `${entry.id}: ggml sha256 must be a lowercase digest`);
  assert.match(revision, /^[a-f0-9]{40}$/, `${entry.id}: ggml revision must be a pinned commit`);
}

// The tiers the desktop engine is expected to serve must all carry a companion,
// otherwise they silently fall back to the browser wasm engine.
for (const id of ['tiny', 'base', 'small', 'medium', 'large-v3-turbo']) {
  assert.ok(asrModelEntry(id)?.ggmlFile, `tier ${id} must record a GGML companion for the desktop engine`);
}

// Issue #127: a user-supplied whisper.cpp GGML file is a separate, desktop-only
// option. Validation must be read-only, reject wrong formats with actionable
// codes, and persist beside the model cache without touching built-in tiers.
function ggmlHeaderFile(size = CUSTOM_GGML_MIN_BYTES): Buffer {
  const buffer = Buffer.alloc(size);
  CUSTOM_GGML_MAGIC.forEach((byte, index) => { buffer[index] = byte; });
  // whisper.cpp hparams: n_vocab, n_audio_ctx, n_audio_state, n_audio_head,
  // n_audio_layer, n_text_ctx, n_text_state, n_text_head, n_text_layer,
  // n_mels, ftype (all little-endian int32 after the magic).
  const hparams = [51865, 1500, 384, 6, 4, 448, 384, 6, 4, 80, 1009];
  hparams.forEach((value, index) => buffer.writeInt32LE(value, 4 + index * 4));
  return buffer;
}

{
  const valid = ggmlHeaderFile();
  const header = valid.subarray(0, 48);
  assert.equal(validateGgmlHeader(header, valid.length).ok, true, 'a real whisper GGML header passes');
  const encodedMagic = Buffer.from(String.fromCharCode(...CUSTOM_GGML_MAGIC), 'latin1');
  assert.equal(encodedMagic.toString('latin1'), 'lmgg', 'ggml magic is stored little-endian as lmgg');
  const gguf = Buffer.alloc(48);
  GGUF_MAGIC.forEach((byte, index) => { gguf[index] = byte; });
  assert.equal(validateGgmlHeader(gguf, valid.length).code, 'gguf-unsupported',
    'GGUF files are rejected with an actionable code');
  const badMagic = Buffer.from(valid.subarray(0, 48));
  badMagic[0] = 0x00;
  assert.equal(validateGgmlHeader(badMagic, valid.length).code, 'invalid-magic');
  const badParams = Buffer.from(valid.subarray(0, 48));
  badParams.writeInt32LE(0, 4 + 9 * 4); // n_mels = 0
  assert.equal(validateGgmlHeader(badParams, valid.length).code, 'invalid-header');
  assert.equal(validateGgmlHeader(header.subarray(0, 12), valid.length).code, 'truncated');
  assert.equal(validateGgmlHeader(header, 1024).code, 'too-small');
}

{
  const cacheDir = await mkdtemp(join(tmpdir(), 'openchatcut-asr-custom-'));
  const modelDir = await mkdtemp(join(tmpdir(), 'openchatcut-asr-custom-model-'));
  const modelPath = join(modelDir, 'ggml-medium.bin');
  try {
    await writeFile(modelPath, ggmlHeaderFile());
    assert.equal(normalizeCustomGgmlPath(modelPath).ok, true);
    assert.equal(normalizeCustomGgmlPath('relative/ggml.bin').code, 'path-not-absolute');
    assert.equal(normalizeCustomGgmlPath('   ').code, 'path-empty');
    assert.equal(normalizeCustomGgmlPath(`${modelDir}\0bad`).code, 'path-invalid');

    const validated = await validateCustomGgmlFile(modelPath);
    assert.equal(validated.ok, true);
    assert.equal(validated.path, modelPath);
    assert.equal(validated.fileName, 'ggml-medium.bin');
    assert.equal(validated.sizeBytes, CUSTOM_GGML_MIN_BYTES);
    assert.equal((await validateCustomGgmlFile(join(modelDir, 'missing.bin'))).code, 'not-found');
    assert.equal((await validateCustomGgmlFile(modelDir)).code, 'not-a-file');

    const badMagicPath = join(modelDir, 'not-ggml.bin');
    await writeFile(badMagicPath, Buffer.alloc(CUSTOM_GGML_MIN_BYTES, 0x41));
    assert.equal((await validateCustomGgmlFile(badMagicPath)).code, 'invalid-magic');
    const ggufPath = join(modelDir, 'ggml-model.gguf.bin');
    const ggufBytes = ggmlHeaderFile();
    GGUF_MAGIC.forEach((byte, index) => { ggufBytes[index] = byte; });
    await writeFile(ggufPath, ggufBytes);
    assert.equal((await validateCustomGgmlFile(ggufPath)).code, 'gguf-unsupported');

    const saved = await saveCustomGgmlConfig(cacheDir, modelPath);
    assert.equal(saved.ok, true);
    const configPath = customGgmlConfigPath(cacheDir);
    assert.equal(JSON.parse(await readFile(configPath, 'utf8')).path, modelPath);
    assert.deepEqual(await inspectCustomGgmlConfig(cacheDir), {
      configured: true, valid: true, path: modelPath, fileName: 'ggml-medium.bin',
      sizeBytes: CUSTOM_GGML_MIN_BYTES,
    });
    // Built-in inspection in the same cache directory is unaffected by the
    // external selection: the catalog still reports every tier independently.
    assert.equal((await inspectAsrModel(asrModelEntry('small')!, cacheDir)).ggmlDownloaded, false);

    // A failed switch keeps the previous valid selection.
    assert.equal((await saveCustomGgmlConfig(cacheDir, badMagicPath)).ok, false);
    assert.equal((await inspectCustomGgmlConfig(cacheDir)).valid, true);

    // Startup validation notices a model that was moved/deleted after saving.
    await rm(modelPath);
    const missing = await inspectCustomGgmlConfig(cacheDir);
    assert.equal(missing.configured, true);
    assert.equal(missing.valid, false);
    assert.equal(missing.errorCode, 'not-found');
    assert.match(missing.error ?? '', /Choose the custom GGML file again or clear the selection/);
    await writeFile(modelPath, ggmlHeaderFile());
    await clearCustomGgmlConfig(cacheDir);
    assert.equal(existsSync(configPath), false, 'clear removes only the saved selection');
    assert.equal(existsSync(modelPath), true, 'clear never deletes the user model file');
    assert.deepEqual(await inspectCustomGgmlConfig(cacheDir), { configured: false, valid: false });

    // Endpoint integration with an injected cache directory: save → GET state →
    // clear, and mutation auth on the new routes.
    const customServer = createServer((req, res) => {
      const pathname = (req.url ?? '').split('?')[0] ?? '';
      void handleAsrModelsRequest(req, res, pathname, cacheDir).catch((error) => {
        res.statusCode = 500;
        res.end(error instanceof Error ? error.message : String(error));
      });
    });
    customServer.listen(0, '127.0.0.1');
    await once(customServer, 'listening');
    const customAddress = customServer.address();
    assert(customAddress && typeof customAddress === 'object');
    const customOrigin = `http://127.0.0.1:${customAddress.port}`;
    try {
      assert.equal((await fetch(`${customOrigin}/api/asr-models/custom`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: modelPath }),
      })).status, 401, 'custom route requires the editor credential');
      const savedResponse = await fetch(`${customOrigin}/api/asr-models/custom`, {
        method: 'POST',
        headers: { Origin: customOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: modelPath }),
      });
      assert.equal(savedResponse.status, 200);
      const savedBody = await savedResponse.json() as { customGgml: { valid: boolean; path: string } };
      assert.equal(savedBody.customGgml.valid, true);
      assert.equal(savedBody.customGgml.path, modelPath);

      const catalogResponse = await fetch(`${customOrigin}/api/asr-models`);
      const catalogBody = await catalogResponse.json() as {
        models: Array<{ id: string }>;
        customGgml: { configured: boolean; valid: boolean };
      };
      assert.deepEqual(catalogBody.models.map((row) => row.id), ASR_MODELS.map((model) => model.id));
      assert.deepEqual(catalogBody.customGgml, {
        configured: true, valid: true, path: modelPath, fileName: 'ggml-medium.bin',
        sizeBytes: CUSTOM_GGML_MIN_BYTES,
      });

      const invalidResponse = await fetch(`${customOrigin}/api/asr-models/custom`, {
        method: 'POST',
        headers: { Origin: customOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: join(modelDir, 'missing.bin') }),
      });
      assert.equal(invalidResponse.status, 400);
      assert.equal((await invalidResponse.json() as { error: string }).error, 'not-found');

      assert.equal((await fetch(`${customOrigin}/api/asr-models/custom/clear`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      })).status, 401, 'clear route also requires the editor credential');
      const clearResponse = await fetch(`${customOrigin}/api/asr-models/custom/clear`, {
        method: 'POST',
        headers: { Origin: customOrigin, 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(clearResponse.status, 200);
      assert.equal((await clearResponse.json() as {
        customGgml: { configured: boolean; valid: boolean };
      }).customGgml.configured, false);
    } finally {
      customServer.close();
      await once(customServer, 'close');
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
    await rm(modelDir, { recursive: true, force: true });
  }
}

assert.deepEqual(
  LOCAL_ASR_ENGINES.map((engine) => [engine.id, engine.status]),
  [['whisper-cpp', 'available'], ['cohere-transcribe-2-nano', 'planned']],
  'the local ASR engine boundary reserves Cohere Transcribe 2 Nano without enabling it',
);

console.log('asr-models.verify: mutation authorization, JSON contract, and custom GGML validation OK');
