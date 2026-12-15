import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UtilityProcess } from 'electron';
import { ASR_INFERENCE_CONTRACT } from '../shared/asr-inference-contract.ts';
import { ASR_MODELS } from '../shared/asr-models.ts';
import type {
  DesktopAsrRequest,
  DesktopInferenceProgress,
} from '../shared/desktop-inference.ts';
import type { AsrModelInspection } from '../server/plugins/asr-models.ts';
import { NativeAsrService } from './native-asr-service.ts';
import { NativeInferenceBudget } from './native-inference-budget.ts';
import { NativeInferenceResidency } from './native-inference-residency.ts';
import {
  CUSTOM_GGML_CONFIG_FILE,
  CUSTOM_GGML_MAGIC,
  CUSTOM_GGML_MIN_BYTES,
} from '../shared/asr-models-custom.ts';

type KillBehavior = 'accept' | 'refuse' | 'throw';

interface ScheduledForceKill {
  readonly callback: () => void;
  readonly delayMs: number;
  canceled: boolean;
}

class FakeWorker extends EventEmitter {
  readonly posted: unknown[] = [];
  killCount = 0;
  readonly pid: number;
  private readonly killBehavior: KillBehavior;
  private readonly requestWaiters = new Map<number, () => void>();

  constructor(pid: number, killBehavior: KillBehavior = 'accept') {
    super();
    this.pid = pid;
    this.killBehavior = killBehavior;
  }

  postMessage(value: unknown): void {
    this.posted.push(value);
    const count = this.requestCount;
    for (const [target, resolve] of this.requestWaiters) {
      if (count < target) continue;
      this.requestWaiters.delete(target);
      resolve();
    }
  }

  kill(): boolean {
    this.killCount += 1;
    if (this.killBehavior === 'throw') throw new Error('forced kill failure');
    return this.killBehavior === 'accept';
  }

  get requestCount(): number {
    return this.posted.filter((value) => {
      if (typeof value !== 'object' || value === null) return false;
      return Reflect.get(value, 'type') !== 'initialize';
    }).length;
  }

  waitForRequestCount(count: number): Promise<void> {
    if (this.requestCount >= count) return Promise.resolve();
    const { promise, resolve } = Promise.withResolvers<void>();
    this.requestWaiters.set(count, resolve);
    return promise;
  }

  send(value: unknown): void {
    this.emit('message', value);
  }
}

function asUtilityProcess(worker: FakeWorker): UtilityProcess {
  return worker as unknown as UtilityProcess;
}

function assertAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

const model = ASR_MODELS[0]!;
const requestId = 'cancel-active-0001';
const request: DesktopAsrRequest = {
  requestId,
  contractId: ASR_INFERENCE_CONTRACT.id,
  sourcePath: '/media/uploads/source.wav',
  modelId: model.modelId,
  revision: model.revision,
  language: 'zh',
};
const serviceOptions = {
  cacheDir: '/unused/native-asr-cache',
  platform: 'darwin' as const,
  ffmpegPath: 'ffmpeg',
  transformerRuntime: true,
};

const INSTALLED: AsrModelInspection = {
  onnxDownloaded: true, ggmlDownloaded: true, downloaded: true, bytes: 1,
};

const verification = Promise.withResolvers<AsrModelInspection>();
const verificationWorkers: FakeWorker[] = [];
let verificationSignal: AbortSignal | undefined;
let verificationCompleted = false;
const verificationService = new NativeAsrService(serviceOptions, {
  inspectModel: async (_entry, _cacheDir, signal) => {
    verificationSignal = signal;
    try {
      return await verification.promise;
    } finally {
      verificationCompleted = true;
    }
  },
  createWorker: () => {
    const worker = new FakeWorker(1);
    verificationWorkers.push(worker);
    return asUtilityProcess(worker);
  },
});
const verificationBudget = new NativeInferenceBudget();
const verificationResidency = new NativeInferenceResidency(100);
verificationBudget.claim(3, 'cancel-verify-0001', 0);
const releaseVerificationResidency = verificationResidency.claim('asr', 60, () => {});
const verificationRequest = verificationService.preload({
  requestId: 'cancel-verify-0001',
  contractId: ASR_INFERENCE_CONTRACT.id,
  action: 'load',
  modelId: model.modelId,
  revision: model.revision,
}).finally(() => {
  releaseVerificationResidency();
  verificationBudget.release('cancel-verify-0001');
});
verificationService.cancel('cancel-verify-0001');
const verificationTurn = Promise.withResolvers<'late'>();
setImmediate(() => verificationTurn.resolve('late'));
const verificationOutcome = await Promise.race([
  verificationRequest.then(
    () => 'resolved' as const,
    (error: unknown) => error,
  ),
  verificationTurn.promise,
]);
assert.ok(assertAbortError(verificationOutcome), 'verification cancel must reject before inspection resolves');
assert.equal(verificationCompleted, false, 'terminal cancellation must not await unresolved file hashing');
assert.equal(verificationSignal?.aborted, true, 'model inspection must receive the request abort signal');
assert.equal(verificationBudget.activeCount, 0, 'verification cancellation must release request budget promptly');
const verificationEvictions: string[] = [];
const releaseAfterVerification = verificationResidency.claim(
  'semantic',
  60,
  (kind) => verificationEvictions.push(kind),
);
assert.deepEqual(verificationEvictions, ['asr'], 'verification cancellation must release residency promptly');
releaseAfterVerification();
verification.resolve(INSTALLED);
assert.equal(verificationWorkers.length, 0, 'verification cancellation must abort before worker creation');

// The desktop engine runs whisper.cpp, which loads only the GGML companion: an
// incomplete browser ONNX export must not refuse it, and a complete ONNX export
// cannot stand in for a missing companion (#168).
{
  const readinessWorkers: FakeWorker[] = [];
  const inspections: AsrModelInspection[] = [
    { onnxDownloaded: true, ggmlDownloaded: false, downloaded: false, bytes: 1 },
    { onnxDownloaded: false, ggmlDownloaded: true, downloaded: false, bytes: 1 },
  ];
  const readinessService = new NativeAsrService(serviceOptions, {
    inspectModel: async () => inspections.shift()!,
    createWorker: () => {
      const worker = new FakeWorker(505);
      readinessWorkers.push(worker);
      return asUtilityProcess(worker);
    },
    resolveSourcePath: () => '/verified/readiness-source.wav',
    scheduleForceKill: () => () => {},
    forceKillProcess: () => assert.fail('a fake worker must never be force-killed by PID'),
  });
  await assert.rejects(
    readinessService.transcribe({ ...request, requestId: 'readiness-onnx-0001' }),
    /whisper\.cpp GGML\) is not installed/,
    'an ONNX-only install must be refused with the missing companion named',
  );
  assert.equal(readinessWorkers.length, 0, 'a refused install must not start a worker');
  const ggmlOnly = readinessService.transcribe({ ...request, requestId: 'readiness-ggml-0001' });
  for (let turn = 0; turn < 100 && readinessWorkers.length === 0; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  const readinessWorker = readinessWorkers[0];
  assert.ok(readinessWorker, 'a verified companion alone must reach the whisper.cpp worker');
  await readinessWorker.waitForRequestCount(1);
  readinessWorker.send({
    type: 'result',
    response: { requestId: 'readiness-ggml-0001', backend: 'native-cpu', text: 'ggml only', chunks: [] },
  });
  assert.equal((await ggmlOnly).text, 'ggml only');
  readinessService.dispose();
}

const workers: FakeWorker[] = [];
const workerWaiters = new Map<number, () => void>();
function waitForWorkerCount(count: number): Promise<void> {
  if (workers.length >= count) return Promise.resolve();
  const { promise, resolve } = Promise.withResolvers<void>();
  workerWaiters.set(count, resolve);
  return promise;
}
const forceKillTasks: ScheduledForceKill[] = [];
const forcedPids: number[] = [];
const service = new NativeAsrService(serviceOptions, {
  inspectModel: async () => INSTALLED,
  createWorker: () => {
    const worker = workers.length === 0
      ? new FakeWorker(101, 'refuse')
      : new FakeWorker(202, 'throw');
    workers.push(worker);
    for (const [target, resolve] of workerWaiters) {
      if (workers.length < target) continue;
      workerWaiters.delete(target);
      resolve();
    }
    return asUtilityProcess(worker);
  },
  resolveSourcePath: () => '/verified/source.wav',
  scheduleForceKill: (callback, delayMs) => {
    const task = { callback, delayMs, canceled: false };
    forceKillTasks.push(task);
    return () => { task.canceled = true; };
  },
  forceKillProcess: (pid) => forcedPids.push(pid),
});
const budget = new NativeInferenceBudget();
const residency = new NativeInferenceResidency(100);
const progress: number[] = [];

async function transcribeWithLeases(
  input: DesktopAsrRequest,
  onProgress: (value: DesktopInferenceProgress) => void,
) {
  budget.claim(7, input.requestId, 0);
  const releaseResidency = residency.claim('asr', 60, () => {});
  try {
    return await service.transcribe(input, onProgress);
  } finally {
    releaseResidency();
    budget.release(input.requestId);
  }
}

const canceledRequest = transcribeWithLeases(request, (value) => {
  if (value.progress !== undefined) progress.push(value.progress);
});
await waitForWorkerCount(1);
const firstWorker = workers[0];
assert.ok(firstWorker);
await firstWorker.waitForRequestCount(1);
assert.equal(workers.length, 1);
firstWorker.send({ type: 'progress', progress: { requestId, progress: 10 } });

const canceledOutcome = canceledRequest.then(
  () => ({ state: 'resolved' as const }),
  (error: unknown) => ({ state: 'rejected' as const, error }),
);
service.cancel(requestId);
const nextTurnAfterCancel = Promise.withResolvers<{ state: 'late' }>();
setImmediate(() => nextTurnAfterCancel.resolve({ state: 'late' }));
const promptOutcome = await Promise.race([
  canceledOutcome,
  nextTurnAfterCancel.promise,
]);
assert.equal(promptOutcome.state, 'rejected', 'cancel must reject before the next event-loop turn');
assert.ok(promptOutcome.state === 'rejected' && assertAbortError(promptOutcome.error));
assert.equal(firstWorker.killCount, 1, 'cancel must terminate the utility process');
assert.equal(budget.activeCount, 0, 'prompt rejection must release the request budget');
assert.equal(forceKillTasks.length, 1, 'a refused graceful kill must schedule force termination');
assert.equal(forceKillTasks[0]?.delayMs, 250);
forceKillTasks[0]?.callback();
assert.deepEqual(forcedPids, [101], 'the retiring utility PID must be force-killed after grace');

const evictedAfterCancel: string[] = [];
const releaseSemantic = residency.claim('semantic', 60, (kind) => evictedAfterCancel.push(kind));
assert.deepEqual(evictedAfterCancel, ['asr'], 'cancel rejection must release the active residency lease');
releaseSemantic();
residency.clear();

firstWorker.send({ type: 'progress', progress: { requestId, progress: 99 } });
firstWorker.send({
  type: 'result',
  response: { requestId, backend: 'native-cpu', text: 'stale', chunks: [] },
});
assert.deepEqual(progress, [10], 'a canceled worker must not leak late progress');

const subsequentRequest = transcribeWithLeases(request, (value) => {
  if (value.progress !== undefined) progress.push(value.progress);
});
await waitForWorkerCount(2);
const secondWorker = workers[1];
assert.ok(secondWorker);
await secondWorker.waitForRequestCount(1);
assert.equal(workers.length, 2, 'the next request must lazily create a clean worker');
firstWorker.send({ type: 'progress', progress: { requestId, progress: 98 } });
firstWorker.send({
  type: 'result',
  response: { requestId, backend: 'native-cpu', text: 'poison', chunks: [] },
});
firstWorker.emit('exit', 9);
assert.equal(forceKillTasks[0]?.canceled, true, 'retiring worker must be retained until its exit event');
const nextTurnAfterStaleResult = Promise.withResolvers<boolean>();
setImmediate(() => nextTurnAfterStaleResult.resolve(false));
const settledByRetiredWorker = await Promise.race([
  subsequentRequest.then(
    () => true,
    () => true,
  ),
  nextTurnAfterStaleResult.promise,
]);
assert.equal(settledByRetiredWorker, false, 'the retired worker must not settle a reused request id');
assert.equal(secondWorker.killCount, 0, 'the retired worker exit must not reset the new worker');

secondWorker.send({ type: 'progress', progress: { requestId, progress: 60 } });
secondWorker.send({
  type: 'result',
  response: { requestId, backend: 'native-cpu', text: 'fresh', chunks: [] },
});
const subsequentResult = await subsequentRequest;
assert.equal(subsequentResult.text, 'fresh');
assert.deepEqual(progress, [10, 60], 'only the active worker may publish progress');
assert.equal(budget.activeCount, 0, 'a successful replacement request must also release its budget');

const disposeRequest = transcribeWithLeases(
  { ...request, requestId: 'dispose-active-0001' },
  () => assert.fail('disposed requests must not publish late progress'),
);
await secondWorker.waitForRequestCount(2);
service.dispose();
await assert.rejects(disposeRequest, /native ASR service is disposed/);
assert.equal(secondWorker.killCount, 1, 'dispose must terminate the active utility process');
assert.equal(budget.activeCount, 0, 'dispose must release active request budget through terminal rejection');
assert.equal(forceKillTasks.length, 2, 'a thrown graceful kill must still schedule force termination');
assert.equal(forceKillTasks[1]?.delayMs, 250);
forceKillTasks[1]?.callback();
assert.deepEqual(forcedPids, [101, 202]);
secondWorker.emit('exit', 9);
assert.equal(forceKillTasks[1]?.canceled, true, 'forced worker retirement ends only on exit');
await assert.rejects(
  service.transcribe({ ...request, requestId: 'after-dispose-0001' }),
  /native ASR service is disposed/,
);
assert.equal(workers.length, 2, 'a disposed service must never create another worker');

const timeoutWorkers: FakeWorker[] = [];
const timeoutWorkerWaiters = new Map<number, () => void>();
const timeoutForceKillTasks: ScheduledForceKill[] = [];
const timeoutForcedPids: number[] = [];
const timeoutService = new NativeAsrService(serviceOptions, {
  inspectModel: async () => INSTALLED,
  createWorker: () => {
    const worker = new FakeWorker(timeoutWorkers.length === 0 ? 303 : 404, 'refuse');
    timeoutWorkers.push(worker);
    for (const [target, resolve] of timeoutWorkerWaiters) {
      if (timeoutWorkers.length < target) continue;
      timeoutWorkerWaiters.delete(target);
      resolve();
    }
    return asUtilityProcess(worker);
  },
  resolveSourcePath: () => '/verified/timeout-source.wav',
  scheduleForceKill: (callback, delayMs) => {
    const task = { callback, delayMs, canceled: false };
    timeoutForceKillTasks.push(task);
    return () => { task.canceled = true; };
  },
  forceKillProcess: (pid) => timeoutForcedPids.push(pid),
});
const timeoutBudget = new NativeInferenceBudget();
const timeoutResidency = new NativeInferenceResidency(100);
const timeoutProgress: number[] = [];
let timeoutBudgetReleases = 0;
let timeoutResidencyReleases = 0;

function waitForTimeoutWorkerCount(count: number): Promise<void> {
  if (timeoutWorkers.length >= count) return Promise.resolve();
  const { promise, resolve } = Promise.withResolvers<void>();
  timeoutWorkerWaiters.set(count, resolve);
  return promise;
}

async function transcribeTimeoutAttempt() {
  timeoutBudget.claim(11, requestId, 0);
  const releaseResidency = timeoutResidency.claim('asr', 60, () => {});
  try {
    return await timeoutService.transcribe(request, (value) => {
      if (value.progress !== undefined) timeoutProgress.push(value.progress);
    });
  } finally {
    releaseResidency();
    timeoutResidencyReleases += 1;
    timeoutBudget.release(requestId);
    timeoutBudgetReleases += 1;
  }
}

const timedOutRequest = transcribeTimeoutAttempt();
await waitForTimeoutWorkerCount(1);
const timedOutWorker = timeoutWorkers[0];
assert.ok(timedOutWorker);
await timedOutWorker.waitForRequestCount(1);
timedOutWorker.send({ type: 'progress', progress: { requestId, progress: 5 } });
timedOutWorker.send({
  type: 'fatal',
  reason: 'model-load-timeout',
  requestId,
  message: 'typed fatal model-load deadline',
});
await assert.rejects(timedOutRequest, /typed fatal model-load deadline/);
assert.equal(timedOutWorker.killCount, 1, 'model-load timeout must retire its utility process');
assert.equal(timeoutForceKillTasks.length, 1, 'model-load timeout must schedule force termination');
assert.equal(timeoutForceKillTasks[0]?.delayMs, 250);
assert.equal(timeoutBudget.activeCount, 0, 'model-load timeout must release request budget');
assert.equal(timeoutBudgetReleases, 1, 'timed-out request budget must settle exactly once');
assert.equal(timeoutResidencyReleases, 1, 'timed-out request residency must settle exactly once');
const timeoutEvictions: string[] = [];
const releaseTimeoutSemantic = timeoutResidency.claim(
  'semantic',
  60,
  (kind) => timeoutEvictions.push(kind),
);
assert.deepEqual(timeoutEvictions, ['asr'], 'timed-out request must leave ASR residency idle');
releaseTimeoutSemantic();
timeoutResidency.clear();
timeoutForceKillTasks[0]?.callback();
assert.deepEqual(timeoutForcedPids, [303], 'timed-out utility PID must be force-killed after grace');

const timeoutRetry = transcribeTimeoutAttempt();
await waitForTimeoutWorkerCount(2);
const timeoutRetryWorker = timeoutWorkers[1];
assert.ok(timeoutRetryWorker);
await timeoutRetryWorker.waitForRequestCount(1);
assert.equal(timeoutWorkers.length, 2, 'retry must create exactly one fresh utility process');
assert.equal(timeoutRetryWorker.pid, 404, 'retry must use a fresh utility PID');
assert.equal(timedOutWorker.requestCount, 1, 'retry must never post work to the timed-out utility process');
timedOutWorker.send({ type: 'progress', progress: { requestId, progress: 99 } });
timedOutWorker.send({
  type: 'result',
  response: { requestId, backend: 'native-cpu', text: 'stale timeout result', chunks: [] },
});
const retryTurn = Promise.withResolvers<boolean>();
setImmediate(() => retryTurn.resolve(false));
const retrySettledByOldPid = await Promise.race([
  timeoutRetry.then(
    () => true,
    () => true,
  ),
  retryTurn.promise,
]);
assert.equal(retrySettledByOldPid, false, 'timed-out PID must not satisfy the retry');
timedOutWorker.emit('exit', 9);
assert.equal(timeoutForceKillTasks[0]?.canceled, true);
timeoutRetryWorker.send({ type: 'progress', progress: { requestId, progress: 50 } });
timeoutRetryWorker.send({
  type: 'result',
  response: { requestId, backend: 'native-cpu', text: 'fresh timeout retry', chunks: [] },
});
const timeoutRetryResult = await timeoutRetry;
assert.equal(timeoutRetryResult.text, 'fresh timeout retry');
assert.deepEqual(timeoutProgress, [5, 50], 'retired timeout worker must not publish late progress');
assert.equal(timeoutBudget.activeCount, 0);
assert.equal(timeoutBudgetReleases, 2, 'each timeout attempt must settle budget once');
assert.equal(timeoutResidencyReleases, 2, 'each timeout attempt must settle residency once');

// Issue #127: a saved custom GGML model bypasses the built-in catalog check,
// is handed to the whisper.cpp worker through workers initialization, and a
// missing/invalid custom file fails with an actionable error before a worker
// starts. Without a custom selection the built-in checks above stay in force.
{
  function customGgmlFixture(): Buffer {
    const buffer = Buffer.alloc(CUSTOM_GGML_MIN_BYTES);
    CUSTOM_GGML_MAGIC.forEach((byte, index) => { buffer[index] = byte; });
    const hparams = [51865, 1500, 384, 6, 4, 448, 384, 6, 4, 80, 1009];
    hparams.forEach((value, index) => buffer.writeInt32LE(value, 4 + index * 4));
    return buffer;
  }
  const cacheDir = await mkdtemp(join(tmpdir(), 'openchatcut-native-asr-custom-'));
  const modelDir = await mkdtemp(join(tmpdir(), 'openchatcut-native-asr-custom-model-'));
  const modelPath = join(modelDir, 'ggml-large-v3-turbo.bin');
  try {
    await writeFile(modelPath, customGgmlFixture());
    await mkdir(cacheDir, { recursive: true });
    await writeFile(join(cacheDir, CUSTOM_GGML_CONFIG_FILE), JSON.stringify({ path: modelPath }));

    const customWorkers: FakeWorker[] = [];
    let builtinInspections = 0;
    const customService = new NativeAsrService({ ...serviceOptions, cacheDir }, {
      inspectModel: async () => {
        builtinInspections += 1;
        return INSTALLED;
      },
      createWorker: () => {
        const worker = new FakeWorker(707);
        customWorkers.push(worker);
        return asUtilityProcess(worker);
      },
      resolveSourcePath: () => '/verified/custom-source.wav',
      scheduleForceKill: () => () => {},
      forceKillProcess: () => {},
    });
    const customRequestId = 'custom-ggml-0001';
    const customResult = customService.transcribe({ ...request, requestId: customRequestId });
    for (let turn = 0; turn < 100 && customWorkers.length === 0; turn += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
    const customWorker = customWorkers[0];
    assert.ok(customWorker, 'a valid custom GGML model must start the whisper.cpp worker');
    await customWorker.waitForRequestCount(1);
    assert.equal(builtinInspections, 0, 'the custom model does not require a built-in GGML download');
    const initialize = customWorker.posted.find((value) => (
      typeof value === 'object' && value !== null && Reflect.get(value, 'type') === 'initialize'
    )) as { config: { customGgmlPath?: string } };
    assert.equal(initialize?.config.customGgmlPath, modelPath,
      'the worker is initialized with the validated custom GGML path');
    customWorker.send({
      type: 'result',
      response: { requestId: customRequestId, backend: 'native-cpu', text: 'custom transcript', chunks: [] },
    });
    assert.equal((await customResult).text, 'custom transcript');
    customService.dispose();

    // Replacing the selection with a moved/deleted file must fail before a
    // worker is created, naming the path and the way out.
    await writeFile(join(cacheDir, CUSTOM_GGML_CONFIG_FILE), JSON.stringify({
      path: join(modelDir, 'moved-away.bin'),
    }));
    const invalidWorkers: FakeWorker[] = [];
    let invalidInspections = 0;
    const invalidService = new NativeAsrService({ ...serviceOptions, cacheDir }, {
      inspectModel: async () => {
        invalidInspections += 1;
        return INSTALLED;
      },
      createWorker: () => {
        const worker = new FakeWorker(808);
        invalidWorkers.push(worker);
        return asUtilityProcess(worker);
      },
      resolveSourcePath: () => '/verified/source.wav',
      scheduleForceKill: () => () => {},
      forceKillProcess: () => {},
    });
    await assert.rejects(
      invalidService.transcribe({ ...request, requestId: 'custom-missing-0001' }),
      /was not found.*Choose the custom GGML file again or clear the selection/,
      'a moved custom model reports an actionable error',
    );
    assert.equal(invalidWorkers.length, 0, 'an invalid custom model never reaches the worker');
    assert.equal(invalidInspections, 0, 'an invalid custom model does not silently use a built-in tier');
    invalidService.dispose();
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
    await rm(modelDir, { recursive: true, force: true });
  }
}

console.log('native-asr-service.verify: cancel, fatal timeout retirement, worker isolation, custom GGML, and lease release OK');
