import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolateVerifyHome } from '../../shared/verify-home.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CURRENT_PROJECT_VERSION } from '../../shared/project-version.ts';
import type { ProjectDoc } from '../../src/editor/types.ts';

function projectDoc(width = 1920, height = 1080, fit?: 'cover' | 'contain'): ProjectDoc {
  return {
    version: CURRENT_PROJECT_VERSION,
    assets: [],
    mediaFolders: [],
    activeTimelineId: 'timeline-1',
    timelines: [{
      id: 'timeline-1',
      name: 'Timeline 1',
      order: 0,
      fps: 30,
      width,
      height,
      items: [],
      selectedId: null,
      trackOrder: ['track-v1'],
      tracks: { 'track-v1': { kind: 'video' } },
      ...(fit ? { fit } : {}),
    }],
  };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return address.port;
}

function resultField(result: CallToolResult, key: string): unknown {
  const content = result.structuredContent;
  assert(content && key in content);
  return content[key];
}

function sessionId(result: CallToolResult): string {
  const value = resultField(result, 'editSessionId');
  assert.equal(typeof value, 'string');
  return value;
}

const root = await mkdtemp(join(tmpdir(), 'occ-offline-mcp-'));
const restoreHome = isolateVerifyHome(root);

// The store captures the profile home at module evaluation; delay these known
// modules so this verification can never touch the user's real project data.
const { getStoredEntry, setStoredEntry } = await import('../plugins/project-store.ts');
const { resetSqliteStoreForTests } = await import('../storage/sqlite-store.ts');
const { resetSearchForTests } = await import('../storage/fulltext-search.ts');
const {
  registerEditor,
  resetExternalAgentBrokerForTest,
  unregisterEditor,
} = await import('./broker.ts');
const {
  handleMcpRequest,
  mcpSessionsForTest,
  resetMcpSessionsForTest,
} = await import('./mcp.ts');

const projectId = 'offline-mcp-project';
await setStoredEntry(`project:${projectId}`, projectDoc());
await setStoredEntry('projects', [{ id: projectId, name: 'Offline MCP', updatedAt: 1 }]);
await resetMcpSessionsForTest();
resetExternalAgentBrokerForTest();

const server = createServer((req, res) => {
  void handleMcpRequest(req, res, 'http://127.0.0.1').catch((error) => {
    if (!res.headersSent) res.writeHead(500);
    res.end(error instanceof Error ? error.message : String(error));
  });
});
const port = await listen(server);
const mcpUrl = new URL(`http://127.0.0.1:${port}/mcp`);
const clients: Client[] = [];

async function connect(name: string): Promise<Client> {
  const client = new Client({ name, version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl));
  clients.push(client);
  return client;
}

try {
  // Calling target_project before tools/list must also suppress spurious list_changed.
  const eagerTransport = new StreamableHTTPClientTransport(mcpUrl);
  const eagerTargetClient = new Client({ name: 'offline-target-before-list', version: '1.0.0' });
  await eagerTargetClient.connect(eagerTransport);
  let eagerChanges = 0;
  eagerTargetClient.setNotificationHandler(ToolListChangedNotificationSchema, () => { eagerChanges++; });
  const eagerTarget = await eagerTargetClient.callTool({ name: 'target_project', arguments: { projectId } });
  assert.notEqual(eagerTarget.isError, true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(eagerChanges, 0, 'target_project before listTools must not emit list_changed when unchanged');
  await eagerTransport.terminateSession();
  await eagerTargetClient.close();

  const client = await connect('offline-flow');
  let catalogChanges = 0;
  client.setNotificationHandler(ToolListChangedNotificationSchema, () => { catalogChanges++; });
  const initialList = (await client.listTools()).tools;
  const initialTools = new Set(initialList.map((tool) => tool.name));
  assert.equal(initialTools.has('target_project'), true);
  assert.equal(initialTools.has('set_aspect_ratio'), true);
  assert.equal(initialTools.has('submit_render_job'), false);
  const localTextTool = initialList.find((tool) => tool.name === 'read_local_text_file');
  assert(localTextTool, 'read_local_text_file is exposed in offline tools');
  assert.equal('anyOf' in localTextTool.inputSchema, false, 'read_local_text_file omits top-level anyOf in MCP');

  const target = await client.callTool({ name: 'target_project', arguments: { projectId } });
  assert.notEqual(target.isError, true);
  assert.equal(resultField(target, 'bindingMode'), 'offline');
  assert.equal(mcpSessionsForTest()[0].bindingMode, 'offline');
  const afterTarget = new Set((await client.listTools()).tools.map((tool) => tool.name));
  assert.deepEqual(afterTarget, initialTools, 'binding an offline project retains the available tools');
  assert.equal(catalogChanges, 0, 'an unchanged tool list must not trigger a client refresh');

  const manual = await client.callTool({ name: 'begin_edit_session', arguments: { approvalMode: 'manual' } });
  assert.equal(manual.isError, true);
  assert.equal(resultField(manual, 'outcome'), 'rejected');

  const begin = await client.callTool({ name: 'begin_edit_session', arguments: { approvalMode: 'auto' } });
  const editSessionId = sessionId(begin);
  const edit = await client.callTool({
    name: 'set_aspect_ratio',
    arguments: { editSessionId, ratio: '9:16', fit: 'contain' },
  });
  assert.notEqual(edit.isError, true);
  // Catalog-driven tools must work over the real MCP transport too: the offline
  // session's context carries the bundled template registry.
  const templates = await client.callTool({ name: 'list_templates', arguments: { editSessionId } });
  assert.notEqual(templates.isError, true);
  const total = resultField(templates, 'total');
  assert.equal(typeof total, 'number');
  assert.ok(total > 100, `expected the bundled template catalog, got ${String(total)}`);
  const review = await client.callTool({
    name: 'review_edit_session',
    arguments: { editSessionId, summary: 'Vertical edit' },
  });
  assert.equal(resultField(review, 'status'), 'applied');
  assert.deepEqual((await getStoredEntry(`project:${projectId}`)).value, projectDoc(1080, 1920, 'contain'));
  const versions = (await getStoredEntry(`versions:${projectId}`)).value;
  assert(Array.isArray(versions) && versions.length === 1);
  assert(versions[0] && typeof versions[0] === 'object' && 'doc' in versions[0]);
  assert.deepEqual(versions[0].doc, projectDoc());

  const staleClient = await connect('offline-stale');
  await staleClient.callTool({ name: 'target_project', arguments: { projectId } });
  const staleId = sessionId(await staleClient.callTool({
    name: 'begin_edit_session',
    arguments: { approvalMode: 'auto' },
  }));
  await staleClient.callTool({
    name: 'set_aspect_ratio',
    arguments: { editSessionId: staleId, ratio: '16:9' },
  });
  const concurrent = projectDoc(1280, 720);
  await setStoredEntry(`project:${projectId}`, concurrent);
  const staleReview = await staleClient.callTool({
    name: 'review_edit_session',
    arguments: { editSessionId: staleId },
  });
  assert.equal(staleReview.isError, true);
  assert.equal(resultField(staleReview, 'outcome'), 'stale');
  assert.deepEqual((await getStoredEntry(`project:${projectId}`)).value, concurrent);

  const takeoverClient = await connect('offline-takeover');
  await takeoverClient.callTool({ name: 'target_project', arguments: { projectId } });
  const takeoverId = sessionId(await takeoverClient.callTool({
    name: 'begin_edit_session',
    arguments: { approvalMode: 'auto' },
  }));
  await takeoverClient.callTool({
    name: 'set_aspect_ratio',
    arguments: { editSessionId: takeoverId, ratio: '9:16' },
  });
  registerEditor(projectId, 'browser-owner', 'browser-revision', []);
  const takeoverReview = await takeoverClient.callTool({
    name: 'review_edit_session',
    arguments: { editSessionId: takeoverId },
  });
  assert.equal(takeoverReview.isError, true);
  assert.equal(resultField(takeoverReview, 'outcome'), 'stale');
  assert.deepEqual((await getStoredEntry(`project:${projectId}`)).value, concurrent);
  await unregisterEditor(projectId, 'browser-owner');
} finally {
  await resetMcpSessionsForTest();
  await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
  resetExternalAgentBrokerForTest();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await getStoredEntry('projects');
  // The store and its search index each keep the SQLite fixture files open;
  // Windows cannot remove the directory until both close.
  resetSqliteStoreForTests();
  resetSearchForTests();
  restoreHome();
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 10 });
}

console.log('offline-mcp.verify: ok');
