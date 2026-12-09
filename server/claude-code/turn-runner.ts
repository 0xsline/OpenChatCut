import {
  BUILTIN_TOOL_NAMES,
  query as sdkQuery,
  type CanUseTool,
  type McpHttpServerConfig,
  type Options,
  type SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeCodeTurnRequest, ClaudeCodeTurnStreamEvent } from '../../shared/claude-code-agent.ts';

/**
 * Unlike Codex's app-server (a long-lived JSON-RPC process with a
 * dynamicTools bridge OpenChatCut must execute against), Claude Code's own
 * MCP client calls OpenChatCut's MCP server directly and executes tools
 * itself. Each turn runs through the official `@anthropic-ai/claude-agent-sdk`
 * `query()` API with an inline HTTP MCP server pointing back at OpenChatCut's
 * `/api/external-mcp/mcp` endpoint, translating official `SDKMessage` events
 * for display. No tool-result settlement RPC exists or is needed.
 */

const CHILD_ENV_NAMES = [
  'PATH', 'Path', 'PATHEXT',
  'HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'USERNAME',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
  'SystemRoot', 'WINDIR', 'COMSPEC', 'ComSpec',
  'TMPDIR', 'TMP', 'TEMP',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_ENV_PROXY',
  'NO_COLOR', 'FORCE_COLOR',
] as const;

/**
 * Everything the SDK/CLI reads for auth and configuration is forwarded by prefix
 * rather than by name. A name list is always one release behind: it silently
 * drops whatever auth settings that release added, and a process without them
 * reports `Not logged in`, which is indistinguishable from a real sign-out.
 *
 * Covered: CLAUDE_CODE_USE_FOUNDRY / _BEDROCK / _VERTEX, ANTHROPIC_FOUNDRY_RESOURCE,
 * ANTHROPIC_FOUNDRY_API_KEY, ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN,
 * ANTHROPIC_BASE_URL, ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL, and
 * CLAUDE_CONFIG_DIR.
 */
const CHILD_ENV_PREFIXES = ['CLAUDE_', 'ANTHROPIC_'] as const;

/**
 * Bedrock and Vertex keep their credentials outside the prefixes above.
 */
const CHILD_ENV_PROVIDER_NAMES = [
  'AWS_PROFILE', 'AWS_REGION', 'AWS_DEFAULT_REGION',
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN',
  'AWS_BEARER_TOKEN_BEDROCK',
  'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE',
  'AWS_ROLE_ARN', 'AWS_WEB_IDENTITY_TOKEN_FILE',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI', 'AWS_CONTAINER_CREDENTIALS_FULL_URI',
  'GOOGLE_APPLICATION_CREDENTIALS', 'CLOUD_ML_REGION', 'CLOUD_ML_PROJECT_ID',
] as const;

// Deliberately NOT plain "openchatcut": Claude Code caches MCP auth failures by
// SERVER NAME, not by URL, in ~/.claude/mcp-needs-auth-cache.json. Keeping a
// private name makes this turn's server independent of the user's own config.
export const MCP_SERVER_NAME = 'openchatcut-builtin';
const ALLOWED_TOOL_PREFIX = `mcp__${MCP_SERVER_NAME}__`;
export const ALLOWED_TOOLS = `${ALLOWED_TOOL_PREFIX}*`;

/**
 * The only tools this turn may use are the editor's own MCP tools. Every
 * built-in tool shipped by Claude Code (plus legacy aliases) is explicitly
 * disallowed alongside `tools: []` and `canUseTool` defense-in-depth.
 */
export const DISALLOWED_TOOLS: readonly string[] = [
  ...new Set([...BUILTIN_TOOL_NAMES, 'BashOutput', 'KillShell', 'MultiEdit', 'Task']),
];

const RUNTIME_RULES = [
  'You are the built-in Agent inside the OpenChatCut video editor, driving the currently open project',
  `through the "${MCP_SERVER_NAME}" MCP server. Prefer the ${ALLOWED_TOOLS} tools over any general-purpose`,
  'reasoning about files — those tools are the only supported way to read or change the project.',
  'Call begin_edit_session before editing, keep its editSessionId for every editor tool call, and',
  'finish with review_edit_session. Do not claim an edit succeeded before that returns applied.',
  'Session setup is once per turn: call target_project at most once, then begin_edit_session at most',
  'once. If begin_edit_session reports a session is already active, reuse that session — do not open',
  'another. If a call fails with a stale or invalidated binding, call target_project exactly once more',
  'to rebind, then continue from where you stopped; never restart the whole setup sequence. If it is',
  'still stale after that single retry, stop and report the binding problem instead of retrying again.',
  'Never end a turn with an edit session still open. Every session you begin must terminate: call',
  'review_edit_session when the edit is ready, or discard_edit_session if you are abandoning the',
  'work, erroring out, or stopping for any other reason. An abandoned drafting session blocks the',
  'project for every future client and can only be discarded by the session that created it, so',
  'leaving one open is never recoverable — discard it before you report a failure.',
  'Run live-project tools (import_media, finalize_uploaded_asset, download_media, render and export)',
  'BEFORE you call begin_edit_session: they change stored project state, which deliberately',
  'invalidates any draft that is already open.',
].join(' ');

export class ClaudeCodeProcessError extends Error {
  constructor(message = 'Claude Code CLI is unavailable.') {
    super(message);
    this.name = 'ClaudeCodeProcessError';
  }
}

/** The allow-listed environment every Claude Code SDK subprocess gets. */
export function childEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const name of CHILD_ENV_NAMES) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (CHILD_ENV_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      environment[name] = value;
    }
  }
  for (const name of CHILD_ENV_PROVIDER_NAMES) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}

/**
 * Defense-in-depth permission callback: allows ONLY OpenChatCut's own
 * loopback MCP server tools and fails closed for everything else.
 */
export const claudeCodeCanUseTool: CanUseTool = async (toolName, input) => {
  if (toolName.startsWith(ALLOWED_TOOL_PREFIX)) {
    return { behavior: 'allow', updatedInput: input };
  }
  return {
    behavior: 'deny',
    message: `Tool "${toolName}" is not permitted in OpenChatCut. Use ${ALLOWED_TOOLS} tools only.`,
  };
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export interface PendingToolUse {
  readonly name: string;
  readonly args: unknown;
}

export interface ClaudeCodeStreamState {
  readonly pendingTools: Map<string, PendingToolUse>;
  needsTextStart: boolean;
  needsThinkingStart: boolean;
  streamedTextInMessage: boolean;
  streamedThinkingInMessage: boolean;
}

export function createClaudeCodeStreamState(): ClaudeCodeStreamState {
  return {
    pendingTools: new Map(),
    needsTextStart: true,
    needsThinkingStart: true,
    streamedTextInMessage: false,
    streamedThinkingInMessage: false,
  };
}

function extractResultError(line: Record<string, unknown>): string {
  if (typeof line.result === 'string' && line.result) return line.result;
  if (Array.isArray(line.errors)) {
    const joined = line.errors.filter((item): item is string => typeof item === 'string' && item.length > 0).join('\n');
    if (joined) return joined;
  }
  return 'Claude Code turn failed.';
}

/**
 * Translates one official `SDKMessage` into zero or more display events.
 * Handles both incremental `stream_event` partial deltas (deduplicating the
 * subsequent complete `assistant` block) and standalone `assistant` messages.
 */
export function translateClaudeCodeMessage(
  message: SDKMessage | Record<string, unknown>,
  state: ClaudeCodeStreamState,
): ClaudeCodeTurnStreamEvent[] {
  const line = record(message);
  if (!line) return [];
  const events: ClaudeCodeTurnStreamEvent[] = [];
  const type = line.type;

  if (type === 'system' && line.subtype === 'init') {
    const sessionId = line.session_id;
    if (typeof sessionId === 'string' && sessionId) events.push({ type: 'session', sessionId });
    return events;
  }

  if (type === 'stream_event') {
    const event = record(line.event);
    if (!event) return events;
    if (event.type === 'message_start') {
      state.needsTextStart = true;
      state.needsThinkingStart = true;
      state.streamedTextInMessage = false;
      state.streamedThinkingInMessage = false;
      return events;
    }
    if (event.type === 'content_block_delta') {
      const delta = record(event.delta);
      if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
        events.push({
          type: 'text-delta',
          delta: delta.text,
          ...(state.needsTextStart ? { startsMessage: true as const } : {}),
        });
        state.needsTextStart = false;
        state.streamedTextInMessage = true;
      } else if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking) {
        events.push({
          type: 'thinking-delta',
          delta: delta.thinking,
          ...(state.needsThinkingStart ? { startsMessage: true as const } : {}),
        });
        state.needsThinkingStart = false;
        state.streamedThinkingInMessage = true;
      }
    }
    return events;
  }

  if (type === 'assistant') {
    const msg = record(line.message);
    const skipText = state.streamedTextInMessage;
    const skipThinking = state.streamedThinkingInMessage;
    let startsText = true;
    let startsThinking = true;
    let sawText = false;
    let sawThinking = false;
    for (const block of array(msg?.content)) {
      const b = record(block);
      if (!b) continue;
      if (b.type === 'thinking' && typeof b.thinking === 'string' && b.thinking) {
        sawThinking = true;
        if (!skipThinking) {
          events.push({
            type: 'thinking-delta',
            delta: b.thinking,
            ...(startsThinking ? { startsMessage: true as const } : {}),
          });
          startsThinking = false;
        }
      } else if (b.type === 'text' && typeof b.text === 'string' && b.text) {
        sawText = true;
        if (!skipText) {
          events.push({
            type: 'text-delta',
            delta: b.text,
            ...(startsText ? { startsMessage: true as const } : {}),
          });
          startsText = false;
        }
      } else if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') {
        state.pendingTools.set(b.id, { name: b.name, args: b.input });
        events.push({ type: 'tool-start', callId: b.id, name: b.name, args: b.input });
      }
    }
    if (sawText) state.streamedTextInMessage = false;
    if (sawThinking) state.streamedThinkingInMessage = false;
    return events;
  }

  if (type === 'user') {
    const msg = record(line.message);
    for (const block of array(msg?.content)) {
      const b = record(block);
      if (!b || b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      const pending = state.pendingTools.get(b.tool_use_id);
      state.pendingTools.delete(b.tool_use_id);
      events.push({
        type: 'tool-end',
        callId: b.tool_use_id,
        name: pending?.name ?? 'unknown',
        args: pending?.args ?? null,
        result: b.content,
        success: b.is_error !== true,
      });
    }
    return events;
  }

  if (type === 'result') {
    const usage = record(line.modelUsage);
    const modelKey = usage ? Object.keys(usage)[0] : undefined;
    const modelUsage = modelKey ? record(usage![modelKey]) : null;
    if (modelUsage) {
      events.push({
        type: 'context-usage',
        inputTokens: typeof modelUsage.inputTokens === 'number' ? modelUsage.inputTokens : 0,
        contextWindowTokens: typeof modelUsage.contextWindow === 'number' ? modelUsage.contextWindow : undefined,
        outputTokens: typeof modelUsage.outputTokens === 'number' ? modelUsage.outputTokens : undefined,
        cacheReadTokens: typeof modelUsage.cacheReadInputTokens === 'number'
          ? modelUsage.cacheReadInputTokens : undefined,
      });
    }
    if (line.is_error === true || line.subtype !== 'success') {
      events.push({ type: 'error', message: extractResultError(line) });
    }
    events.push({ type: 'done' });
    return events;
  }

  return events;
}

/** The private MCP config this turn hands the SDK. Exported for verify tests. */
export function claudeCodeMcpConfig(
  mcpUrl: string,
  mcpToken: string,
  approvalMode?: 'manual' | 'auto',
): { mcpServers: Record<string, McpHttpServerConfig> } {
  return {
    mcpServers: {
      [MCP_SERVER_NAME]: {
        type: 'http',
        url: mcpUrl,
        headers: {
          Authorization: `Bearer ${mcpToken}`,
          'x-openchatcut-mcp-client': 'claude-code-builtin',
          // Auto-apply is a property of the run, not a choice the model makes:
          // the server overrides begin_edit_session's approvalMode with this.
          // See server/external-agent/builtin-approval-mode.ts.
          ...(approvalMode ? { 'x-openchatcut-approval-mode': approvalMode } : {}),
        },
      },
    },
  };
}

export interface ClaudeCodeTurnRunnerDeps {
  readonly query?: typeof sdkQuery;
}

/**
 * Runs one Claude Code turn via the official `@anthropic-ai/claude-agent-sdk`
 * `query()` API, streaming translated display events. Tool execution happens
 * inside Claude Code via the loopback MCP server passed in `mcpServers`.
 */
export async function runClaudeCodeTurn(
  claudePath: string | null,
  request: ClaudeCodeTurnRequest,
  mcpUrl: string,
  mcpToken: string,
  emit: (event: ClaudeCodeTurnStreamEvent) => void,
  signal: AbortSignal,
  deps?: ClaudeCodeTurnRunnerDeps,
): Promise<void> {
  if (signal.aborted) return;
  const cwd = await mkdtemp(join(tmpdir(), 'occ-claude-code-'));
  const abortController = new AbortController();
  const streamState = createClaudeCodeStreamState();
  let sawResult = false;
  let stderrTail = '';

  const options: Options = {
    cwd,
    env: childEnvironment(),
    ...(claudePath ? { pathToClaudeCodeExecutable: claudePath } : {}),
    mcpServers: claudeCodeMcpConfig(mcpUrl, mcpToken, request.approvalMode).mcpServers,
    strictMcpConfig: true,
    settingSources: [],
    tools: [],
    allowedTools: [ALLOWED_TOOLS],
    disallowedTools: [...DISALLOWED_TOOLS],
    permissionMode: 'default',
    canUseTool: claudeCodeCanUseTool,
    systemPrompt: request.system ? `${RUNTIME_RULES}\n\n${request.system}` : RUNTIME_RULES,
    includePartialMessages: true,
    persistSession: true,
    abortController,
    stderr: (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-4000);
    },
    ...(request.model ? { model: request.model } : {}),
    ...(request.sessionId ? { resume: request.sessionId } : {}),
  };

  const runQuery = deps?.query ?? sdkQuery;
  let queryHandle: ReturnType<typeof sdkQuery> | null = null;
  let closed = false;
  const closeQuery = () => {
    if (closed || !queryHandle) return;
    closed = true;
    queryHandle.close();
  };
  const onAbort = () => {
    abortController.abort(signal.reason);
    closeQuery();
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    queryHandle = runQuery({ prompt: request.prompt, options });
    if (signal.aborted) onAbort();
    for await (const message of queryHandle) {
      if (message.type === 'result') sawResult = true;
      for (const event of translateClaudeCodeMessage(message, streamState)) {
        emit(event);
      }
    }
    if (!sawResult && !signal.aborted) {
      const message = stderrTail.trim() || 'Claude Code turn ended without a result.';
      emit({ type: 'error', message });
      emit({ type: 'done' });
    }
  } catch (error) {
    if (!sawResult && !signal.aborted) {
      const message = stderrTail.trim()
        || (error instanceof Error && error.message ? error.message : 'Claude Code turn failed.');
      emit({ type: 'error', message });
      emit({ type: 'done' });
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    closeQuery();
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
