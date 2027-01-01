import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { ViteDevServer } from 'vite';
import { voiceGenerationPlugin } from './voice.ts';
import { resolveDoubaoSpeaker } from './voice-providers.ts';
import type { VoiceOptions } from './voice-types.ts';
import { auditionForPath, AUDITION_IDS } from '../../shared/voice-auditions.ts';

assert.equal(AUDITION_IDS.doubao.length, 20);
assert.equal(AUDITION_IDS.elevenlabs.length, 15);
const catalog = readFileSync(new URL('../../src/agent/skills/voice/references/voices.md', import.meta.url), 'utf8');
for (const provider of ['doubao', 'elevenlabs'] as const) {
  const heading = provider === 'doubao' ? '## Doubao ' : '## ElevenLabs ';
  const table = catalog.split(heading)[1]!.split('###')[0]!;
  const ids = [...table.matchAll(/^\| `([a-z]+)`/gm)].map((match) => match[1]!);
  assert.deepEqual(ids.sort(), [...AUDITION_IDS[provider]].sort());
  for (const id of AUDITION_IDS[provider]) {
    const audition = auditionForPath('/voice-samples/' + provider + '-' + id + '.mp3');
    assert.equal(audition?.voiceId, id);
    assert.equal(audition.provider, provider);
    if (provider === 'doubao') assert.notEqual(resolveDoubaoSpeaker(id), id);
  }
}
for (const forged of [null, 'https://other.invalid/voice-samples/doubao-vivi.mp3', '/voice-samples/elevenlabs-vivi.mp3', '/voice-samples/doubao-unknown.mp3', '/voice-samples/doubao-../x.mp3']) {
  assert.equal(auditionForPath(forged), null);
}

const opts = {
  doubaoApiKey: 'fixture',
  doubaoBaseUrl: 'https://doubao.invalid',
  elevenApiKey: 'fixture',
  elevenBaseUrl: 'https://eleven.invalid',
} as VoiceOptions;

const plugin = voiceGenerationPlugin(opts);
let handler: RequestListener | undefined;
assert.ok(typeof plugin.configureServer === 'function');
const vite = { middlewares: { use(route: string, h: RequestListener) {
  if (route === '/generate/voice') handler = h;
} } } as unknown as ViteDevServer;
await plugin.configureServer.call({} as never, vite);
assert.ok(handler);
const server = createServer(handler);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const localFetch = globalThis.fetch;
const calls: string[] = [];
const sample = Buffer.from('ID3-audio-test');
globalThis.fetch = async (request, init) => {
  const url = String(request);
  calls.push(url);
  if (url.includes('doubao.invalid')) {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.references[0].speaker, resolveDoubaoSpeaker('vivi'));
    assert.equal(body.text_prompt, auditionForPath('/voice-samples/doubao-vivi.mp3')!.text);
    return Response.json({ audio: sample.toString('base64') });
  }
  if (url.includes('/v2/voices?search=hope')) return Response.json({ voices: [{ name: 'Hope', voice_id: 'fixtureid123456789' }] });
  if (url.includes('/v2/voices?search=alex')) return Response.json({ voices: [{ name: 'Alexandra', voice_id: 'wrongid123456789' }] });
  assert.match(url, /text-to-speech\/fixtureid123456789/);
  assert.equal(JSON.parse(String(init?.body)).text, auditionForPath('/voice-samples/elevenlabs-hope.mp3')!.text);
  return new Response(sample);
};
const audition = (path: string, confirmed: unknown) => localFetch('http://127.0.0.1:' + address.port + '/', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ audition: path, confirmed, text: 'must never be sent' }),
});
try {
  assert.equal((await audition('/voice-samples/doubao-vivi.mp3', 'true')).status, 400);
  assert.equal((await audition('/voice-samples/doubao-invalid.mp3', true)).status, 400);
  assert.equal(calls.length, 0);
  for (const name of ['doubao-vivi', 'elevenlabs-hope']) {
    const response = await audition('/voice-samples/' + name + '.mp3', true);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/mpeg');
    assert.match(response.headers.get('cache-control') || '', /no-store/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), sample);
  }
  assert.equal(calls.length, 3);
  opts.doubaoApiKey = '';
  assert.equal((await audition('/voice-samples/doubao-vivi.mp3', true)).status, 409);
  assert.equal(calls.length, 3);
  assert.equal((await audition('/voice-samples/elevenlabs-alex.mp3', true)).status, 502);
  assert.equal(calls.length, 4, 'no speech request for an ambiguous or missing voice');
} finally {
  globalThis.fetch = localFetch;
  server.close();
}
console.log('35 audition aliases, consent, fixed text, two simulated providers and missing credentials passed');
