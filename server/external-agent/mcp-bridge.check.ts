import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { startMcpStdioBridge } from './mcp-bridge.ts';

const TOKEN = 'bridge-test-token';
const observations = {
  initializeHeaders: {} as Record<string, string | string[] | undefined>,
  toolsHeaders: {} as Record<string, string | string[] | undefined>,
  deletedSession: null as string | null,
};

let notificationResponse: ServerResponse | null = null;
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/api/external-mcp/mcp') {
    res.statusCode = 404;
    res.end();
    return;
  }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    res.statusCode = 401;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'invalid OpenChatCut MCP token' }, id: null }));
    return;
  }
  if (req.method === 'GET') {
    if (!req.headers['mcp-session-id']) {
      res.statusCode = 400;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'MCP session id is required' }, id: null }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    res.write(': stream open\n\n');
    notificationResponse = res;
    req.on('close', () => {
      if (notificationResponse === res) notificationResponse = null;
    });
    return;
  }
  if (req.method === 'DELETE') {
    observations.deletedSession = String(req.headers['mcp-session-id'] ?? '');
    res.statusCode = 200;
    res.end('{}');
    return;
  }
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end();
    return;
  }
  let body = '';
  req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
  req.on('end', () => {
    const message = JSON.parse(body) as { id?: string | number; method?: string };
    if (message.method === 'initialize') {
      observations.initializeHeaders = { ...req.headers };
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'mcp-session-id': 'session-bridge-1',
      });
      res.end(`event: message\ndata: ${JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'fake-openchatcut', version: '1.0.0' },
        },
      })}\n\n`);
      return;
    }
    if (message.method === 'notifications/initialized') {
      res.statusCode = 202;
      res.end();
      return;
    }
    if (!req.headers['mcp-session-id']) {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'MCP session not found or expired' }, id: null }));
      return;
    }
    if (message.method === 'tools/list') {
      observations.toolsHeaders = { ...req.headers };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        result: { tools: [{ name: 'read_project', inputSchema: { type: 'object' } }] },
      }));
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: message.id,
      error: { code: -32601, message: 'Method not found' },
    }));
  });
});

await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
assert(address && typeof address !== 'string');
const url = `http://127.0.0.1:${address.port}/api/external-mcp/mcp`;

const input = new PassThrough();
const output = new PassThrough();
const logs: string[] = [];
const pending: string[] = [];
const waiters: Array<(line: string) => void> = [];
let buffer = '';
output.on('data', (chunk: Buffer) => {
  buffer += chunk.toString('utf8');
  let newline = buffer.indexOf('\n');
  while (newline >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    const waiter = waiters.shift();
    if (waiter) waiter(line);
    else pending.push(line);
    newline = buffer.indexOf('\n');
  }
});
function nextLine(): Promise<string> {
  const existing = pending.shift();
  if (existing !== undefined) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for bridge output')), 5_000);
    waiters.push((line) => {
      clearTimeout(timer);
      resolve(line);
    });
  });
}
async function waitForNotificationStream(): Promise<ServerResponse> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (notificationResponse) return notificationResponse;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('notification stream was not opened');
}

const bridge = startMcpStdioBridge({
  url,
  token: TOKEN,
  input,
  output,
  log: (line) => logs.push(line),
});

input.write(`${JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'verify', version: '1' } },
})}\n`);
const initialize = JSON.parse(await nextLine()) as { id: number; result: { serverInfo: { name: string } } };
assert.equal(initialize.id, 1);
assert.equal(initialize.result.serverInfo.name, 'fake-openchatcut');
assert.equal(bridge.sessionId(), 'session-bridge-1');
assert.equal(observations.initializeHeaders.authorization, `Bearer ${TOKEN}`);
assert.equal(observations.initializeHeaders['mcp-session-id'], undefined,
  'initialize starts a fresh HTTP session without a stale session id');

input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
const tools = JSON.parse(await nextLine()) as { id: number; result: { tools: Array<{ name: string }> } };
assert.equal(tools.id, 2);
assert.equal(tools.result.tools[0]?.name, 'read_project');
assert.equal(observations.toolsHeaders['mcp-session-id'], 'session-bridge-1');
assert.equal(observations.toolsHeaders['mcp-protocol-version'], '2025-03-26');
assert.equal(observations.toolsHeaders.authorization, `Bearer ${TOKEN}`);
assert.equal(observations.toolsHeaders['x-openchatcut-mcp-client'], 'occ-cli');
assert.equal(observations.toolsHeaders['x-openchatcut-mcp-surface'], 'external');

// Server-initiated notifications arrive through the standalone GET SSE stream.
const stream = await waitForNotificationStream();
stream.write(`event: message\ndata: ${JSON.stringify({
  jsonrpc: '2.0',
  method: 'notifications/tools/list_changed',
})}\n\n`);
const notification = JSON.parse(await nextLine()) as { method: string };
assert.equal(notification.method, 'notifications/tools/list_changed');

// A request-level HTTP error becomes a JSON-RPC error for that request id.
input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'unknown/method' })}\n`);
const methodNotFound = JSON.parse(await nextLine()) as { id: number; error?: { code: number; message: string } };
assert.equal(methodNotFound.id, 3);
assert.equal(methodNotFound.error?.code, -32601);

input.end();
await bridge.done;
assert.equal(observations.deletedSession, 'session-bridge-1',
  'closing the stdio bridge releases the remote MCP session');
assert.equal(logs.some((line) => line.includes('error')), false);

await new Promise<void>((resolve) => server.close(() => resolve()));
console.log('mcp-bridge.verify: ok');
