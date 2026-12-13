import { randomUUID } from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ClaudeCodeTurnRequest, ClaudeCodeTurnStreamEvent } from '../../shared/claude-code-agent.ts';
import { claudeCodeCommand } from './command.ts';

/**
 * Unlike Codex's app-server (a long-lived JSON-RPC process with a
 * dynamicTools bridge OpenChatCut must execute against), Claude Code CLI's
 * own MCP client calls OpenChatCut's MCP server directly and executes tools
 * itself. Each turn is a fresh `claude -p ... --output-format stream-json`
 * subprocess; OpenChatCut only needs to spawn it, feed it an MCP config
 * pointing back at its own external-mcp endpoint, and translate the NDJSON
 * output for display. No tool-result settlement RPC exists or is needed.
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
  // This CLI setting has neither auth prefix below. Preserve explicit opt-out
  // and auto thresholds, including gateways that cannot accept deferred tools.
  'ENABLE_TOOL_SEARCH',
] as const;

/**
 * Everything the CLI reads for auth and configuration is forwarded by prefix
 * rather than by name. A name list is always one CLI release behind: it silently
 * drops whatever auth settings that release added, and a CLI without them does
 * not fail to start — it reports `Not logged in · Please run /login`, which is
 * indistinguishable from a real sign-out in the UI.
 *
 * Verified on a machine signed in through Anthropic Foundry: `claude auth
 * status --json` in an environment with only CHILD_ENV_NAMES above reports
 * loggedIn:false, and adding CLAUDE_CODE_USE_FOUNDRY + ANTHROPIC_FOUNDRY_RESOURCE
 * (both dropped by that list) reports third_party/foundry again. The same list
 * also dropped ANTHROPIC_DEFAULT_OPUS_MODEL, so the model override was ignored
 * even when auth worked.
 *
 * Covered: CLAUDE_CODE_USE_FOUNDRY / _BEDROCK / _VERTEX, ANTHROPIC_FOUNDRY_RESOURCE,
 * ANTHROPIC_FOUNDRY_API_KEY, ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN,
 * ANTHROPIC_BASE_URL, ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL, and
 * CLAUDE_CONFIG_DIR. Forwarding them is the same trust decision as forwarding
 * ANTHROPIC_API_KEY explicitly: this CLI is the process that consumes them.
 */
const CHILD_ENV_PREFIXES = ['CLAUDE_', 'ANTHROPIC_'] as const;

/**
 * Bedrock and Vertex keep their credentials outside the prefixes above. Claude
 * Code documents both as supported third-party providers, so their credential
 * chain has to reach the child too — otherwise those users hit the same
 * "Not logged in" with no environment mistake of their own.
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
// SERVER NAME, not by URL, in ~/.claude/mcp-needs-auth-cache.json. Users commonly
// register their own "openchatcut" server (the repo ships one in .mcp.json, and
// `claude mcp add openchatcut ...` is the documented setup). If any of those ever
// fails to authorize once, the CLI caches "openchatcut needs auth" and then routes
// EVERY server of that name — including this turn's private, correctly
// bearer-authenticated --mcp-config — into the OAuth path, exposing only
// authenticate/complete_authentication and hiding all editor tools. --strict-mcp-config
// does not help, because the collision is on the name rather than the config source.
// Keeping a private name makes this turn's server independent of the user's own.
const MCP_SERVER_NAME = 'openchatcut-builtin';
const ALLOWED_TOOLS = `mcp__${MCP_SERVER_NAME}__*`;
/**
 * The only tools this turn may use are the editor's own MCP tools. Everything
 * the CLI ships that can run code, touch the filesystem or reach the network is
 * denied by name: `--restricted` already drops the code-running built-ins and
 * WebFetch and confines the file tools to the (throwaway) working directory, but
 * deny rules are the one rule type that is still honored in every mode, so the
 * list stays as the explicit second line of defence. Without it the CLI's own
 * Bash/Write/Edit run unapproved as the server user — in dev, inside the
 * checkout that holds `.env.local`.
 */
const DENIED_TOOLS = [
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit',
  'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Task', 'Agent',
].join(' ');
const RUNTIME_RULES = [
  'You are the built-in Agent inside the OpenChatCut video editor, driving the currently open project',
  `through the "${MCP_SERVER_NAME}" MCP server. Prefer the ${ALLOWED_TOOLS} tools over any general-purpose`,
  'reasoning about files — those tools are the only supported way to read or change the project.',
  'Use Claude Code native ToolSearch for editor tools whose schemas are not loaded. After load_skill,',
  'search for any listed tools you still need; activatedTools alone does not load their schemas.',
  'When tool search is disabled or unsupported, use the tools already provided directly.',
  'Call begin_edit_session before editing, keep its editSessionId for every editor tool call, and',
  'finish with review_edit_session. Do not claim an edit succeeded before that returns applied.',
  // Session setup is the failure mode this backend actually hits: the editor
  // re-registers whenever its page reconnects (dev-server HMR is enough), which
  // invalidates the binding mid-turn. Without these rules the model reads each
  // stale-binding error as "setup did not happen" and restarts it — observed
  // burning a whole turn on 7x target_project + 7x begin_edit_session and never
  // reaching an actual edit.
  'Session setup is once per turn: call target_project at most once, then begin_edit_session at most',
  'once. If begin_edit_session reports a session is already active, reuse that session — do not open',
  'another. If a call fails with a stale or invalidated binding, call target_project exactly once more',
  'to rebind, then continue from where you stopped; never restart the whole setup sequence. If it is',
  'still stale after that single retry, stop and report the binding problem instead of retrying again.',
  // An edit session left in `drafting` blocks the project for EVERY later client,
  // and a session can only be discarded by the transport that owns it — so an
  // abandoned one cannot be cleaned up afterwards by anyone and has to be
  // deleted from the project store by hand. Observed in practice: a manual-mode
  // session with operationCount 0 wedged the project until it was removed from
  // disk. Whatever happens, the session this turn opens must reach a terminal
  // state before the turn ends.
  'Never end a turn with an edit session still open. Every session you begin must terminate: call',
  'review_edit_session when the edit is ready, or discard_edit_session if you are abandoning the',
  'work, erroring out, or stopping for any other reason. An abandoned drafting session blocks the',
  'project for every future client and can only be discarded by the session that created it, so',
  'leaving one open is never recoverable — discard it before you report a failure.',
  // Live-project tools (import_media, finalize_uploaded_asset, download_media,
  // auto_grade, render/export) mutate stored project state, and a stored-project
  // change invalidates any open draft by design. Sequencing them first avoids
  // losing draft work to a stale binding.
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

/** The allow-listed environment every Claude Code child gets (turns and the model query). */
export function childEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const name of CHILD_ENV_NAMES) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  // Prefix match rather than a name list: the CLI adds auth settings between
  // releases, and a name list silently drops them (see CHILD_ENV_PREFIXES).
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

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

interface PendingToolUse {
  readonly name: string;
  readonly args: unknown;
}

/** Translates one parsed stream-json line into zero or more display events. Exported for verify tests. */
export function translateClaudeCodeLine(
  line: Record<string, unknown>,
  pendingTools: Map<string, PendingToolUse>,
): ClaudeCodeTurnStreamEvent[] {
  const events: ClaudeCodeTurnStreamEvent[] = [];
  const type = line.type;
  if (type === 'system' && line.subtype === 'init') {
    const sessionId = line.session_id;
    if (typeof sessionId === 'string' && sessionId) events.push({ type: 'session', sessionId });
    return events;
  }
  if (type === 'assistant') {
    const message = record(line.message);
    // One `assistant` line is one complete message (the CLI's own aggregate),
    // so the first chunk of each kind opens a new display paragraph.
    let startsText = true;
    let startsThinking = true;
    for (const block of array(message?.content)) {
      const b = record(block);
      if (!b) continue;
      if (b.type === 'thinking' && typeof b.thinking === 'string' && b.thinking) {
        events.push({
          type: 'thinking-delta',
          delta: b.thinking,
          ...(startsThinking ? { startsMessage: true as const } : {}),
        });
        startsThinking = false;
      } else if (b.type === 'text' && typeof b.text === 'string' && b.text) {
        events.push({
          type: 'text-delta',
          delta: b.text,
          ...(startsText ? { startsMessage: true as const } : {}),
        });
        startsText = false;
      } else if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') {
        pendingTools.set(b.id, { name: b.name, args: b.input });
        events.push({ type: 'tool-start', callId: b.id, name: b.name, args: b.input });
      }
    }
    return events;
  }
  if (type === 'user') {
    const message = record(line.message);
    for (const block of array(message?.content)) {
      const b = record(block);
      if (!b || b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      const pending = pendingTools.get(b.tool_use_id);
      pendingTools.delete(b.tool_use_id);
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
      const message = typeof line.result === 'string' && line.result
        ? line.result
        : 'Claude Code turn failed.';
      events.push({ type: 'error', message });
    }
    events.push({ type: 'done' });
    return events;
  }
  return events;
}

/** The private MCP config this turn hands the CLI. Exported for verify tests. */
export function claudeCodeMcpConfig(
  mcpUrl: string,
  mcpToken: string,
  approvalMode?: 'manual' | 'auto',
): Record<string, unknown> {
  return {
    mcpServers: {
      [MCP_SERVER_NAME]: {
        type: 'http',
        url: mcpUrl,
        // Wait for the editor's startup tools. Per-tool alwaysLoad:false hints
        // keep the rest discoverable on CLI >=2.1.285; older clients that do
        // not support those hints safely retain full upfront loading.
        alwaysLoad: true,
        headers: {
          Authorization: `Bearer ${mcpToken}`,
          'x-openchatcut-mcp-client': 'claude-code-builtin',
          'x-openchatcut-tool-exposure': 'claude-code',
          // Auto-apply is a property of the run, not a choice the model makes:
          // the server overrides begin_edit_session's approvalMode with this.
          // See server/external-agent/builtin-approval-mode.ts.
          ...(approvalMode ? { 'x-openchatcut-approval-mode': approvalMode } : {}),
        },
      },
    },
  };
}

async function withTempMcpConfig<T>(
  mcpUrl: string,
  mcpToken: string,
  approvalMode: 'manual' | 'auto' | undefined,
  run: (path: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'occ-claude-code-'));
  const path = join(dir, `mcp-${randomUUID()}.json`);
  await writeFile(path, JSON.stringify(claudeCodeMcpConfig(mcpUrl, mcpToken, approvalMode)), 'utf8');
  try {
    return await run(path);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Terminates the spawned CLI and everything it started. On Windows the process
 * is a .cmd shim run through cmd.exe (see command.ts), so `child.kill()` stops
 * cmd.exe and leaves the CLI itself running as a grandchild, free to keep
 * editing the project after the user pressed Stop. `taskkill /T` walks the tree;
 * the plain signal is used everywhere else.
 */
function killTurnTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    const { error, status } = spawnSync(
      'taskkill',
      ['/pid', String(child.pid), '/T', '/F'],
      { windowsHide: true, stdio: 'ignore' },
    );
    if (!error && status === 0) return;
  }
  child.kill();
}

/**
 * Runs one `claude -p` turn as a fresh subprocess, streaming translated
 * display events. Tool execution happens inside the CLI itself via the MCP
 * server it's given — OpenChatCut never intercepts or settles tool calls.
 */
export async function runClaudeCodeTurn(
  claudePath: string,
  request: ClaudeCodeTurnRequest,
  mcpUrl: string,
  mcpToken: string,
  emit: (event: ClaudeCodeTurnStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  await withTempMcpConfig(mcpUrl, mcpToken, request.approvalMode, async (mcpConfigPath) => {
    const systemPrompt = request.system ? `${RUNTIME_RULES}\n\n${request.system}` : RUNTIME_RULES;
    // The system prompt goes in a file, never on the command line. OpenChatCut's
    // agent system prompt runs to tens of KB, and Windows caps a command line at
    // ~32 KB total: passing it inline as --append-system-prompt overflows that
    // and spawn fails with ENAMETOOLONG. --append-system-prompt-file is verified
    // equivalent (same behavior as the inline flag). It lives in the same temp
    // dir as the MCP config so the existing cleanup removes both.
    const systemPromptPath = join(dirname(mcpConfigPath), `system-${randomUUID()}.txt`);
    await writeFile(systemPromptPath, systemPrompt, 'utf8');
    const args = [
      '-p', request.prompt,
      '--output-format', 'stream-json',
      '--include-partial-messages',
      '--verbose',
      '--mcp-config', mcpConfigPath,
      '--strict-mcp-config',
      '--allowedTools', ALLOWED_TOOLS,
      '--disallowedTools', DENIED_TOOLS,
      // Restricted mode ignores the user's own ~/.claude settings and hooks,
      // confines the file tools to the working directory and refuses
      // bypassPermissions (verified against 2.1.263), so the permission mode is
      // left at its default and the allow rule above is what pre-approves the
      // editor's MCP tools. `--permission-prompts none` fails closed for anything
      // that would otherwise ask a human: nobody can answer a -p turn, so those
      // calls are denied instead of hanging.
      '--restricted',
      '--permission-prompts', 'none',
      '--append-system-prompt-file', systemPromptPath,
    ];
    if (request.model) args.push('--model', request.model);
    if (request.sessionId) args.push('--resume', request.sessionId);
    const command = claudeCodeCommand(claudePath, args);
    const child = spawn(command.executable, command.args, {
      env: childEnvironment(),
      // Restricted mode scopes the CLI's file tools to its working directory.
      // Point that at the same throwaway directory as the MCP config (removed in
      // the finally below) instead of inheriting the app's checkout, where the
      // CLI would otherwise also auto-load AGENTS.md/CLAUDE.md.
      cwd: dirname(mcpConfigPath),
      windowsHide: true,
      windowsVerbatimArguments: command.windowsVerbatimArguments,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const pendingTools = new Map<string, PendingToolUse>();
    let sawResult = false;
    let stderrTail = '';
    // Subscribed before the read loop, not after it. The abort path below can end
    // the loop while the child never reports 'exit' (see onAbort), and a listener
    // attached after the loop would then wait for an event that already fired.
    const { promise: exitPromise, resolve: resolveExit } = Promise.withResolvers<number | null>();
    child.once('exit', (code) => resolveExit(code));
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const onAbort = () => {
      // Killing the child alone does not end the read below on Windows: command.ts
      // spawns a .cmd through cmd.exe, so the CLI is a grandchild that survives
      // child.kill() and keeps the stdout write end open, and no EOF ever arrives.
      // Stop this side of the pipes first so the loop terminates.
      rl.close();
      child.stdout.destroy();
      child.stderr.destroy();
      killTurnTree(child);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4000);
    });
    try {
      for await (const rawLine of rl) {
        const line = rawLine.trim();
        if (!line) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          continue;
        }
        const record_ = record(parsed);
        if (!record_) continue;
        if (record_.type === 'result') sawResult = true;
        for (const event of translateClaudeCodeLine(record_, pendingTools)) emit(event);
      }
      const exitCode = child.exitCode ?? (await exitPromise);
      if (!sawResult) {
        if (signal.aborted) {
          // Aborted before completion — no terminal event needed, the caller already knows.
        } else {
          const message = stderrTail.trim() || `Claude Code CLI exited with code ${exitCode ?? 'unknown'}.`;
          emit({ type: 'error', message });
          emit({ type: 'done' });
        }
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
      rl.close();
      // Release this side of the pipes even when the turn ended normally: a live
      // grandchild would otherwise keep a readable handle in the event loop.
      child.stdout.destroy();
      child.stderr.destroy();
      if (!child.killed) child.kill();
    }
  });
}
