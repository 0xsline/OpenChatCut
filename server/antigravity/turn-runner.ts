import {
  methods,
  RequestError,
  type ContentBlock,
  type InitializeResponse,
  type McpServer,
  type NewSessionResponse,
  type ResumeSessionResponse,
  type SessionUpdate,
  type ToolCallContent,
} from '@agentclientprotocol/sdk';
import type {
  AntigravityTurnRequest,
  AntigravityTurnStreamEvent,
} from '../../shared/antigravity-agent.ts';
import {
  extractSessionModels,
  isAuthRequiredError,
  OPENCHATCUT_MCP_SERVER_NAME,
  withAntigravityAcpSession,
} from './acp-client.ts';
import { ANTIGRAVITY_NOT_SIGNED_IN_ERROR } from './models.ts';

const TURN_TIMEOUT_MS = 600_000;
const CANCEL_KILL_GRACE_MS = 2_000;

const RUNTIME_RULES = [
  'You are the built-in Agent inside the OpenChatCut video editor, driving the currently open project',
  `through the "${OPENCHATCUT_MCP_SERVER_NAME}" MCP server. Use those MCP tools as the only supported`,
  'way to read or change the project — do not attempt to access local files or run shell commands.',
  'Call begin_edit_session before editing, keep its editSessionId for every editor tool call, and',
  'finish with review_edit_session. Do not claim an edit succeeded before that returns applied.',
  'Session setup is once per turn: call target_project at most once, then begin_edit_session at most',
  'once. If begin_edit_session reports a session is already active, reuse that session — do not open',
  'another. If a call fails with a stale or invalidated binding, call target_project exactly once more',
  'to rebind, then continue from where you stopped; never restart the whole setup sequence. If it is',
  'still stale after that single retry, stop and report the binding problem instead of retrying again.',
  'Never end a turn with an edit session still open. Every session you begin must terminate: call',
  'review_edit_session when the edit is ready, or discard_edit_session if you are abandoning the',
  'work, erroring out, or stopping for any other reason.',
  'Run live-project tools (import_media, finalize_uploaded_asset, download_media, render and export)',
  'BEFORE you call begin_edit_session: they change stored project state, which deliberately',
  'invalidates any draft that is already open.',
].join(' ');

export function antigravityMcpServer(
  mcpUrl: string,
  mcpToken: string,
  approvalMode?: 'manual' | 'auto',
): McpServer {
  return {
    type: 'http',
    name: OPENCHATCUT_MCP_SERVER_NAME,
    url: mcpUrl,
    headers: [
      { name: 'Authorization', value: `Bearer ${mcpToken}` },
      { name: 'x-openchatcut-mcp-client', value: 'antigravity-builtin' },
      ...(approvalMode
        ? [{ name: 'x-openchatcut-approval-mode', value: approvalMode }]
        : []),
    ],
  };
}

interface PendingTool {
  name: string;
  args: unknown;
  ended: boolean;
}

export interface AntigravityTranslationState {
  readonly pendingTools: Map<string, PendingTool>;
  lastTextMessageId: string | null;
  lastThinkingMessageId: string | null;
  needTextBreak: boolean;
  needThinkingBreak: boolean;
}

export function createAntigravityTranslationState(): AntigravityTranslationState {
  return {
    pendingTools: new Map(),
    lastTextMessageId: null,
    lastThinkingMessageId: null,
    needTextBreak: false,
    needThinkingBreak: false,
  };
}

function textFromContentBlock(block: ContentBlock | undefined): string {
  if (!block || block.type !== 'text') return '';
  return typeof block.text === 'string' ? block.text : '';
}

function resultFromToolContent(content: readonly ToolCallContent[] | null | undefined): unknown {
  if (!content?.length) return null;
  const parts: string[] = [];
  for (const item of content) {
    if (item.type === 'content') {
      const text = textFromContentBlock(item.content);
      if (text) parts.push(text);
    }
  }
  return parts.length > 0 ? parts.join('\n') : content;
}

/** Translates one ACP `SessionUpdate` into zero or more OpenChatCut stream events. */
export function translateAntigravityUpdate(
  update: SessionUpdate,
  state: AntigravityTranslationState,
): AntigravityTurnStreamEvent[] {
  const events: AntigravityTurnStreamEvent[] = [];
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const delta = textFromContentBlock(update.content);
      if (!delta) break;
      const msgId = update.messageId ?? null;
      const messageChanged = msgId !== null && state.lastTextMessageId !== null && msgId !== state.lastTextMessageId;
      const startsMessage = state.needTextBreak || messageChanged;
      state.lastTextMessageId = msgId ?? state.lastTextMessageId;
      state.needTextBreak = false;
      events.push({
        type: 'text-delta',
        delta,
        ...(startsMessage ? { startsMessage: true as const } : {}),
      });
      break;
    }
    case 'agent_thought_chunk': {
      const delta = textFromContentBlock(update.content);
      if (!delta) break;
      const msgId = update.messageId ?? null;
      const messageChanged = msgId !== null
        && state.lastThinkingMessageId !== null
        && msgId !== state.lastThinkingMessageId;
      const startsMessage = state.needThinkingBreak || messageChanged;
      state.lastThinkingMessageId = msgId ?? state.lastThinkingMessageId;
      state.needThinkingBreak = false;
      events.push({
        type: 'thinking-delta',
        delta,
        ...(startsMessage ? { startsMessage: true as const } : {}),
      });
      break;
    }
    case 'tool_call': {
      const name = update.name || update.title || 'unknown';
      const args = update.rawInput ?? {};
      state.pendingTools.set(update.toolCallId, { name, args, ended: false });
      state.needTextBreak = true;
      state.needThinkingBreak = true;
      events.push({ type: 'tool-start', callId: update.toolCallId, name, args });
      if (update.status === 'completed' || update.status === 'failed') {
        const entry = state.pendingTools.get(update.toolCallId)!;
        entry.ended = true;
        events.push({
          type: 'tool-end',
          callId: update.toolCallId,
          name,
          args,
          result: update.rawOutput ?? resultFromToolContent(update.content),
          success: update.status === 'completed',
        });
      }
      break;
    }
    case 'tool_call_update': {
      let entry = state.pendingTools.get(update.toolCallId);
      if (!entry) {
        entry = {
          name: update.name || update.title || 'unknown',
          args: update.rawInput ?? {},
          ended: false,
        };
        state.pendingTools.set(update.toolCallId, entry);
      } else {
        if (update.name) entry.name = update.name;
        if (update.rawInput !== undefined) entry.args = update.rawInput;
      }
      if (!entry.ended && (update.status === 'completed' || update.status === 'failed')) {
        entry.ended = true;
        events.push({
          type: 'tool-end',
          callId: update.toolCallId,
          name: entry.name,
          args: entry.args,
          result: update.rawOutput ?? resultFromToolContent(update.content),
          success: update.status === 'completed',
        });
      }
      break;
    }
    case 'usage_update': {
      events.push({
        type: 'context-usage',
        inputTokens: update.used,
        contextWindowTokens: update.size,
      });
      break;
    }
    default:
      break;
  }
  return events;
}

function supportsAppendSystemPrompt(init: InitializeResponse): boolean {
  if (init.agentCapabilities?.sessionCapabilities?.systemPrompt) return true;
  const meta = init.agentCapabilities?._meta as Record<string, unknown> | null | undefined;
  const ag = meta?.antigravity as Record<string, unknown> | null | undefined;
  const sp = ag?.systemPrompt as Record<string, unknown> | null | undefined;
  return sp?.append === true;
}

function isInvalidParamsError(error: unknown): boolean {
  return (error instanceof RequestError && error.code === -32602)
    || (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === -32602);
}

/**
 * Runs one Antigravity turn via `agy acp --stdio --sandbox` using
 * `@agentclientprotocol/sdk`, wiring OpenChatCut's loopback HTTP MCP server
 * and streaming translated display events.
 */
export async function runAntigravityTurn(
  agyPath: string,
  request: AntigravityTurnRequest,
  mcpUrl: string,
  mcpToken: string,
  emit: (event: AntigravityTurnStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  const translationState = createAntigravityTranslationState();
  const mcpServer = antigravityMcpServer(mcpUrl, mcpToken, request.approvalMode);
  const fullSystemPrompt = request.system ? `${RUNTIME_RULES}\n\n${request.system}` : RUNTIME_RULES;
  let deniedTool: string | null = null;

  try {
    await withAntigravityAcpSession(
      agyPath,
      {
        timeoutMs: TURN_TIMEOUT_MS,
        signal,
        onPermissionDenied: (toolCall) => {
          deniedTool ??= toolCall.name || toolCall.title || 'unknown';
        },
        onSessionUpdate: (notification) => {
          for (const event of translateAntigravityUpdate(notification.update, translationState)) {
            emit(event);
          }
        },
      },
      async ({ agent, initializeResponse, cwd, terminate, setAbortHandler }) => {
        if (signal.aborted) return;

        const canSendSystemPrompt = supportsAppendSystemPrompt(initializeResponse);
        const systemPromptPayload = {
          mode: 'append' as const,
          content: [{ type: 'text' as const, text: fullSystemPrompt }],
        };
        let systemPromptApplied = false;
        let resumed = false;
        let sessionId: string;
        let sessionResponse: NewSessionResponse | ResumeSessionResponse;

        if (request.sessionId && initializeResponse.agentCapabilities?.sessionCapabilities?.resume) {
          try {
            sessionResponse = await agent.request(methods.agent.session.resume, {
              sessionId: request.sessionId,
              cwd,
              mcpServers: [mcpServer],
              ...(canSendSystemPrompt ? { systemPrompt: systemPromptPayload } : {}),
            });
            systemPromptApplied = canSendSystemPrompt;
          } catch (error) {
            if (!canSendSystemPrompt || !isInvalidParamsError(error)) throw error;
            sessionResponse = await agent.request(methods.agent.session.resume, {
              sessionId: request.sessionId,
              cwd,
              mcpServers: [mcpServer],
            });
          }
          resumed = true;
          sessionId = request.sessionId;
        } else {
          try {
            sessionResponse = await agent.request(methods.agent.session.new, {
              cwd,
              mcpServers: [mcpServer],
              ...(canSendSystemPrompt ? { systemPrompt: systemPromptPayload } : {}),
            });
            systemPromptApplied = canSendSystemPrompt;
          } catch (error) {
            if (!canSendSystemPrompt || !isInvalidParamsError(error)) throw error;
            sessionResponse = await agent.request(methods.agent.session.new, {
              cwd,
              mcpServers: [mcpServer],
            });
          }
          sessionId = (sessionResponse as NewSessionResponse).sessionId;
        }

        emit({ type: 'session', sessionId });

        const extracted = extractSessionModels(sessionResponse as Record<string, unknown>);
        if (request.model) {
          if (extracted.modelConfigId) {
            await agent.request(methods.agent.session.setConfigOption, {
              sessionId,
              configId: extracted.modelConfigId,
              value: request.model,
            });
          } else {
            await agent.request('session/set_model', {
              sessionId,
              modelId: request.model,
            }).catch((error) => {
              // Ignore -32601 methodNotFound if the agent has no model switcher.
              const code = (error as { code?: unknown })?.code;
              if (code !== -32601) throw error;
            });
          }
        }
        if (request.reasoningEffort && extracted.reasoningConfigId) {
          await agent.request(methods.agent.session.setConfigOption, {
            sessionId,
            configId: extracted.reasoningConfigId,
            value: request.reasoningEffort,
          }).catch(() => {});
        }

        let cancelKillTimer: NodeJS.Timeout | undefined;
        let cancelRequested = false;
        const onAbort = () => {
          if (cancelRequested) return;
          cancelRequested = true;
          void agent.notify(methods.agent.session.cancel, { sessionId }).catch(() => {});
          cancelKillTimer = setTimeout(() => terminate(), CANCEL_KILL_GRACE_MS);
        };
        setAbortHandler(onAbort);

        try {
          const promptText = !systemPromptApplied && !resumed
            ? `${fullSystemPrompt}\n\n${request.prompt}`
            : request.prompt;
          const promptResponse = await agent.request(methods.agent.session.prompt, {
            sessionId,
            prompt: [{ type: 'text', text: promptText }],
          });
          // agy cancels the whole turn on any denied permission, yet may still
          // report `end_turn` with no text, so key off the denial itself.
          if (deniedTool && !signal.aborted) {
            emit({
              type: 'error',
              message: `Antigravity stopped because it tried to use "${deniedTool}", which OpenChatCut blocks. Only OpenChatCut project tools can run here.`,
            });
            emit({ type: 'done' });
            return;
          }
          if (promptResponse.stopReason === 'cancelled') {
            if (!signal.aborted) {
              emit({ type: 'error', message: 'Antigravity turn was cancelled.' });
              emit({ type: 'done' });
            }
            return;
          }
          if (promptResponse.stopReason === 'refusal') {
            emit({ type: 'error', message: 'Antigravity refused to complete this turn.' });
            emit({ type: 'done' });
            return;
          }
          emit({ type: 'done' });
        } finally {
          if (cancelKillTimer) clearTimeout(cancelKillTimer);
          if (!signal.aborted && initializeResponse.agentCapabilities?.sessionCapabilities?.close) {
            await agent.request(methods.agent.session.close, { sessionId }).catch(() => {});
          }
        }
      },
    );
  } catch (error) {
    if (signal.aborted) return;
    const message = isAuthRequiredError(error)
      ? ANTIGRAVITY_NOT_SIGNED_IN_ERROR
      : error instanceof Error && error.message
        ? error.message
        : 'Antigravity turn failed.';
    emit({ type: 'error', message });
    emit({ type: 'done' });
  }
}
