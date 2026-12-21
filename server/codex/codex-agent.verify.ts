import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { CodexTurnStreamEvent } from '../../shared/codex-agent.ts';
import { CODEX_DISABLED_FEATURES, CodexAppServerClient } from './app-server.ts';
import { codexCommand } from './command.ts';
import { CodexTurnManager } from './turn-manager.ts';
import { mapCodexModels, parseCodexTurnRequest } from '../plugins/codex-agent.ts';
import { KEY_NAMES, seedKeystore } from '../keystore.ts';

seedKeystore({
  ...Object.fromEntries(KEY_NAMES.map((name) => [name, ''])),
  CODEX_REASONING_EFFORT: 'high',
});
const turnBody = {
  requestId: 'reasoning-precedence',
  system: 'System',
  prompt: 'Prompt',
  projectId: 'project-1',
  tools: [],
};
assert.equal(parseCodexTurnRequest(turnBody).reasoningEffort, 'high',
  'legacy callers without an effort still use the saved setting');
assert.equal(parseCodexTurnRequest({ ...turnBody, reasoningEffort: null }).reasoningEffort, undefined,
  'an explicit model capability decision suppresses the saved effort');

const windowsShim = codexCommand(
  'C:\\Program Files\\Open&AI\\codex.cmd',
  ['--version', 'model=name&danger'],
  'win32',
);
assert.match(windowsShim.executable, /cmd\.exe$/i);
assert.equal(windowsShim.windowsVerbatimArguments, true);
assert.deepEqual(windowsShim.args.slice(0, 3), ['/d', '/s', '/c']);
assert.equal(windowsShim.args.length, 4, 'cmd.exe receives one escaped command after /c');
assert.match(windowsShim.args[3], /^"C:\\Program\^ Files\\Open\^&AI\\codex\.cmd /);
assert.match(windowsShim.args[3], /\^"model=name\^&danger\^""$/);

const FAKE_APP_SERVER = String.raw`
import { createInterface } from 'node:readline';


const requiredFeatureArgs = ${JSON.stringify(CODEX_DISABLED_FEATURES.map((feature) => `features.${feature}=false`))};
if (requiredFeatureArgs.some((arg) => !process.argv.includes(arg))) process.exit(71);
if (!process.argv.includes('features.code_mode_host=true')) process.exit(71);
const review = process.argv.find(arg => arg.startsWith('--review-'));
if (process.argv.includes('tools.view_image=false') === Boolean(review) || !process.argv.includes('web_search=disabled')) process.exit(71);
if (process.argv.includes('debug')) {
  if (process.argv.at(-1) !== 'models') process.exit(82);
  console.log(JSON.stringify({ models: [{ slug: 'gpt-5.4', supports_search_tool: true }] }));
  process.exit(0);
}
const media = process.argv.find(arg => arg.startsWith('--media-'));
const native = process.argv.includes('--native');
const lazy = process.argv.includes('--lazy');
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n');
let activeThread = '';
let activeTurn = '';

function toolRequest() {
  send({
    id: 'dynamic-1',
    method: 'item/tool/call',
    params: {
      threadId: activeThread,
      turnId: activeTurn,
      callId: 'call-1',
      tool: lazy ? 'openchatcut_tool' : native ? 'view_timeline_frames' : 'read_project',
      ...(native ? { namespace: 'openchatcut' } : {}),
      arguments: lazy ? { name: 'view_timeline_frames', arguments: { time: 4 } } : { section: 'timeline' },
    },
  });
}

function connectorRequest() {
  send({
    id: 'connector-1',
    method: 'item/tool/call',
    params: {
      threadId: activeThread,
      turnId: activeTurn,
      callId: 'connector-call-1',
      tool: native ? 'view_timeline_frames' : 'google_drive_search',
      namespace: 'unexpected',
      arguments: { query: 'private files' },
    },
  });
}

lines.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    if (process.env.OPENAI_API_KEY || process.env.CODEX_ACCESS_TOKEN) process.exit(72);
    send({ id: message.id, result: { serverInfo: { name: 'fake-codex' } } });
    return;
  }
  if (message.method === 'initialized') return;
  if (message.method === 'account/read') {
    send({ id: message.id, result: { account: { type: 'chatgpt', email: 'test@example.com', planType: 'pro' } } });
    return;
  }
  if (message.method === 'account/login/start') {
    const device = message.params.type === 'chatgptDeviceCode';
    const loginId = device ? 'login-2' : 'login-1';
    send({
      id: message.id,
      result: device
        ? { type: message.params.type, loginId, verificationUrl: 'https://auth.openai.com/device', userCode: 'ABCD-1234' }
        : { type: message.params.type, loginId, authUrl: 'https://auth.openai.com/test' },
    });
    if (!device) send({ method: 'account/login/completed', params: { loginId, success: true } });
    return;
  }
  if (message.method === 'account/login/cancel') {
    if (message.params.loginId !== 'login-2') process.exit(76);
    send({ id: message.id, result: {} });
    return;
  }
  if (message.method === 'test/hang') return;
  if (message.method === 'modelProvider/list') {
    send({ id: message.id, result: { defaultProviderId: (lazy || process.argv.includes('--custom')) ? 'custom' : 'openai' } });
    return;
  }
  if (message.method === 'model/list' && media) {
    if (media === '--media-unknown') {
      send({ id: message.id, error: { code: -32601, message: 'no model list' } });
      return;
    }
    const inputModalities = media === '--media-images' ? ['text', 'image'] : ['text', 'image', 'audio'];
    send({ id: message.id, result: { data: [{ id: 'runtime-model', inputModalities }] } });
    return;
  }
  if (review && message.method === 'thread/start') {
    const p = message.params;
    if (p.dynamicTools.length || p.environments.length || p.allowProviderModelFallback !== false ||
      p.config.tools || p.baseInstructions !== 'Inspect the frame') process.exit(93);
    activeThread = 'thread-review';
    send({ id: message.id, result: { thread: { id: activeThread },
      model: review === '--review-mismatch' ? 'other' : p.model } });
    return;
  }
  if (review && message.method === 'turn/start') {
    const items = message.params.input;
    if (items.length !== 2 || items[0].type !== 'image' || items[0].url !== 'data:image/jpeg;base64,/9j/2Q==' ||
      items[1].type !== 'text') process.exit(94);
    activeTurn = 'turn-review';
    send({ id: message.id, result: { turn: { id: activeTurn } } });
    if (review === '--review-rerouted') send({ method: 'model/rerouted', params: { threadId: activeThread, turnId: activeTurn } });
    send({ method: 'turn/completed', params: { threadId: activeThread, turn: { id: activeTurn, status: 'completed' } } });
    return;
  }
  if (media && message.method === 'thread/start') {
    const tool = message.params.dynamicTools.find(t => t.name === 'listen_media');
    const instructions = message.params.baseInstructions;
    const enabled = media === '--media-enabled' || media === '--media-mismatch';
    if (!!tool?.inputSchema.properties.fromSeconds !== enabled || instructions.includes('audio(line)') !== enabled) process.exit(90);
    activeThread = 'thread-media';
    const model = media === '--media-mismatch' ? 'rerouted' : 'runtime-model';
    send({ id: message.id, result: { thread: { id: activeThread }, model } });
    return;
  }
  if (media && message.method === 'turn/start') {
    activeTurn = 'turn-media';
    send({ id: message.id, result: { turn: { id: activeTurn } } });
    send({ id: 'media-call', method: 'item/tool/call', params: {
      threadId: activeThread, turnId: activeTurn, callId: 'listen', tool: 'listen_media',
      arguments: { assetId: 'clip', fromSeconds: 0, toSeconds: 2 },
    } });
    return;
  }
  if (message.id === 'media-call') {
    const { contentItems, success } = message.result;
    // Browser responses alone cannot supply or fabricate listen_media content.
    if (success || !contentItems[0]?.text?.includes('unavailable')) process.exit(92);
    send({ method: 'turn/completed', params: { threadId: activeThread, turn: { id: activeTurn, status: 'completed' } } });
    return;
  }
  if (message.method === 'thread/start') {
    const tools = message.params.dynamicTools;
    const deferred = tools.find(t => t.name === 'openchatcut');
    if (lazy && (!tools.some(t => t.name === 'openchatcut_tool')
      || tools.some(t => t.name === 'view_timeline_frames'))) process.exit(96);
    if (native) {
      if (!message.params.config.features.code_mode_tool_search || tools.some(t => t.name === 'ToolSearch')) process.exit(83);
      if (deferred?.type !== 'namespace' || deferred.tools.length !== 1
        || deferred.tools[0].name !== 'view_timeline_frames' || !deferred.tools[0].deferLoading) process.exit(84);
    } else if (deferred || tools.some(t => t.deferLoading) || !tools.some(t => t.name === 'ToolSearch')) process.exit(85);
    if (message.params.model !== 'gpt-5.4') process.exit(77);
    if (!message.params.dynamicTools?.some((tool) => tool.name === 'read_project')) process.exit(79);
    if (!message.params.baseInstructions?.includes('without changing the project')) process.exit(80);
    if (message.params.config?.features?.code_mode !== false
      || message.params.config?.features?.code_mode_host !== true
      || message.params.config?.features?.computer_use !== false
      || message.params.config?.features?.unified_exec !== false
      || message.params.config?.web_search !== 'disabled') process.exit(81);
    activeThread = 'thread-1';
    send({ id: message.id, result: { thread: { id: activeThread } } });
    return;
  }
  if (message.method === 'turn/start') {
    if (message.params.effort !== 'high') process.exit(78);
    activeTurn = 'turn-1';
    send({ id: message.id, result: { turn: { id: activeTurn } } });
    send({
      id: 'approval-1',
      method: 'item/commandExecution/requestApproval',
      params: { threadId: activeThread, turnId: activeTurn },
    });
    return;
  }
  if (message.id === 'approval-1') {
    if (message.result?.decision !== 'decline') process.exit(73);
    connectorRequest();
    return;
  }
  if (message.id === 'connector-1') {
    if (message.result?.success !== false) process.exit(75);
    if (lazy) {
      const probe = (id, args) => send({ id, method: 'item/tool/call', params: {
        threadId: activeThread, turnId: activeTurn, callId: id, tool: 'openchatcut_tool', arguments: args,
      }});
      probe('schema', { name: 'view_timeline_frames' });
      probe('denied', { name: 'nonexistent', arguments: {} });
      probe('reserved', { name: 'view_timeline_frames', arguments: { audioReadTicket: 'not-authorized' } });
      return;
    }
    toolRequest();
    return;
  }
  if (message.id === 'schema') {
    if (!message.result.success || JSON.parse(message.result.contentItems[0].text).name !== 'view_timeline_frames') process.exit(97);
    return;
  }
  if (message.id === 'denied' || message.id === 'reserved') {
    if (message.result.success) process.exit(98);
    if (message.id === 'reserved') toolRequest();
    return;
  }
  if (message.id === 'dynamic-1') {
    if (message.result?.success === false) return; // late call was rejected
    if (message.result?.success !== true) process.exit(74);
    send({
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: activeThread,
        turnId: activeTurn,
        tokenUsage: {
          total: {
            inputTokens: 321,
            cachedInputTokens: 200,
            outputTokens: 89,
            reasoningOutputTokens: 34,
            totalTokens: 410,
          },
          last: { inputTokens: 123, outputTokens: 18, totalTokens: 141 },
          modelContextWindow: 272000,
        },
      },
    });
    send({
      method: 'item/agentMessage/delta',
      params: { threadId: activeThread, turnId: activeTurn, delta: 'Tool confirmed.' },
    });
    send({
      method: 'turn/completed',
      params: { threadId: activeThread, turn: { id: activeTurn, status: 'completed' } },
    });
    // Simulate notifications already on the wire while the terminal thread
    // is still registered for cleanup. Neither may reach the editor.
    send({ method: 'item/agentMessage/delta', params: {
      threadId: activeThread, turnId: activeTurn, delta: 'stale response',
    } });
    toolRequest();
    return;
  }
  if (message.method === 'thread/delete' || message.method === 'turn/interrupt') {
    send({ id: message.id, result: {} });
    return;
  }
  send({ id: message.id, error: { code: -32601, message: 'unsupported' } });
});
`;

const directory = await mkdtemp(join(tmpdir(), 'openchatcut-codex-verify-'));
const scriptPath = join(directory, 'fake-app-server.mjs');
const previousOpenAiKey = process.env.OPENAI_API_KEY;
const previousAccessToken = process.env.CODEX_ACCESS_TOKEN;
process.env.OPENAI_API_KEY = 'must-not-reach-codex';
process.env.CODEX_ACCESS_TOKEN = 'must-not-reach-codex';
await writeFile(scriptPath, FAKE_APP_SERVER, 'utf8');

const client = new CodexAppServerClient(process.execPath, [scriptPath]);
assert.deepEqual(mapCodexModels({
  data: [{
    id: 'gpt-5.6-sol',
    displayName: 'GPT-5.6-Sol',
    isDefault: true,
    defaultReasoningEffort: 'low',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low', description: 'Fast responses.' },
      { reasoningEffort: 'high', description: 'Deep reasoning.' },
    ],
  }],
}), [{
  id: 'gpt-5.6-sol',
  label: 'GPT-5.6-Sol',
  isDefault: true,
  defaultReasoningEffort: 'low',
  supportedReasoningEfforts: [
    { reasoningEffort: 'low', description: 'Fast responses.' },
    { reasoningEffort: 'high', description: 'Deep reasoning.' },
  ],
}]);
try {
  const account = await client.request('account/read', { refreshToken: false });
  assert.deepEqual(account, {
    account: { type: 'chatgpt', email: 'test@example.com', planType: 'pro' },
  });

  const login = await client.startLogin('chatgpt');
  assert.deepEqual(login, {
    type: 'chatgpt', loginId: 'login-1', authUrl: 'https://auth.openai.com/test',
  });
  for (let attempt = 0; client.loginPending && attempt < 20; attempt += 1) await delay(5);
  assert.equal(client.loginPending, false, 'a fast completion must not leave stale pending login state');

  await client.startLogin('chatgptDeviceCode');
  assert.equal(client.loginPending, true, 'device login remains pending until cancelled');
  await client.cancelPendingLogins();
  assert.equal(client.loginPending, false, 'cancel-all clears pending login state across UI mounts');

  const controller = new AbortController();
  const hanging = client.request('test/hang', {}, { signal: controller.signal });
  controller.abort(new Error('cancelled by test'));
  await assert.rejects(hanging, /cancelled by test/);

  const manager = new CodexTurnManager();
  const request = {
    requestId: 'request-1',
    system: 'Use OpenChatCut tools.',
    prompt: 'Read the current project.',
    projectId: 'project-1',
    model: 'gpt-5.4',
    reasoningEffort: 'high',
    askOnly: true,
    tools: [
      { name: 'ToolSearch', inputSchema: { type: 'object' } },
      { name: 'view_timeline_frames', inputSchema: { type: 'object' }, deferLoading: true },
      {
        name: 'read_project',
        description: 'Read project state',
        inputSchema: { type: 'object', properties: { section: { type: 'string' } } },
      },
    ],
  };
  const events: CodexTurnStreamEvent[] = [];
  await manager.run(client, request, (event) => {
    events.push(event);
    if (event.type === 'tool-start') {
      assert.equal(manager.settleToolResult({
        requestId: 'request-1',
        callId: event.callId,
        success: true,
        result: { projectId: 'project-1' },
      }), 'ok');
    }
  }, new AbortController().signal);

  assert.equal(manager.hasRequest('request-1'), false);
  assert.deepEqual(events.map((event) => event.type), [
    'tool-end', 'tool-start', 'tool-end', 'context-usage', 'text-delta', 'done',
  ]);
  assert.deepEqual(events[0], {
    type: 'tool-end',
    callId: 'rejected:request-1:1',
    name: 'google_drive_search',
    args: { query: 'private files' },
    result: { error: 'This OpenChatCut tool call is unavailable. It was not part of this request (stale tool list, duplicate call, or malformed id). Tell the user to open the project and retry; if it persists, start a new run.' },
    success: false,
  });
  assert.deepEqual(events.find((event) => event.type === 'context-usage'), {
    type: 'context-usage',
    inputTokens: 321,
    contextInputTokens: 123,
    contextWindowTokens: 272_000,
    outputTokens: 89,
    reasoningTokens: 34,
    cacheReadTokens: 200,
    noCacheInputTokens: 121,
  });
  for (const mode of ['--review-image', '--review-mismatch', '--review-rerouted']) {
    const reader = new CodexAppServerClient(process.execPath, [scriptPath, mode], '0.179.0-alpha.5.1');
    try {
      const outcome: CodexTurnStreamEvent[] = [];
      await manager.run(reader, {
        ...request, tools: [], system: 'Inspect the frame', reviewInput: { kind: 'vision', data: ['/9j/2Q=='] },
      }, event => outcome.push(event), new AbortController().signal);
      assert.deepEqual(outcome.map(e => e.type), [mode === '--review-image' ? 'done' : 'error'], mode);
      if (mode === '--review-rerouted') assert.match(JSON.stringify(outcome), /model changed/);
    } finally {
      reader.stop();
    }
  }
  const catalog = { data: [{ id: 'runtime-model', inputModalities: ['text', 'image', 'audio'] }] };
  assert.equal(mapCodexModels(catalog)[0]?.supportsImages, true);
  assert.equal(mapCodexModels({ data: [{ id: 'only-text', inputModalities: ['text'] }] })[0]?.supportsImages, false);
  for (const mode of ['--native', '--custom', '--lazy']) {
    const capableClient = new CodexAppServerClient(process.execPath, [scriptPath, mode], '0.172.0');
    const starts: string[] = [];
    const outcomes: string[] = [];
    try {
      assert.equal(await capableClient.supportsToolSearch('unknown-model', new AbortController().signal), false);
      const invocation = mode !== '--lazy' ? request : {
        ...request, tools: [...request.tools, ...Array.from({ length: 23 }, (_, index) => ({
          name: 'extra_' + index, inputSchema: { type: 'object' }, deferLoading: true,
        }))],
      };
      await manager.run(capableClient, invocation, (event) => {
        outcomes.push(event.type);
        if (event.type !== 'tool-start') return;
        starts.push(event.name);
        if (mode === '--lazy') assert.deepEqual(event.args, { time: 4 });
        manager.settleToolResult({ requestId: request.requestId, callId: event.callId, success: true, result: {} });
      }, new AbortController().signal);
      assert.deepEqual(starts, [mode !== '--custom' ? 'view_timeline_frames' : 'read_project']);
      assert.equal(outcomes.at(-1), 'done');
    } finally {
      capableClient.stop();
    }
  }
  const mediaSchema = { name: 'view_asset_frames', inputSchema: { type: 'object', properties: {} } };
  for (const mode of ['--media-enabled', '--media-images', '--media-old', '--media-mismatch', '--media-unknown', '--media-disabled']) {
    if (mode === '--media-disabled') seedKeystore({
      AGENT_MODEL_CAPABILITY_OVERRIDES: JSON.stringify([
        { backend: 'codex', provider: 'openai', modelId: 'runtime-model', supportsImages: false },
      ]),
    });
    const version = mode === '--media-old' ? '0.172.0' : '0.177.3';
    const mediaClient = new CodexAppServerClient(process.execPath, [scriptPath, mode], version);
    const events: string[] = [];
    try {
      await manager.run(mediaClient, { ...request, model: 'runtime-model', tools: [mediaSchema] }, event => {
        events.push(event.type);
        if (event.type !== 'tool-start') return;
        assert.equal(event.name, 'view_asset_frames');
        assert.ok((event.args as Record<string, unknown>).audioReadTicket);
        const response = { requestId: request.requestId, callId: event.callId, success: true,
          result: { __images: [{ base64: 'YWJj' }] } };
        assert.equal(manager.settleToolResult(response), 'ok');
        assert.equal(manager.settleToolResult(response), 'unknown-call');
      }, AbortSignal.timeout(10_000));
      assert.equal(events.at(-1), 'done');
      assert.equal(events.includes('tool-start'), mode === '--media-enabled');
      assert.deepEqual(mediaSchema.inputSchema.properties, {}, 'dynamic schema never mutates the shared catalog');
    } finally {
      mediaClient.stop();
      if (mode === '--media-disabled') seedKeystore({ CODEX_REASONING_EFFORT: 'high' });
    }
  }
} finally {
  client.stop();
  if (previousOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousOpenAiKey;
  if (previousAccessToken === undefined) delete process.env.CODEX_ACCESS_TOKEN;
  else process.env.CODEX_ACCESS_TOKEN = previousAccessToken;
  await rm(directory, { recursive: true, force: true });
}

{
  const base = { requestId: 'review', system: 'Read this', prompt: 'Check', projectId: 'test', tools: [], askOnly: true };
  const bytes = Buffer.alloc(46);
  bytes.write('RIFF'); bytes.writeUInt32LE(38, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(2, 40);
  const reviewInput = { kind: 'listen', data: [bytes.toString('base64')] };
  assert.deepEqual(parseCodexTurnRequest({ ...base, reviewInput }).reviewInput, reviewInput);
  const joint = { kind: 'vision', data: ['/9j/2Q=='], audio: reviewInput.data };
  assert.deepEqual(parseCodexTurnRequest({ ...base, reviewInput: joint }).reviewInput, joint);
  for (const input of [
    { ...reviewInput, audio: reviewInput.data }, { ...joint, audio: joint.data },
    { ...joint, audio: [] }, { ...joint, audio: ['https://example.org'] },
  ]) assert.throws(() => parseCodexTurnRequest({ ...base, reviewInput: input }));
  assert.throws(() => parseCodexTurnRequest({ ...base, askOnly: false, reviewInput }));
  for (const data of [[], Array(4).fill(reviewInput.data[0]), ['https://example.org'], ['AA==']]) {
    assert.throws(() => parseCodexTurnRequest({ ...base, reviewInput: { kind: 'listen', data } }));
  }
  assert.throws(() => parseCodexTurnRequest({ ...base, reviewInput: { ...reviewInput, kind: 'vision' } }));
}

console.log('codex agent verification passed');
