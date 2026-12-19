import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyMountedMedia, downloadCloudMedia } from './cloudMedia';

const [controller, library, panel, converter, fileImport, dictionary] = await Promise.all([
  readFile(new URL('../editor/useEditorController.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../library/LibraryPanel.tsx', import.meta.url), 'utf8'),
  readFile(new URL('./MediaPoolPanel.tsx', import.meta.url), 'utf8'),
  readFile(new URL('./directoryImportAsset.ts', import.meta.url), 'utf8'),
  readFile(new URL('./useMediaPoolFileImport.ts', import.meta.url), 'utf8'),
  readFile(new URL('../i18n/dict/en/media.ts', import.meta.url), 'utf8'),
]);

assert.match(
  controller,
  /onIngestDirectoryAsset: ingestToPool/,
  'watched descriptors must enter the established ingestToPool/EditorCommands path',
);
const watchOwner = library.indexOf('const directoryImport = useDirectoryImport');
const conditionalMediaPanel = library.indexOf(') : isMyAssets ? (');
assert.ok(
  watchOwner >= 0 && watchOwner < conditionalMediaPanel,
  'always-mounted LibraryPanel must own the watch before the conditional media-tab subtree',
);
assert.match(
  library,
  /useDirectoryImport\(\{[\s\S]*?ingest: onIngestDirectoryAsset/,
  'the lifetime owner binds watched assets to the established ingest callback',
);
assert.doesNotMatch(panel, /useDirectoryImport\(/, 'media-tab unmount must not own or stop the watch');
assert.match(panel, /directoryImport: UseDirectoryImportState/, 'media pool consumes watch controls as state');
assert.match(
  fileImport,
  /if \(!hasDirectoryEntries\(transfer\)\)[\s\S]*?importFiles\(transfer\.files, folderId\)/,
  'flat DataTransfer.files must bypass recursive collection and keep the established importer',
);
assert.doesNotMatch(
  converter,
  /normalizeUploadedVideo|fetch\(/,
  'renderer must never start watched-file normalization outside main-owned cancellation authority',
);
assert.match(converter, /compatibilityNormalized !== true/, 'ordinary videos require a backend-ready descriptor');
assert.match(panel, /phoneScope === semanticScopeId/, 'switching projects must close the receiver');
assert.match(panel, /networkScope === semanticScopeId/, 'network imports stay scoped to their project');
assert.match(panel, /pickFiles\(\[file\], currentFolderId\)/, 'direct downloads reuse the current folder importer');
assert.match(panel, /pickDirectory\(currentFolderId, true\)/, 'mounted folders reuse directory scan and cancellation');
assert.ok(panel.split('\n').length <= 500, 'MediaPoolPanel must stay below the source-file line cap');
for (const key of [
  '导入文件夹…',
  '监听文件夹（自动导入新素材）…',
  '停止监听文件夹「{dir}」',
  '监听文件夹导入失败：{error}',
  '监听目录中的视频尚未完成兼容性处理',
]) {
  assert.ok(dictionary.includes(`'${key}'`), `English media dictionary must contain: ${key}`);
}

const cloudController = new AbortController();
const url = 'https://storage.example.invalid/素材/海边.png?signature=fixture';
const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const file = await downloadCloudMedia(url, cloudController.signal, async (input, init) => {
  assert.equal(new URL(String(input)).protocol, 'https:');
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.equal(init?.mode, 'cors');
  assert.equal(init?.signal, cloudController.signal);
  return new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(original.subarray(0, 3));
      stream.enqueue(original.subarray(3));
      stream.close();
    },
  }), { headers: { 'Content-Type': 'image/png' } });
});
assert.equal(file.name, '海边.png');
assert.equal(file.type, 'image/png');
assert.deepEqual(Buffer.from(await file.arrayBuffer()), original);
for (const bad of ['file:///tmp/test', 'http://example.invalid/a.mp4', 'https://user:pass@example.invalid/']) {
  await assert.rejects(downloadCloudMedia(bad, cloudController.signal, async () => {
    throw new Error('must never fetch this URL');
  }), /invalid-link/);
}
for (const response of [
  new Response('html sign-in', { headers: { 'content-type': 'text/html' } }),
  new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
  new Response('partial', { status: 206, headers: { 'content-type': 'video/mp4' } }),
  new Response('oversize', { headers: { 'content-type': 'video/mp4', 'content-length': '536870913' } }),
  new Response('', { headers: { 'content-type': 'audio/wav' } }),
]) {
  await assert.rejects(downloadCloudMedia(url, cloudController.signal, async () => response));
}
cloudController.abort();
await assert.rejects(downloadCloudMedia(url, cloudController.signal, async () => new Response('cancel', {
  headers: { 'content-type': 'video/mp4' },
})), /cancelled/);
console.log('cloud media: copied binary contents, names, permissions, size and cancellation OK');

const mounted = await mkdtemp(join(tmpdir(), 'occ-remote-copy-'));
try {
  const path = join(mounted, 'media.png');
  await writeFile(path, original);
  const source = new File([await openAsBlob(path)], 'media.png', { type: 'image/png', lastModified: 42 });
  const copied = await copyMountedMedia(source, new AbortController().signal);
  await rm(path);
  assert.equal(copied.name, source.name);
  assert.equal(copied.lastModified, source.lastModified);
  assert.deepEqual(Buffer.from(await copied.arrayBuffer()), original);
  await assert.rejects(copyMountedMedia(source, cloudController.signal), { name: 'AbortError' });
} finally {
  await rm(mounted, { recursive: true, force: true });
}
