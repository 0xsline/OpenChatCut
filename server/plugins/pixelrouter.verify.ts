import assert from 'node:assert/strict';
import { KEY_NAMES, keyStatus, seedKeystore } from '../keystore.ts';
import { runProbe } from '../key-probes.ts';
import { buildSubmitImageArgs, buildSubmitVideoArgs } from '../../src/agent/tools/generate-tool-input.ts';
import { applyLiveKeyStatus, capabilitiesPrompt } from '../../src/agent/capabilities.ts';
import { validateImageRequest } from './image.ts';
import { validateSavedVideoRequest, validateVideoRequest } from './video-validation.ts';
import { generatePixelRouter, pixelRouterInput } from './pixelrouter.ts';

const key = 'pr_live_' + '0'.repeat(64);
const env = {
  ...Object.fromEntries(KEY_NAMES.map(name => [name, ''])),
  PIXEL_ROUTER_LIVE_KEY: key, PIXEL_ROUTER_IMAGE_MAX_USD: '0.05',
};
seedKeystore(env);
const { keys, caps, models } = keyStatus();
assert.equal(caps.image, true);
assert.equal(caps.video, false);
assert.equal(models.PIXEL_ROUTER_IMAGE_MAX_USD, '0.05');
assert.ok(!JSON.stringify(keyStatus()).includes(key));
applyLiveKeyStatus(keys);
assert.match(capabilitiesPrompt(caps), /Pixel Router\(model=pixelrouter\)/);

const args = { model: 'pixelrouter' as const, name: 'Dawn', prompt: 'Sunrise' };
const image = validateImageRequest(buildSubmitImageArgs({ ...args, aspectRatio: '1:1', imageSize: '1K' })).pixelRouterInput!;
assert.equal(image.resolution, '1k');
assert.equal(image.model, 'auto');
assert.equal(pixelRouterInput('image', { ...args, aspectRatio: 'auto' }).aspect_ratio, undefined);
assert.throws(() => validateImageRequest({ ...args, imageSize: '0.5K' }), /imageSize/);
const videoArgs = buildSubmitVideoArgs({ ...args, __operationId: 'test', pixelRouterModel: 'alibaba/wan-3-0-video', ratio: '9:16', durationSeconds: '8s', resolution: '720p' });
const video = validateVideoRequest(videoArgs);
assert.equal(video.durationSeconds, 8);
assert.equal(validateSavedVideoRequest(validateVideoRequest(args)).ratioSpecified, false);
const clip = pixelRouterInput('video', video);
assert.throws(() => buildSubmitVideoArgs({ ...args, refImages: ['file'] }), /refImages/);
assert.throws(() => buildSubmitImageArgs({ ...args, count: 2 }), /count/);
assert.throws(() => validateImageRequest({ ...args, referencePaths: ['/local'] }), /referencePaths/);
assert.throws(() => validateVideoRequest({ ...args, seed: 123 }), /seed/);
assert.throws(() => validateVideoRequest({ ...args, pixelRouterModel: 'invalid' }), /publisher/);

const originalFetch = globalThis.fetch;
const calls: { path: string; body: unknown; token: string | null }[] = [];
const responses: (Response | Error)[] = [];
globalThis.fetch = async (url, init) => {
  const headers = new Headers(init?.headers);
  assert.equal(headers.get('authorization'), 'Bearer ' + key);
  assert.equal(init?.redirect, 'error');
  const endpoint = new URL(String(url));
  assert.equal(endpoint.origin, 'https://pixelrouter.ai');
  calls.push({ path: endpoint.pathname, body: init?.body && JSON.parse(String(init.body)), token: headers.get('idempotency-key') });
  const next = responses.shift();
  if (!next || next instanceof Error) throw next;
  return next;
};
const reply = (body: object) => Response.json({ sandbox: false, ...body });
const quote = { type: 'image', model: 'bytedance/seedream-5-5', cost_usd: 0.04 };
const balance = { frozen: false, available_usd: 2, key_remaining_usd: 1 };
const id = 'live_12345678-1234-1234-1234-123456789abc';
const output = 'https://cdn.example.org/asset.jpg';
const waits: number[] = [];
const wait = async (ms: number) => waits.push(ms);
try {
  await assert.rejects(generatePixelRouter(clip), /positive USD limit/);
  assert.equal(calls.length, 0);
  responses.push(reply(balance));
  assert.ok((await runProbe('image/pixelrouter', { PIXEL_ROUTER_LIVE_KEY: key })).ok);
  assert.equal(calls.pop()?.path, '/v1/balance');

  responses.push(reply(quote), reply(quote), reply(balance), new Error('lost reply'),
    reply({ ...quote, id, status: 'unknown', retry_after_seconds: 2 }),
    reply({ ...quote, id, status: 'completed', output }));
  assert.equal(await generatePixelRouter(image, { wait }), output);
  assert.deepEqual(calls.map(c => c.path), ['/v1/quotes', '/v1/quotes', '/v1/balance', '/v1/generations', '/v1/generations', '/v1/generations/' + id]);
  assert.deepEqual(calls[0].body, { model: 'auto', type: 'image', prompt: 'Sunrise', aspect_ratio: '1:1', resolution: '1k', max_cost: 0.05 });
  assert.deepEqual(calls[3].body, { model: quote.model, type: 'image', prompt: 'Sunrise', aspect_ratio: '1:1', resolution: '1k', max_cost: 0.04 });
  assert.ok(calls[3].token);
  assert.deepEqual(calls[3], calls[4], 'lost response must replay identical body and token');
  assert.deepEqual(waits, [5000, 2000]);

  calls.length = 0;
  responses.push(reply({ ...quote, cost_usd: 0.06 }), reply({ ...quote, sandbox: true }),
    reply(quote), reply(quote), reply({ ...balance, key_remaining_usd: 0.01 }),
    Response.json({ error: key }, { status: 400 }));
  await assert.rejects(generatePixelRouter(image), /over-limit/);
  await assert.rejects(generatePixelRouter(image), /live response/);
  await assert.rejects(generatePixelRouter(image), /balance/);
  await assert.rejects(generatePixelRouter(image), error => error instanceof Error && !error.message.includes(key));
  assert.ok(calls.every(c => !c.path.includes('generations')));

  seedKeystore({ ...env, PIXEL_ROUTER_VIDEO_MAX_USD: '1' });
  const videoQuote = { type: 'video', model: clip.model, cost_usd: 0.6 };
  const done = { ...videoQuote, id, output: 'https://cdn.example.org/video.mp4', status: 'completed' };
  const registered: string[] = [];
  responses.push(reply(videoQuote), reply(balance), reply({ ...videoQuote, status: 'pending', id }), reply(done));
  calls.length = 0;
  const register = async (provider: string, receipt: string) => {
    assert.equal(calls.length, 3);
    registered.push(provider, receipt);
  };
  assert.equal(await generatePixelRouter(clip, { operationId: 'test', register, wait }), done.output);
  assert.deepEqual(registered, ['pixelrouter', id]);
  assert.deepEqual(calls[2].body, { ...clip, max_cost: 0.6 });

  calls.length = 0;
  responses.push(reply(done), reply({ ...done, output: 'http://internal/' }), reply({ ...done, status: 'failed' }));
  assert.equal(await generatePixelRouter(clip, { providerTaskId: id }), done.output);
  await assert.rejects(generatePixelRouter(clip, { providerTaskId: id }), /output/);
  await assert.rejects(generatePixelRouter(clip, { providerTaskId: id }), /failed/);
  await assert.rejects(generatePixelRouter(clip, { providerTaskId: '../' }), /receipt/);
  assert.ok(calls.every(c => c.path === '/v1/generations/' + id), 'resumption never resubmits');
  assert.equal(responses.length, 0);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Pixel Router image and video routing, spend limits and receipt recovery verified offline');
