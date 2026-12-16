// Local HTTP contract. No real keys, provider traffic or persistent settings.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { DECISIONS, decisionServices } from '../../shared/decision.ts';
import { decisionCatalog } from '../../shared/decision-catalog.ts';
import { NON_SECRET_NAMES } from '../keystore-names.ts';
import { createJevHandler } from '../plugins/jev.ts';
import { parseJevInput, scoreWithJev, type JevDeps } from './jev.ts';

assert.equal(NON_SECRET_NAMES.has('TYPESAFE_API_KEY'), false);
for (const flag of ['JEV_CLEANUP', 'JEV_ROUTING', 'JEV_HIGHLIGHTS']) assert.ok(NON_SECRET_NAMES.has(flag));
const cleanup = parseJevInput({ task: 'cleanup', candidates: ['再说一次。', '正文。'] });
const controller = new AbortController();
const signal = controller.signal;
let enabled = false;
let calls = 0;
const deps: JevDeps = {
  readKey: name => name === 'TYPESAFE_API_KEY' ? 'fixture' : enabled && name.startsWith('JEV_') ? '1' : '',
  fetch: async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'jev-1.14.0');
    assert.ok(!String(init?.body).includes('fixture'));
    assert.ok(Buffer.byteLength(String(init?.body)) <= 48_000);
    assert.ok(Object.values(body.questions).every(q => (q as { type: string }).type === 'noul'));
    if (body.questions.c24 && body.state.candidates.c24 === '25') {
      assert.equal(body.state.candidates.c22, '23', 'context survives a batch boundary');
    }
    const answers = Object.fromEntries(Object.keys(body.questions).map(id => [id, { noul: 0.75 }]));
    return Response.json({ answers, private: 'should not leak' });
  },
};
const server = createServer(createJevHandler(deps));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = 'http://127.0.0.1:' + address.port + '/api/decision/jev';
  const post = (body: unknown, type = 'application/json') => fetch(url, {
    method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body),
  });
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await post(cleanup, 'text/plain')).status, 415);
  assert.equal((await post(cleanup)).status, 403);
  enabled = true;
  for (const invalid of [
    {}, null, { task: 'proxy', candidates: ['x'] }, { ...cleanup, candidates: [' '] },
    { ...cleanup, topic: 'bad' }, { ...cleanup, candidates: Array(241).fill('word') },
    { task: 'routing', candidates: ['one'] }, { ...cleanup, candidates: ['a'.repeat(1201)] },
  ]) assert.equal((await post(invalid)).status, 400);
  assert.equal((await post('x'.repeat(400_000))).status, 413);
  assert.equal(calls, 0);
  const response = await post({
    task: 'highlights', candidates: ['正文。'], topic: '主题', model: 'invalid', endpoint: 'invalid',
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { scores: [{ match: 0.75, complete: 0.75, engaging: 0.75 }] });
  const batched = await post({ ...cleanup, candidates: Array.from({ length: 25 }, (_, i) => String(i + 1)) });
  assert.equal((await batched.json()).scores.length, 25);
  assert.equal(calls, 3);
  const long = await post({ ...cleanup, candidates: Array(24).fill('录'.repeat(1150)) });
  assert.equal((await long.json()).scores.length, 24);
  assert.ok(calls > 4);
} finally {
  server.close();
  await once(server, 'close');
}

const check = (fetch: typeof globalThis.fetch) => scoreWithJev(cleanup, signal, { ...deps, fetch });
for (const value of [null, 2, -1, '0.8', undefined]) {
  await assert.rejects(check(async () => Response.json({
    answers: { c0: { noul: 0.9 }, c1: { noul: value } },
  })), /invalid_response/);
}
await assert.rejects(check(async () => Response.json({ answers: { c0: { noul: 1 } } })), /invalid_response/);
await assert.rejects(check(async () => new Response('provider details', { status: 401 })), /^Error: authentication$/);
await assert.rejects(check(async () => new Response('', { status: 429 })), /rate_limit/);
await assert.rejects(check(async () => { throw new Error('sensitive details'); }), /^Error: unavailable$/);
// Drive each listed model through the production adapter with a local mock.
for (const service of decisionServices) {
  const profile = DECISIONS[service];
  assert.ok(!NON_SECRET_NAMES.has(profile.key));
  assert.ok(NON_SECRET_NAMES.has(profile.model));
  for (const { id } of decisionCatalog[service]) {
    const values: Record<string, string> = {
      DECISION_PROVIDER: service, JEV_CLEANUP: '1', [profile.key]: 'fixture-' + service,
      [profile.model]: id, CLOUDFLARE_DECISION_ACCOUNT_ID: 'a'.repeat(32),
    };
    const urls = {
      typesafe: 'https://api.typesafe.ai/v1/systemone',
      liquid: 'https://api.liquid.ai/decisions/v1/systemone',
      openrouter: 'https://openrouter.ai/api/v1/decisions',
      cloudflare: 'https://api.cloudflare.com/client/v4/accounts/' + 'a'.repeat(32) + '/ai/run/@cf/cloudflare/' + id,
    };
    const scores = await scoreWithJev(cleanup, signal, {
      readKey: name => values[name] ?? '',
      fetch: async (url, init) => {
        assert.equal(url, urls[service]);
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-' + service);
        assert.equal(JSON.parse(String(init?.body)).model, service === 'cloudflare' ? undefined : id);
        const result = { answers: { c0: { type: 'noul', noul: 0.2 }, c1: { type: 'noul', noul: 0.9 } } };
        return Response.json(service === 'cloudflare' ? { success: true, result } : result);
      },
    });
    assert.deepEqual(scores.map(score => score.match), [0.2, 0.9]);
  }
}
assert.ok(!NON_SECRET_NAMES.has('CLOUDFLARE_DECISION_ACCOUNT_ID'));
for (const selected of ['off', 'unknown', 'cloudflare', 'liquid', 'openrouter']) {
  const readKey = (name: string) => name === 'DECISION_PROVIDER' ? selected
    : name === 'TYPESAFE_API_KEY' ? 'unrelated' : name === 'JEV_CLEANUP' ? '1' : '';
  await assert.rejects(scoreWithJev(cleanup, signal, { readKey, fetch: async () => assert.fail() }), /disabled/);
}
const cloud = { JEV_ROUTING: '1', DECISION_PROVIDER: 'cloudflare', CLOUDFLARE_DECISION_TOKEN: 'fixture',
  CLOUDFLARE_DECISION_ACCOUNT_ID: 'b'.repeat(32) } as Record<string, string>;
const batches: number[] = [];
const large = parseJevInput({ task: 'routing', candidates: Array(145).fill('test'), request: 'search' });
await scoreWithJev(large, signal, { readKey: name => cloud[name] ?? '', fetch: async (_url, init) => {
  const ids = Object.keys(JSON.parse(String(init?.body)).questions);
  batches.push(ids.length);
  return Response.json({ success: true, result: { answers: Object.fromEntries(ids.map(id => [id, { noul: 0.3 }])) } });
} });
assert.deepEqual(batches, [64, 64, 17]);
await assert.rejects(scoreWithJev(large, signal, { readKey: name => cloud[name] ?? '', fetch: async () => {
  cloud.DECISION_PROVIDER = 'off';
  return Response.json({});
} }), /disabled/);
controller.abort();
await assert.rejects(scoreWithJev(cleanup, signal, deps), /cancelled/);
console.log('Jev server verified: opt-in, HTTP validation, fixed destination, batching, cancellation and redacted failures.');
