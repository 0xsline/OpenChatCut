import type { DisplayMessage } from './agent-session';
import type { AgentContextUsage } from './context-compaction';
import { contextOverflowGuidance } from './context-overflow-guidance';
import type { ServerRunEventStream } from './serverRunFetchEventStream';
import { parseToolFailures, toolFailureNoteText } from './toolFailureNote';

export type ServerRunTerminalStatus = 'awaiting_user' | 'completed' | 'failed' | 'cancelled';
export type ServerRunEventCommit = 'committed' | 'replayed' | 'ignored' | 'failed';

interface ServerRunEventHandlers {
  readonly enabled: () => boolean;
  readonly ready: () => boolean;
  readonly commit: (event: Event) => ServerRunEventCommit;
  readonly commitTextDelta: (event: Event, delta: string) => ServerRunEventCommit;
  readonly commitThinkingDelta: (event: Event, delta: string) => ServerRunEventCommit;
  readonly ensureAssistantMessage: () => void;
  readonly handleToolRequest: (
    runId: string,
    toolCallId: string,
    name: string,
    args: Record<string, unknown>,
    argsDigest: string,
    admit: () => boolean,
  ) => Promise<boolean>;
  readonly retry: (runId: string) => void;
  readonly finish: (runId: string, status: ServerRunTerminalStatus) => void;
  readonly appendMessage: (message: DisplayMessage) => void;
  readonly onContextUsage: (usage: AgentContextUsage) => void;
  readonly transportError: (source: ServerRunEventStream, runId: string) => void;
  readonly persistenceError: (runId: string) => void;
  readonly opened: () => void;
}

/**
 * Browser-side tool execution scheduling for one run.
 *
 * Exclusive tools (mutable state) serialize against everything: each one
 * waits for the exclusive chain and for every in-flight parallel tool before
 * executing. Parallel tools (pure reads) only wait for the exclusive chain,
 * then execute concurrently with each other. The chain survives fetch-stream
 * reconnects per run.
 */
export class ServerRunToolRequestQueue {
  private readonly exclusiveTails = new Map<string, Promise<void>>();
  private readonly parallelFlights = new Map<string, Set<Promise<void>>>();

  enqueueExclusive<T>(runId: string, request: () => Promise<T>): Promise<T> {
    const previous = this.exclusiveTails.get(runId) ?? Promise.resolve();
    const flights = [...(this.parallelFlights.get(runId) ?? [])];
    const pending = previous.then(async () => {
      if (flights.length) await Promise.all(flights);
      return request();
    });
    const tail = pending.then(() => undefined, () => undefined);
    this.exclusiveTails.set(runId, tail);
    void tail.then(() => {
      if (this.exclusiveTails.get(runId) === tail) this.exclusiveTails.delete(runId);
    });
    return pending;
  }

  enqueueParallel<T>(runId: string, request: () => Promise<T>): Promise<T> {
    const previous = this.exclusiveTails.get(runId);
    const pending = (previous ?? Promise.resolve()).then(request);
    const flight = pending.then(() => undefined, () => undefined);
    let group = this.parallelFlights.get(runId);
    if (!group) {
      group = new Set();
      this.parallelFlights.set(runId, group);
    }
    group.add(flight);
    void flight.then(() => {
      group.delete(flight);
      if (group.size === 0) this.parallelFlights.delete(runId);
    });
    return pending;
  }
}

function eventData(event: Event): unknown {
  if (!('data' in event) || typeof (event as MessageEvent).data !== 'string') return null;
  try {
    return JSON.parse((event as MessageEvent).data);
  } catch {
    return null;
  }
}

function objectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function terminalStatus(value: unknown): ServerRunTerminalStatus {
  if (!objectRecord(value)) return 'completed';
  if (value.status === 'awaiting-user') return 'awaiting_user';
  return value.status === 'failed' || value.status === 'cancelled'
    ? value.status
    : 'completed';
}

function commitEvent(
  event: Event,
  handlers: ServerRunEventHandlers,
): ServerRunEventCommit {
  return handlers.enabled() ? handlers.commit(event) : 'ignored';
}

function handleCommit(
  outcome: ServerRunEventCommit,
  runId: string,
  handlers: ServerRunEventHandlers,
  committed?: () => void,
): void {
  if (outcome === 'failed') handlers.persistenceError(runId);
  else if (outcome === 'committed') committed?.();
}

function bindTextEvents(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  source.addEventListener('text-start', (event) => {
    handleCommit(commitEvent(event, handlers), runId, handlers, handlers.ensureAssistantMessage);
  });
  source.addEventListener('text-delta', (event) => {
    const data = eventData(event);
    if (!objectRecord(data) || typeof data.text !== 'string') return;
    handleCommit(handlers.commitTextDelta(event, data.text), runId, handlers);
  });
  source.addEventListener('thinking-delta', (event) => {
    const data = eventData(event);
    if (!objectRecord(data) || typeof data.text !== 'string') return;
    handleCommit(handlers.commitThinkingDelta(event, data.text), runId, handlers);
  });
}

function bindToolRequest(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  source.addEventListener('tool-request', (event) => {
    if (!handlers.enabled()) return;
    if (!handlers.ready()) return handlers.retry(runId);
    const data = eventData(event);
    if (!objectRecord(data)
      || typeof data.toolCallId !== 'string'
      || typeof data.name !== 'string'
      || typeof data.argsDigest !== 'string'
      || !objectRecord(data.args)) return;
    const admit = (): boolean => {
      const outcome = commitEvent(event, handlers);
      handleCommit(outcome, runId, handlers);
      return outcome === 'committed' || outcome === 'replayed';
    };
    void handlers.handleToolRequest(
      runId, data.toolCallId, data.name, data.args, data.argsDigest, admit,
    ).catch(() => handlers.persistenceError(runId));
  });
}

function bindCompletionEvents(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  for (const type of ['text-end', 'tool-result', 'finish', 'status', 'llm-retry', 'llm-retry-start']) {
    source.addEventListener(type, (event) => {
      handleCommit(commitEvent(event, handlers), runId, handlers);
    });
  }
  source.addEventListener('done', (event) => {
    handleCommit(commitEvent(event, handlers), runId, handlers, () => {
      handlers.finish(runId, terminalStatus(eventData(event)));
    });
  });
  source.addEventListener('max-turns', (event) => {
    const data = eventData(event);
    if (!objectRecord(data) || typeof data.turns !== 'number') return;
    handleCommit(commitEvent(event, handlers), runId, handlers, () => {
      handlers.appendMessage({ role: 'continue', text: String(data.turns) });
    });
  });
  source.addEventListener('tool-failures', (event) => {
    const data = eventData(event);
    if (!objectRecord(data)) return;
    const text = toolFailureNoteText(parseToolFailures(data.failures));
    if (!text) return;
    handleCommit(commitEvent(event, handlers), runId, handlers, () => {
      handlers.appendMessage({ role: 'note', text });
    });
  });
}


function ralphStopText(reason: unknown): string {
  switch (reason) {
    case 'stop-marker': return '收到结束标记 STOP.';
    case 'tool-failure': return '工具调用失败。';
    case 'confirmation-required': return '需要用户确认。';
    case 'max-iterations': return '达到迭代上限。';
    case 'no-tool-progress': return '本轮没有新的工具调用。';
    default: return String(reason ?? '');
  }
}

/** Server-owned Ralph progress: commit the cursor and surface a compact chat note at state changes. */
function bindRalphEvents(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  source.addEventListener('ralph', (event) => {
    if (!handlers.enabled()) return;
    const data = eventData(event);
    if (!objectRecord(data)) return;
    handleCommit(commitEvent(event, handlers), runId, handlers, () => {
      const iteration = typeof data.iteration === 'number' ? data.iteration : 0;
      const maxIterations = typeof data.maxIterations === 'number' ? data.maxIterations : 0;
      if (data.event === 'continued') {
        handlers.appendMessage({ role: 'note', text: `Ralph 循环 ${iteration}/${maxIterations}：自动继续下一步。` });
      } else if (data.event === 'stopped') {
        handlers.appendMessage({ role: 'note', text: `Ralph 循环已停止：${ralphStopText(data.stopReason)}` });
      } else if (data.event === 'paused') {
        handlers.appendMessage({ role: 'note', text: 'Ralph 循环已挂起：等待用户回答后自动继续。' });
      } else if (data.event === 'resumed' && iteration > 0) {
        handlers.appendMessage({ role: 'note', text: `Ralph 循环已恢复：已自动继续 ${iteration}/${maxIterations} 次。` });
      }
    });
  });
}
function bindContextUsage(
  source: ServerRunEventStream,
  handlers: ServerRunEventHandlers,
): void {
  source.addEventListener('context-usage', (event) => {
    if (!handlers.enabled()) return;
    const data = eventData(event);
    if (!objectRecord(data) || !objectRecord(data.usage)) return;
    handlers.onContextUsage(data.usage as unknown as AgentContextUsage);
  });
}

function bindErrorEvent(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  source.addEventListener('error', (event) => {
    if (!handlers.enabled()) return;
    const data = eventData(event);
    if (!objectRecord(data) || typeof data.message !== 'string') {
      handlers.transportError(source, runId);
      return;
    }
    handlers.appendMessage({ role: 'error', text: contextOverflowGuidance(data.message) ?? data.message });
    handleCommit(commitEvent(event, handlers), runId, handlers);
  });
}

/** Bind one fetch event stream to the durable run protocol with runtime payload checks. */
export function bindServerRunEvents(
  source: ServerRunEventStream,
  runId: string,
  handlers: ServerRunEventHandlers,
): void {
  bindTextEvents(source, runId, handlers);
  bindToolRequest(source, runId, handlers);
  bindCompletionEvents(source, runId, handlers);
  bindRalphEvents(source, runId, handlers);
  bindContextUsage(source, handlers);
  bindErrorEvent(source, runId, handlers);
  source.onopen = handlers.opened;
}
