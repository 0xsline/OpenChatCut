import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type ClientContext,
  type InitializeResponse,
  type NewSessionResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionConfigSelectOption,
  type SessionNotification,
  type ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import type { AntigravityAgentModel } from '../../shared/antigravity-agent.ts';
import { antigravityChildEnvironment, antigravityCommand } from './installation.ts';

export { antigravityChildEnvironment };
export const OPENCHATCUT_MCP_SERVER_NAME = 'openchatcut-builtin';
export const ANTIGRAVITY_ACP_ARGS = ['acp', '--stdio', '--sandbox'] as const;

const HOST_TOOL_KINDS = new Set(['execute', 'edit', 'delete', 'move', 'read', 'fetch']);
const OPENCHATCUT_TOOL_NAME_PATTERN = /^(?:mcp__openchatcut-builtin__|openchatcut-builtin[:/])[A-Za-z0-9_-]+$/;

const GRACEFUL_EXIT_WAIT_MS = 350;
const KILL_EXIT_WAIT_MS = 3_000;
const CLEANUP_RETRY_DELAYS_MS = [25, 75, 150, 300, 600] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function matchesOpenChatCutToolName(name: string): boolean {
  return Boolean(name) && OPENCHATCUT_TOOL_NAME_PATTERN.test(name);
}

/**
 * Strict fail-closed check for `session/request_permission`.
 * ONLY allows tool calls that explicitly belong to OpenChatCut's loopback MCP
 * server (`openchatcut-builtin`). Rejects host-side tool kinds (`execute`,
 * `edit`, `delete`, `move`, `read`, `fetch`), any call carrying filesystem
 * `locations`, and never trusts free-form `toolCall.title`.
 */
export function isOpenChatCutToolCall(toolCall: ToolCallUpdate): boolean {
  if (Array.isArray(toolCall.locations) && toolCall.locations.length > 0) {
    return false;
  }

  // agy (1.5.x) reports every MCP call as `call_mcp_tool` with kind `execute`
  // and routes it by `rawInput.ServerName`, so it must be matched before the
  // host-kind check. A call routed to our server only reaches our own MCP
  // endpoint, which enforces its own approval mode.
  if (toolCall.name === 'call_mcp_tool') {
    const input = asRecord(toolCall.rawInput);
    return nonEmptyString(input?.ServerName) === OPENCHATCUT_MCP_SERVER_NAME
      && /^[A-Za-z0-9_-]+$/.test(nonEmptyString(input?.ToolName));
  }

  if (typeof toolCall.kind === 'string' && HOST_TOOL_KINDS.has(toolCall.kind)) {
    return false;
  }

  const name = nonEmptyString(toolCall.name);
  if (name) return matchesOpenChatCutToolName(name);

  const meta = asRecord(toolCall._meta);
  if (meta) {
    const directServer = nonEmptyString(meta.serverName)
      || nonEmptyString(meta.mcpServer)
      || nonEmptyString(meta.server);
    if (directServer === OPENCHATCUT_MCP_SERVER_NAME) return true;
    const mcp = asRecord(meta.mcp);
    if (nonEmptyString(mcp?.server) === OPENCHATCUT_MCP_SERVER_NAME
      || nonEmptyString(mcp?.serverName) === OPENCHATCUT_MCP_SERVER_NAME) {
      return true;
    }
    const metaToolName = nonEmptyString(meta.toolName);
    if (metaToolName && matchesOpenChatCutToolName(metaToolName)) return true;
  }

  return false;
}

export function resolvePermissionResponse(
  params: RequestPermissionRequest,
): RequestPermissionResponse {
  if (isOpenChatCutToolCall(params.toolCall)) {
    const allow = params.options.find((option) => option.kind === 'allow_once')
      ?? params.options.find((option) => option.kind === 'allow_always');
    if (allow) {
      return { outcome: { outcome: 'selected', optionId: allow.optionId } };
    }
  }
  const reject = params.options.find((option) => option.kind === 'reject_once')
    ?? params.options.find((option) => option.kind === 'reject_always');
  if (reject) {
    return { outcome: { outcome: 'selected', optionId: reject.optionId } };
  }
  return { outcome: { outcome: 'cancelled' } };
}

export function isAuthRequiredError(error: unknown): boolean {
  if (error instanceof RequestError && error.code === -32000) return true;
  const record = asRecord(error);
  if (record?.code === -32000) return true;
  const message = error instanceof Error ? error.message : nonEmptyString(record?.message);
  return /authentication required/i.test(message);
}

export interface ExtractedSessionModels {
  readonly models: readonly AntigravityAgentModel[];
  readonly modelConfigId: string | null;
  readonly reasoningConfigId: string | null;
  readonly hasLegacyModels: boolean;
}

function flattenSelectOptions(
  options: readonly unknown[],
): SessionConfigSelectOption[] {
  const flat: SessionConfigSelectOption[] = [];
  for (const item of options) {
    const record = asRecord(item);
    if (!record) continue;
    if (Array.isArray(record.options)) {
      for (const nested of record.options) {
        const opt = asRecord(nested);
        if (opt && typeof opt.value === 'string' && typeof opt.name === 'string') {
          flat.push(opt as unknown as SessionConfigSelectOption);
        }
      }
    } else if (typeof record.value === 'string' && typeof record.name === 'string') {
      flat.push(record as unknown as SessionConfigSelectOption);
    }
  }
  return flat;
}

function findConfigSelect(
  options: readonly SessionConfigOption[],
  match: (option: SessionConfigOption) => boolean,
): (SessionConfigOption & { type: 'select' }) | null {
  for (const option of options) {
    if (option.type === 'select' && match(option)) return option;
  }
  return null;
}

/**
 * Extracts selectable models and reasoning efforts from either ACP v1
 * `configOptions` or the `models` (`availableModels` / `currentModelId`)
 * payload on `session/new` / `session/resume` responses.
 */
export function extractSessionModels(
  response: NewSessionResponse | Record<string, unknown>,
): ExtractedSessionModels {
  const raw = response as Record<string, unknown>;
  const configOptions = Array.isArray(raw.configOptions)
    ? raw.configOptions as SessionConfigOption[]
    : [];

  const reasoningOption = findConfigSelect(
    configOptions,
    (opt) => opt.category === 'thought_level'
      || opt.id === 'thought_level'
      || opt.id === 'reasoning_effort',
  );
  const reasoningValues = reasoningOption
    ? flattenSelectOptions(reasoningOption.options).map((opt) => opt.value).filter(Boolean)
    : [];
  const defaultReasoning = reasoningOption?.currentValue || undefined;

  const modelOption = findConfigSelect(
    configOptions,
    (opt) => opt.category === 'model' || opt.id === 'model',
  );
  if (modelOption) {
    const choices = flattenSelectOptions(modelOption.options);
    const models: AntigravityAgentModel[] = choices.map((choice) => ({
      id: choice.value,
      label: choice.name || choice.value,
      isDefault: choice.value === modelOption.currentValue,
      ...(reasoningValues.length > 0 ? { reasoningEfforts: reasoningValues } : {}),
      ...(defaultReasoning ? { defaultReasoningEffort: defaultReasoning } : {}),
    }));
    if (models.length > 0) {
      return {
        models,
        modelConfigId: modelOption.id,
        reasoningConfigId: reasoningOption?.id ?? null,
        hasLegacyModels: false,
      };
    }
  }

  const legacyModels = asRecord(raw.models) ?? asRecord(asRecord(raw._meta)?.models);
  const available = Array.isArray(legacyModels?.availableModels)
    ? legacyModels.availableModels
    : [];
  const currentModelId = nonEmptyString(legacyModels?.currentModelId);
  const parsed: AntigravityAgentModel[] = [];
  for (const item of available) {
    const entry = asRecord(item);
    const id = nonEmptyString(entry?.modelId) || nonEmptyString(entry?.id);
    if (!id) continue;
    const label = nonEmptyString(entry?.name) || nonEmptyString(entry?.label) || id;
    parsed.push({
      id,
      label,
      isDefault: currentModelId ? id === currentModelId : parsed.length === 0,
      ...(reasoningValues.length > 0 ? { reasoningEfforts: reasoningValues } : {}),
      ...(defaultReasoning ? { defaultReasoningEffort: defaultReasoning } : {}),
    });
  }
  return {
    models: parsed,
    modelConfigId: null,
    reasoningConfigId: reasoningOption?.id ?? null,
    hasLegacyModels: parsed.length > 0,
  };
}

function killChildTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid !== undefined) {
    const { error, status } = spawnSync(
      'taskkill',
      ['/pid', String(child.pid), '/T', '/F'],
      { windowsHide: true, stdio: 'ignore' },
    );
    if (!error && status === 0) return;
  }
  try { child.kill(); } catch { /* already exited */ }
}

async function waitForChildExit(
  exitPromise: Promise<number | null>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const exited = await Promise.race([
      exitPromise.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return exited;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function removeTempDirWithRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt <= CLEANUP_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (attempt >= CLEANUP_RETRY_DELAYS_MS.length || (code !== 'EPERM' && code !== 'EBUSY')) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, CLEANUP_RETRY_DELAYS_MS[attempt]));
    }
  }
}

export interface AntigravityAcpSessionHandle {
  readonly agent: ClientContext;
  readonly initializeResponse: InitializeResponse;
  readonly cwd: string;
  readonly stderrTail: () => string;
  readonly terminate: () => void;
  readonly setAbortHandler: (handler: () => void) => void;
}

export interface AntigravityAcpSessionOptions {
  readonly onSessionUpdate?: (notification: SessionNotification) => void;
  /** Called when a permission request is denied; agy then cancels the whole turn. */
  readonly onPermissionDenied?: (toolCall: ToolCallUpdate) => void;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

/**
 * Spawns `agy acp --stdio --sandbox` in a throwaway temp working directory,
 * performs the ACP `initialize` handshake with NO `fs`/`terminal` capabilities
 * and strict fail-closed permission filtering, runs `op`, and guarantees
 * child-tree teardown before removing the temp directory (preventing Windows
 * EPERM on `rm`).
 */
export async function withAntigravityAcpSession<T>(
  agyPath: string,
  options: AntigravityAcpSessionOptions,
  op: (handle: AntigravityAcpSessionHandle) => Promise<T>,
): Promise<T> {
  if (options.signal?.aborted) {
    throw new Error('Antigravity ACP session aborted.');
  }
  const cwd = await mkdtemp(join(tmpdir(), 'occ-antigravity-'));
  if (options.signal?.aborted) {
    await removeTempDirWithRetry(cwd);
    throw new Error('Antigravity ACP session aborted.');
  }
  const command = antigravityCommand(agyPath, ANTIGRAVITY_ACP_ARGS);
  const child = spawn(command.executable, command.args, {
    env: antigravityChildEnvironment(),
    cwd,
    windowsHide: true,
    windowsVerbatimArguments: command.windowsVerbatimArguments,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stderrTail = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4000);
  });
  child.stdin.on('error', () => {});

  const { promise: exitPromise, resolve: resolveExit } = Promise.withResolvers<number | null>();
  child.once('exit', (code) => resolveExit(code));
  child.once('error', () => resolveExit(null));

  const app = client({ name: 'openchatcut-antigravity' })
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      if (!isOpenChatCutToolCall(params.toolCall)) options.onPermissionDenied?.(params.toolCall);
      return resolvePermissionResponse(params);
    })
    .onRequest(methods.client.fs.readTextFile, () => {
      throw RequestError.methodNotFound(methods.client.fs.readTextFile);
    })
    .onRequest(methods.client.fs.writeTextFile, () => {
      throw RequestError.methodNotFound(methods.client.fs.writeTextFile);
    })
    .onRequest(methods.client.terminal.create, () => {
      throw RequestError.methodNotFound(methods.client.terminal.create);
    })
    .onRequest(methods.client.terminal.output, () => {
      throw RequestError.methodNotFound(methods.client.terminal.output);
    })
    .onRequest(methods.client.terminal.release, () => {
      throw RequestError.methodNotFound(methods.client.terminal.release);
    })
    .onRequest(methods.client.terminal.waitForExit, () => {
      throw RequestError.methodNotFound(methods.client.terminal.waitForExit);
    })
    .onRequest(methods.client.terminal.kill, () => {
      throw RequestError.methodNotFound(methods.client.terminal.kill);
    })
    .onNotification(methods.client.session.update, ({ params }) => {
      options.onSessionUpdate?.(params);
    });

  const stream = ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );
  const connection = app.connect(stream);

  const terminate = () => {
    connection.close();
    child.stdin.end();
    child.stdout.destroy();
    child.stderr.destroy();
    killChildTree(child);
  };

  let abortHandler: () => void = terminate;
  const onSignalAbort = () => abortHandler();
  options.signal?.addEventListener('abort', onSignalAbort, { once: true });

  let timeoutHandle: NodeJS.Timeout | undefined;
  try {
    const runPromise = (async () => {
      const initializeResponse = await connection.agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: 'openchatcut', version: '0.2.17' },
        clientCapabilities: {},
      });
      return await op({
        agent: connection.agent,
        initializeResponse,
        cwd,
        stderrTail: () => stderrTail,
        terminate,
        setAbortHandler: (handler) => {
          abortHandler = handler;
          if (options.signal?.aborted) handler();
        },
      });
    })();

    if (options.timeoutMs && options.timeoutMs > 0) {
      return await Promise.race([
        runPromise,
        new Promise<T>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            terminate();
            reject(new Error(`Antigravity ACP request timed out after ${Math.round(options.timeoutMs! / 1000)}s.`));
          }, options.timeoutMs);
        }),
      ]);
    }
    return await runPromise;
  } finally {
    options.signal?.removeEventListener('abort', onSignalAbort);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    connection.close();
    try { child.stdin.end(); } catch { /* ignore */ }
    child.stdout.destroy();
    child.stderr.destroy();
    const exitedGracefully = child.exitCode !== null
      || child.signalCode !== null
      || await waitForChildExit(exitPromise, GRACEFUL_EXIT_WAIT_MS);
    if (!exitedGracefully) {
      killChildTree(child);
      await waitForChildExit(exitPromise, KILL_EXIT_WAIT_MS);
    }
    await removeTempDirWithRetry(cwd);
  }
}
