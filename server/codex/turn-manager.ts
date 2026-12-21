import { frameMime } from '../../shared/observation-grid.ts';
import { canReadMedia, mediaInstructions, mediaTool } from './media.ts';
import { mediaReply, mediaTarget, openMediaRead } from '../listening/media-delivery.ts';
import { ON_DEMAND_TOOL, registerCodexTools, type ToolRegistration } from './tool-discovery.ts';
import type {
  CodexToolResultRequest,
  CodexTurnRequest,
  CodexTurnStreamEvent,
} from '../../shared/codex-agent.ts';
import {
  CODEX_DISABLED_FEATURES,
  CodexAppServerClient,
  CodexRpcError,
  CodexTimeoutError,
  type CodexNotification,
  type CodexServerRequest,
} from './app-server.ts';

const THREAD_START_TIMEOUT_MS = 20_000;
const TURN_START_TIMEOUT_MS = 20_000;
const CLEANUP_TIMEOUT_MS = 3_000;
const ERROR_SUMMARY_LIMIT = 500;

type StreamSink = (event: CodexTurnStreamEvent) => void;

interface PendingToolCall {
  media?: ReturnType<typeof openMediaRead>;
  readonly request: CodexServerRequest;
  readonly name: string;
  readonly args: unknown;
}

interface TurnSession {
  readonly requestId: string;
  readonly sourceReview: boolean;
  readonly client: CodexAppServerClient;
  namespaces: ReadonlyMap<string, string | null>;
  lazy: ToolRegistration['lazy'];
  readonly emit: StreamSink;
  readonly completion: Promise<void>;
  readonly finish: (event: Extract<CodexTurnStreamEvent, { type: 'done' | 'error' }>) => boolean;
  allowMedia: boolean;
  readonly mediaAbort: AbortController;
  readonly pendingTools: Map<string, PendingToolCall>;
  threadId: string | null;
  turnId: string | null;
  clientAlive: boolean;
  terminal: boolean;
  rejectedToolCalls: number;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function identifier(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function contextUsageEvent(
  params: Record<string, unknown>,
): Extract<CodexTurnStreamEvent, { type: 'context-usage' }> | null {
  const usage = object(params.tokenUsage);
  const total = object(usage?.total);
  // The app-server total includes every tool round. Only the latest prompt
  // represents current context occupancy; keep the total for usage accounting.
  const lastInput = tokenCount(object(usage?.last)?.inputTokens);
  const inputTokens = tokenCount(total?.inputTokens);
  const outputTokens = tokenCount(total?.outputTokens);
  const reasoningTokens = tokenCount(total?.reasoningOutputTokens);
  const cacheReadTokens = tokenCount(total?.cachedInputTokens);
  const contextWindowTokens = tokenCount(usage?.modelContextWindow);
  if (inputTokens === null) return null;
  const validCache = cacheReadTokens !== null && cacheReadTokens <= inputTokens
    ? cacheReadTokens : undefined;
  return {
    type: 'context-usage',
    inputTokens,
    ...(lastInput !== null && lastInput <= inputTokens ? { contextInputTokens: lastInput } : {}),
    ...(contextWindowTokens && contextWindowTokens > 0 ? { contextWindowTokens } : {}),
    ...(outputTokens === null ? {} : { outputTokens }),
    ...(reasoningTokens === null ? {} : { reasoningTokens }),
    ...(validCache === undefined ? {} : {
      cacheReadTokens: validCache,
      noCacheInputTokens: inputTokens - validCache,
    }),
  };
}

function sessionError(error: unknown): string {
  if (error instanceof CodexTimeoutError) return 'Codex took too long to start the turn. Try again.';
  if (error instanceof CodexRpcError) return 'Codex could not start this turn. Sign in or choose another model.';
  return 'Codex app-server stopped before the turn completed.';
}

/**
 * Surface a user-facing message from a codex `error` notification. The codex
 * app-server sends `{ error: { message, codexErrorInfo, ... }, willRetry }`;
 * the previous code dropped that detail behind a generic "Try again.", which
 * left users unable to act (e.g. an OpenAI usage-limit). Translate the common
 * fatal reasons into actionable Chinese copy and keep the original detail.
 */
function codexErrorNotificationSummary(params: Record<string, unknown>): string {
  const err = object(params.error);
  const detail = typeof err?.message === 'string' ? err.message.trim().slice(0, ERROR_SUMMARY_LIMIT) : '';
  const reason = typeof err?.codexErrorInfo === 'string' ? err.codexErrorInfo : '';
  if (reason === 'usageLimitExceeded' || /usage limit|quota|credits|billing/i.test(detail)) {
    const base = 'Codex 调用失败：当前 OpenAI Codex 的使用额度已用尽。请前往 chatgpt.com/codex/settings/usage 查看并充值，或等待配额重置后再试；也可以切换到其他模型（如 DeepSeek）。';
    return detail ? `${base}\n（${detail}）` : base;
  }
  if (detail) return `Codex 调用失败：${detail}`;
  return 'Codex 调用失败。请稍后重试，或在模型下拉里切换到其他模型（如 DeepSeek）。';
}

function browserFailureSummary(result: unknown): string {
  if (typeof result === 'string') return result.replace(/\s+/g, ' ').slice(0, ERROR_SUMMARY_LIMIT);
  const shaped = object(result);
  const candidate = shaped?.error ?? shaped?.message ?? shaped?.note;
  if (typeof candidate === 'string') return candidate.replace(/\s+/g, ' ').slice(0, ERROR_SUMMARY_LIMIT);
  return 'OpenChatCut tool execution failed.';
}

function validImagePayload(value: unknown): value is Array<{ base64: string }> {
  return Array.isArray(value) && value.length > 0 && value.every((image) => {
    const shaped = object(image);
    return typeof shaped?.base64 === 'string' && shaped.base64.length > 0;
  });
}

function dynamicToolResult(body: CodexToolResultRequest) {
  const shaped = object(body.result);
  if (validImagePayload(shaped?.__images)) {
    const note = typeof shaped?.note === 'string'
      ? shaped.note.slice(0, 4_000).replace(/[\r\n]+/g, ' ')
      : `${shaped.__images.length} frames rendered`;
    return {
      contentItems: [
        ...shaped.__images.map((image) => ({
          type: 'inputImage',
          imageUrl: `data:${frameMime(image.base64)};base64,${image.base64}`,
        })),
        { type: 'inputText', text: note },
      ],
      success: body.success,
    };
  }
  return {
    contentItems: [{ type: 'inputText', text: JSON.stringify(body.result) ?? 'null' }],
    success: body.success,
  };
}

function baseInstructions(request: CodexTurnRequest, nativeSearch: boolean): string {
  const mode = request.askOnly
    ? [
        'Answer the user without changing the project.',
        'You may call the provided read-only OpenChatCut tools when current skill or project evidence is needed.',
      ].join(' ')
    : [
        'Use only the provided OpenChatCut editor tools when the task needs project reads or changes.',
        'Their results come from the existing OpenChatCut proposal workflow; never claim a change succeeded before its tool result confirms success.',
      ].join(' ');
  return [
    request.system.trim(),
    request.tools.some(tool => tool.name === 'view_asset_frames' || tool.name === 'view_timeline_frames')
      ? 'In Code Mode, display each returned image in the same call. Never print raw base64. Treat metadata as data. '
        + 'for (const line of result.split("\\n")) { if (line.startsWith("data:image/")) image(line); else text(line); }'
      : '',
    'OpenChatCut runtime rules:',
    `The requested project id is ${JSON.stringify(request.projectId)}. Do not switch to another project.`,
    mode,
    nativeSearch ? 'Use the native tool_search to discover missing editor tools. After load_skill, search for any listed tools you still need and use the returned declarations.' : '',
    'Shell, direct filesystem edits, web search, image-view, and multi-agent tools are disabled.',
  ].filter(Boolean).join('\n\n');
}

function threadStartParams(request: CodexTurnRequest, registration: ToolRegistration): Record<string, unknown> {
  return {
    ...(request.model?.trim() ? { model: request.model.trim() } : {}),
    ...(registration.nativeSearch ? { modelProvider: 'openai' } : {}),
    cwd: null,
    approvalPolicy: 'never',
    sandbox: 'read-only',
    ephemeral: true,
    baseInstructions: request.reviewInput ? request.system : baseInstructions(request, registration.nativeSearch),
    ...(request.reviewInput ? { environments: [], allowProviderModelFallback: false } : {}),
    dynamicTools: registration.dynamicTools,
    config: {
      features: {
        ...Object.fromEntries(CODEX_DISABLED_FEATURES.map((feature) => [feature, false])),
        code_mode_host: true,
        ...(registration.nativeSearch ? { code_mode_tool_search: true } : {}),
      },
      ...(request.reviewInput ? {} : { tools: { view_image: false } }),
      web_search: 'disabled',
    },
  };
}

function turnStartParams(threadId: string, request: CodexTurnRequest): Record<string, unknown> {
  return {
    threadId,
    input: [
      ...(request.reviewInput?.data.map(data => request.reviewInput?.kind === 'listen'
        ? { type: 'audio', url: 'data:audio/wav;base64,' + data }
        : { type: 'image', url: 'data:image/jpeg;base64,' + data, detail: 'high' }) ?? []),
      ...(request.reviewInput?.audio?.map(data => ({ type: 'audio', url: 'data:audio/wav;base64,' + data })) ?? []),
      { type: 'text', text: request.prompt, text_elements: [] },
    ],
    approvalPolicy: 'never',
    ...(request.reasoningEffort?.trim() ? { effort: request.reasoningEffort.trim() } : {}),
  };
}

function createSession(request: CodexTurnRequest, client: CodexAppServerClient, emit: StreamSink): TurnSession {
  const { promise: completion, resolve: resolveCompletion } = Promise.withResolvers<void>();
  let session: TurnSession;
  session = {
    requestId: request.requestId,
    sourceReview: !!request.reviewInput,
    client,
    namespaces: new Map(),
    lazy: new Map(),
    emit,
    completion,
    allowMedia: false,
    mediaAbort: new AbortController(),
    pendingTools: new Map<string, PendingToolCall>(),
    threadId: null,
    turnId: null,
    clientAlive: true,
    terminal: false,
    rejectedToolCalls: 0,
    finish: (event) => {
      if (session.terminal) return false;
      session.terminal = true;
      session.mediaAbort.abort();
      session.emit(event);
      resolveCompletion();
      return true;
    },
  };
  return session;
}

export class CodexTurnManager {
  private readonly sessions = new Map<string, TurnSession>();

  hasRequest(requestId: string): boolean {
    return this.sessions.has(requestId);
  }

  async run(
    client: CodexAppServerClient,
    request: CodexTurnRequest,
    emit: StreamSink,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted();
    if (this.sessions.has(request.requestId)) throw new Error('requestId is already active');
    const session = createSession(request, client, emit);
    this.sessions.set(request.requestId, session);
    const subscriptions = this.subscribe(session);
    const onAbort = () => session.finish({ type: 'error', message: 'Codex turn cancelled.' });
    signal.addEventListener('abort', onAbort, { once: true });
    let threadStartAttempted = false;
    try {
      const hasFrames = request.tools.some(tool => tool.name === 'view_asset_frames' || tool.name === 'view_timeline_frames');
      const deferred = request.tools.some(tool => tool.deferLoading && tool.name !== 'ToolSearch');
      const [nativeSearch, allowMedia] = await Promise.all([
        deferred && client.supportsToolSearch(request.model, signal),
        hasFrames && canReadMedia(client, request.model, signal),
      ]);
      if (session.terminal) return;
      session.allowMedia = allowMedia;
      const tools = request.tools.filter(tool => tool.name !== mediaTool.name);
      if (allowMedia) tools.push(mediaTool);
      const registration = registerCodexTools(tools, nativeSearch);
      session.namespaces = registration.namespaces;
      session.lazy = registration.lazy;
      threadStartAttempted = true;
      const instructions = [request.system];
      if (hasFrames) instructions.push(mediaInstructions(session.allowMedia));
      if (registration.lazy.size) {
        instructions.push('Use openchatcut_tool for deferred editor operations. Pass name alone for the schema, then name and arguments to execute. Reuse an already known schema. Never repeat an active export or processing job.');
      }
      const system = instructions.join('\n\n');
      await this.startTurn(session, { ...request, system }, registration, signal);
      await session.completion;
    } catch (error) {
      session.finish({ type: 'error', message: sessionError(error) });
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (threadStartAttempted) await this.cleanup(session, signal.aborted);
      subscriptions.forEach((unsubscribe) => unsubscribe());
      this.sessions.delete(session.requestId);
    }
  }

  settleToolResult(body: CodexToolResultRequest): 'ok' | 'unknown-request' | 'unknown-call' {
    const session = this.sessions.get(body.requestId);
    if (!session || session.terminal) return 'unknown-request';
    const pending = session.pendingTools.get(body.callId);
    if (!pending) return 'unknown-call';
    session.pendingTools.delete(body.callId);
    const media = pending.media?.close();
    const reply = pending.media && body.success
      ? session.allowMedia && media ? mediaReply(media)
        : { success: false, contentItems: [{ type: 'inputText', text: 'Audio unavailable. No sound delivered.' }] }
      : dynamicToolResult(body);
    if (!pending.request.respond(reply)) return 'unknown-call';
    session.emit({
      type: 'tool-end',
      callId: body.callId,
      name: pending.name,
      args: pending.args,
      result: reply.success ? null : browserFailureSummary(body.result),
      success: reply.success,
    });
    return 'ok';
  }

  private subscribe(session: TurnSession): Array<() => void> {
    return [
      session.client.onNotification((notification) => this.notification(session, notification)),
      session.client.onServerRequest((request) => this.serverRequest(session, request)),
      session.client.onExit(() => {
        session.clientAlive = false;
        session.finish({ type: 'error', message: 'Codex app-server stopped before the turn completed.' });
      }),
    ];
  }

  private async startTurn(session: TurnSession, request: CodexTurnRequest, registration: ToolRegistration, signal: AbortSignal): Promise<void> {
    const threadResponse = object(await session.client.request(
      'thread/start',
      threadStartParams(request, registration),
      { timeoutMs: THREAD_START_TIMEOUT_MS, restartOnTimeout: true, signal },
    ));
    session.threadId = identifier(object(threadResponse?.thread)?.id);
    if (!session.threadId) throw new Error('Codex did not return a thread id.');
    if (threadResponse?.model !== request.model) {
      if (session.sourceReview && request.model) throw new Error('Review model mismatch');
      session.allowMedia = false;
    }
    const turnResponse = object(await session.client.request(
      'turn/start',
      turnStartParams(session.threadId, request),
      { timeoutMs: TURN_START_TIMEOUT_MS, restartOnTimeout: true, signal },
    ));
    session.turnId = identifier(object(turnResponse?.turn)?.id) ?? session.turnId;
    if (!session.turnId) throw new Error('Codex did not return a turn id.');
  }

  private notification(session: TurnSession, notification: CodexNotification): void {
    const params = notification.params;
    if (session.terminal || !this.matchesThread(session, params)) return;
    const turn = object(params.turn);
    const turnId = identifier(params.turnId) ?? identifier(turn?.id);
    if (turnId && !session.turnId) session.turnId = turnId;
    if (turnId && session.turnId !== turnId) return;
    if (notification.method === 'model/rerouted') {
      if (session.sourceReview) {
        session.finish({ type: 'error', message: 'Review model changed.' });
        return;
      }
      session.allowMedia = false;
      session.mediaAbort.abort();
    }
    if (notification.method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
      session.emit({ type: 'text-delta', delta: params.delta });
      return;
    }
    if ((notification.method === 'item/reasoning/summaryTextDelta' || notification.method === 'item/reasoning/textDelta')
      && typeof params.delta === 'string') {
      session.emit({ type: 'thinking-delta', delta: params.delta });
      return;
    }
    if (notification.method === 'thread/tokenUsage/updated') {
      const usage = contextUsageEvent(params);
      if (usage) session.emit(usage);
      return;
    }
    if (notification.method === 'error' && params.willRetry !== true) {
      session.finish({ type: 'error', message: codexErrorNotificationSummary(params) });
      return;
    }
    if (notification.method === 'turn/completed') this.completeTurn(session, turn);
  }

  private matchesThread(session: TurnSession, params: Record<string, unknown>): boolean {
    const threadId = identifier(params.threadId);
    return Boolean(session.threadId && threadId === session.threadId);
  }

  private completeTurn(session: TurnSession, turn: Record<string, unknown> | null): void {
    if (turn?.status === 'completed') session.finish({ type: 'done' });
    else if (turn?.status === 'interrupted') session.finish({ type: 'error', message: 'Codex turn was interrupted.' });
    else session.finish({ type: 'error', message: 'Codex turn failed. Try again.' });
  }

  private serverRequest(session: TurnSession, request: CodexServerRequest): boolean {
    if (request.method !== 'item/tool/call') return false;
    const threadId = identifier(request.params.threadId);
    if (!session.threadId || threadId !== session.threadId) return false;
    if (session.terminal) {
      request.respond({
        contentItems: [{ type: 'inputText', text: 'This Codex turn has already ended.' }],
        success: false,
      });
      return true;
    }
    const turnId = identifier(request.params.turnId);
    if (turnId && !session.turnId) session.turnId = turnId;
    if (!turnId || session.turnId !== turnId) return false;
    const callId = identifier(request.params.callId);
    let name = identifier(request.params.tool);
    let args = request.params.arguments ?? {};
    if (name === ON_DEMAND_TOOL && session.lazy.size) {
      const wrapper = object(args);
      const inner = identifier(wrapper?.name);
      const spec = inner ? session.lazy.get(inner) : undefined;
      if (!spec || !wrapper || !callId || session.pendingTools.has(callId) || request.params.namespace != null
        || Object.keys(wrapper).some(key => key !== 'name' && key !== 'arguments')) {
        name = null;
      } else if (!Object.hasOwn(wrapper, 'arguments')) {
        request.respond({ contentItems: [{ type: 'inputText', text: JSON.stringify(spec) }], success: true });
        return true;
      } else {
        // Re-enter the ordinary call path under the inner name, including media
        // ticket checks, approval, argument validation, ownership and recovery.
        name = object(wrapper.arguments) ? inner : null;
        args = wrapper.arguments ?? {};
      }
    }
    let mediaError: string | undefined;
    let target: ReturnType<typeof mediaTarget> | undefined;
    if (name === mediaTool.name) {
      try {
        if (!session.allowMedia || !object(args)) throw Error('Media unavailable for this model or CLI.');
        target = mediaTarget(object(args)!, session.namespaces);
      } catch (error) {
        mediaError = error instanceof Error ? error.message : 'Invalid media request.';
      }
    } else if (object(args)?.audioReadTicket !== undefined) mediaError = 'Reserved media parameter.';
    if (mediaError || !callId || !name || session.pendingTools.has(callId)
      || session.namespaces.get(name) !== (request.params.namespace ?? null)) {
      const message = mediaError ?? 'This OpenChatCut tool call is unavailable. It was not part of this request (stale tool list, duplicate call, or malformed id). Tell the user to open the project and retry; if it persists, start a new run.'
      session.rejectedToolCalls += 1;
      session.emit({
        type: 'tool-end',
        callId: `rejected:${session.requestId}:${session.rejectedToolCalls}`,
        name: name || 'unknown_tool',
        args: request.params.arguments ?? {},
        result: { error: message },
        success: false,
      });
      request.respond({
        contentItems: [{ type: 'inputText', text: message }],
        success: false,
      });
      return true;
    }
    // Reuse the editor's existing read-only dispatcher, ownership and recovery
    // checks. Only the Codex thread sees the extra listen_media function.
    const media = target && openMediaRead(target.request, session.mediaAbort.signal);
    const tool = target?.name ?? name;
    const input = media ? { ...object(args), audioReadTicket: media.key } : args;
    session.pendingTools.set(callId, { request, name: tool, args: input, media });
    session.emit({ type: 'tool-start', callId, name: tool, args: input });
    return true;
  }

  private async cleanup(session: TurnSession, aborted: boolean): Promise<void> {
    if (!session.clientAlive) {
      session.pendingTools.clear();
      return;
    }
    if (!session.threadId) {
      session.client.restart('Codex turn ended before thread cleanup was possible.');
      return;
    }
    if (aborted && session.turnId) {
      await session.client.request(
        'turn/interrupt',
        { threadId: session.threadId, turnId: session.turnId },
        { timeoutMs: CLEANUP_TIMEOUT_MS },
      ).catch(() => {});
    }
    // Interrupt the old turn before releasing pending callbacks so it cannot
    // interpret a cancelled write as permission to try another tool.
    this.abortPendingTools(session);
    await session.client.request(
      'thread/delete',
      { threadId: session.threadId },
      { timeoutMs: CLEANUP_TIMEOUT_MS, restartOnTimeout: true },
    ).catch(() => {});
  }

  private abortPendingTools(session: TurnSession): void {
    for (const pending of session.pendingTools.values()) {
      pending.request.respond({
        contentItems: [{ type: 'inputText', text: 'OpenChatCut cancelled this tool call.' }],
        success: false,
      });
    }
    session.pendingTools.clear();
  }
}

export const codexTurnManager = new CodexTurnManager();
