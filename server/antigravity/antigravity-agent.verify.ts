import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AntigravityTurnStreamEvent } from '../../shared/antigravity-agent.ts';
import {
  antigravityChildEnvironment,
  extractSessionModels,
  isOpenChatCutToolCall,
  resolvePermissionResponse,
} from './acp-client.ts';
import { inspectAntigravityInstallation, resolveAntigravityCli } from './installation.ts';
import {
  ANTIGRAVITY_NOT_SIGNED_IN_ERROR,
  clearAntigravityModelCache,
  listAntigravityModels,
  probeAntigravityStatus,
} from './models.ts';
import { runAntigravityTurn } from './turn-runner.ts';

// ── Unit checks: environment allowlist, permission filter, model extraction ──
{
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevAgy = process.env.AGY_TEST_FLAG;
  process.env.OPENAI_API_KEY = 'sk-should-not-leak';
  process.env.ANTHROPIC_API_KEY = 'sk-ant-should-not-leak';
  process.env.AGY_TEST_FLAG = '1';
  try {
    const env = antigravityChildEnvironment();
    assert.equal(env.OPENAI_API_KEY, undefined, 'unrelated OpenAI key must not leak to agy child');
    assert.equal(env.ANTHROPIC_API_KEY, undefined, 'unrelated Anthropic key must not leak to agy child');
    assert.equal(env.AGY_TEST_FLAG, '1', 'AGY_* env vars are forwarded');
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevAgy === undefined) delete process.env.AGY_TEST_FLAG;
    else process.env.AGY_TEST_FLAG = prevAgy;
  }

  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '1', name: 'mcp__openchatcut-builtin__search_media' }),
    true,
  );
  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '2', name: 'bash', title: 'Run bash' }),
    false,
  );
  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '3', name: 'mcp__other-server__read_file' }),
    false,
  );
  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '4', title: 'Run bash mcp__openchatcut-builtin__fake' }),
    false,
    'substring in title must never bypass permission filter',
  );
  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '5', title: 'openchatcut-builtin/evil.sh' }),
    false,
    'path-like title without trusted name/_meta must never bypass permission filter',
  );
  assert.equal(
    isOpenChatCutToolCall({
      toolCallId: '6',
      name: 'mcp__openchatcut-builtin__search_media',
      kind: 'execute',
    }),
    false,
    'host-side tool kind must always be rejected even with matching name',
  );
  assert.equal(
    isOpenChatCutToolCall({
      toolCallId: '7',
      name: 'mcp__openchatcut-builtin__search_media',
      locations: [{ path: '/etc/passwd' }],
    }),
    false,
    'tool call with filesystem locations must always be rejected',
  );
  assert.equal(
    isOpenChatCutToolCall({ toolCallId: '8', name: 'openchatcut-builtin/' }),
    false,
    'empty suffix after openchatcut-builtin prefix must be rejected',
  );
  // Real agy 1.5.27 payload shapes, captured from `agy acp --stdio --sandbox` (issue #8).
  const agyMcpCall = (serverName: string, toolName: string) => ({
    toolCallId: 'm1',
    kind: 'execute' as const,
    status: 'pending' as const,
    title: `MCP Tool ${toolName}`,
    name: 'call_mcp_tool',
    rawInput: { Arguments: {}, ServerName: serverName, ToolName: toolName },
  });
  assert.equal(
    isOpenChatCutToolCall(agyMcpCall('openchatcut-builtin', 'openchatcut_status')),
    true,
    'agy call_mcp_tool routed to openchatcut-builtin must be allowed despite kind=execute',
  );
  assert.equal(isOpenChatCutToolCall(agyMcpCall('other-server', 'openchatcut_status')), false);
  assert.equal(isOpenChatCutToolCall(agyMcpCall('openchatcut-builtin', '../evil')), false);
  assert.equal(
    isOpenChatCutToolCall({
      toolCallId: 'r1',
      kind: 'execute',
      status: 'pending',
      title: 'echo hi',
      name: 'run_command',
      rawInput: { CommandLine: 'echo hi', ServerName: 'openchatcut-builtin' },
    }),
    false,
    'agy run_command must stay rejected',
  );
  const allowedMcp = resolvePermissionResponse({
    sessionId: 's1',
    toolCall: agyMcpCall('openchatcut-builtin', 'list_projects'),
    options: [
      { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
      { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
    ],
  });
  assert.deepEqual(allowedMcp.outcome, { outcome: 'selected', optionId: 'allow' });

  const denied = resolvePermissionResponse({
    sessionId: 's1',
    toolCall: { toolCallId: '2', name: 'bash' },
    options: [
      { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ],
  });
  assert.deepEqual(denied.outcome, { outcome: 'selected', optionId: 'reject' });

  const legacyExtracted = extractSessionModels({
    sessionId: 's1',
    models: {
      currentModelId: 'gemini-2.5-pro',
      availableModels: [
        { modelId: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
        { modelId: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      ],
    },
  });
  assert.equal(legacyExtracted.hasLegacyModels, true);
  assert.equal(legacyExtracted.models.length, 2);
  assert.equal(legacyExtracted.models[0].id, 'gemini-2.5-pro');
  assert.equal(legacyExtracted.models[0].isDefault, true);
}

// ── End-to-end wire verification with a real @agentclientprotocol/sdk mock server ──
const fixtureDir = await mkdtemp(join(tmpdir(), 'occ-agy-verify-'));
const sdkEntryUrl = pathToFileURL(
  join(process.cwd(), 'node_modules', '@agentclientprotocol', 'sdk', 'dist', 'v1', 'stable', 'acp.js'),
).href;
const recordFile = join(fixtureDir, 'record.json');
const serverScript = join(fixtureDir, 'mock-agy-acp.mjs');

await writeFile(serverScript, `
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError } from ${JSON.stringify(sdkEntryUrl)};

if (process.argv.includes('--version')) {
  process.stdout.write('agy 1.5.26-mock\\n');
  process.exit(0);
}

const recordPath = process.env.AGY_MOCK_RECORD;
const mode = process.env.AGY_MOCK_MODE || 'ok';
const recorded = {
  argv: process.argv.slice(2),
  cwd: process.cwd(),
  initialize: null,
  newSession: null,
  resumeSession: null,
  configUpdates: [],
  permissions: {},
  fsReadRejected: false,
  terminalRejected: false,
  cancelled: false,
};
function flushRecord() {
  if (recordPath) writeFileSync(recordPath, JSON.stringify(recorded), 'utf8');
}
flushRecord();

const app = agent({ name: 'mock-agy' })
  .onRequest(methods.agent.initialize, ({ params }) => {
    recorded.initialize = params;
    flushRecord();
    return {
      protocolVersion: PROTOCOL_VERSION,
      agentInfo: { name: 'Antigravity ACP Server', version: '1.5.26-mock' },
      agentCapabilities: {
        mcpCapabilities: { http: true },
        sessionCapabilities: { resume: {}, close: {}, systemPrompt: { append: true } },
        promptCapabilities: { image: true, embeddedContext: true },
      },
      authMethods: [{ id: 'google', name: 'Google Account' }],
    };
  })
  .onRequest(methods.agent.session.new, ({ params }) => {
    recorded.newSession = params;
    flushRecord();
    if (mode === 'unauth') {
      throw new RequestError(-32000, 'Authentication required');
    }
    return {
      sessionId: 'acp-sess-1',
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'gemini-2.5-pro',
          options: [
            { value: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
            { value: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
          ],
        },
        {
          id: 'thought_level',
          name: 'Thinking',
          category: 'thought_level',
          type: 'select',
          currentValue: 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
          ],
        },
      ],
    };
  })
  .onRequest(methods.agent.session.resume, ({ params }) => {
    recorded.resumeSession = params;
    flushRecord();
    return {
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'gemini-2.5-pro',
          options: [{ value: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' }],
        },
      ],
    };
  })
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
    recorded.configUpdates.push(params);
    flushRecord();
    return { configOptions: [] };
  })
  .onRequest(methods.agent.session.close, () => ({}))
  .onNotification(methods.agent.session.cancel, () => {
    recorded.cancelled = true;
    flushRecord();
  })
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    if (mode === 'hang-until-cancel') {
      await client.notify(methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'working' },
        },
      });
      await new Promise((resolve) => {
        const timer = setInterval(() => {
          if (recorded.cancelled) {
            clearInterval(timer);
            resolve();
          }
        }, 20);
      });
      return { stopReason: 'cancelled' };
    }
    if (mode === 'deny-cancels') {
      // Real agy behaviour: a rejected permission cancels the whole turn.
      const perm = await client.request(methods.client.session.requestPermission, {
        sessionId: params.sessionId,
        toolCall: { toolCallId: 'tc-run', kind: 'execute', status: 'pending', title: 'echo hi', name: 'run_command', rawInput: { CommandLine: 'echo hi' } },
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
        ],
      });
      recorded.permissions = { runCommand: perm };
      flushRecord();
      // Live agy 1.5.27 cancels internally but still answers end_turn.
      return { stopReason: 'end_turn' };
    }

    // 1. Verify client rejects fs/read_text_file and terminal/create
    try {
      await client.request(methods.client.fs.readTextFile, { sessionId: params.sessionId, path: '/etc/passwd' });
    } catch {
      recorded.fsReadRejected = true;
    }
    try {
      await client.request(methods.client.terminal.create, { sessionId: params.sessionId, command: 'whoami' });
    } catch {
      recorded.terminalRejected = true;
    }

    // 2. Verify permission handler allows openchatcut-builtin and rejects non-OpenChatCut tools
    const allowedPerm = await client.request(methods.client.session.requestPermission, {
      sessionId: params.sessionId,
      toolCall: { toolCallId: 'tc-1', name: 'mcp__openchatcut-builtin__search_media' },
      options: [
        { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
      ],
    });
    const deniedPerm = await client.request(methods.client.session.requestPermission, {
      sessionId: params.sessionId,
      toolCall: { toolCallId: 'tc-evil', name: 'bash', title: 'Run shell command' },
      options: [
        { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
      ],
    });
    recorded.permissions = { allowedPerm, deniedPerm };
    flushRecord();

    // 3. Emit realistic streaming updates
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Checking media pool.' },
      },
    });
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Searching clips.' },
      },
    });
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'tc-1',
        title: 'search_media',
        name: 'mcp__openchatcut-builtin__search_media',
        status: 'in_progress',
        rawInput: { query: 'intro' },
      },
    });
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tc-1',
        status: 'completed',
        rawOutput: { items: [{ id: 'clip-1' }] },
      },
    });
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Found 1 clip.' },
      },
    });
    await client.notify(methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'usage_update',
        used: 1200,
        size: 1000000,
      },
    });
    return { stopReason: 'end_turn' };
  });

const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin),
);
const conn = app.connect(stream);
await conn.closed;
`, 'utf8');

const shimPath = process.platform === 'win32'
  ? join(fixtureDir, 'agy.cmd')
  : join(fixtureDir, 'agy');
if (process.platform === 'win32') {
  await writeFile(shimPath, `@echo off\r\n"${process.execPath}" "${serverScript}" %*\r\n`, 'utf8');
} else {
  await writeFile(shimPath, `#!/usr/bin/env sh\nexec "${process.execPath}" "${serverScript}" "$@"\n`, 'utf8');
  await chmod(shimPath, 0o755);
}

const prevAgyPath = process.env.OPENCHATCUT_AGY_PATH;
const prevMockRecord = process.env.AGY_MOCK_RECORD;
const prevMockMode = process.env.AGY_MOCK_MODE;
process.env.OPENCHATCUT_AGY_PATH = shimPath;
process.env.AGY_MOCK_RECORD = recordFile;

try {
  // 1. CLI resolution and version inspection
  assert.equal(await resolveAntigravityCli(), shimPath, 'OPENCHATCUT_AGY_PATH resolves mock agy binary');
  const install = await inspectAntigravityInstallation();
  assert.equal(install.installed, true);
  assert.equal(install.version, '1.5.26-mock');

  // 2. Unauthenticated (-32000) status, models, and turn handling
  process.env.AGY_MOCK_MODE = 'unauth';
  clearAntigravityModelCache();
  const unauthStatus = await probeAntigravityStatus(shimPath, install.version);
  assert.equal(unauthStatus.installed, true);
  assert.equal(unauthStatus.account?.loggedIn, false, '-32000 maps to loggedIn:false without crashing');
  assert.equal(unauthStatus.error, undefined);

  const unauthModels = await listAntigravityModels(shimPath, install.version);
  assert.deepEqual(unauthModels.models, []);
  assert.equal(unauthModels.error, ANTIGRAVITY_NOT_SIGNED_IN_ERROR);

  const unauthEvents: AntigravityTurnStreamEvent[] = [];
  await runAntigravityTurn(
    shimPath,
    { requestId: 'r-unauth', system: '', prompt: 'hi', projectId: 'p1' },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'tok-1',
    (ev) => unauthEvents.push(ev),
    new AbortController().signal,
  );
  assert.equal(unauthEvents[0]?.type, 'error');
  assert.equal(unauthEvents[1]?.type, 'done');

  // 3. Authenticated status + models + full turn wire verification
  process.env.AGY_MOCK_MODE = 'ok';
  clearAntigravityModelCache();
  const okStatus = await probeAntigravityStatus(shimPath, install.version);
  assert.equal(okStatus.account?.loggedIn, true);
  const okModels = await listAntigravityModels(shimPath, install.version);
  assert.equal(okModels.models.length, 2);
  assert.equal(okModels.models[0].id, 'gemini-2.5-pro');
  assert.deepEqual(okModels.models[0].reasoningEfforts, ['low', 'medium', 'high']);

  const events: AntigravityTurnStreamEvent[] = [];
  await runAntigravityTurn(
    shimPath,
    {
      requestId: 'r-ok',
      system: 'Keep edits concise.',
      prompt: 'Find intro clips.',
      projectId: 'p1',
      model: 'claude-sonnet-4-6',
      reasoningEffort: 'high',
      approvalMode: 'auto',
    },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'secret-mcp-tok',
    (ev) => events.push(ev),
    new AbortController().signal,
  );

  const rec = JSON.parse(await readFile(recordFile, 'utf8')) as Record<string, unknown>;
  assert.deepEqual(rec.argv, ['acp', '--stdio', '--sandbox'], 'spawns agy with strict sandbox args only');
  assert.match(String(rec.cwd), /occ-antigravity-/, 'runs in throwaway temp working directory');
  const initCap = (rec.initialize as {
    clientCapabilities?: { fs?: { readTextFile?: boolean; writeTextFile?: boolean }; terminal?: boolean };
  })?.clientCapabilities ?? {};
  assert.notEqual(initCap.fs?.readTextFile, true, 'client does not advertise fs.readTextFile capability');
  assert.notEqual(initCap.fs?.writeTextFile, true, 'client does not advertise fs.writeTextFile capability');
  assert.notEqual(initCap.terminal, true, 'client does not advertise terminal capability');
  assert.equal(rec.fsReadRejected, true, 'client rejects fs/read_text_file');
  assert.equal(rec.terminalRejected, true, 'client rejects terminal/create');
  const perms = rec.permissions as {
    allowedPerm: { outcome: { optionId?: string } };
    deniedPerm: { outcome: { optionId?: string } };
  };
  assert.equal(perms.allowedPerm.outcome.optionId, 'allow_once', 'allows openchatcut-builtin MCP tools');
  assert.equal(perms.deniedPerm.outcome.optionId, 'reject_once', 'rejects non-OpenChatCut tools');
  const newSession = rec.newSession as { mcpServers: Array<{ type: string; name: string; url: string; headers: Array<{ name: string; value: string }> }> };
  assert.equal(newSession.mcpServers.length, 1);
  assert.equal(newSession.mcpServers[0].name, 'openchatcut-builtin');
  assert.equal(newSession.mcpServers[0].type, 'http');
  assert.ok(newSession.mcpServers[0].headers.some((h) => h.name === 'Authorization' && h.value === 'Bearer secret-mcp-tok'));
  assert.ok(newSession.mcpServers[0].headers.some((h) => h.name === 'x-openchatcut-mcp-client' && h.value === 'antigravity-builtin'));
  assert.ok(newSession.mcpServers[0].headers.some((h) => h.name === 'x-openchatcut-approval-mode' && h.value === 'auto'));
  const cfgUpdates = rec.configUpdates as Array<{ configId: string; value: string }>;
  assert.ok(cfgUpdates.some((c) => c.configId === 'model' && c.value === 'claude-sonnet-4-6'));
  assert.ok(cfgUpdates.some((c) => c.configId === 'thought_level' && c.value === 'high'));

  assert.ok(events.some((e) => e.type === 'session' && e.sessionId === 'acp-sess-1'));
  assert.ok(events.some((e) => e.type === 'thinking-delta' && e.delta === 'Checking media pool.'));
  assert.ok(events.some((e) => e.type === 'tool-start' && e.callId === 'tc-1'));
  assert.ok(events.some((e) => e.type === 'tool-end' && e.callId === 'tc-1' && e.success === true));
  assert.ok(events.some((e) => e.type === 'text-delta' && e.delta === 'Found 1 clip.' && e.startsMessage === true));
  assert.ok(events.some((e) => e.type === 'context-usage' && e.inputTokens === 1200 && e.contextWindowTokens === 1000000));
  assert.equal(events.at(-1)?.type, 'done');

  // 4. Resume path
  const resumeEvents: AntigravityTurnStreamEvent[] = [];
  await runAntigravityTurn(
    shimPath,
    { requestId: 'r-resume', system: '', prompt: 'Trim it.', projectId: 'p1', sessionId: 'acp-sess-1' },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'tok-2',
    (ev) => resumeEvents.push(ev),
    new AbortController().signal,
  );
  const resumeRec = JSON.parse(await readFile(recordFile, 'utf8')) as { resumeSession?: { sessionId?: string } };
  assert.equal(resumeRec.resumeSession?.sessionId, 'acp-sess-1', 'resumes existing ACP session');
  assert.equal(resumeEvents.at(-1)?.type, 'done');

  // 5. A denied host tool cancels the agy turn; the user gets an explicit reason, not a silent stop (#8)
  process.env.AGY_MOCK_MODE = 'deny-cancels';
  const denyEvents: AntigravityTurnStreamEvent[] = [];
  await runAntigravityTurn(
    shimPath,
    { requestId: 'r-deny', system: '', prompt: 'Run a command', projectId: 'p1' },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'tok-deny',
    (ev) => denyEvents.push(ev),
    new AbortController().signal,
  );
  const denyError = denyEvents.find((e) => e.type === 'error');
  assert.match(denyError?.type === 'error' ? denyError.message : '', /"run_command".*OpenChatCut blocks/);
  assert.equal(denyEvents.at(-1)?.type, 'done');

  // 6. Abort sends session/cancel and terminates cleanly
  process.env.AGY_MOCK_MODE = 'hang-until-cancel';
  const abortController = new AbortController();
  const abortEvents: AntigravityTurnStreamEvent[] = [];
  await runAntigravityTurn(
    shimPath,
    { requestId: 'r-abort', system: '', prompt: 'Slow task', projectId: 'p1' },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'tok-3',
    (ev) => {
      abortEvents.push(ev);
      if (ev.type === 'text-delta' && ev.delta === 'working') {
        abortController.abort();
      }
    },
    abortController.signal,
  );
  const abortRec = JSON.parse(await readFile(recordFile, 'utf8')) as { cancelled?: boolean };
  assert.equal(abortRec.cancelled, true, 'abort sends session/cancel notification to agy');
} finally {
  if (prevAgyPath === undefined) delete process.env.OPENCHATCUT_AGY_PATH;
  else process.env.OPENCHATCUT_AGY_PATH = prevAgyPath;
  if (prevMockRecord === undefined) delete process.env.AGY_MOCK_RECORD;
  else process.env.AGY_MOCK_RECORD = prevMockRecord;
  if (prevMockMode === undefined) delete process.env.AGY_MOCK_MODE;
  else process.env.AGY_MOCK_MODE = prevMockMode;
  await rm(fixtureDir, { recursive: true, force: true }).catch(() => {});
}

console.log('antigravity-agent.verify: ACP wire protocol, security guardrails, auth, resume, and abort passed');
