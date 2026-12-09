import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import type { ModelInfo, Options, Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeCodeTurnStreamEvent } from '../../shared/claude-code-agent.ts';
import { claudeCodeCommand } from './command.ts';
import {
  inspectClaudeCodeInstallation,
  isSupportedClaudeCodeVersion,
  MINIMUM_CLAUDE_CODE_VERSION,
} from './installation.ts';
import {
  clearClaudeCodeModelCache,
  FALLBACK_CLAUDE_CODE_MODELS,
  listClaudeCodeModels,
  parseClaudeCodeModels,
  requestClaudeCodeModels,
} from './models.ts';
import {
  ALLOWED_TOOLS,
  childEnvironment,
  claudeCodeCanUseTool,
  createClaudeCodeStreamState,
  MCP_SERVER_NAME,
  runClaudeCodeTurn,
  translateClaudeCodeMessage,
} from './turn-runner.ts';

// -- version parsing / support gate -----------------------------------------
assert.equal(isSupportedClaudeCodeVersion(MINIMUM_CLAUDE_CODE_VERSION), true);
assert.equal(isSupportedClaudeCodeVersion('1.9.9'), false, 'below the floor is unsupported');
assert.equal(isSupportedClaudeCodeVersion('2.1.325'), false, 'one build below the SDK floor is unsupported');
assert.equal(isSupportedClaudeCodeVersion('2.1.326'), true, 'the SDK minimum version is supported');
assert.equal(isSupportedClaudeCodeVersion('2.2.0'), true, 'newer versions stay supported');
assert.equal(isSupportedClaudeCodeVersion(null), false);

// -- bundled SDK binary detection -------------------------------------------
{
  const install = await inspectClaudeCodeInstallation();
  assert.equal(install.installed, true, 'SDK bundled binary or local CLI is detected as installed');
  assert.equal(install.supported, true, 'installed binary meets minimum supported version');
  assert.ok(install.version, 'version is reported');
}

// -- Windows command-escaping safety (mirrors server/codex/command.ts) ------
const windowsShim = claudeCodeCommand(
  'C:\\Program Files\\Anthropic&Co\\claude.cmd',
  ['--version', 'model=name&danger'],
  'win32',
);
assert.match(windowsShim.executable, /cmd\.exe$/i);
assert.equal(windowsShim.windowsVerbatimArguments, true);
assert.deepEqual(windowsShim.args.slice(0, 3), ['/d', '/s', '/c']);
assert.equal(windowsShim.args.length, 4, 'cmd.exe receives one escaped command after /c');
assert.match(windowsShim.args[3], /^"C:\\Program\^ Files\\Anthropic\^&Co\\claude\.cmd /);
assert.match(windowsShim.args[3], /\^"model=name\^&danger\^""$/);

const posixCommand = claudeCodeCommand('/usr/local/bin/claude', ['--version'], 'linux');
assert.deepEqual(posixCommand, { executable: '/usr/local/bin/claude', args: ['--version'] });

// -- childEnvironment allowlist ---------------------------------------------
{
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevClaude = process.env.CLAUDE_CODE_VERIFY_FLAG;
  process.env.OPENAI_API_KEY = 'sk-should-not-leak';
  process.env.GEMINI_API_KEY = 'gm-should-not-leak';
  process.env.CLAUDE_CODE_VERIFY_FLAG = '1';
  try {
    const env = childEnvironment();
    assert.equal(env.OPENAI_API_KEY, undefined, 'unrelated provider keys are stripped');
    assert.equal(env.GEMINI_API_KEY, undefined, 'unrelated provider keys are stripped');
    assert.equal(env.CLAUDE_CODE_VERIFY_FLAG, '1', 'CLAUDE_* vars are forwarded');
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevClaude === undefined) delete process.env.CLAUDE_CODE_VERIFY_FLAG;
    else process.env.CLAUDE_CODE_VERIFY_FLAG = prevClaude;
  }
}

// -- canUseTool defense-in-depth --------------------------------------------
{
  const ctx = { signal: new AbortController().signal, toolUseID: 'tu-1' };
  const allowed = await claudeCodeCanUseTool('mcp__openchatcut-builtin__get_project', { id: 'p1' }, ctx);
  assert.deepEqual(allowed, { behavior: 'allow', updatedInput: { id: 'p1' } });

  for (const denied of ['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'Agent', 'mcp__other__tool']) {
    const decision = await claudeCodeCanUseTool(denied, {}, ctx);
    assert.equal(decision?.behavior, 'deny', `${denied} must be denied by canUseTool`);
  }
}

// -- translateClaudeCodeMessage: standalone + partial streaming dedup -------
{
  const state = createClaudeCodeStreamState();
  const init = translateClaudeCodeMessage(
    { type: 'system', subtype: 'init', session_id: 'sess-1', mcp_servers: [{ name: MCP_SERVER_NAME, status: 'connected' }] },
    state,
  );
  assert.deepEqual(init, [{ type: 'session', sessionId: 'sess-1' }]);

  const assistantText = translateClaudeCodeMessage(
    { type: 'assistant', message: { content: [{ type: 'text', text: 'hello world' }] } },
    state,
  );
  assert.deepEqual(assistantText, [{ type: 'text-delta', delta: 'hello world', startsMessage: true }]);

  const assistantThinking = translateClaudeCodeMessage(
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'reasoning...' }] } },
    state,
  );
  assert.deepEqual(assistantThinking, [{ type: 'thinking-delta', delta: 'reasoning...', startsMessage: true }]);

  // Only the FIRST chunk of each kind opens a message inside one assistant frame.
  const multiBlock = translateClaudeCodeMessage(
    {
      type: 'assistant',
      message: {
        content: [
          { type: 'thinking', thinking: 'first thought' },
          { type: 'text', text: 'first half' },
          { type: 'thinking', thinking: 'second thought' },
          { type: 'text', text: ' second half' },
        ],
      },
    },
    state,
  );
  assert.deepEqual(multiBlock, [
    { type: 'thinking-delta', delta: 'first thought', startsMessage: true },
    { type: 'text-delta', delta: 'first half', startsMessage: true },
    { type: 'thinking-delta', delta: 'second thought' },
    { type: 'text-delta', delta: ' second half' },
  ]);

  // Partial stream_event deltas deduplicate the subsequent complete assistant frame.
  assert.deepEqual(translateClaudeCodeMessage({ type: 'stream_event', event: { type: 'message_start' } }, state), []);
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'step ' } } },
      state,
    ),
    [{ type: 'thinking-delta', delta: 'step ', startsMessage: true }],
  );
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'one' } } },
      state,
    ),
    [{ type: 'thinking-delta', delta: 'one' }],
  );
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'step one' }] } },
      state,
    ),
    [],
    'complete thinking block after partial thinking deltas is deduplicated',
  );
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } } },
      state,
    ),
    [{ type: 'text-delta', delta: 'Hello ', startsMessage: true }],
  );
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'editor' } } },
      state,
    ),
    [{ type: 'text-delta', delta: 'editor' }],
  );
  assert.deepEqual(
    translateClaudeCodeMessage(
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Hello editor' }] } },
      state,
    ),
    [],
    'complete text block after partial text deltas is deduplicated',
  );

  const toolUse = translateClaudeCodeMessage(
    {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'call-1', name: 'mcp__openchatcut-builtin__read_project', input: { a: 1 } }] },
    },
    state,
  );
  assert.deepEqual(toolUse, [{ type: 'tool-start', callId: 'call-1', name: 'mcp__openchatcut-builtin__read_project', args: { a: 1 } }]);
  assert.equal(state.pendingTools.has('call-1'), true);

  const toolResult = translateClaudeCodeMessage(
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'call-1', content: 'ok' }] } },
    state,
  );
  assert.deepEqual(toolResult, [{
    type: 'tool-end', callId: 'call-1', name: 'mcp__openchatcut-builtin__read_project', args: { a: 1 }, result: 'ok', success: true,
  }]);
  assert.equal(state.pendingTools.has('call-1'), false);

  const failedToolResult = translateClaudeCodeMessage(
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'call-2', content: 'boom', is_error: true }] } },
    state,
  );
  assert.deepEqual(failedToolResult, [{
    type: 'tool-end', callId: 'call-2', name: 'unknown', args: null, result: 'boom', success: false,
  }]);

  const success = translateClaudeCodeMessage(
    {
      type: 'result', subtype: 'success', result: 'done', is_error: false,
      modelUsage: { sonnet: { inputTokens: 10, outputTokens: 5, contextWindow: 200000, cacheReadInputTokens: 2 } },
    },
    state,
  );
  assert.deepEqual(success, [
    { type: 'context-usage', inputTokens: 10, contextWindowTokens: 200000, outputTokens: 5, cacheReadTokens: 2 },
    { type: 'done' },
  ]);

  const failureErrors = translateClaudeCodeMessage(
    { type: 'result', subtype: 'error_max_turns', is_error: true, errors: ['ran out of turns'] },
    state,
  );
  assert.deepEqual(failureErrors, [{ type: 'error', message: 'ran out of turns' }, { type: 'done' }]);
}

// -- parseClaudeCodeModels: SDK ModelInfo[] parsing -------------------------
const SDK_MODELS: ModelInfo[] = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)',
    description: 'Opus 5.5 · Best for everyday, complex tasks', supportedEffortLevels: ['low', 'high'] },
  { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'Opus' },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', description: 'Sonnet' },
  { value: 'fable', resolvedModel: 'claude-fable-5-1', displayName: 'Fable 5.1', description: 'Fable' },
  { value: 'claude-sonnet-5-5', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5 (pinned)', description: '' },
  { value: 'claude-haiku-4-5-20251001', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5', description: '' },
];
const PARSED_SDK_MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', isDefault: true },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', isDefault: false },
  { id: 'claude-fable-5-1', label: 'Fable 5.1', isDefault: false },
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', isDefault: false },
];
assert.deepEqual(parseClaudeCodeModels(SDK_MODELS), PARSED_SDK_MODELS);
assert.deepEqual(
  parseClaudeCodeModels([
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5' },
    { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5' },
    { value: 'default', resolvedModel: 'claude-sonnet-5-5', displayName: 'Default (recommended)' },
  ])?.map((model) => [model.id, model.isDefault]),
  [['claude-sonnet-5-5', true], ['claude-opus-5-5', false]],
);
assert.deepEqual(
  parseClaudeCodeModels([
    { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)',
      description: 'Opus 5.5 · Best for everyday, complex tasks' },
    { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5' },
  ]),
  [
    { id: 'claude-opus-5-5', label: 'Opus 5.5', isDefault: true },
    { id: 'claude-haiku-5-5', label: 'Haiku 5.5', isDefault: false },
  ],
);
assert.deepEqual(
  parseClaudeCodeModels([
    { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5' },
    { value: 'broken', displayName: 'No resolved model' },
    'not an object',
    { value: 'haiku', resolvedModel: 'claude-haiku-5-5' },
  ]),
  [
    { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', isDefault: true },
    { id: 'claude-haiku-5-5', label: 'claude-haiku-5-5', isDefault: false },
  ],
);
assert.equal(parseClaudeCodeModels('nope'), null);
assert.equal(parseClaudeCodeModels([{ value: 'x' }]), null);
assert.equal(parseClaudeCodeModels(null), null);

// -- runClaudeCodeTurn: SDK option contract, streaming & cleanup ------------
function makeFakeQuery(
  messages: readonly Record<string, unknown>[],
  hooks?: {
    onCall?: (params: { prompt: unknown; options?: Options }) => void;
    onClose?: () => void;
    throwAfter?: Error;
  },
) {
  return ((params: { prompt: unknown; options?: Options }) => {
    hooks?.onCall?.(params);
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      for (const message of messages) yield message as unknown as SDKMessage;
      if (hooks?.throwAfter) throw hooks.throwAfter;
    }
    const iter = gen() as Query;
    iter.close = () => { hooks?.onClose?.(); };
    return iter;
  }) as unknown as typeof import('@anthropic-ai/claude-agent-sdk').query;
}

{
  let capturedOptions: Options | undefined;
  let capturedPrompt: unknown;
  let closedCount = 0;
  let cwdExistedDuringTurn = false;
  const events: ClaudeCodeTurnStreamEvent[] = [];
  const hugeSystem = `OpenChatCut ${'x'.repeat(200_000)}`;

  await runClaudeCodeTurn(
    '/custom/claude',
    {
      requestId: 'req-1',
      system: hugeSystem,
      prompt: 'trim the clip',
      projectId: 'proj-1',
      model: 'claude-sonnet-5-5',
      sessionId: 'sess-prev',
      approvalMode: 'auto',
    },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'secret-token',
    (event) => events.push(event),
    new AbortController().signal,
    {
      query: makeFakeQuery(
        [
          { type: 'system', subtype: 'init', session_id: 'sdk-sess-1' },
          { type: 'stream_event', event: { type: 'message_start' } },
          { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } } },
          { type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } },
          {
            type: 'result', subtype: 'success', result: 'ok', is_error: false,
            modelUsage: { sonnet: { inputTokens: 3, outputTokens: 1, contextWindow: 200000 } },
          },
        ],
        {
          onCall: ({ prompt, options }) => {
            capturedPrompt = prompt;
            capturedOptions = options;
            cwdExistedDuringTurn = Boolean(options?.cwd && existsSync(options.cwd));
          },
          onClose: () => { closedCount += 1; },
        },
      ),
    },
  );

  assert.equal(capturedPrompt, 'trim the clip');
  assert.ok(capturedOptions, 'SDK options were passed');
  assert.equal(capturedOptions.pathToClaudeCodeExecutable, '/custom/claude');
  assert.equal(capturedOptions.strictMcpConfig, true);
  assert.deepEqual(capturedOptions.settingSources, []);
  assert.deepEqual(capturedOptions.tools, []);
  assert.deepEqual(capturedOptions.allowedTools, [ALLOWED_TOOLS]);
  assert.equal(capturedOptions.permissionMode, 'default');
  assert.equal(capturedOptions.includePartialMessages, true);
  assert.equal(capturedOptions.persistSession, true);
  assert.equal(capturedOptions.model, 'claude-sonnet-5-5');
  assert.equal(capturedOptions.resume, 'sess-prev');
  assert.equal(typeof capturedOptions.systemPrompt, 'string');
  assert.ok((capturedOptions.systemPrompt as string).includes(hugeSystem));
  for (const denied of ['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'Agent', 'Task']) {
    assert.ok(capturedOptions.disallowedTools?.includes(denied), `${denied} is in disallowedTools`);
  }
  const servers = capturedOptions.mcpServers as Record<string, { type: string; url: string; headers?: Record<string, string> }>;
  assert.deepEqual(Object.keys(servers), [MCP_SERVER_NAME]);
  assert.equal(servers[MCP_SERVER_NAME].type, 'http');
  assert.equal(servers[MCP_SERVER_NAME].url, 'http://127.0.0.1:5199/api/external-mcp/mcp');
  assert.equal(servers[MCP_SERVER_NAME].headers?.Authorization, 'Bearer secret-token');
  assert.equal(servers[MCP_SERVER_NAME].headers?.['x-openchatcut-mcp-client'], 'claude-code-builtin');
  assert.equal(servers[MCP_SERVER_NAME].headers?.['x-openchatcut-approval-mode'], 'auto');
  assert.equal(cwdExistedDuringTurn, true, 'throwaway temp cwd exists during turn');
  assert.ok(capturedOptions.cwd?.split(/[\\/]/).pop()?.startsWith('occ-claude-code-'));
  assert.equal(existsSync(capturedOptions.cwd!), false, 'throwaway temp cwd is removed after turn');
  assert.equal(closedCount, 1, 'query.close() is called once in finally');
  assert.deepEqual(events, [
    { type: 'session', sessionId: 'sdk-sess-1' },
    { type: 'text-delta', delta: 'ok', startsMessage: true },
    { type: 'context-usage', inputTokens: 3, contextWindowTokens: 200000, outputTokens: 1, cacheReadTokens: undefined },
    { type: 'done' },
  ]);
}

// Error path: stderr / thrown error without a result message emits error + done.
{
  const events: ClaudeCodeTurnStreamEvent[] = [];
  await runClaudeCodeTurn(
    null,
    { requestId: 'req-err', system: 'sys', prompt: 'fail', projectId: 'proj-1' },
    'http://127.0.0.1:5199/api/external-mcp/mcp',
    'tok',
    (event) => events.push(event),
    new AbortController().signal,
    {
      query: makeFakeQuery([], {
        onCall: ({ options }) => {
          assert.equal(options?.pathToClaudeCodeExecutable, undefined);
          options?.stderr?.('fake sdk failure reason');
        },
        throwAfter: new Error('process exited'),
      }),
    },
  );
  assert.deepEqual(events, [
    { type: 'error', message: 'fake sdk failure reason' },
    { type: 'done' },
  ]);
}

// -- listClaudeCodeModels: SDK supportedModels, cache, dedup & fallback -----
{
  clearClaudeCodeModelCache();
  let launches = 0;
  let closed = 0;
  let lastCwd = '';
  let mode: 'ok' | 'hang' | 'crash' = 'ok';

  const fakeModelsQuery = ((params: { prompt: unknown; options?: Options }) => {
    launches += 1;
    lastCwd = params.options?.cwd ?? '';
    assert.deepEqual(params.options?.settingSources, []);
    assert.deepEqual(params.options?.tools, []);
    assert.equal(params.options?.persistSession, false);
    const handle = {
      supportedModels: async () => {
        if (mode === 'crash') throw new Error('sdk crashed');
        if (mode === 'hang') {
          await new Promise<void>(() => {});
        }
        return SDK_MODELS;
      },
      close: () => { closed += 1; },
    } as unknown as Query;
    return handle;
  }) as unknown as typeof import('@anthropic-ai/claude-agent-sdk').query;

  assert.deepEqual(await requestClaudeCodeModels('/fake/claude', 2_000, { query: fakeModelsQuery }), PARSED_SDK_MODELS);
  assert.equal(existsSync(lastCwd), false, 'models temp cwd is cleaned up');
  assert.ok(closed >= 1, 'models query handle is closed');

  launches = 0;
  const [first, second] = await Promise.all([
    listClaudeCodeModels('/fake/claude', '9.0.0', 2_000, { query: fakeModelsQuery }),
    listClaudeCodeModels('/fake/claude', '9.0.0', 2_000, { query: fakeModelsQuery }),
  ]);
  assert.deepEqual(first, { models: PARSED_SDK_MODELS });
  assert.deepEqual(second, first);
  assert.equal(launches, 1, 'concurrent callers share one SDK query');
  assert.deepEqual(await listClaudeCodeModels('/fake/claude', '9.0.0', 2_000, { query: fakeModelsQuery }), first);
  assert.equal(launches, 1, 'cached answer does not re-query');
  await listClaudeCodeModels('/fake/claude', '9.0.1', 2_000, { query: fakeModelsQuery });
  assert.equal(launches, 2, 'new version invalidates cache');

  mode = 'hang';
  await assert.rejects(requestClaudeCodeModels('/fake/claude', 150, { query: fakeModelsQuery }), /timed out/);
  assert.deepEqual(
    await listClaudeCodeModels('/fake/claude', 'hang', 150, { query: fakeModelsQuery }),
    { models: FALLBACK_CLAUDE_CODE_MODELS },
  );

  mode = 'crash';
  await assert.rejects(requestClaudeCodeModels('/fake/claude', 2_000, { query: fakeModelsQuery }), /sdk crashed/);
  assert.deepEqual(
    await listClaudeCodeModels('/fake/claude', 'crash', 2_000, { query: fakeModelsQuery }),
    { models: FALLBACK_CLAUDE_CODE_MODELS },
  );
}

process.stdout.write('claude-code-agent.verify.ts: ok\n');
