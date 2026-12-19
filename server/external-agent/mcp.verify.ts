import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  pendingEditorCallsForTest,
  nextEditorCall,
  registerEditor,
  resetExternalAgentBrokerForTest,
  unregisterEditor,
  settleEditorCall,
} from './broker.ts';
import {
  handleMcpRequest,
  MCP_POST_BODY_LIMIT_BYTES,
  MCP_SESSION_COUNT_LIMIT,
  MCP_SESSION_IDLE_LIMIT_MS,
  mcpSessionsForTest,
  resetMcpSessionsForTest,
  setMcpSessionLastUsedForTest,
} from './mcp.ts';
import {
  callOutcome,
  closeClient,
  connectClient,
  verifyMcpEditSessions,
  waitForPending,
  type ConnectedClient,
} from './mcp-session-verifier.ts';
import { setMcpTaskRuntimeForTest } from './mcp-tasks.ts';
import { setMcpSseKeepAliveMsForTest } from './mcp-keepalive.ts';
import { UPLOAD_TOOL_SCHEMAS } from '../../src/agent/tools/schemas/upload-tools.ts';


async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return address.port;
}

async function connectTaskCapableClient(url: URL, name: string): Promise<ConnectedClient> {
  const before = new Set(mcpSessionsForTest().map((session) => session.id));
  const client = new Client(
    { name, version: '1.0.0' },
    { capabilities: { tasks: {} } },
  );
  await client.connect(new StreamableHTTPClientTransport(url));
  const session = mcpSessionsForTest().find((candidate) => !before.has(candidate.id));
  assert(session, 'task capability client initialization registers one MCP session');
  return { client, sessionId: session.id };
}


async function rawSessionRequest(
  url: URL,
  sessionId: string,
  method: 'POST' | 'DELETE',
): Promise<Response> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'mcp-session-id': sessionId,
    },
    body: method === 'POST'
      ? JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/list', params: {} })
      : undefined,
  });
  await response.arrayBuffer();
  return response;
}

await resetMcpSessionsForTest();
resetExternalAgentBrokerForTest();

const projectA = 'mcp-project-a';
const projectB = 'mcp-project-b';
const editorA = 'mcp-editor-a';
const editorB = 'mcp-editor-b';
const revisionA = 'v1-mcp-project-a';
const revisionB = 'v1-mcp-project-b';
const dynamicTool = {
  name: 'mcp_dynamic_check',
  description: 'Read project',
  input_schema: { type: 'object' as const, properties: {} },
};
const extraTool = {
  name: 'mcp_extra_check',
  description: 'Read more project state',
  input_schema: { type: 'object' as const, properties: {} },
};
const editTools = [
  { name: 'list_edit_sessions', input_schema: { type: 'object' as const, properties: {} } },
  { name: 'recover_edit_session', input_schema: { type: 'object' as const, properties: {} } },
  {
    name: 'begin_edit_session',
    input_schema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'review_edit_session',
    input_schema: {
      type: 'object' as const,
      properties: { editSessionId: { type: 'string' }, summary: { type: 'string' } },
      required: ['editSessionId'],
    },
  },
  {
    name: 'get_edit_session',
    input_schema: {
      type: 'object' as const,
      properties: { editSessionId: { type: 'string' } },
      required: ['editSessionId'],
    },
  },
  {
    name: 'discard_edit_session',
    input_schema: {
      type: 'object' as const,
      properties: { editSessionId: { type: 'string' } },
      required: ['editSessionId'],
    },
  },
  {
    name: 'mcp_mutating_check',
    input_schema: {
      type: 'object' as const,
      properties: { editSessionId: { type: 'string' } },
      required: ['editSessionId'],
    },
  },
];
const discoveryTools = [
  {
    name: 'ToolSearch',
    description: 'Search editor tools',
    input_schema: {
      type: 'object' as const,
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'load_skill',
    description: 'Load a skill playbook',
    input_schema: {
      type: 'object' as const,
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
];
const editorTools = [dynamicTool, extraTool, ...discoveryTools, ...editTools];
await registerEditor(projectA, editorA, revisionA, [dynamicTool]);

const server = createServer((req, res) => {
  void handleMcpRequest(req, res, 'http://127.0.0.1').catch((error) => {
    if (!res.headersSent) res.writeHead(500);
    res.end(error instanceof Error ? error.message : String(error));
  });
});
const port = await listen(server);
const mcpUrl = new URL(`http://127.0.0.1:${port}/mcp`);
const clients: ConnectedClient[] = [];

try {
  const oversized = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload: 'x'.repeat(MCP_POST_BODY_LIMIT_BYTES) }),
  });
  assert.equal(oversized.status, 413, 'MCP POST bodies over 2 MiB fail before transport dispatch');
  const invalidJson = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(invalidJson.status, 400, 'MCP POST JSON is parsed before transport dispatch');
  const boundA = await connectClient(mcpUrl, 'openchatcut-mcp-binding-a');
  clients.push(boundA);
  let notify!: () => void;
  const changed = new Promise<void>((resolve) => { notify = resolve; });
  boundA.client.setNotificationHandler(ToolListChangedNotificationSchema, () => notify());
  assert.ok((await boundA.client.listTools()).tools.some((tool) => tool.name === dynamicTool.name));
  await registerEditor(projectA, editorA, revisionA, editorTools);
  await Promise.race([
    changed,
    new Promise((_, reject) => setTimeout(() => reject(new Error('tools/list_changed timeout')), 30_000)),
  ]);
  assert.ok((await boundA.client.listTools()).tools.some((tool) => tool.name === extraTool.name));
  const minimal = await connectClient(mcpUrl, 'minimal', { 'x-openchatcut-tool-exposure': 'minimal' });
  clients.push(minimal);
  assert.deepEqual((await minimal.client.listTools()).tools.map(t => t.name), ['describe_tools', 'call_tool']);
  const describe = await minimal.client.callTool({ name: 'describe_tools', arguments: { query: dynamicTool.name } });
  assert.ok(JSON.stringify(describe.content).includes(dynamicTool.name));
  const invoke = (name: string, args = {}) => minimal.client.callTool({ name: 'call_tool', arguments: { name, arguments: args } });
  assert.equal((await invoke('call_tool')).isError, true);
  assert.equal((await invoke('unknown_test_tool')).isError, true);
  assert.equal((await minimal.client.callTool({ name: dynamicTool.name })).isError, true);
  assert.notEqual((await invoke('target_project', { projectId: projectA })).isError, true);
  const pendingInner = invoke(dynamicTool.name);
  const inner = await nextEditorCall(projectA, editorA, revisionA, AbortSignal.timeout(1_000));
  assert.equal(inner?.name, dynamicTool.name);
  settleEditorCall(inner!.id, 'applied', { ok: true });
  assert.notEqual((await pendingInner).isError, true);

  const exposureHeaders = { 'x-openchatcut-tool-exposure': 'progressive' };
  const progressiveA = await connectClient(mcpUrl, 'openchatcut-progressive-a', exposureHeaders);
  const progressiveB = await connectClient(mcpUrl, 'openchatcut-progressive-b', exposureHeaders);
  clients.push(progressiveA, progressiveB);
  const initialProgressive = await progressiveA.client.listTools();
  assert.equal(initialProgressive.tools.some((tool) => tool.name === 'ToolSearch'), true);
  assert.equal(initialProgressive.tools.some((tool) => tool.name === dynamicTool.name), false);
  const native = await connectClient(mcpUrl, 'openchatcut-claude-discovery', {
    'x-openchatcut-tool-exposure': 'claude-code',
  });
  clients.push(native);
  const nativeList = (await native.client.listTools()).tools;
  assert.equal(nativeList.some((tool) => tool.name === 'ToolSearch'), false);
  assert.equal(nativeList.find((tool) => tool.name === 'target_project')?._meta?.['anthropic/alwaysLoad'], true);
  assert.equal(nativeList.find((tool) => tool.name === dynamicTool.name)?._meta?.['anthropic/alwaysLoad'], false);
  await native.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  const nativePending = native.client.callTool({ name: dynamicTool.name, arguments: {} });
  const nativeCall = await nextEditorCall(projectA, editorA, revisionA, AbortSignal.timeout(1_000));
  assert.equal(nativeCall?.name, dynamicTool.name, 'native discovery can call a tool without app activation');
  settleEditorCall(nativeCall!.id, 'applied', { ok: true });
  assert.notEqual((await nativePending).isError, true);
  assert.equal((await native.client.callTool({ name: 'ToolSearch', arguments: { query: 'dynamic' } })).isError, true,
    'the duplicate application search is not callable in the native session');
  assert.equal((await progressiveA.client.listTools()).tools.some((tool) => tool.name === dynamicTool.name), false,
    'native sessions do not expand another client\'s progressive exposure');
  await progressiveA.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  await progressiveB.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  const hiddenBeforeSearch = await progressiveA.client.callTool({
    name: dynamicTool.name,
    arguments: {},
  });
  assert.equal(hiddenBeforeSearch.isError, true, 'a hidden tool cannot bypass the session projection');
  let progressiveChanged!: () => void;
  const progressiveListChanged = new Promise<void>((resolve) => { progressiveChanged = resolve; });
  progressiveA.client.setNotificationHandler(
    ToolListChangedNotificationSchema,
    () => progressiveChanged(),
  );
  const searchPending = progressiveA.client.callTool({
    name: 'ToolSearch',
    arguments: { query: 'dynamic check' },
  });
  const searchCall = await nextEditorCall(
    projectA,
    editorA,
    revisionA,
    AbortSignal.timeout(1_000),
  );
  assert.equal(searchCall?.name, 'ToolSearch');
  settleEditorCall(searchCall!.id, 'applied', {
    results: [{ name: dynamicTool.name, description: dynamicTool.description }],
  });
  const searchResult = await searchPending;
  assert.notEqual(searchResult.isError, true);
  assert.deepEqual(searchResult.structuredContent?.activatedTools, [dynamicTool.name]);
  await Promise.race([
    progressiveListChanged,
    new Promise((_, reject) => setTimeout(
      () => reject(new Error('progressive tools/list_changed timeout')),
      30_000,
    )),
  ]);
  assert.equal(
    (await progressiveA.client.listTools()).tools.some((tool) => tool.name === dynamicTool.name),
    true,
  );
  assert.equal(
    (await progressiveB.client.listTools()).tools.some((tool) => tool.name === dynamicTool.name),
    false,
    'tool activation remains isolated to one MCP transport session',
  );
  assert.equal(
    mcpSessionsForTest().find((session) => session.id === progressiveA.sessionId)
      ?.exposure.lastActivation?.source,
    'tool_search',
  );


  registerEditor(projectB, editorB, revisionB, editorTools);
  const targetA = await boundA.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectA },
  });
  assert.notEqual(targetA.isError, true);
  assert.deepEqual(
    mcpSessionsForTest().find((session) => session.id === boundA.sessionId)?.binding,
    { projectId: projectA, editorInstanceId: editorA, baseRevision: revisionA },
  );
  const boundB = await connectClient(mcpUrl, 'openchatcut-mcp-binding-b');
  clients.push(boundB);
  assert.notEqual((await boundB.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectB },
  })).isError, true);
  const crossProject = await boundA.client.callTool({
    name: dynamicTool.name,
    arguments: { editorProjectId: projectB },
  });
  assert.equal(crossProject.isError, true);
  assert.equal(callOutcome(crossProject), 'rejected');
  assert.equal(pendingEditorCallsForTest().length, 0, 'wrong-project calls never reach another editor queue');

  const beginPending = boundA.client.callTool({ name: 'begin_edit_session', arguments: {} });
  const begin = await nextEditorCall(projectA, editorA, revisionA, AbortSignal.timeout(1_000));
  assert.equal(begin?.name, 'begin_edit_session');
  settleEditorCall(begin!.id, 'applied', { editSessionId: 'recovery-draft', status: 'drafting' });
  await beginPending;
  registerEditor(projectA, editorA, 'v2-mcp-project-a', editorTools);
  const statusAfterSave = await boundA.client.callTool({ name: 'openchatcut_status', arguments: {} });
  assert.notEqual(statusAfterSave.isError, true, 'read-only status survives autosave revision changes');
  const adoptedPending = boundA.client.callTool({ name: dynamicTool.name, arguments: {} });
  const adopted = await nextEditorCall(projectA, editorA, 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  settleEditorCall(adopted!.id, 'applied', { ok: true });
  await adoptedPending;
  await boundA.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  const listPending = boundA.client.callTool({ name: 'list_edit_sessions', arguments: {} });
  const listing = await nextEditorCall(projectA, editorA, 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  settleEditorCall(listing!.id, 'applied', [{ editSessionId: 'recovery-draft', status: 'drafting', stale: true }]);
  const listed = (await listPending).structuredContent?.result as Array<{ orphaned: boolean; ownerOnline: boolean; recoveryActions: string[] }>;
  assert.ok(Array.isArray(listed));
  assert.equal(listed[0]!.orphaned, true, 'adopting a new revision must not strand the old draft under a live owner');
  assert.equal(listed[0]!.ownerOnline, false);
  assert.deepEqual(listed[0]!.recoveryActions, ['discard'], 'stale drafts can only be explicitly discarded');
  const discardPending = boundA.client.callTool({ name: 'recover_edit_session', arguments: { editSessionId: 'recovery-draft', action: 'discard' } });
  const discard = await nextEditorCall(projectA, editorA, 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  assert.equal(discard?.name, 'recover_edit_session');
  settleEditorCall(discard!.id, 'applied', { editSessionId: 'recovery-draft', status: 'discarded' });
  assert.notEqual((await discardPending).isError, true);
  const healthyPending = boundA.client.callTool({ name: 'begin_edit_session', arguments: {} });
  const healthy = await nextEditorCall(projectA, editorA, 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  settleEditorCall(healthy!.id, 'applied', { editSessionId: 'healthy-draft', status: 'drafting' });
  await healthyPending;
  await boundA.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  const healthyRead = boundA.client.callTool({ name: 'get_edit_session', arguments: { editSessionId: 'healthy-draft' } });
  const read = await nextEditorCall(projectA, editorA, 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  settleEditorCall(read!.id, 'applied', { editSessionId: 'healthy-draft', status: 'drafting' });
  assert.notEqual((await healthyRead).isError, true, 'repeated targeting preserves healthy draft ownership');

  registerEditor(projectA, 'refreshed-editor-a', 'v2-mcp-project-a', editorTools);
  // A reloaded editor no longer strands the agent on a stale binding: an
  // ordinary call re-binds to the editor now serving the same project.
  const reboundPending = boundA.client.callTool({ name: dynamicTool.name, arguments: {} });
  const rebound = await nextEditorCall(projectA, 'refreshed-editor-a', 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  assert.equal(rebound?.name, dynamicTool.name, 'replacement editors are re-bound automatically');
  settleEditorCall(rebound!.id, 'applied', { ok: true });
  assert.notEqual((await reboundPending).isError, true);
  assert.equal(mcpSessionsForTest().find((session) => session.id === boundA.sessionId)?.binding?.editorInstanceId,
    'refreshed-editor-a');
  assert.notEqual((await boundA.client.callTool({ name: 'openchatcut_status', arguments: {} })).isError, true);
  assert.equal((await rawSessionRequest(mcpUrl, boundA.sessionId, 'POST')).status, 200);
  assert.equal(mcpSessionsForTest().some((session) => session.id === boundA.sessionId), true,
    'a stale editor binding must not evict the MCP transport session');
  assert.equal(callOutcome(await boundA.client.callTool({
    name: 'target_project', arguments: { projectId: projectB },
  })), 'rejected', 'recovery never switches to another project');
  const recovered = await boundA.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  assert.notEqual(recovered.isError, true);
  assert.equal(mcpSessionsForTest().find((session) => session.id === boundA.sessionId)?.binding?.editorInstanceId, 'refreshed-editor-a');
  const oldDraft = await boundA.client.callTool({ name: 'review_edit_session', arguments: { editSessionId: 'healthy-draft' } });
  assert.equal(oldDraft.isError, true, 'recovery cannot silently apply an old editor draft');
  assert.equal(pendingEditorCallsForTest(boundA.sessionId).length, 0);
  const resumedPending = boundA.client.callTool({ name: dynamicTool.name, arguments: {} });
  const resumed = await nextEditorCall(projectA, 'refreshed-editor-a', 'v2-mcp-project-a', AbortSignal.timeout(1_000));
  assert.equal(resumed?.name, dynamicTool.name);
  settleEditorCall(resumed!.id, 'applied', { ok: true });
  assert.notEqual((await resumedPending).isError, true, 'the same transport can call the recovered editor');
  registerEditor(projectA, editorA, revisionA, editorTools);

  const switchClient = await connectClient(mcpUrl, 'openchatcut-mcp-switch');
  clients.push(switchClient);
  await switchClient.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectA },
  });
  const switchingCall = switchClient.client.callTool({
    name: dynamicTool.name,
    arguments: {},
  });
  await waitForPending(switchClient.sessionId);
  assert.equal(await unregisterEditor(projectA, editorA), true);
  const switchingResult = await switchingCall;
  assert.equal(switchingResult.isError, true);
  assert.equal(callOutcome(switchingResult), 'cancelled');
  assert.equal(pendingEditorCallsForTest(switchClient.sessionId).length, 0);

  registerEditor(projectA, editorA, 'v3-mcp-project-a', editorTools);
  const closeClientConnection = await connectClient(mcpUrl, 'openchatcut-mcp-close');
  clients.push(closeClientConnection);
  await closeClientConnection.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectA },
  });
  const closePending = closeClientConnection.client.callTool({
    name: dynamicTool.name,
    arguments: {},
  });
  const closeTerminal = closePending.then(() => 'settled' as const, () => 'settled' as const);
  await waitForPending(closeClientConnection.sessionId);
  await rawSessionRequest(mcpUrl, closeClientConnection.sessionId, 'DELETE');
  const closeOutcome = await Promise.race([
    closeTerminal,
    new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 1_000)),
  ]);
  assert.equal(closeOutcome, 'settled', 'transport close settles its queued editor call');
  assert.equal(pendingEditorCallsForTest(closeClientConnection.sessionId).length, 0);

  await verifyMcpEditSessions({
    mcpUrl,
    clients,
    boundB,
    projectId: projectA,
    editorId: editorA,
    editorTools,
  });

  // ---- MCP Tasks (SEP-1686) over the real streamable HTTP transport ----
  const exportVideoTool = {
    name: 'export_video',
    description: 'Server render fixture',
    input_schema: { type: 'object' as const, properties: {} },
  };
  // The broker exposes the tool schema of the first registered editor (project
  // B after A was switched during the edit-session checks), so refresh it with
  // the task-capable export fixture.
  await registerEditor(projectB, editorB, revisionB, [...editorTools, exportVideoTool]);

  const taskSnapshots = new Map<string, {
    id: string;
    status: 'queued' | 'running' | 'succeeded' | 'failed';
    progress: number;
    phase?: string;
  }>();
  const snapshotCalls = new Map<string, number>();
  const cancelledRenderIds: string[] = [];
  setMcpTaskRuntimeForTest({
    getJobSnapshot: (renderId) => {
      snapshotCalls.set(renderId, (snapshotCalls.get(renderId) ?? 0) + 1);
      return taskSnapshots.get(renderId);
    },
    cancelJob: async (renderId) => { cancelledRenderIds.push(renderId); },
  });

  // A client that never asks for a task keeps the legacy polling contract.
  const legacyTaskClient = await connectClient(mcpUrl, 'openchatcut-mcp-task-legacy');
  clients.push(legacyTaskClient);
  const legacyTarget = await legacyTaskClient.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectB },
  });
  assert.notEqual(legacyTarget.isError, true, JSON.stringify(legacyTarget.structuredContent));
  const legacyToolNames = (await legacyTaskClient.client.listTools()).tools.map((tool) => tool.name);
  assert.equal(legacyToolNames.includes('export_video'), true, JSON.stringify(legacyToolNames));
  const legacyPending = legacyTaskClient.client.callTool({
    name: 'export_video',
    arguments: {},
  });
  await waitForPending(legacyTaskClient.sessionId);
  const legacyCall = await nextEditorCall(projectB, editorB, revisionB, AbortSignal.timeout(1_000));
  assert.equal(legacyCall?.name, 'export_video');
  settleEditorCall(legacyCall!.id, 'applied', {
    ok: true,
    renderId: 'legacy-render',
    status: 'running',
    progress: 20,
    waitExpired: true,
    background: true,
  });
  const legacyResult = await legacyPending;
  assert.notEqual(legacyResult.isError, true);
  assert.equal(legacyResult.structuredContent?.status, 'running');
  assert.equal(legacyResult.structuredContent?.waitExpired, true);
  assert.equal('task' in legacyResult, false, 'a non-task call returns the old polling result');

  const taskClient = await connectTaskCapableClient(mcpUrl, 'openchatcut-mcp-tasks');
  clients.push(taskClient);
  assert.deepEqual(taskClient.client.getServerCapabilities()?.tasks, {
    list: {},
    cancel: {},
    requests: { tools: { call: {} } },
  });
  const taskToolList = (await taskClient.client.listTools()).tools;
  assert.equal(
    taskToolList.find((tool) => tool.name === 'export_video')?.execution?.taskSupport,
    'optional',
    'export_video advertises optional task augmentation',
  );
  assert.equal(taskToolList.find((tool) => tool.name === dynamicTool.name)?.execution, undefined);
  await taskClient.client.callTool({
    name: 'target_project',
    arguments: { projectId: projectB },
  });

  // Create a task, observe working/progress, then retrieve the final result.
  taskSnapshots.set('task-render-1', {
    id: 'task-render-1',
    status: 'running',
    progress: 25,
    phase: 'rendering',
  });
  const taskStream = taskClient.client.experimental.tasks.callToolStream(
    { name: 'export_video', arguments: { name: 'task.mp4' } },
    undefined,
    { task: { pollInterval: 20 } },
  );
  const taskIterator = taskStream[Symbol.asyncIterator]();
  const createdMessage = await taskIterator.next();
  assert.equal(createdMessage.done, false);
  assert.equal(createdMessage.value.type, 'taskCreated');
  if (createdMessage.value.type !== 'taskCreated') throw new Error('expected taskCreated');
  const taskId = createdMessage.value.task.taskId;
  assert.equal(createdMessage.value.task.status, 'working');
  assert.equal(typeof createdMessage.value.task.ttl, 'number');
  let taskStreamResult = false;
  const consumeTaskStream = (async () => {
    for (;;) {
      const next = await taskIterator.next();
      if (next.done) break;
      if (next.value.type !== 'result') continue;
      taskStreamResult = true;
      assert.equal(next.value.result.structuredContent?.status, 'completed');
      assert.equal(next.value.result.structuredContent?.path, '/media/uploads/task.mp4');
    }
  })();
  await waitForPending(taskClient.sessionId);
  const probeCall = await nextEditorCall(projectB, editorB, revisionB, AbortSignal.timeout(1_000));
  assert.equal(probeCall?.name, 'export_video');
  assert.equal(probeCall?.arguments.timeoutSeconds, 0.001, 'task mode starts the render with a bounded probe');
  settleEditorCall(probeCall!.id, 'applied', {
    ok: true,
    renderId: 'task-render-1',
    status: 'running',
    progress: 10,
  });
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const task = await taskClient.client.experimental.tasks.getTask(taskId);
    if (task.statusMessage?.includes('rendering')) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const workingTask = await taskClient.client.experimental.tasks.getTask(taskId);
  assert.equal(workingTask.status, 'working');
  assert.equal(workingTask.statusMessage, 'render task-render-1: rendering 25%');
  assert.equal('renderId' in workingTask, false, 'tasks/get follows the Task schema');
  taskSnapshots.set('task-render-1', {
    id: 'task-render-1',
    status: 'succeeded',
    progress: 100,
    phase: 'completed',
  });
  await waitForPending(taskClient.sessionId);
  const finalizeCall = await nextEditorCall(projectB, editorB, revisionB, AbortSignal.timeout(1_000));
  assert.equal(finalizeCall?.name, 'export_video');
  assert.equal(finalizeCall?.arguments.renderId, 'task-render-1');
  assert.equal(finalizeCall?.arguments.timeoutSeconds, 0);
  settleEditorCall(finalizeCall!.id, 'applied', {
    ok: true,
    renderId: 'task-render-1',
    status: 'completed',
    path: '/media/uploads/task.mp4',
    name: 'task.mp4',
  });
  await consumeTaskStream;
  assert.equal(taskStreamResult, true, 'tasks/result returns the completed tool result');
  assert.equal((await taskClient.client.experimental.tasks.getTask(taskId)).status, 'completed');

  // tasks/cancel marks the task cancelled and aborts the render job.
  taskSnapshots.set('task-render-cancel', {
    id: 'task-render-cancel',
    status: 'running',
    progress: 40,
    phase: 'rendering',
  });
  const cancelStream = taskClient.client.experimental.tasks.callToolStream(
    { name: 'export_video', arguments: { name: 'cancel.mp4' } },
    undefined,
    { task: { pollInterval: 20 } },
  );
  const cancelIterator = cancelStream[Symbol.asyncIterator]();
  const cancelCreated = await cancelIterator.next();
  assert.equal(cancelCreated.value.type, 'taskCreated');
  if (cancelCreated.done || cancelCreated.value.type !== 'taskCreated') throw new Error('expected taskCreated');
  const cancelTaskId = cancelCreated.value.task.taskId;
  await waitForPending(taskClient.sessionId);
  const cancelProbe = await nextEditorCall(projectB, editorB, revisionB, AbortSignal.timeout(1_000));
  settleEditorCall(cancelProbe!.id, 'applied', {
    ok: true,
    renderId: 'task-render-cancel',
    status: 'running',
    progress: 5,
  });
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if ((snapshotCalls.get('task-render-cancel') ?? 0) > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok((snapshotCalls.get('task-render-cancel') ?? 0) > 0);
  assert.equal(
    (await taskClient.client.experimental.tasks.cancelTask(cancelTaskId)).status,
    'cancelled',
  );
  for (let attempt = 0; attempt < 200 && !cancelledRenderIds.includes('task-render-cancel'); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(cancelledRenderIds.includes('task-render-cancel'), true);
  assert.equal(
    (await taskClient.client.experimental.tasks.getTask(cancelTaskId)).status,
    'cancelled',
  );
  let cancelStreamErrored = false;
  for (;;) {
    const next = await cancelIterator.next();
    if (next.done) break;
    if (next.value.type === 'error') cancelStreamErrored = true;
  }
  assert.equal(cancelStreamErrored, true);

  // Task IDs stay inside their owning MCP transport session.
  const otherTaskClient = await connectTaskCapableClient(mcpUrl, 'openchatcut-mcp-tasks-other');
  clients.push(otherTaskClient);
  await assert.rejects(
    () => otherTaskClient.client.experimental.tasks.getTask(cancelTaskId),
    /Task not found/i,
  );
  assert.equal(
    (await otherTaskClient.client.experimental.tasks.listTasks()).tasks
      .some((task) => task.taskId === cancelTaskId),
    false,
  );

  // Only task-capable tools accept task augmentation; others fail the call.
  let unsupportedMessage = '';
  for await (const message of taskClient.client.experimental.tasks.callToolStream(
    { name: dynamicTool.name, arguments: {} },
    undefined,
    { task: {} },
  )) {
    if (message.type === 'error') unsupportedMessage = message.error.message;
  }
  assert.match(unsupportedMessage, /does not support task-augmented execution/);
  assert.equal(pendingEditorCallsForTest(taskClient.sessionId).length, 0);
  setMcpTaskRuntimeForTest(null);

  const expiredClient = await connectClient(mcpUrl, 'openchatcut-mcp-expired');
  clients.push(expiredClient);
  setMcpSessionLastUsedForTest(
    expiredClient.sessionId,
    Date.now() - MCP_SESSION_IDLE_LIMIT_MS - 1,
  );
  const expiredResponse = await rawSessionRequest(mcpUrl, expiredClient.sessionId, 'POST');
  assert.equal(expiredResponse.status, 404, 'real handleMcpRequest rejects an expired target');
  assert.equal(
    mcpSessionsForTest().some((session) => session.id === expiredClient.sessionId),
    false,
    'prune-before-touch evicts instead of reviving the expired session',
  );

  // Idle GET SSE stream emits periodic keepalive comments and cleans up on abort.
  setMcpSseKeepAliveMsForTest(25);
  const keepAliveInit = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'openchatcut-keepalive-probe', version: '1.0.0' },
      },
    }),
  });
  assert.equal(keepAliveInit.status, 200);
  const keepAliveSessionId = keepAliveInit.headers.get('mcp-session-id');
  assert(keepAliveSessionId);
  await keepAliveInit.text();
  const sseAbort = new AbortController();
  const sseResponse = await fetch(mcpUrl, {
    method: 'GET',
    headers: {
      Accept: 'text/event-stream',
      'mcp-session-id': keepAliveSessionId,
    },
    signal: sseAbort.signal,
  });
  assert.equal(sseResponse.status, 200);
  const sseReader = sseResponse.body!.getReader();
  let sseBuffer = '';
  const sseDeadline = Date.now() + 2_000;
  while (Date.now() < sseDeadline) {
    const chunk = await Promise.race([
      sseReader.read(),
      new Promise<{ done: true; value: undefined }>((resolve) => setTimeout(() => resolve({ done: true, value: undefined }), 500)),
    ]);
    if (chunk.value) sseBuffer += Buffer.from(chunk.value).toString('utf8');
    if (sseBuffer.split(': keepalive\n\n').length - 1 >= 2) break;
  }
  sseAbort.abort();
  await sseReader.cancel().catch(() => undefined);
  assert.ok(
    sseBuffer.split(': keepalive\n\n').length - 1 >= 2,
    `expected at least 2 SSE keepalive frames, got ${JSON.stringify(sseBuffer)}`,
  );
  await rawSessionRequest(mcpUrl, keepAliveSessionId, 'DELETE');
  setMcpSseKeepAliveMsForTest(null);

  // target_project without a prior tools/list must not emit list_changed when catalog is unchanged,
  // and finalize_uploaded_asset must expose no top-level allOf/anyOf in MCP inputSchema.
  const finalizeToolDef = UPLOAD_TOOL_SCHEMAS.find((tool) => tool.name === 'finalize_uploaded_asset')!;
  await unregisterEditor(projectB, editorB);
  await registerEditor(projectA, editorA, revisionA, [...editorTools, finalizeToolDef]);
  const claudeCodeClient = await connectClient(mcpUrl, 'openchatcut-claude-no-churn', {
    'x-openchatcut-tool-exposure': 'claude-code',
  });
  clients.push(claudeCodeClient);
  let targetListChangedCount = 0;
  claudeCodeClient.client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
    targetListChangedCount += 1;
  });
  await claudeCodeClient.client.callTool({ name: 'target_project', arguments: { projectId: projectA } });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(targetListChangedCount, 0, 'target_project must not emit list_changed when exposed tools did not change');
  const claudeTools = (await claudeCodeClient.client.listTools()).tools;
  const mcpFinalize = claudeTools.find((tool) => tool.name === 'finalize_uploaded_asset');
  assert(mcpFinalize, 'finalize_uploaded_asset is exposed over MCP');
  assert.equal('allOf' in mcpFinalize.inputSchema, false, 'MCP finalize_uploaded_asset inputSchema omits top-level allOf');
  assert.equal('anyOf' in mcpFinalize.inputSchema, false, 'MCP finalize_uploaded_asset inputSchema omits top-level anyOf');

  await Promise.all(clients.splice(0).map(closeClient));
  await resetMcpSessionsForTest();
  const cappedClients: ConnectedClient[] = [];
  for (let index = 0; index < MCP_SESSION_COUNT_LIMIT; index += 1) {
    cappedClients.push(await connectClient(mcpUrl, `openchatcut-mcp-cap-${index}`));
  }
  await cappedClients[1].client.callTool({
    name: 'target_project',
    arguments: { projectId: projectA },
  });
  const cappedPending = cappedClients[1].client.callTool({
    name: dynamicTool.name,
    arguments: {},
  });
  const cappedTerminal = cappedPending.then(() => 'settled' as const, () => 'settled' as const);
  await waitForPending(cappedClients[1].sessionId);
  setMcpSessionLastUsedForTest(cappedClients[1].sessionId, Date.now() - 60_000);
  await new Promise<void>((resolve) => setTimeout(resolve, 2));
  assert.equal(
    (await rawSessionRequest(mcpUrl, cappedClients[0].sessionId, 'POST')).status,
    200,
    'a live request updates session lastUsed',
  );
  cappedClients.push(await connectClient(mcpUrl, 'openchatcut-mcp-cap-overflow'));
  clients.push(...cappedClients);
  const cappedOutcome = await Promise.race([
    cappedTerminal,
    new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 1_000)),
  ]);
  assert.equal(cappedOutcome, 'settled', 'cap eviction settles queued calls owned by the evicted transport');
  assert.equal(pendingEditorCallsForTest(cappedClients[1].sessionId).length, 0);
  const cappedSessions = mcpSessionsForTest();
  assert.equal(cappedSessions.length, MCP_SESSION_COUNT_LIMIT);
  assert.equal(
    cappedSessions.some((session) => session.id === cappedClients[0].sessionId),
    true,
    'recently used sessions survive cap eviction',
  );
  assert.equal(
    cappedSessions.some((session) => session.id === cappedClients[1].sessionId),
    false,
    'session cap evicts the least-recently-used transport',
  );
  assert.equal(
    (await rawSessionRequest(mcpUrl, cappedClients[1].sessionId, 'POST')).status,
    404,
    'an evicted session cannot be reused',
  );
} finally {
  setMcpSseKeepAliveMsForTest(null);
  await Promise.all(clients.map(closeClient));
  await resetMcpSessionsForTest();
  resetExternalAgentBrokerForTest();
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

console.log('external MCP session checks passed (binding, cancellation, expiry, cap, list_changed)');
