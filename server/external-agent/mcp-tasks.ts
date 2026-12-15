import { randomUUID } from 'node:crypto';
import { setTimeout as delayTimer } from 'node:timers/promises';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type {
  CallToolResult, CreateTaskResult, Request, RequestId, Result, ServerCapabilities, Task, Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type { CreateTaskOptions, TaskStore } from '@modelcontextprotocol/sdk/experimental/tasks/interfaces.js';
import { isTerminal } from '@modelcontextprotocol/sdk/experimental/tasks/interfaces.js';

/**
 * MCP Tasks (SEP-1686) adapter for the external MCP server.
 *
 * SDK 1.32.1 ships only the experimental low-level task API. Our server uses
 * the low-level `Server` (per-session binding, exposure, and dispatch), so we
 * provide a TaskStore and let the SDK install tasks/get, tasks/result,
 * tasks/cancel, and tasks/list itself. Only the server-rendered `export_video`
 * tool is task-capable; browser sessions keep using submit_render_job /
 * track_export and every other tool keeps its synchronous behavior.
 *
 * Everything here is in-memory and session-scoped: tasks do not survive a
 * process restart or their MCP transport session. That is intentional for the
 * experimental boundary, not a durable job queue.
 */
export const MCP_TASK_TOOL_NAMES: ReadonlySet<string> = new Set(['export_video']);

const DEFAULT_TTL_MS = 60 * 60_000;
const MIN_TTL_MS = 100;
const MAX_TTL_MS = 24 * 60 * 60_000;
const DEFAULT_POLL_INTERVAL_MS = 500;
const MIN_POLL_INTERVAL_MS = 10;
const MAX_POLL_INTERVAL_MS = 5_000;
const MAX_TASKS_PER_SESSION = 16;
const DEFAULT_MAX_LIFETIME_MS = 60 * 60_000;
const START_PROBE_TIMEOUT_SECONDS = 0.001;

export function mcpTaskServerCapabilities(): NonNullable<ServerCapabilities['tasks']> {
  return { list: {}, cancel: {}, requests: { tools: { call: {} } } };
}

export function isMcpTaskTool(name: string): boolean {
  return MCP_TASK_TOOL_NAMES.has(name);
}

/** Tools remain callable synchronously; task augmentation is opt-in per call. */
export function mcpTaskToolExecution(name: string): Tool['execution'] | undefined {
  return isMcpTaskTool(name) ? { taskSupport: 'optional' } : undefined;
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

interface TaskRecord {
  task: Task;
  sessionId?: string;
  result?: Result;
  cleanupTimer?: ReturnType<typeof setTimeout>;
  cancel?: () => void;
  cancelInvoked: boolean;
}

/** In-memory TaskStore with per-session isolation and bounded retention. */
export class McpTaskStore implements TaskStore {
  private readonly records = new Map<string, TaskRecord>();

  private lookup(taskId: string, sessionId?: string): TaskRecord | undefined {
    const record = this.records.get(taskId);
    if (!record || record.sessionId !== sessionId) return undefined;
    return record;
  }

  private clone(record: TaskRecord): Task {
    return { ...record.task };
  }

  private scheduleCleanup(record: TaskRecord): void {
    if (record.cleanupTimer) clearTimeout(record.cleanupTimer);
    const ttl = record.task.ttl;
    if (ttl === null) return;
    record.cleanupTimer = setTimeout(() => {
      if (this.records.get(record.task.taskId) === record) this.records.delete(record.task.taskId);
    }, ttl);
    record.cleanupTimer.unref?.();
  }

  private invokeCancel(record: TaskRecord): void {
    if (!record.cancel || record.cancelInvoked) return;
    record.cancelInvoked = true;
    try {
      record.cancel();
    } catch { /* cancellation must not fail the protocol response */ }
  }

  private sessionCount(sessionId?: string): number {
    let count = 0;
    for (const record of this.records.values()) if (record.sessionId === sessionId) count += 1;
    return count;
  }

  private pruneTerminal(sessionId?: string): void {
    for (const [taskId, record] of this.records) {
      if (record.sessionId !== sessionId || !isTerminal(record.task.status)) continue;
      if (record.cleanupTimer) clearTimeout(record.cleanupTimer);
      this.records.delete(taskId);
    }
  }

  async createTask(
    taskParams: CreateTaskOptions,
    _requestId: RequestId,
    _request: Request,
    sessionId?: string,
  ): Promise<Task> {
    if (this.sessionCount(sessionId) >= MAX_TASKS_PER_SESSION) this.pruneTerminal(sessionId);
    if (this.sessionCount(sessionId) >= MAX_TASKS_PER_SESSION) {
      throw new McpError(
        ErrorCode.InvalidRequest,
        `MCP session already has ${MAX_TASKS_PER_SESSION} tasks; cancel or let existing exports finish first.`,
      );
    }
    const createdAt = new Date().toISOString();
    const task: Task = {
      taskId: randomUUID(),
      status: 'working',
      // null ("unlimited") is overridden to the bounded default so an abandoned
      // client cannot retain export results forever.
      ttl: clamp(taskParams.ttl ?? undefined, DEFAULT_TTL_MS, MIN_TTL_MS, MAX_TTL_MS),
      createdAt,
      lastUpdatedAt: createdAt,
      pollInterval: clamp(
        taskParams.pollInterval,
        DEFAULT_POLL_INTERVAL_MS,
        MIN_POLL_INTERVAL_MS,
        MAX_POLL_INTERVAL_MS,
      ),
    };
    this.records.set(task.taskId, { task, sessionId, cancelInvoked: false });
    return { ...task };
  }

  async getTask(taskId: string, sessionId?: string): Promise<Task | null> {
    const record = this.lookup(taskId, sessionId);
    return record ? this.clone(record) : null;
  }

  async storeTaskResult(
    taskId: string,
    status: 'completed' | 'failed',
    result: Result,
    sessionId?: string,
  ): Promise<void> {
    const record = this.lookup(taskId, sessionId);
    if (!record) throw new Error(`Task with ID ${taskId} not found`);
    if (isTerminal(record.task.status)) {
      throw new Error(`Cannot store result for task ${taskId} in terminal status '${record.task.status}'.`);
    }
    record.result = result;
    record.task.status = status;
    record.task.lastUpdatedAt = new Date().toISOString();
    this.scheduleCleanup(record);
  }

  async getTaskResult(taskId: string, sessionId?: string): Promise<Result> {
    const record = this.lookup(taskId, sessionId);
    if (!record) throw new Error(`Task with ID ${taskId} not found`);
    if (!record.result) throw new Error(`Task ${taskId} has no result stored`);
    return record.result;
  }

  async updateTaskStatus(
    taskId: string,
    status: Task['status'],
    statusMessage?: string,
    sessionId?: string,
  ): Promise<void> {
    const record = this.lookup(taskId, sessionId);
    if (!record) throw new Error(`Task with ID ${taskId} not found`);
    if (isTerminal(record.task.status)) {
      throw new Error(
        `Cannot update task ${taskId} from terminal status '${record.task.status}' to '${status}'.`,
      );
    }
    record.task.status = status;
    if (statusMessage !== undefined) record.task.statusMessage = statusMessage;
    record.task.lastUpdatedAt = new Date().toISOString();
    if (isTerminal(status)) {
      this.scheduleCleanup(record);
      if (status === 'cancelled') this.invokeCancel(record);
    }
  }

  async listTasks(cursor?: string, sessionId?: string): Promise<{ tasks: Task[]; nextCursor?: string }> {
    const pageSize = 10;
    const visible = [...this.records.values()].filter((record) => record.sessionId === sessionId);
    let start = 0;
    if (cursor) {
      const index = visible.findIndex((record) => record.task.taskId === cursor);
      if (index < 0) throw new Error(`Invalid cursor: ${cursor}`);
      start = index + 1;
    }
    const page = visible.slice(start, start + pageSize);
    const next = visible[start + pageSize];
    return {
      tasks: page.map((record) => this.clone(record)),
      ...(next ? { nextCursor: page[page.length - 1]!.task.taskId } : {}),
    };
  }

  /** Update the human-readable progress field while the task stays working. */
  reportProgress(taskId: string, message: string, sessionId?: string): void {
    const record = this.lookup(taskId, sessionId);
    if (!record || isTerminal(record.task.status) || record.task.status === 'cancelled') return;
    if (record.task.statusMessage === message) return;
    record.task.statusMessage = message;
    record.task.lastUpdatedAt = new Date().toISOString();
  }

  attachCancel(taskId: string, cancel: () => void, sessionId?: string): void {
    const record = this.lookup(taskId, sessionId);
    if (!record) return;
    record.cancel = cancel;
    if (record.task.status === 'cancelled') this.invokeCancel(record);
  }

  /** Cancel and drop every task owned by an MCP transport session. */
  disposeSession(sessionId: string): void {
    for (const [taskId, record] of this.records) {
      if (record.sessionId !== sessionId) continue;
      if (!isTerminal(record.task.status)) this.invokeCancel(record);
      if (record.cleanupTimer) clearTimeout(record.cleanupTimer);
      this.records.delete(taskId);
    }
  }

  disposeAll(): void {
    for (const record of this.records.values()) {
      if (!isTerminal(record.task.status)) this.invokeCancel(record);
      if (record.cleanupTimer) clearTimeout(record.cleanupTimer);
    }
    this.records.clear();
  }

  taskCount(sessionId?: string): number {
    return this.sessionCount(sessionId);
  }
}

export const mcpTaskStore = new McpTaskStore();

export function cancelMcpTasksForSession(sessionId: string): void {
  mcpTaskStore.disposeSession(sessionId);
}

export interface McpTaskJobSnapshot {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  progress: number;
  phase?: string;
  processedFrames?: number;
  totalFrames?: number;
  error?: string;
}

export interface McpTaskRuntimeDependencies {
  getJobSnapshot: (renderId: string) => Promise<McpTaskJobSnapshot | null | undefined>
    | McpTaskJobSnapshot | null | undefined;
  cancelJob: (renderId: string) => Promise<unknown> | unknown;
  sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  maxLifetimeMs: number;
}

const defaultRuntimeDependencies: McpTaskRuntimeDependencies = {
  getJobSnapshot: async (renderId) => {
    const { getGenerationJobSnapshot } = await import('../plugins/generation-jobs.ts');
    return getGenerationJobSnapshot(renderId);
  },
  cancelJob: async (renderId) => {
    const { cancelActiveExportJob } = await import('../plugins/export-runtime.ts');
    await cancelActiveExportJob(renderId);
  },
  sleep: async (milliseconds, signal) => {
    await delayTimer(milliseconds, undefined, { signal });
  },
  now: () => Date.now(),
  maxLifetimeMs: DEFAULT_MAX_LIFETIME_MS,
};

let runtimeOverrides: Partial<McpTaskRuntimeDependencies> = {};

/** Test-only dependency injection; call with null to restore defaults. */
export function setMcpTaskRuntimeForTest(overrides?: Partial<McpTaskRuntimeDependencies> | null): void {
  runtimeOverrides = overrides ?? {};
}

export function resetMcpTasksForTest(): void {
  mcpTaskStore.disposeAll();
  runtimeOverrides = {};
}

function runtimeDependencies(): McpTaskRuntimeDependencies {
  return { ...defaultRuntimeDependencies, ...runtimeOverrides };
}

function payloadOf(result: CallToolResult): Record<string, unknown> {
  if (result.structuredContent && typeof result.structuredContent === 'object'
    && !Array.isArray(result.structuredContent)) {
    return result.structuredContent;
  }
  const text = result.content.find((entry) => entry.type === 'text');
  if (text && 'text' in text) {
    try {
      const parsed: unknown = JSON.parse(text.text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch { /* not JSON; treat as no structured payload */ }
  }
  return {};
}

function isFailurePayload(payload: Record<string, unknown>): boolean {
  return payload.status === 'failed'
    || (typeof payload.error === 'string' && payload.error.length > 0);
}

function taskErrorResult(message: string): CallToolResult {
  const structuredContent = { outcome: 'failed', message };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function progressMessage(snapshot: McpTaskJobSnapshot): string {
  const percent = Number.isFinite(snapshot.progress)
    ? ` ${Math.max(0, Math.min(100, Math.round(snapshot.progress)))}%`
    : '';
  const frames = snapshot.totalFrames !== undefined
    ? ` (${snapshot.processedFrames ?? 0}/${snapshot.totalFrames} frames)`
    : '';
  const phase = snapshot.phase ?? snapshot.status;
  return `render ${snapshot.id}: ${phase}${percent}${frames}`;
}

interface ExportTaskRun {
  taskId: string;
  sessionId?: string;
  toolName: string;
  args: Record<string, unknown>;
  runTool: (args: Record<string, unknown>, signal: AbortSignal) => Promise<CallToolResult>;
  signal: AbortSignal;
  onRenderId: (renderId: string) => void;
  pollInterval: number;
  deps: McpTaskRuntimeDependencies;
}

async function taskIsTerminal(taskId: string, sessionId?: string): Promise<boolean> {
  const task = await mcpTaskStore.getTask(taskId, sessionId).catch(() => null);
  return !task || isTerminal(task.status);
}

function cancelRenderJob(deps: McpTaskRuntimeDependencies, renderId: string): void {
  void Promise.resolve()
    .then(() => deps.cancelJob(renderId))
    .catch(() => undefined);
}

async function runExportTask(run: ExportTaskRun): Promise<void> {
  const { taskId, sessionId, toolName, args, runTool, signal, deps } = run;
  const finish = async (status: 'completed' | 'failed', result: CallToolResult): Promise<void> => {
    if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
    try {
      await mcpTaskStore.storeTaskResult(taskId, status, result, sessionId);
    } catch { /* task was cancelled or expired while the final step ran */ }
  };
  const fail = (result: CallToolResult): Promise<void> => finish('failed', { ...result, isError: true });
  const complete = (result: CallToolResult): Promise<void> => finish('completed', result);
  try {
    // Probe once with a near-zero wait so export_video starts the render and
    // returns its renderId instead of blocking this background task for its
    // full timeout. The task then tracks the job to a terminal state below.
    const started = await runTool(
      { ...args, timeoutSeconds: START_PROBE_TIMEOUT_SECONDS },
      signal,
    );
    if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
    const startPayload = payloadOf(started);
    if (started.isError || isFailurePayload(startPayload)) {
      await fail(started);
      return;
    }
    if (startPayload.status === 'completed') {
      await complete(started);
      return;
    }
    const renderId = typeof startPayload.renderId === 'string' && startPayload.renderId.trim()
      ? startPayload.renderId.trim()
      : undefined;
    if (!renderId) {
      await fail(taskErrorResult(`${toolName} did not return a renderId to track.`));
      return;
    }
    run.onRenderId(renderId);
    if (signal.aborted) return;
    const deadline = deps.now() + deps.maxLifetimeMs;
    for (;;) {
      if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
      const snapshot = await deps.getJobSnapshot(renderId);
      if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
      if (!snapshot) {
        await fail(taskErrorResult(`export job ${renderId} not found.`));
        return;
      }
      if (snapshot.status === 'succeeded' || snapshot.status === 'failed') {
        // Re-enter the normal tool path once the job is terminal so the same
        // promotion, artifact capture, and result projection run for tasks.
        const finalized = await runTool({ ...args, renderId, timeoutSeconds: 0 }, signal);
        if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
        const payload = payloadOf(finalized);
        if (finalized.isError || isFailurePayload(payload)) await fail(finalized);
        else await complete(finalized);
        return;
      }
      mcpTaskStore.reportProgress(taskId, progressMessage(snapshot), sessionId);
      if (deps.now() >= deadline) {
        cancelRenderJob(deps, renderId);
        await fail(taskErrorResult(
          `export task ${taskId} exceeded ${Math.round(deps.maxLifetimeMs / 1000)}s and was cancelled.`,
        ));
        return;
      }
      try {
        await deps.sleep(run.pollInterval, signal);
      } catch {
        return;
      }
    }
  } catch (error) {
    if (signal.aborted || await taskIsTerminal(taskId, sessionId)) return;
    await fail(taskErrorResult(error instanceof Error ? error.message : String(error)));
  }
}

export interface StartMcpToolTaskOptions {
  sessionId?: string;
  requestId: RequestId;
  request: Request;
  taskParams?: { ttl?: number; pollInterval?: number };
  toolName: string;
  args?: Record<string, unknown>;
  runTool: (args: Record<string, unknown>, signal: AbortSignal) => Promise<CallToolResult>;
}

/** Create a task for an allowed tool and run it detached from tools/call. */
export async function startMcpToolTask(
  options: StartMcpToolTaskOptions,
): Promise<CreateTaskResult> {
  if (!isMcpTaskTool(options.toolName)) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Tool ${options.toolName} does not support task-augmented execution.`,
    );
  }
  const task = await mcpTaskStore.createTask(
    { ttl: options.taskParams?.ttl, pollInterval: options.taskParams?.pollInterval },
    options.requestId,
    options.request,
    options.sessionId,
  );
  const deps = runtimeDependencies();
  const controller = new AbortController();
  let renderId: string | undefined;
  mcpTaskStore.attachCancel(task.taskId, () => {
    controller.abort();
    if (renderId) cancelRenderJob(deps, renderId);
  }, options.sessionId);
  queueMicrotask(() => {
    void runExportTask({
      taskId: task.taskId,
      sessionId: options.sessionId,
      toolName: options.toolName,
      args: options.args ?? {},
      runTool: options.runTool,
      signal: controller.signal,
      onRenderId: (id) => {
        renderId = id;
        if (controller.signal.aborted) cancelRenderJob(deps, id);
      },
      pollInterval: task.pollInterval ?? DEFAULT_POLL_INTERVAL_MS,
      deps,
    });
  });
  return { task };
}
