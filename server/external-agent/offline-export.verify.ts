import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Runnable with: `npx tsx server/external-agent/offline-export.verify.ts`.
// Never touches real projects: stubs replace the export pipeline entirely, and
// the media-dir module reads its profile home lazily (not at import time).

const { EXPORT_VIDEO_TOOL_SCHEMA } = await import('../../src/agent/tools/schemas/external-export-tools.js');
const { assertValidAgentToolSchemas, policyForTool } = await import('../../src/agent/execution-policy.ts');
const { offlineExternalToolSchemas } = await import('./offline-tools.ts');
const { isExternalServerDirectTool } = await import('../../src/agent/external-tool-policy.ts');
const { assertOfflineToolAllowed } = await import('./offline-tool-authorization.ts');
const {
  executeOfflineExportVideo,
  exportRequestFromDraft,
} = await import('./offline-export.ts');
const { projectDoc } = await import('./offline-runtime.verify-fixtures.ts');

const catalog = offlineExternalToolSchemas();
const tool = catalog.find((schema) => schema.name === 'export_video');
assert.ok(tool, 'export_video is in the offline catalog');
assert.match(tool.description ?? '', /absolute path/);
assert.equal(tool.input_schema.properties?.timeoutSeconds?.maximum, 3600);
assert.equal(isExternalServerDirectTool('export_video'), true);
assert.equal(policyForTool('export_video').effect, 'persistent_local');
assertValidAgentToolSchemas([EXPORT_VIDEO_TOOL_SCHEMA]);

// Authorization gate: allowed, exactly like the other server-direct tools.
assert.doesNotThrow(() => assertOfflineToolAllowed('export_video', {}, 'http://localhost'));

// Request building from a draft: state/project active timeline.
const request = exportRequestFromDraft({ getDoc: () => projectDoc() } as never);
assert.equal(request.state?.id, 'timeline-1');
assert.equal(request.timelineId, 'timeline-1');

const uploadDirPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'media', 'uploads');
type Result = Record<string, unknown>;

// A completed job result is promoted to a managed name; filePath joins the
// uploads dir with the safe upload name.
const completed = await executeOfflineExportVideo('export_video', { timeoutSeconds: 3 }, { getDoc: () => projectDoc() } as never, {
  startExportJob: async () => 'render-1',
  getGenerationJobSnapshot: (id) => id !== 'render-1' ? null : {
    id,
    operationId: id,
    status: 'succeeded',
    progress: 100,
    retryClass: 'none',
    timestamps: { createdAt: 0, submittedAt: 0, updatedAt: 0 },
    createdAt: 0,
    updatedAt: 0,
    params: {},
    retentionMs: 60_000,
    result: {
      assetId: 'asset-1',
      kind: 'video',
      name: 'timeline-1.mp4',
      path: '/media/uploads/openchatcut-export-job-asset-1.mp4',
      durationSeconds: 6,
      sizeBytes: 1024,
      codec: 'h264',
      width: 1920,
      height: 1080,
      fps: 30,
    },
  },
  promoteExportResult: async (result) => ({
    ...result,
    path: '/media/uploads/openchatcut-derived-asset-1.mp4',
    sizeBytes: 1024,
  }),
  uploadDir: () => uploadDirPath,
  sleep: () => Promise.resolve(),
  now: () => Date.now(),
}) as Result;
assert.equal(completed.status, 'completed');
assert.equal(completed.renderId, 'render-1');
assert.equal(completed.path, '/media/uploads/openchatcut-derived-asset-1.mp4');
assert.equal(completed.filePath, join(uploadDirPath, 'openchatcut-derived-asset-1.mp4'));
assert.equal(completed.codec, 'h264');
assert.equal(completed.durationSeconds, 6);

// Resume-by-renderId: no new render is started.
let started = 0;
const resumed = await executeOfflineExportVideo('export_video', { renderId: 'render-1' }, { getDoc: () => projectDoc() } as never, {
  startExportJob: async () => { started += 1; return 'render-2'; },
  getGenerationJobSnapshot: () => null,
  promoteExportResult: async (result) => result,
  uploadDir: () => uploadDirPath,
  sleep: () => Promise.resolve(),
  now: () => Date.now(),
}) as Result;
assert.equal(started, 0);
assert.match(String(resumed.error), /not found/);

// Non-terminal job with a bounded wait returns a background hint.
let clock = 0;
const waiting = await executeOfflineExportVideo('export_video', { timeoutSeconds: 1 }, { getDoc: () => projectDoc() } as never, {
  startExportJob: async () => 'render-3',
  getGenerationJobSnapshot: (id) => id !== 'render-3' ? null : {
    id,
    operationId: id,
    status: 'running',
    progress: 40,
    phase: 'rendering',
    processedFrames: 72,
    totalFrames: 180,
    retryClass: 'none',
    timestamps: { createdAt: 0, submittedAt: 0, updatedAt: 0 },
    createdAt: 0,
    updatedAt: 0,
    params: {},
    retentionMs: 60_000,
  },
  promoteExportResult: async (result) => result,
  uploadDir: () => uploadDirPath,
  sleep: async () => { clock += 2_000; },
  now: () => clock,
}) as Result;
assert.equal(waiting.status, 'running');
assert.equal(waiting.waitExpired, true);
assert.equal(waiting.background, true);

// Failed jobs surface the job error instead of throwing.
const failed = await executeOfflineExportVideo('export_video', {}, { getDoc: () => projectDoc() } as never, {
  startExportJob: async () => 'render-4',
  getGenerationJobSnapshot: (id) => id !== 'render-4' ? null : {
    id,
    operationId: id,
    status: 'failed',
    progress: 100,
    phase: 'failed',
    error: 'encode failed',
    code: 'export_output_unreadable',
    retryable: true,
    retryClass: 'provider-terminal',
    timestamps: { createdAt: 0, submittedAt: 0, updatedAt: 0 },
    createdAt: 0,
    updatedAt: 0,
    params: {},
    retentionMs: 60_000,
  },
  promoteExportResult: async (result) => result,
  uploadDir: () => uploadDirPath,
  sleep: () => Promise.resolve(),
  now: () => Date.now(),
}) as Result;
assert.equal(failed.status, 'failed');
assert.equal(failed.code, 'export_output_unreadable');
assert.equal(failed.error, 'encode failed');

// MCP Tasks (SEP-1686) store and task runner.
const {
  McpTaskStore,
  mcpTaskStore,
  isMcpTaskTool,
  mcpTaskToolExecution,
  mcpTaskServerCapabilities,
  startMcpToolTask,
  setMcpTaskRuntimeForTest,
  resetMcpTasksForTest,
} = await import('./mcp-tasks.ts');

assert.equal(isMcpTaskTool('export_video'), true);
assert.equal(isMcpTaskTool('read_project'), false);
assert.deepEqual(mcpTaskToolExecution('export_video'), { taskSupport: 'optional' });
assert.equal(mcpTaskToolExecution('read_project'), undefined);
assert.deepEqual(mcpTaskServerCapabilities(), {
  list: {},
  cancel: {},
  requests: { tools: { call: {} } },
});

const taskRequest = {
  method: 'tools/call',
  params: { name: 'export_video', arguments: {} },
} as never;
const store = new McpTaskStore();
const created = await store.createTask({ ttl: 5_000, pollInterval: 1 }, 1, taskRequest, 'session-a');
assert.equal(created.status, 'working');
assert.equal(created.pollInterval, 10, 'pollInterval clamps to the minimum');
assert.equal(await store.getTask(created.taskId, 'session-b'), null, 'tasks are scoped to their MCP session');
assert.equal(await store.getTask(created.taskId), null, 'a caller without the session id cannot read the task');
assert.ok(await store.getTask(created.taskId, 'session-a'));
assert.deepEqual((await store.listTasks(undefined, 'session-b')).tasks, []);
assert.deepEqual(
  (await store.listTasks(undefined, 'session-a')).tasks.map((task) => task.taskId),
  [created.taskId],
);

let storeCancelCalls = 0;
store.attachCancel(created.taskId, () => { storeCancelCalls += 1; }, 'session-a');
await assert.rejects(
  () => store.updateTaskStatus(created.taskId, 'working', undefined, 'session-b'),
  /not found/,
);
await store.updateTaskStatus(created.taskId, 'cancelled', 'test cancel', 'session-a');
assert.equal(storeCancelCalls, 1);
await assert.rejects(
  () => store.storeTaskResult(created.taskId, 'completed', {} as never, 'session-a'),
  /terminal status/,
);
await assert.rejects(() => store.getTaskResult(created.taskId, 'session-a'), /no result/);

const doneTask = await store.createTask({ ttl: 200 }, 2, taskRequest, 'session-a');
const donePayload = { content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true } };
await store.storeTaskResult(doneTask.taskId, 'completed', donePayload as never, 'session-a');
assert.equal((await store.getTask(doneTask.taskId, 'session-a'))?.status, 'completed');
assert.deepEqual(await store.getTaskResult(doneTask.taskId, 'session-a'), donePayload);
store.reportProgress(doneTask.taskId, 'late progress', 'session-a');
assert.equal((await store.getTask(doneTask.taskId, 'session-a'))?.statusMessage, undefined);
await assert.rejects(
  () => store.storeTaskResult(doneTask.taskId, 'failed', {} as never, 'session-a'),
  /terminal status/,
);
let expiredAfterTtl = false;
for (let attempt = 0; attempt < 100; attempt += 1) {
  if (await store.getTask(doneTask.taskId, 'session-a') === null) {
    expiredAfterTtl = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
}
assert.equal(expiredAfterTtl, true, 'completed results expire after ttl');

const disposable = await mcpTaskStore.createTask(
  { ttl: 5_000 },
  3,
  taskRequest,
  'session-dispose',
);
let disposedCancelCalls = 0;
mcpTaskStore.attachCancel(
  disposable.taskId,
  () => { disposedCancelCalls += 1; },
  'session-dispose',
);
mcpTaskStore.disposeSession('session-dispose');
assert.equal(disposedCancelCalls, 1, 'session disposal cancels its active tasks');
assert.equal(await mcpTaskStore.getTask(disposable.taskId, 'session-dispose'), null);
store.disposeAll();

const taskCallResult = (data: Record<string, unknown>, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data) }],
  structuredContent: data,
  ...(isError ? { isError: true } : {}),
});
const waitForTaskState = async (
  taskId: string,
  sessionId: string,
  accept: (status: string) => boolean,
) => {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const task = await mcpTaskStore.getTask(taskId, sessionId);
    if (task && accept(task.status)) return task;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`task ${taskId} did not reach the expected state`);
};

// Task creation, progress polling, and completion through the same tool path.
const runCalls: Array<Record<string, unknown>> = [];
let snapshotPolls = 0;
setMcpTaskRuntimeForTest({
  getJobSnapshot: (renderId) => {
    snapshotPolls += 1;
    return snapshotPolls < 3
      ? { id: renderId, status: 'running', progress: 25, phase: 'rendering', processedFrames: 1, totalFrames: 4 }
      : { id: renderId, status: 'succeeded', progress: 100, phase: 'completed' };
  },
  cancelJob: () => {},
  maxLifetimeMs: 5_000,
});
const startedTask = await startMcpToolTask({
  sessionId: 'task-run',
  requestId: 7,
  request: taskRequest,
  taskParams: { ttl: 5_000, pollInterval: 10 },
  toolName: 'export_video',
  args: { editSessionId: 'edit-1', name: 'out.mp4' },
  runTool: async (args) => {
    runCalls.push(args);
    return args.renderId
      ? taskCallResult({ ok: true, renderId: args.renderId, status: 'completed', path: '/media/uploads/out.mp4' })
      : taskCallResult({ ok: true, renderId: 'render-run', status: 'running', progress: 10 });
  },
});
assert.equal(startedTask.task.status, 'working');
const finishedTask = await waitForTaskState(
  startedTask.task.taskId,
  'task-run',
  (status) => status === 'completed' || status === 'failed',
);
assert.equal(finishedTask.status, 'completed');
assert.equal(runCalls.length, 2, 'the task polls the job snapshot instead of re-invoking the tool for progress');
assert.equal(runCalls[0]?.timeoutSeconds, 0.001);
assert.equal(runCalls[0]?.editSessionId, 'edit-1');
assert.equal(runCalls[1]?.renderId, 'render-run');
assert.equal(runCalls[1]?.timeoutSeconds, 0);
assert.ok(snapshotPolls >= 3);
const finishedPayload = await mcpTaskStore.getTaskResult(
  startedTask.task.taskId,
  'task-run',
) as { structuredContent?: Record<string, unknown> };
assert.equal(finishedPayload.structuredContent?.status, 'completed');

// A failed render becomes a failed task whose stored result carries the error.
setMcpTaskRuntimeForTest({
  getJobSnapshot: (renderId) => ({
    id: renderId, status: 'failed', progress: 100, phase: 'failed', error: 'encode failed',
  }),
  cancelJob: () => {},
  maxLifetimeMs: 5_000,
});
const failedTaskStart = await startMcpToolTask({
  sessionId: 'task-fail',
  requestId: 8,
  request: taskRequest,
  taskParams: { ttl: 5_000, pollInterval: 10 },
  toolName: 'export_video',
  args: { editSessionId: 'edit-1' },
  runTool: async (args) => (
    args.renderId
      ? taskCallResult({ error: 'encode failed', status: 'failed', code: 'export_output_unreadable' })
      : taskCallResult({ ok: true, renderId: 'render-fail', status: 'running' })
  ),
});
const failedTask = await waitForTaskState(failedTaskStart.task.taskId, 'task-fail', (status) => status === 'failed');
assert.equal(failedTask.status, 'failed');
const failedPayload = await mcpTaskStore.getTaskResult(
  failedTaskStart.task.taskId,
  'task-fail',
) as { isError?: boolean; structuredContent?: Record<string, unknown> };
assert.equal(failedPayload.isError, true);
assert.equal(failedPayload.structuredContent?.error, 'encode failed');

// An immediate tool error (bad edit session, rejected args) fails the task.
const immediateFailStart = await startMcpToolTask({
  sessionId: 'task-reject',
  requestId: 9,
  request: taskRequest,
  taskParams: { pollInterval: 10 },
  toolName: 'export_video',
  args: {},
  runTool: async () => taskCallResult({ outcome: 'rejected', message: 'edit session required' }, true),
});
await waitForTaskState(immediateFailStart.task.taskId, 'task-reject', (status) => status === 'failed');
const immediateFailPayload = await mcpTaskStore.getTaskResult(
  immediateFailStart.task.taskId,
  'task-reject',
) as { isError?: boolean; structuredContent?: Record<string, unknown> };
assert.equal(immediateFailPayload.isError, true);
assert.equal(immediateFailPayload.structuredContent?.message, 'edit session required');

// tasks/cancel (SDK default handler calls updateTaskStatus) aborts the task and
// cancels the underlying server export job.
const cancelledJobs: string[] = [];
let resolveCancelHook: (() => void) | undefined;
const cancelHookCalled = new Promise<void>((resolve) => { resolveCancelHook = resolve; });
let cancelSnapshotSeen = false;
setMcpTaskRuntimeForTest({
  getJobSnapshot: (renderId) => {
    cancelSnapshotSeen = true;
    return { id: renderId, status: 'running', progress: 40, phase: 'rendering' };
  },
  cancelJob: async (renderId) => {
    cancelledJobs.push(renderId);
    resolveCancelHook?.();
  },
  maxLifetimeMs: 5_000,
});
const cancelStart = await startMcpToolTask({
  sessionId: 'task-cancel',
  requestId: 10,
  request: taskRequest,
  taskParams: { ttl: 5_000, pollInterval: 10 },
  toolName: 'export_video',
  args: { editSessionId: 'edit-1' },
  runTool: async () => taskCallResult({ ok: true, renderId: 'render-cancel', status: 'running' }),
});
for (let attempt = 0; attempt < 200 && !cancelSnapshotSeen; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5));
}
assert.equal(cancelSnapshotSeen, true);
await mcpTaskStore.updateTaskStatus(
  cancelStart.task.taskId,
  'cancelled',
  'Client cancelled task execution.',
  'task-cancel',
);
await Promise.race([
  cancelHookCalled,
  new Promise((_, reject) => setTimeout(() => reject(new Error('cancel hook not invoked')), 500)),
]);
assert.deepEqual(cancelledJobs, ['render-cancel']);
assert.equal((await mcpTaskStore.getTask(cancelStart.task.taskId, 'task-cancel'))?.status, 'cancelled');
await new Promise((resolve) => setTimeout(resolve, 50));
const cancelledTask = await mcpTaskStore.getTask(cancelStart.task.taskId, 'task-cancel');
assert.equal(cancelledTask?.status, 'cancelled', 'a cancelled task is not overwritten by late polling');
await assert.rejects(
  () => mcpTaskStore.getTaskResult(cancelStart.task.taskId, 'task-cancel'),
  /no result/,
);

// A task that exceeds its lifetime fails and cancels the render job.
const timedOutJobs: string[] = [];
let timeoutToolCalls = 0;
setMcpTaskRuntimeForTest({
  getJobSnapshot: (renderId) => ({ id: renderId, status: 'running', progress: 10 }),
  cancelJob: async (renderId) => { timedOutJobs.push(renderId); },
  maxLifetimeMs: 30,
});
const timeoutStart = await startMcpToolTask({
  sessionId: 'task-timeout',
  requestId: 11,
  request: taskRequest,
  taskParams: { ttl: 5_000, pollInterval: 10 },
  toolName: 'export_video',
  args: { editSessionId: 'edit-1' },
  runTool: async () => {
    timeoutToolCalls += 1;
    return taskCallResult({ ok: true, renderId: 'render-timeout', status: 'running' });
  },
});
const timedOutTask = await waitForTaskState(
  timeoutStart.task.taskId,
  'task-timeout',
  (status) => status === 'failed',
);
assert.equal(timedOutTask.status, 'failed');
for (let attempt = 0; attempt < 100 && timedOutJobs.length === 0; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5));
}
assert.deepEqual(timedOutJobs, ['render-timeout']);
assert.equal(timeoutToolCalls, 1, 'a timed-out task does not finalize through the tool again');
const timeoutPayload = await mcpTaskStore.getTaskResult(
  timeoutStart.task.taskId,
  'task-timeout',
) as { isError?: boolean; structuredContent?: Record<string, unknown> };
assert.equal(timeoutPayload.isError, true);
assert.match(String(timeoutPayload.structuredContent?.message), /exceeded/);

resetMcpTasksForTest();

console.log('offline-export.verify: ok');
