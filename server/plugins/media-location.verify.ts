import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mediaLocation, mediaLocationPlugin, revealMediaLocation } from './media-location.ts';

const directory = await mkdtemp(join(tmpdir(), 'occ-media-location-'));
try {
  const file = join(directory, 'generated video.mp4');
  await writeFile(file, 'fixture');
  const resolveFile = (name: string) => name === 'generated video.mp4' ? file : null;
  assert.deepEqual(mediaLocation('/media/uploads/generated%20video.mp4?v=2', directory, resolveFile),
    { kind: 'file', path: file, directory, exists: true });
  assert.deepEqual(mediaLocation(null, directory, resolveFile), { kind: 'folder', path: directory, directory, exists: true });
  for (const source of ['/etc/passwd', '/media/uploads/%2e%2e%2fsecret', '/media/uploads/a%5cb', 'https://example.com/video.mp4']) {
    assert.equal(mediaLocation(source, directory, resolveFile).path, null, 'arbitrary paths and external URLs cannot launch native programs');
  }
  const missing = mediaLocation('/media/uploads/missing.mp4', directory, resolveFile);
  assert.equal(missing.exists, false);
  await assert.rejects(revealMediaLocation(missing), /下载或导出/);

  let handler!: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  let reveals = 0;
  const plugin = mediaLocationPlugin({ reveal: async () => { reveals++; } });
  assert.equal(typeof plugin.configureServer, 'function');
  (plugin.configureServer as Function)({ middlewares: { use: (_path: string, callback: typeof handler) => { handler = callback; } } });
  const call = async (method: string, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1', url = '/') => {
    let status = 0; let body = '';
    const response = { set statusCode(value: number) { status = value; }, setHeader: () => undefined, end: (value: string) => { body = value; } };
    await handler({ method, url, socket: { remoteAddress }, headers: { host: 'localhost:5199', origin: 'http://localhost:5199', 'sec-fetch-site': 'same-origin', ...headers } } as unknown as IncomingMessage, response as unknown as ServerResponse);
    return { status, body: JSON.parse(body) };
  };
  assert.equal((await call('GET')).status, 200);
  assert.equal(reveals, 0, 'reading a location never opens Finder');
  assert.equal((await call('POST', { origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('POST', {}, '192.168.110.99')).status, 403);
  assert.equal((await call('POST', {}, '127.0.0.1', '/?src=%2Fetc%2Fpasswd')).status, 400);
  assert.equal(reveals, 0, 'unauthorized requests and arbitrary paths never invoke native reveal');
  console.log('media location: managed paths, missing files, read-only lookup and native-action authorization passed');
} finally { await rm(directory, { recursive: true, force: true }); }
