import assert from 'node:assert/strict';
import { createExportJobStore } from './backgroundExportStore';
import {
  appendCreationLog,
  creationLogEntryFromJob,
  creationLogStorageKey,
  loadCreationLog,
  subscribeExportCreationLog,
  type CreationLogStorage,
} from './creationLog';

function fakeStorage(): CreationLogStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

const storage = fakeStorage();
let tick = 1_000_000;
const store = createExportJobStore(() => tick);

const unsub = subscribeExportCreationLog(store, 'proj-1', storage);

store.start({
  label: 'demo.mp4',
  logDetail: 'video · h264 · 1080p · 30fps',
  targetPath: '/exports/demo.mp4',
  async execute({ setters }) {
    tick += 5_000;
    setters.setProgress((current) => current ? {
      ...current,
      phase: 'completed',
      percent: 100,
      startedAt: current.startedAt,
      finishedAt: tick,
      outputSize: 2048,
      processedFrames: 900,
      totalFrames: 900,
      detail: 'done',
    } : current);
  },
});

// The store launches execute on a microtask; give it a turn to run.
await new Promise((resolve) => setTimeout(resolve, 20));

const entries = loadCreationLog('proj-1', storage);
assert.equal(entries.length, 1, 'finished export is logged once');
const entry = entries[0]!;
assert.equal(entry.label, 'demo.mp4');
assert.equal(entry.phase, 'completed');
assert.equal(entry.detail, 'video · h264 · 1080p · 30fps');
assert.equal(entry.outputSize, 2048);
assert.equal(entry.totalFrames, 900);
assert.equal(entry.costUsd, 0);
assert.ok(entry.elapsedMs >= 0, 'elapsed is non-negative');
assert.ok(entry.finishedAt >= entry.startedAt, 'finishedAt is after startedAt');
assert.ok(storage.map.has(creationLogStorageKey('proj-1')), 'persisted under the project key');

// Re-subscribing must not duplicate the entry (dedupe by job id).
unsub();
const unsub2 = subscribeExportCreationLog(store, 'proj-1', storage);
assert.equal(loadCreationLog('proj-1', storage).length, 1, 'no duplicate on re-subscribe');
unsub2();

// A still-running job produces no entry; a failed job logs its error.
const failStore = createExportJobStore(() => 2_000_000);
const failUnsub = subscribeExportCreationLog(failStore, 'proj-2', storage);
failStore.start({
  label: 'bad.mp4',
  targetPath: null,
  async execute({ setters }) {
    setters.setError('boom');
    setters.setProgress((current) => current ? { ...current, phase: 'failed', finishedAt: 2_005_000 } : current);
  },
});
await new Promise((resolve) => setTimeout(resolve, 20));
const failEntries = loadCreationLog('proj-2', storage);
assert.equal(failEntries.length, 1, 'failed export is logged');
assert.equal(failEntries[0]!.phase, 'failed');
assert.equal(failEntries[0]!.error, 'boom');
assert.equal(failEntries[0]!.elapsedMs, 5000);
failUnsub();

// appendCreationLog dedupes and loadCreationLog tolerates corrupt data.
const again = appendCreationLog('proj-2', failEntries[0]!, storage);
assert.equal(again.length, 1, 'append dedupes by jobId');
storage.setItem(creationLogStorageKey('proj-3'), 'not-json');
assert.deepEqual(loadCreationLog('proj-3', storage), [], 'corrupt storage reads as empty');

// Direct entry conversion: non-terminal jobs are skipped.
const running = store.getSnapshot().jobs[0]!;
assert.equal(creationLogEntryFromJob({ ...running, progress: { ...running.progress, phase: 'rendering', finishedAt: undefined } }, 'proj-1'), null);

console.log('creationLog.verify OK');
