import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createMiniConnect } from '../desktop/mini-connect.ts';
import {
  expandLlmProviderPatch,
  llmOperationPath,
  resolveLlmBaseUrl,
} from './llm-config.ts';
import { proxyMiddleware } from './proxy.ts';
import { llmProxyPlugin, llmProviderForRequest } from './plugins/llm-proxy.ts';
import { LLM_PROVIDER_PRESETS, normalizeLlmProvider, protocolForProvider } from '../shared/llm-providers.ts';

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return address.port;
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

assert.equal(resolveLlmBaseUrl('anthropic', ''), 'https://api.anthropic.com/v1');
assert.equal(resolveLlmBaseUrl('kimi', ''), 'https://api.moonshot.ai/v1');
assert.equal(resolveLlmBaseUrl('qwen', ''), 'https://dashscope-us.aliyuncs.com/compatible-mode/v1');
assert.equal(resolveLlmBaseUrl('glm', ''), 'https://open.bigmodel.cn/api/paas/v4');
assert.equal(resolveLlmBaseUrl('deepseek', ''), 'https://api.deepseek.com');
assert.equal(resolveLlmBaseUrl('minimax', ''), 'https://api.minimaxi.com/v1');
assert.equal(resolveLlmBaseUrl('orcarouter', ''), 'https://api.orcarouter.ai/v1');
assert.equal(resolveLlmBaseUrl('requesty', ''), 'https://router.requesty.ai/v1');
assert.equal(resolveLlmBaseUrl('api-route', ''), 'https://global.api-route.com/v1');
assert.equal(resolveLlmBaseUrl('requesty', 'https://router.eu.requesty.ai/v1'), 'https://router.eu.requesty.ai/v1');
assert.equal(resolveLlmBaseUrl('cheaperinference', ''), 'https://api.cheaperinference.com/v1');
assert.equal(resolveLlmBaseUrl('opper', ''), 'https://api.opper.ai/v3/compat');
assert.equal(protocolForProvider('hopbase'), 'openai-compatible');
assert.equal(resolveLlmBaseUrl('hopbase', ''), 'https://api.hop-base.com/v1');
assert.equal(resolveLlmBaseUrl('runcrate', ''), 'https://api.runcrate.ai/v1');assert.equal(resolveLlmBaseUrl('gemini', ''), 'https://generativelanguage.googleapis.com/v1beta');
assert.equal(resolveLlmBaseUrl('openai', 'https://api.openai.com', ''), 'https://api.openai.com/v1');
assert.equal(resolveLlmBaseUrl('anthropic', 'https://relay.test/api', ''), 'https://relay.test/api/v1');
assert.equal(llmOperationPath('kimi'), '/chat/completions');
assert.equal(llmOperationPath('orcarouter'), '/chat/completions');
assert.equal(llmOperationPath('requesty'), '/chat/completions');
assert.equal(llmOperationPath('api-route'), '/chat/completions');
assert.equal(llmOperationPath('cheaperinference'), '/chat/completions');
assert.equal(llmOperationPath('opper'), '/chat/completions');

assert.equal(llmOperationPath('hopbase'), '/chat/completions');
assert.equal(llmOperationPath('runcrate'), '/chat/completions');// ── llmHeaders: Inject upstream authentication according to the protocol (google=x-goog-api-key;anthropic=x-api-key; the rest Bearer) ──
{
  const { KEY_NAMES, seedKeystore } = await import('./keystore.ts');
  const { llmErrorMessage, llmHeaders } = await import('./plugins/llm-proxy.ts');
  assert.deepEqual(KEY_NAMES.filter(name => name.startsWith('LLM_HOPBASE_')).sort(), [
    'LLM_HOPBASE_API_KEY', 'LLM_HOPBASE_BASE_URL', 'LLM_HOPBASE_MODEL',
  ]);
  seedKeystore({
    ...Object.fromEntries(KEY_NAMES.map((name) => [name, ''])),
    LLM_PROVIDER: 'anthropic',
    LLM_GEMINI_API_KEY: 'gk-1',
    LLM_MINIMAX_API_KEY: 'mk-1',
    LLM_ORCAROUTER_API_KEY: 'ork-1',
    LLM_REQUESTY_API_KEY: 'rqsty-1',
    LLM_API_ROUTE_API_KEY: 'api-route-1',
    LLM_CHEAPERINFERENCE_API_KEY: 'ci_live_1',
    LLM_OPPER_API_KEY: 'op-1',
    LLM_XAI_OAUTH_API_KEY: 'stale-oauth-token',
    LLM_HOPBASE_API_KEY: 'hb-test',
    LLM_RUNCRATE_API_KEY: 'rc-1',
    LLM_API_KEY: 'ak-1',
  } as Record<string, string>);
  const reqFor = (provider: string) => ({ headers: { 'x-openchatcut-provider': provider } } as never);
  assert.throws(() => llmProviderForRequest(reqFor('retired-provider')), /Unsupported LLM provider/);
  for (const preset of LLM_PROVIDER_PRESETS) {
    assert.equal(llmProviderForRequest(reqFor(` ${preset.id.toUpperCase()} `)), preset.id);
  }
  assert.equal(llmProviderForRequest(), 'anthropic');
  assert.equal(llmProviderForRequest(reqFor('')), 'anthropic');
  assert.equal(normalizeLlmProvider('retired-provider'), 'anthropic', 'settings fallback stays compatible');
  assert.deepEqual(llmHeaders(reqFor('gemini')), { 'x-goog-api-key': 'gk-1' }, 'gemini 原生协议注入 x-goog-api-key');
  assert.deepEqual(llmHeaders(reqFor('minimax')), { authorization: 'Bearer mk-1' }, 'openai-compatible 厂商 Bearer');
  assert.deepEqual(llmHeaders(reqFor('orcarouter')), { authorization: 'Bearer ork-1' },
    'OrcaRouter 使用独立厂商 Key 和 OpenAI-compatible Bearer');
  assert.deepEqual(llmHeaders(reqFor('requesty')), { authorization: 'Bearer rqsty-1' },
    'Requesty uses its own provider key as an OpenAI-compatible Bearer');
  assert.deepEqual(llmHeaders(reqFor('api-route')), { authorization: 'Bearer api-route-1' },
    'API Route uses its own provider key as an OpenAI-compatible Bearer');
  assert.deepEqual(llmHeaders(reqFor('cheaperinference')), { authorization: 'Bearer ci_live_1' },
    'Cheaper Inference uses its own provider key as an OpenAI-compatible Bearer');
  assert.deepEqual(llmHeaders(reqFor('opper')), { authorization: 'Bearer op-1' },
    'Opper uses its own provider key as an OpenAI-compatible Bearer');
  assert.deepEqual(llmHeaders(reqFor('anthropic')), { 'x-api-key': 'ak-1', 'anthropic-version': '2023-06-01' }, 'anthropic x-api-key(经遗留迁移)');
  assert.equal(llmProviderForRequest(reqFor('hopbase')), 'hopbase');
  assert.deepEqual(llmHeaders(reqFor('hopbase')), { authorization: 'Bearer hb-test' });
  assert.deepEqual(llmHeaders(reqFor('runcrate')), { authorization: 'Bearer rc-1' },
    'Runcrate uses its own provider key as an OpenAI-compatible Bearer');  assert.deepEqual(llmHeaders(reqFor('anthropic')), { 'x-api-key': 'ak-1', 'anthropic-version': '2023-06-01' }, 'anthropic x-api-key(经遗留迁移)');  assert.deepEqual(llmHeaders(reqFor('xai-oauth')), {}, 'xAI OAuth 不回退到可能失效的持久化 token');
  assert.match(llmErrorMessage(401, reqFor('gemini')), /Gemini.*设置.*API Key/, '认证错误给设置入口');
  assert.match(llmErrorMessage(429, reqFor('openai')), /额度不足.*稍后重试/, '限流错误给额度提示');
}

const switched = expandLlmProviderPatch(new Map([['LLM_PROVIDER', 'openai']]), 'anthropic');
assert.deepEqual(Object.fromEntries(switched), {
  LLM_PROVIDER: 'openai',
  LLM_MODEL: '',
  LLM_BASE_URL: '',
});
const explicit = expandLlmProviderPatch(new Map([
  ['LLM_PROVIDER', 'openai'],
  ['LLM_MODEL', 'gpt-custom'],
  ['LLM_BASE_URL', 'https://relay.test/v2'],
]), 'anthropic');
assert.equal(explicit.get('LLM_MODEL'), 'gpt-custom');
assert.equal(explicit.get('LLM_BASE_URL'), 'https://relay.test/v2');

const seen: Array<{ url: string; authorization?: string; provider?: string; body: string; cookie?: string; origin?: string }> = [];
const upstream = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  seen.push({
    url: req.url ?? '',
    authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
    provider: typeof req.headers['x-openchatcut-provider'] === 'string'
      ? req.headers['x-openchatcut-provider']
      : undefined,
    cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
    origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    body: Buffer.concat(chunks).toString('utf8'),
  });
  if (req.headers.origin) {
    res.writeHead(403);
    res.end('Cross-origin requests disabled');
    return;
  }
  if (req.url?.includes('/unauthorized')) {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"error":{"type":"vendor_auth_error","secret_debug":"raw body must stay hidden"}}');
    return;
  }
  const streaming = req.url?.includes('/events');
  res.writeHead(200, {
    'content-type': streaming ? 'text/event-stream' : 'text/plain',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Expose-Headers': 'X-Fixture',
    'Set-Cookie': 'fixture=test',
  });
  if (streaming) { res.end('data: fixture\n\n'); return; }
  res.end('{"ok":true}');
});
const upstreamPort = await listen(upstream);

let target = `http://127.0.0.1:${upstreamPort}/v1beta/openai?api-version=preview`;
const app = createMiniConnect((error) => { throw error; });
app.use('/llm', proxyMiddleware({
  target: () => target,
  headers: () => ({ authorization: 'Bearer server-secret' }),
  forceJsonContentType: true,
  errorMessage: (status) => `Friendly provider error (${status}). Check Agent settings.`,
}));
const proxy = createServer(app.handle);
const proxyPort = await listen(proxy);
const providerApp = createMiniConnect((error) => { throw error; });
const configureProvider = llmProxyPlugin().configureServer;
assert.equal(typeof configureProvider, 'function');
if (typeof configureProvider === 'function') {
  await configureProvider.call({} as never, { middlewares: providerApp } as never);
}
const providerProxy = createServer(providerApp.handle);
const providerProxyPort = await listen(providerProxy);

try {
  const { seedKeystore } = await import('./keystore.ts');
  seedKeystore({ LLM_PROVIDER: 'anthropic', LLM_ANTHROPIC_BASE_URL: `http://127.0.0.1:${upstreamPort}/v1` });
  const origin = `http://127.0.0.1:${providerProxyPort}`;
  const editor = { origin, 'sec-fetch-site': 'same-origin' };
  const events = origin + '/llm/events';
  for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
    for (const headers of [
      {}, { ...editor, origin: 'http://example.invalid' },
      { ...editor, 'sec-fetch-site': 'same-site' }, { ...editor, 'sec-fetch-site': 'cross-site' },
    ]) {
      const response = await fetch(events, { method, headers });
      assert.equal(response.status, 403, method);
      await response.text();
    }
  }
  const unsupported = await fetch(`http://127.0.0.1:${providerProxyPort}/llm/messages`, {
    method: 'POST',
    headers: { ...editor, 'x-openchatcut-provider': 'retired-provider' },
    body: '{}',
  });
  assert.equal(unsupported.status, 400);
  assert.deepEqual(await unsupported.json(), { error: { message: 'Unsupported LLM provider' } });
  assert.equal(seen.length, 0, 'unsupported provider must not reach the configured fallback upstream');
  const stream = await fetch(events, { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(stream.status, 200);
  assert.equal(stream.headers.get('content-type'), 'text/event-stream');
  assert.equal(stream.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(stream.headers.get('cache-control'), 'no-store');
  assert.equal(stream.headers.has('set-cookie'), false);
  assert.ok(![...stream.headers.keys()].some(name => name.startsWith('access-control-')));
  assert.equal(await stream.text(), 'data: fixture\n\n');
  const message = await fetch(origin + '/llm/messages', { method: 'POST', headers: editor, body: '{}' });
  assert.equal(message.status, 200);
  await message.text();
  assert.equal(seen.length, 2, 'only the two approved calls reached the provider');
  seen.length = 0;
  const first = await fetch(`http://127.0.0.1:${proxyPort}/llm/chat/completions?stream=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-openchatcut-provider': 'kimi' },
    body: '{"model":"compatible"}',
  });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'application/json');
  assert.deepEqual(await first.json(), { ok: true });

  target = `http://127.0.0.1:${upstreamPort}/v1`;
  await fetch(`http://127.0.0.1:${proxyPort}/llm/responses`, {
    method: 'POST',
    body: '{"model":"openai"}',
  });

  // Browser cookies (shared across every localhost port) and the app's Origin must never reach upstream.
  const fromBrowser = await fetch(`http://127.0.0.1:${proxyPort}/llm/responses`, {
    method: 'POST',
    headers: { 'x-openchatcut-provider': 'kimi', cookie: 'session=must-not-leak', origin: `http://127.0.0.1:${proxyPort}` },
    body: '{"model":"openai"}',
  });
  assert.equal(fromBrowser.status, 200, 'the upstream should accept a relayed browser request');

  assert.deepEqual(seen, [
    {
      url: '/v1beta/openai/chat/completions?api-version=preview&stream=true',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      origin: undefined,
      body: '{"model":"compatible"}',
    },
    {
      url: '/v1/responses',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      origin: undefined,
      body: '{"model":"openai"}',
    },
    {
      url: '/v1/responses',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      origin: undefined,
      body: '{"model":"openai"}',
    },
  ]);

  const denied = await fetch(`http://127.0.0.1:${proxyPort}/llm/unauthorized`);
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), {
    error: { message: 'Friendly provider error (401). Check Agent settings.' },
  }, 'raw provider JSON is replaced with one actionable message');
} finally {
  await close(providerProxy);
  await close(proxy);
  await close(upstream);
}

console.log('llm proxy checks passed');
