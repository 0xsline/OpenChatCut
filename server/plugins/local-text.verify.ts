import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolateVerifyHome } from '../../shared/verify-home.ts';

const fixture = await mkdtemp(join(tmpdir(), 'occ-text-endpoint-'));
const restoreHome = isolateVerifyHome(fixture);
const previousDataDir = process.env.OPENCHATCUT_DATA_DIR;
process.env.OPENCHATCUT_DATA_DIR = join(fixture, 'profile');
const { localMediaPlugin, LOCAL_TEXT_READ_PATH } = await import('./local-media.ts');
const { seedKeystore } = await import('../keystore.ts');
const { execLocalTextTool, readLocalTextFileResult } = await import('../../src/agent/tools/local-text-tools.ts');
type Handler = (req: IncomingMessage, res: ServerResponse) => void;
const handlers = new Map<string, Handler>();
const configure = localMediaPlugin().configureServer;
assert.equal(typeof configure, 'function');
if (typeof configure !== 'function') throw new Error('missing route registration');
configure.call({} as never, { middlewares: { use: (path: string, handler: Handler) => handlers.set(path, handler) } } as never);
assert.ok(handlers.has(LOCAL_TEXT_READ_PATH));
const server = createServer((req, res) => {
  if (req.headers['x-test-remote-address']) {
    const actual = req.socket.remoteAddress;
    Object.defineProperty(req.socket, 'remoteAddress', { value: '192.0.2.44', configurable: true });
    res.once('finish', () => Object.defineProperty(req.socket, 'remoteAddress', { value: actual, configurable: true }));
  }
  const handler = handlers.get(req.url ?? '');
  if (handler) handler(req, res);
  else { res.statusCode = 404; res.end(); }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;
const headers = { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin' };
const post = (body: unknown, extraHeaders = {}) => fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, {
  method: 'POST', headers: { ...headers, ...extraHeaders }, body: JSON.stringify(body),
});
const json = async (response: Response) => await response.json() as Record<string, unknown>;
try {
  const root = await realpath(fixture);
  const allowed = join(root, 'allowed');
  await mkdir(allowed);
  const path = join(allowed, '中文 剧本.md');
  await writeFile(path, '\ufeff你好😀\r\n脚本');
  await writeFile(join(root, 'outside.txt'), 'must remain outside the allowlist');
  assert.equal((await fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, { headers })).status, 405);
  assert.equal((await post({ path }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ path }, { 'X-Test-Remote-Address': 'spoof' })).status, 403);
  const refused = await post({ path });
  assert.equal(refused.status, 403);
  assert.equal((await json(refused)).code, 'IMPORT_ROOTS_NOT_CONFIGURED');
  seedKeystore({ AGENT_IMPORT_ROOTS: allowed });
  const firstResponse = await post({ path, limit: 3 });
  assert.equal(firstResponse.status, 200);
  const first = await json(firstResponse);
  assert.equal(first.content, '你好😀');
  assert.equal(first.contentTrust, 'untrusted');
  assert.equal(first.nextOffset, 3);
  assert.equal(first.truncated, true);
  const rest = await json(await post({ path, offset: first.nextOffset, revision: first.revision }));
  assert.equal(rest.content, '\r\n脚本');
  assert.equal(rest.nextOffset, null);
  assert.equal(rest.contentTrust, 'untrusted');
  assert.equal((await json(await post({ path, offset: 1 }))).code, 'INVALID_REQUEST');
  assert.equal((await post({ path, limit: 100_000 })).status, 400);
  assert.equal((await post({ path: join(allowed, 'missing.txt') })).status, 404);
  assert.equal((await post({ path: join(root, 'outside.txt') })).status, 403);
  await symlink(root, join(allowed, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await post({ path: join(allowed, 'escape', 'outside.txt') })).status, 403);
  await writeFile(join(allowed, 'binary.txt'), Buffer.from('a\0b'));
  assert.equal((await json(await post({ path: join(allowed, 'binary.txt') }))).code, 'BINARY_FILE');
  await writeFile(join(allowed, 'large.txt'), Buffer.alloc(1024 * 1024 + 1));
  assert.equal((await post({ path: join(allowed, 'large.txt') })).status, 413);
  await writeFile(path, 'updated');
  assert.equal((await post({ path, revision: first.revision })).status, 409);
  await writeFile(path, Buffer.from([0xff]));
  assert.equal((await post({ path, offset: 1, revision: first.revision })).status, 409, 'revision checked before decoding');
  await writeFile(path, 'updated');
  assert.equal((await post({ path: join(allowed, 'movie.mp4') })).status, 400);
  const malformed = await fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, { method: 'POST', headers, body: '{"private-marker":bad}' });
  assert.equal(malformed.status, 400);
  assert.ok(!(await malformed.text()).includes('private-marker'), 'JSON parser excerpts are not disclosed');
  const requestBody = JSON.stringify({ path });
  const atLimit = requestBody + ' '.repeat(16 * 1024 - Buffer.byteLength(requestBody));
  assert.equal((await fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, { method: 'POST', headers, body: atLimit })).status, 200);
  assert.equal((await fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, { method: 'POST', headers, body: atLimit + ' ' })).status, 413);
  const chunked = await fetch(`${origin}${LOCAL_TEXT_READ_PATH}`, {
    method: 'POST', headers, duplex: 'half',
    body: new ReadableStream({ start(controller) {
      controller.enqueue(Buffer.from(atLimit));
      controller.enqueue(Buffer.from(' '));
      controller.close();
    } }),
  } as RequestInit & { duplex: 'half' });
  assert.equal(chunked.status, 413, 'chunked body is bounded too');
  const originalOpen = fs.open;
  try {
    fs.open = async () => { throw Object.assign(new Error(`private-host-path: ${root}`), { code: 'EIO' }); };
    syncBuiltinESMExports();
    const failed = await post({ path });
    assert.equal(failed.status, 500);
    assert.deepEqual(await json(failed), { code: 'READ_FAILED', error: 'unable to read local text file' });
  } finally {
    fs.open = originalOpen;
    syncBuiltinESMExports();
  }

  // Exercise the real built-in tool's browser adapter against this route.
  const globals = globalThis as unknown as { window?: unknown };
  const previousWindow = globals.window;
  const originalFetch = globalThis.fetch;
  globals.window = {};
  globalThis.fetch = (input, init) => originalFetch(new URL(String(input), origin), {
    ...init, headers: { ...headers, ...init?.headers },
  });
  try {
    const toolResult = await execLocalTextTool('read_local_text_file', { path });
    assert.equal(toolResult.content, 'updated');
    assert.equal(toolResult.contentTrust, 'untrusted');
    const missing = await execLocalTextTool('read_local_text_file', { path: join(allowed, 'missing.txt') });
    assert.equal(missing.code, 'FILE_NOT_FOUND');
    assert.equal(missing.ok, undefined);
    globals.window = { openChatCutDesktop: { readLocalTextFile: async () => ({ error: 'access denied', code: 'PERMISSION_DENIED' }) } };
    const denied = await execLocalTextTool('read_local_text_file', { path });
    assert.equal(denied.code, 'PERMISSION_DENIED', 'IPC result codes remain visible');
    assert.equal(denied.ok, undefined);
    globals.window = { openChatCutDesktop: { readLocalTextFile: async () => { throw new Error(`private-host-path: ${root}`); } } };
    assert.deepEqual(await execLocalTextTool('read_local_text_file', { path }), {
      error: 'unable to read local text file', code: 'READ_FAILED',
    });
    globals.window = { openChatCutDesktop: {} };
    assert.equal((await execLocalTextTool('read_local_text_file', { path })).code, 'UNAVAILABLE', 'desktop does not fall back to browser filesystem');
    assert.equal((await readLocalTextFileResult({ path, limit: 0 }, {
      readLocalTextFile: async () => { throw new Error('invalid arguments must not reach host'); },
    })).code, 'INVALID_REQUEST');
  } finally {
    globalThis.fetch = originalFetch;
    if (previousWindow === undefined) delete globals.window;
    else globals.window = previousWindow;
  }
  console.log('local-text.verify: real endpoint, browser tool, origin/allowlist gates, bounds and structured errors passed');
} finally {
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
  restoreHome();
  if (previousDataDir === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR = previousDataDir;
  await rm(fixture, { recursive: true, force: true });
}
