import assert from 'node:assert/strict';
import type { MediaAsset } from '../editor/types';
import { MediaImportCancelledError } from './mediaImportConflict';
import { importMediaBatch } from './mediaPoolImport';

const failedProbe = new Error('unsupported media type');
const starts: string[] = [];
const successful = { id: 'good', name: 'good.mov' } as MediaAsset;
const firstBatchErrors = await importMediaBatch({
  files: [{ name: 'bad.txt' } as File, { name: 'good.mov' } as File],
  targetFolderId: 'folder-a',
  onImport: async (file, _onProgress, lifecycle) => {
    starts.push(file.name);
    if (file.name === 'bad.txt') throw failedProbe;
    lifecycle?.onPlaceholder?.(successful);
    return successful;
  },
  onMoveAssets: () => undefined,
  onProgress: () => undefined,
});

assert.deepEqual(starts, ['bad.txt', 'good.mov'], '单文件在 placeholder 前失败后仍须继续导入后续文件');
assert.deepEqual(firstBatchErrors, [failedProbe], '批次结束后只汇总实际导入失败');

const conflictStarts: string[] = [];
const conflictPlacements: string[] = [];
const overwritten = { id: 'overwrite', name: 'same-name.mov' } as MediaAsset;
const conflictErrors = await importMediaBatch({
  files: [{ name: 'cancel.mov' } as File, { name: 'same-name.mov' } as File],
  targetFolderId: 'folder-b',
  onImport: async (file) => {
    conflictStarts.push(file.name);
    if (file.name === 'cancel.mov') throw new MediaImportCancelledError();
    return overwritten;
  },
  onMoveAssets: (ids, folderId) => conflictPlacements.push(`${ids[0]}:${folderId}`),
  onProgress: () => undefined,
});

assert.deepEqual(conflictStarts, ['cancel.mov', 'same-name.mov'], '无 placeholder 的取消不能阻断后续覆盖导入');
assert.deepEqual(conflictErrors, [], '用户取消不应显示为批次失败');
assert.deepEqual(conflictPlacements, ['overwrite:folder-b'], '无 placeholder 的覆盖结果仍须进入目标文件夹');

console.log('media-pool-progressive-import.verify: failures and conflict choices preserve batch progress');

// First lifecycle events may arrive immediately, but uploads must stay bounded.
let active = 0;
let peak = 0;
const ratios: number[] = [];
const batchErrors = await importMediaBatch({
  files: Array.from({ length: 500 }, (_, i) => ({ name: `${i}.mp4` } as File)),
  onImport: async (file, progress, lifecycle) => {
    active++; peak = Math.max(peak, active);
    const asset = { id: file.name } as MediaAsset;
    lifecycle?.onPlaceholder?.(asset);
    progress?.(1); // Transfer complete is not full import completion.
    await new Promise((resolve) => setTimeout(resolve, 0));
    active--;
    return asset;
  },
  onMoveAssets: () => undefined,
  onProgress: (ratio) => { if (active > 0) assert.ok(ratio < 1); ratios.push(ratio); },
});
assert.deepEqual(batchErrors, []);
assert.equal(peak, 4);
assert.equal(ratios.at(-1), 1);
assert.ok(ratios.every((ratio, index) => index === 0 || ratio >= ratios[index - 1]));

const abort = new AbortController();
let startedFiles = 0;
let settledFiles = 0;
await assert.rejects(importMediaBatch({
  files: Array.from({ length: 500 }, (_, i) => ({ name: `${i}.mp4` } as File)),
  signal: abort.signal,
  onImport: async (file, _progress, lifecycle) => {
    startedFiles++;
    const asset = { id: file.name } as MediaAsset;
    lifecycle?.onPlaceholder?.(asset);
    if (startedFiles === 4) abort.abort();
    await new Promise((resolve) => setTimeout(resolve, 0));
    settledFiles++;
    return asset;
  },
  onMoveAssets: () => undefined,
  onProgress: () => undefined,
}), { name: 'AbortError' });
assert.equal(startedFiles, 4, 'cancel must stop starting queued imports');
assert.equal(settledFiles, 4, 'cancel must await already-started imports');
console.log('media-pool-progressive-import.verify: 500 files, concurrency=4, monotonic completion, cancel/drain passed');

// Multi-file picker and flat drop share this batch path, including document files.
const mixedStarts = new Set<string>();
const mixedErrors = await importMediaBatch({
  files: Array.from({ length: 4171 }, (_, i) => ({ name: i < 1150 ? `notes-${i}.txt` : `clip-${i}.mp4` } as File)),
  onImport: async (file) => {
    mixedStarts.add(file.name);
    return { id: file.name } as MediaAsset;
  },
  onMoveAssets: () => undefined,
  onProgress: () => undefined,
});
assert.deepEqual(mixedErrors, []);
assert.equal(mixedStarts.size, 4171, 'ordinary batch must import the whole mixed selection without a low quota');
assert.equal([...mixedStarts].filter((name) => name.endsWith('.mp4')).length, 3021);
console.log('media-pool-progressive-import.verify: ordinary picker/drop batch accepts 4171 total / 3021 media');

// Compatibility plans reach progress UI while work is still pending, and are cleared after settlement.
const statuses: Array<string | null> = [];
const ready = Promise.withResolvers<void>();
const planShown = Promise.withResolvers<void>();
let normalizationPending = true;
const normalizationBatch = importMediaBatch({
  files: [{ name: 'normalize.mp4' } as File],
  onImport: async (_file, progress, lifecycle) => {
    const asset = { id: 'normalization' } as MediaAsset;
    lifecycle?.onPlaceholder?.(asset);
    lifecycle?.onNormalization?.({ phase: 'planned', message: 'compatibility plan', required: true,
      mode: 'audio-transcode', sourceBytes: 100, estimatedAdditionalBytes: 150, reused: false, reason: 'audio codec' });
    progress?.(1);
    planShown.resolve();
    await ready.promise;
    normalizationPending = false;
    return asset;
  },
  onNormalization: (status) => statuses.push(status?.message ?? null),
  onMoveAssets: () => undefined,
  onProgress: (ratio) => { if (normalizationPending) assert.ok(ratio < 1); },
});
await planShown.promise;
assert.equal(statuses.at(-1), 'compatibility plan');
ready.resolve();
await normalizationBatch;
assert.equal(statuses.at(-1), null);
console.log('media-pool-progressive-import.verify: compatibility plan progress forwarding passed');
