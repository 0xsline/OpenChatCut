/** Opt-in, offline real-CLI verification. Pass an installed Claude executable.
 * The model endpoint and browser results are fixtures; no paid model is called.
 * All CLI configuration is isolated and removed when the check finishes. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { handleMcpRequest, resetMcpSessionsForTest } from '../external-agent/mcp.ts';
import { nextEditorCall, registerEditor, resetExternalAgentBrokerForTest, settleEditorCall } from '../external-agent/broker.ts';
import { runClaudeCodeTurn } from './turn-runner.ts';
import type { ClaudeCodeTurnStreamEvent } from '../../shared/claude-code-agent.ts';

const cli = process.argv[2];
assert(cli, 'Usage: npm run verify:claude-tool-discovery -- /path/to/claude [native|skill|disabled|threshold|legacy]');
const mode = process.argv[3] ?? 'native';
assert(['native', 'skill', 'disabled', 'threshold', 'legacy'].includes(mode));
const native = mode === 'native' || mode === 'skill';
const prefix = 'mcp__openchatcut-builtin__';
const target = `${prefix}view_timeline_frames`;
const projectId = 'claude-discovery-fixture';
const editorId = 'claude-discovery-editor';
const revision = 'fixture-v1';
const schemas = JSON.parse(await readFile(new URL('../../assets/agent/openchatcut-tool-schemas.json', import.meta.url), 'utf8')).edit;
const dir = await mkdtemp(join(tmpdir(), 'occ-claude-discovery-'));
// Remove inherited provider selection and credentials only in this test process.
const previous = { ...process.env };
for (const name of Object.keys(process.env)) {
  if (/^(CLAUDE_|ANTHROPIC_|ENABLE_TOOL_SEARCH$)/.test(name)) delete process.env[name];
}
Object.assign(process.env, {
  ANTHROPIC_API_KEY: 'sk-ant-local-fixture',
  CLAUDE_CONFIG_DIR: dir,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_MAX_OUTPUT_TOKENS: '1024',
});
if (mode === 'disabled') process.env.ENABLE_TOOL_SEARCH = 'false';
if (mode === 'threshold') process.env.ENABLE_TOOL_SEARCH = 'auto:100';

const calls = [
  { name: `${prefix}target_project`, input: { projectId } },
  ...(mode === 'skill' ? [{ name: `${prefix}load_skill`, input: { name: 'fixture-review' } }] : []),
  ...(native ? [{ name: 'ToolSearch', input: { query: `select:${target}` } }] : []),
  { name: target, input: { frames: [0] } },
];
const events: ClaudeCodeTurnStreamEvent[] = [];
const editorCalls: string[] = [];
const control = new AbortController();
const timer = setTimeout(() => control.abort(new Error('real CLI discovery verification timed out')), 45_000);
let requests = 0;
let failure: unknown;
let firstToolChars = 0;
let firstEditorCount = 0;
const server = createServer(async (req, res) => {
  try {
    if (req.url?.startsWith('/mcp')) {
      assert.equal(req.headers['x-openchatcut-tool-exposure'], 'claude-code');
      await handleMcpRequest(req, res, 'http://127.0.0.1');
      return;
    }
    if (req.method !== 'POST') { res.writeHead(404); res.end(); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (req.url?.includes('/messages/count_tokens')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ input_tokens: 1000 }));
      return;
    }
    assert(req.url?.includes('/messages'), `unexpected model endpoint: ${req.url}`);
    const tools = body.tools as Array<{ name: string; input_schema?: unknown }>;
    assert(!tools.some((tool) => tool.name === `${prefix}ToolSearch`), 'only native search is advertised');
    if (requests === 0) {
      assert(tools.some((tool) => tool.name === `${prefix}target_project`), 'binding is callable without searching');
      assert(tools.some((tool) => tool.name === `${prefix}load_skill`), 'Skill loading is callable without searching');
      assert.equal(tools.some((tool) => tool.name === target), !native, 'deferred target absent until search; fallback keeps it callable');
      if (native) assert(tools.some((tool) => tool.name === 'ToolSearch'));
      firstToolChars = JSON.stringify(tools).length;
      firstEditorCount = tools.filter((tool) => tool.name.startsWith(prefix)).length;
    }
    const call = calls[requests++];
    if (call?.name === 'ToolSearch' && mode === 'skill') {
      assert(JSON.stringify(body.messages).includes('activatedTools'), 'Skill results reached the CLI before search');
    }
    if (call?.name === target) {
      assert(tools.some((tool) => tool.name === target && tool.input_schema), 'target schema present before calling');
    }
    if (!call) assert(JSON.stringify(body.messages).includes('editor-fixture-ok'), 'browser result reached the model');
    const block = call ? { type: 'tool_use', id: `call-${requests}`, name: call.name, input: {} } : { type: 'text', text: '' };
    const stream = [
      { type: 'message_start', message: {
        id: `msg-${requests}`, type: 'message', role: 'assistant', model: body.model, content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 },
      } },
      { type: 'content_block_start', index: 0, content_block: block },
      { type: 'content_block_delta', index: 0, delta: call
        ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) }
        : { type: 'text_delta', text: 'OK' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: 'message_stop' },
    ];
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(stream.map((item) => `event: ${item.type}\ndata: ${JSON.stringify(item)}\n\n`).join(''));
  } catch (error) {
    failure = error;
    if (!res.headersSent) res.writeHead(500);
    res.end('{}');
    control.abort(error);
  }
});

await resetMcpSessionsForTest();
resetExternalAgentBrokerForTest();
await registerEditor(projectId, editorId, revision, schemas);
const browser = (async () => {
  while (!control.signal.aborted) {
    const call = await nextEditorCall(projectId, editorId, revision, control.signal);
    if (!call) continue;
    editorCalls.push(call.name);
    assert(['load_skill', 'view_timeline_frames'].includes(call.name), 'only expected read operations reach the browser');
    settleEditorCall(call.id, 'applied', call.name === 'load_skill'
      ? { contents: { 'SKILL.md': 'Inspect the timeline with view_timeline_frames.' } }
      : { note: 'editor-fixture-ok' });
  }
})().catch((error) => { if (!control.signal.aborted) { failure = error; control.abort(error); } });

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  process.env.ANTHROPIC_BASE_URL = origin;
  await runClaudeCodeTurn(resolve(cli), {
    requestId: mode, prompt: 'Inspect the timeline.', projectId, model: 'claude-sonnet-4-6',
  }, `${origin}/mcp`, 'fixture-token', (event) => events.push(event), control.signal);
  if (failure) throw failure;
  assert.equal(events.filter((event) => event.type === 'session').length, 1, 'discovery and calls share one CLI session');
  assert.equal(events.some((event) => event.type === 'error'), false, JSON.stringify(events));
  assert.equal(events.at(-1)?.type, 'done', 'turn completed');
  assert.equal(requests, calls.length + 1);
  assert.deepEqual(editorCalls, mode === 'skill' ? ['load_skill', 'view_timeline_frames'] : ['view_timeline_frames']);
  assert(events.filter((event) => event.type === 'tool-end').every((event) => event.success), 'every tool call succeeded');
  console.log(JSON.stringify({ mode, catalog: schemas.length, firstEditorCount, firstToolChars, requests, editorCalls }));
} finally {
  clearTimeout(timer);
  control.abort();
  await browser;
  await resetMcpSessionsForTest();
  resetExternalAgentBrokerForTest();
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  for (const name of Object.keys(process.env)) if (!(name in previous)) delete process.env[name];
  Object.assign(process.env, previous);
  await rm(dir, { recursive: true, force: true });
}
