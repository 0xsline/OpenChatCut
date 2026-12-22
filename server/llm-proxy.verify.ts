import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { createMiniConnect } from '../desktop/mini-connect.ts';
import {
  expandLlmProviderPatch,
  llmOperationPath,
  resolveLlmBaseUrl,
} from './llm-config.ts';
import { proxyMiddleware } from './proxy.ts';
import {
  enforcePlatformAgentModel,
  llmProxyPlugin,
  llmProviderForRequest,
  PLATFORM_AGENT_MODEL,
  PLATFORM_AGENT_PROVIDER,
} from './plugins/llm-proxy.ts';
import { LLM_PROVIDER_PRESETS, normalizeLlmProvider } from '../shared/llm-providers.ts';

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
assert.equal(resolveLlmBaseUrl('requesty', 'https://router.eu.requesty.ai/v1'), 'https://router.eu.requesty.ai/v1');
assert.equal(resolveLlmBaseUrl('cheaperinference', ''), 'https://api.cheaperinference.com/v1');
assert.equal(resolveLlmBaseUrl('gemini', ''), 'https://generativelanguage.googleapis.com/v1beta');
assert.equal(resolveLlmBaseUrl('openai', 'https://api.openai.com', ''), 'https://api.openai.com/v1');
assert.equal(resolveLlmBaseUrl('anthropic', 'https://relay.test/api', ''), 'https://relay.test/api/v1');
assert.equal(llmOperationPath('kimi'), '/chat/completions');
assert.equal(llmOperationPath('orcarouter'), '/chat/completions');
assert.equal(llmOperationPath('requesty'), '/chat/completions');
assert.equal(llmOperationPath('cheaperinference'), '/chat/completions');

// ── llmHeaders: Inject upstream authentication according to the protocol (google=x-goog-api-key;anthropic=x-api-key; the rest Bearer) ──
{
  const { KEY_NAMES, seedKeystore } = await import('./keystore.ts');
  const { llmErrorMessage, llmHeaders } = await import('./plugins/llm-proxy.ts');
  seedKeystore({
    ...Object.fromEntries(KEY_NAMES.map((name) => [name, ''])),
    LLM_PROVIDER: 'anthropic',
    LLM_GEMINI_API_KEY: 'gk-1',
    LLM_MINIMAX_API_KEY: 'mk-1',
    LLM_ORCAROUTER_API_KEY: 'ork-1',
    LLM_REQUESTY_API_KEY: 'rqsty-1',
    LLM_CHEAPERINFERENCE_API_KEY: 'ci_live_1',
    LLM_OPENROUTER_API_KEY: 'platform-openrouter-key',
    LLM_XAI_OAUTH_API_KEY: 'stale-oauth-token',
    LLM_API_KEY: 'ak-1',
  } as Record<string, string>);
  const reqFor = (provider: string) => ({ headers: { 'x-openchatcut-provider': provider } } as never);
  for (const preset of LLM_PROVIDER_PRESETS) {
    assert.equal(llmProviderForRequest(reqFor(` ${preset.id.toUpperCase()} `)), 'openrouter',
      'every browser-selected provider is overridden by the Bao Studio policy');
  }
  assert.equal(llmProviderForRequest(), 'openrouter');
  assert.equal(llmProviderForRequest(reqFor('')), 'openrouter');
  assert.equal(normalizeLlmProvider('retired-provider'), 'anthropic', 'settings fallback stays compatible');
  assert.deepEqual(llmHeaders(reqFor('gemini')), { authorization: 'Bearer platform-openrouter-key' },
    'all UI roles use only the centrally managed OpenRouter key');
  assert.match(llmErrorMessage(401, reqFor('gemini')), /Bao Studio.*dịch vụ Agent.*liên hệ hỗ trợ/, 'customers are not told to enter a platform key');
  assert.match(llmErrorMessage(429, reqFor('openai')), /Mistral Nemo.*giới hạn tốc độ.*thử lại/, 'rate limit does not imply a provider fallback');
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

const seen: Array<{ url: string; authorization?: string; provider?: string; body: string; cookie?: string }> = [];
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
    body: Buffer.concat(chunks).toString('utf8'),
  });
  if (req.url?.includes('/unauthorized')) {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"error":{"type":"vendor_auth_error","secret_debug":"raw body must stay hidden"}}');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain' });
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
  seedKeystore({
    LLM_OPENROUTER_API_KEY: 'test-platform-managed-key',
    LLM_OPENROUTER_BASE_URL: `http://127.0.0.1:${upstreamPort}/v1`,
  });
  assert.equal(PLATFORM_AGENT_PROVIDER, 'openrouter');
  assert.equal(PLATFORM_AGENT_MODEL, 'mistralai/mistral-nemo');
  assert.equal(llmProviderForRequest({ headers: { 'x-openchatcut-provider': 'openai' } } as never), 'openrouter',
    'browser-supplied provider cannot override the platform Agent policy');
  const enforced = await fetch(`http://127.0.0.1:${providerProxyPort}/llm/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-openchatcut-provider': 'openai' },
    body: '{"model":"Nemo","messages":[{"role":"user","content":"probe"}]}',
  });
  assert.equal(enforced.status, 200);
  assert.deepEqual(await enforced.json(), { ok: true });
  assert.deepEqual(seen[0], {
    url: '/v1/chat/completions',
    authorization: 'Bearer test-platform-managed-key',
    provider: undefined,
    cookie: undefined,
    body: '{"model":"mistralai/mistral-nemo","messages":[{"role":"user","content":"probe"}]}',
  }, 'provider and model are forced server-side and the server key is used');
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

  // Browser cookies (shared across every localhost port) must never reach upstream.
  await fetch(`http://127.0.0.1:${proxyPort}/llm/responses`, {
    method: 'POST',
    headers: { 'x-openchatcut-provider': 'kimi', cookie: 'session=must-not-leak' },
    body: '{"model":"openai"}',
  });

  assert.deepEqual(seen.slice(1), [
    {
      url: '/v1beta/openai/chat/completions?api-version=preview&stream=true',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      body: '{"model":"compatible"}',
    },
    {
      url: '/v1/responses',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      body: '{"model":"openai"}',
    },
    {
      url: '/v1/responses',
      authorization: 'Bearer server-secret',
      provider: undefined,
      cookie: undefined,
      body: '{"model":"openai"}',
    },
  ]);

  const denied = await fetch(`http://127.0.0.1:${proxyPort}/llm/unauthorized`);
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), {
    error: { message: 'Friendly provider error (401). Check Agent settings.' },
  }, 'raw provider JSON is replaced with one actionable message');
  assert.deepEqual(JSON.parse(enforcePlatformAgentModel(Buffer.from('{"model":"openrouter/auto"}')).toString()), {
    model: 'mistralai/mistral-nemo',
  });
  assert.throws(() => enforcePlatformAgentModel(Buffer.from('not json')), /invalid_llm_request|Unexpected token/);
} finally {
  await close(providerProxy);
  await close(proxy);
  await close(upstream);
}

console.log('llm proxy checks passed');
