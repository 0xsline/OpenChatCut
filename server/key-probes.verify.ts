// checks:key-probes pure logic - detection table coverage, override whitelist, status classification,
// MiniMax base_resp post-check, runProbe does not hit the network early exit. There are no real network requests in the whole process.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LLM_PROVIDER_PRESETS } from '../shared/llm-providers.ts';

// Directory probes answer from the runtime profile, which resolves once at module load
// out of HOME and the profile environment. Pin both to a throwaway home before importing
// the module under test: otherwise a developer's own storage root, or an exported dev
// profile id, decides the outcome of the directory assertions below.
const fixtureHome = mkdtempSync(join(tmpdir(), 'openchatcut-key-probes-'));
process.env.HOME = fixtureHome;
process.env.USERPROFILE = fixtureHome;
delete process.env.OPENCHATCUT_DEV_PROFILE_ID;
delete process.env.OPENCHATCUT_DATA_DIR;
process.on('exit', () => rmSync(fixtureHome, { recursive: true, force: true }));

const {
  PROBES, classifyStatus, makeGetter, minimaxPostCheck, networkMessage, runProbe, runProxyProbe,
} = await import('./key-probes.ts');

// 1. One-to-one correspondence with the provider page of settingsSchema (the page key has the same name); the llm page is derived from the preset,
// Synchronize this list when adding other capability pages.
const EXPECTED_PAGES = [
  ...LLM_PROVIDER_PRESETS.map((preset) => `llm/${preset.id}`),
  'jev/typesafe', 'jev/liquid', 'jev/cloudflare', 'jev/openrouter',
  'image/openai', 'image/gemini', 'image/minimax', 'image/wavespeed', 'image/byteplus', 'image/xai', 'image/agnes',
  'image/fal', 'video/fal', 'video/gemini-omni', 'transcription/local',
  'sound/elevenlabs', 'sound/sonilo',
  'voice/elevenlabs', 'voice/openai', 'voice/gemini', 'voice/mistral', 'voice/cartesia',
  'voice/doubao', 'voice/minimax', 'voice/inworld', 'voice/fishaudio', 'voice/speechify', 'voice/xiaomi',
  'video/seedance', 'video/kling', 'video/hailuo', 'video/byteplus', 'video/xai', 'video/ofox', 'video/agnes',
  'music/mureka', 'music/minimax', 'music/atlas', 'music/sonilo',
  'stock/pexels', 'stock/pixabay', 'stock/unsplash', 'stock/freesound',
  'transcription/assemblyai', 'transcription/openai', 'transcription/mistral',
  'transcription/deepgram', 'transcription/groq', 'transcription/elevenlabs', 'transcription/cartesia',
  'sandbox/e2b',
  'web/firecrawl',
  'web/keenable',
  'web/contextdev',
  'publish/upload-post',
  'storage/r2', 'storage/local',
];
for (const page of EXPECTED_PAGES) assert.ok(PROBES[page], `probe missing for ${page}`);
assert.equal(Object.keys(PROBES).length, EXPECTED_PAGES.length, 'PROBES 有清单外的多余页');

// 2. Override whitelist: items outside the whitelist will be discarded, empty values ​​will not be covered, and values ​​will be trimmed.
{
  const get = makeGetter({ ELEVENLABS_API_KEY: '  k1  ', NOT_A_KEY: 'x', LLM_API_KEY: '   ' });
  assert.equal(get('ELEVENLABS_API_KEY'), 'k1');
  assert.equal(get('LLM_API_KEY'), '');   // Blank override does not take effect; keystore is not seeded and has no value
  assert.equal(get('MINIMAX_API_KEY'), '');
}

// 3. Status classification: Authentication / Address / Current Limiting / Others, each has a clear conclusion.
assert.equal(classifyStatus(401, '').ok, false);
assert.match(classifyStatus(401, '').message, /鉴权失败/);
assert.match(classifyStatus(403, '').message, /鉴权失败/);
assert.match(classifyStatus(404, '').message, /Base URL/);
assert.equal(classifyStatus(429, '').ok, true);
assert.match(classifyStatus(429, '').message, /限流/);
{
  const r = classifyStatus(500, 'boom\n  line2\ttail');
  assert.equal(r.ok, false);
  assert.match(r.message, /HTTP 500 · boom line2 tail/); // flatten whitespace
  assert.ok(classifyStatus(500, 'x'.repeat(500)).message.length < 200, '厂商长报错要截断');
}

// 4. MiniMax base_resp:0 = success; non-0 means provider-level failure (HTTP 200 is also considered a failure); non-JSON is released.
assert.equal(minimaxPostCheck(JSON.stringify({ base_resp: { status_code: 0 } })), null);
assert.match(minimaxPostCheck(JSON.stringify({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } })) ?? '', /1004.*鉴权失败/);
assert.match(minimaxPostCheck(JSON.stringify({ base_resp: { status_code: 2049 } })) ?? '', /2049/);
assert.equal(minimaxPostCheck('not json'), null);

// 5. Network layer failure copy: clearly "does not mean Key error", and timeout is worded separately.
assert.match(networkMessage(new TypeError('fetch failed')), /网络不可达[\s\S]*不代表 Key 错误/);
assert.match(networkMessage(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), /超时/);

// 6. runProbe exits early: Unknown page / Key is not configured and does not connect to the network (keystore is empty, synchronization will return).
{
  const unknown = await runProbe('nope/vendor', {});
  assert.equal(unknown.ok, false);
  assert.match(unknown.message, /暂不支持/);
  const unconfigured = await runProbe('voice/elevenlabs', {});
  assert.equal(unconfigured.ok, false);
  assert.match(unconfigured.message, /尚未填写 API Key/);
  // Doubao needs its API key: empty overrides stay unconfigured
  const half = await runProbe('voice/doubao', { DOUBAO_TTS_API_KEY: ' ' });
  assert.match(half.message, /尚未填写 API Key/);
}

// 6b. Doubao connection test sends the configured speaker verbatim.
{
  const originalFetch = globalThis.fetch;
  let speaker = '';
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { references?: Array<{ speaker?: string }> };
    speaker = body.references?.[0]?.speaker ?? '';
    return Response.json({ audio: 'AA==' });
  };
  try {
    const result = await runProbe('voice/doubao', { DOUBAO_TTS_API_KEY: 'doubao-key', DOUBAO_TTS_VOICE_ID: 'S_5wulnA7i2' });
    assert.equal(result.ok, true);
    assert.equal(speaker, 'S_5wulnA7i2', 'probe uses the saved speaker instead of the built-in sample');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7. Proxy page uses its own connectivity semantics rather than provider/API-key language.
{
  const missing = await runProxyProbe({ PROXY_URL: '' });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /尚未填写代理地址/);
  const malformed = await runProxyProbe({ PROXY_URL: 'not a proxy url' });
  assert.equal(malformed.ok, false);
  assert.match(malformed.message, /代理地址格式无效/);
}

// 7. Media probes normalize Base URLs exactly like the runtime: keep an existing version suffix and add a missing one.
{
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return Response.json({ data: [] });
  };
  try {
    await runProbe('voice/openai', { OPENAI_API_KEY: 'test', IMAGE_BASE_URL: 'https://proxy.example/v1/' });
    await runProbe('voice/gemini', { GEMINI_API_KEY: 'test', GEMINI_BASE_URL: 'https://proxy.example/v1beta' });
    await runProbe('voice/mistral', { LLM_MISTRAL_API_KEY: 'test', LLM_MISTRAL_BASE_URL: 'https://proxy.example' });
    assert.deepEqual(urls, [
      'https://proxy.example/v1/models',
      'https://proxy.example/v1beta/models?pageSize=1',
      'https://proxy.example/v1/models',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7b. Requesty checks the key on /models, then lists the curated /models/managed ids; a rejected key stops there.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  let keyStatus = 200;
  let managedStatus = 200;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    if (url.endsWith('/models/managed')) {
      return Response.json({ data: [{ id: 'gpt-5.4-mini' }] }, { status: managedStatus });
    }
    return Response.json({ data: [{ id: 'openai/gpt-4o-mini' }] }, { status: keyStatus });
  };
  try {
    const ok = await runProbe('llm/requesty', { LLM_REQUESTY_API_KEY: 'rq-test' });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.models, ['gpt-5.4-mini']);
    assert.deepEqual(calls, [
      { url: 'https://router.requesty.ai/v1/models', auth: 'Bearer rq-test' },
      { url: 'https://router.requesty.ai/v1/models/managed', auth: null },
    ]);
    managedStatus = 500;
    const fallback = await runProbe('llm/requesty', { LLM_REQUESTY_API_KEY: 'rq-test' });
    assert.deepEqual(fallback.models, ['openai/gpt-4o-mini']);
    calls.length = 0;
    keyStatus = 403;
    const rejected = await runProbe('llm/requesty', { LLM_REQUESTY_API_KEY: 'rq-bad' });
    assert.equal(rejected.ok, false);
    assert.equal(calls.length, 1, 'a rejected key never reaches the managed list');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7c. API Route uses the standard authenticated OpenAI-compatible model catalog.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return Response.json({ data: [{ id: 'gpt-5.5' }] });
  };
  try {
    const result = await runProbe('llm/api-route', { LLM_API_ROUTE_API_KEY: 'test-key' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.models, ['gpt-5.5']);
    assert.deepEqual(calls, [{ url: 'https://global.api-route.com/v1/models', auth: 'Bearer test-key' }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// Infron checks the key on /balance. The public catalog has mixed modalities.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  const creds = { LLM_INFRON_API_KEY: 'infron-test' };
  const chat = {
    id: 'openai/gpt-4o-mini', category_type: 'LLM', deprecated: false, is_display_only: false,
    supported_endpoint_types: ['openai'], input_modalities: ['image', 'Text'], output_modalities: ['Text'],
  };
  let status = 200;
  let valid = true;
  let offline = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    assert.equal(init?.redirect, 'error');
    if (url.endsWith('/balance')) {
      return Response.json({ account_name: 'private-name', credit_balance: valid ? 0 : null }, { status });
    }
    if (url.startsWith('https://proxy.test/')) return Response.json({ data: [{ id: 'local-alias' }] });
    if (offline) throw new Error('no catalog');
    return Response.json({ data: [
      chat, chat, null, { ...chat, id: 'video', category_type: 'Video' },
      { ...chat, id: 'deprecated', deprecated: true }, { ...chat, id: 'preview', is_display_only: true },
      { ...chat, id: 'other-api', supported_endpoint_types: [] }, { ...chat, id: 'audio-only', input_modalities: ['audio'] },
      { ...chat, id: 'image', output_modalities: ['image'] }, { ...chat, id: 'malformed', input_modalities: 'text' },
    ] });
  };
  try {
    assert.equal((await runProbe('llm/infron', {})).ok, false);
    assert.equal(calls.length, 0);
    const ok = await runProbe('llm/infron', creds);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.models, [chat.id]);
    assert.deepEqual(calls, [
      { url: 'https://api.onerouter.pro/v1/balance', auth: 'Bearer infron-test' },
      { url: 'https://llm.onerouter.pro/v1/models', auth: null },
    ]);
    assert.doesNotMatch(JSON.stringify(ok), /private-name|credit_balance|infron-test/);
    offline = true;
    const missing = await runProbe('llm/infron', creds);
    assert.equal(missing.ok, true);
    assert.deepEqual(missing.models, []);
    valid = false;
    for (status of [200, 401, 403, 429, 503]) {
      calls.length = 0;
      const failure = await runProbe('llm/infron', creds);
      assert.equal(failure.ok, false);
      assert.equal(calls.length, 1);
      assert.doesNotMatch(JSON.stringify(failure), /private-name|credit_balance|infron-test/);
    }
    calls.length = 0;
    const proxy = await runProbe('llm/infron', { ...creds, LLM_INFRON_BASE_URL: 'https://proxy.test/v1' });
    assert.deepEqual(proxy.models, ['local-alias']);
    assert.deepEqual(calls, [{ url: 'https://proxy.test/v1/models', auth: 'Bearer infron-test' }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7c. Cheaper Inference checks the key on /models and lists only the chat (type "text") models.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return Response.json({
      data: [
        { id: 'gpt-5.4-mini', type: 'text' },
        { id: 'claude-sonnet-5', type: 'text' },
        { id: 'image-model', type: 'image' },
        { id: 'video-model', type: 'video' },
      ],
    });
  };
  try {
    const ok = await runProbe('llm/cheaperinference', { LLM_CHEAPERINFERENCE_API_KEY: 'ci_live_test' });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.models, ['claude-sonnet-5', 'gpt-5.4-mini']);
    assert.deepEqual(calls, [
      { url: 'https://api.cheaperinference.com/v1/models', auth: 'Bearer ci_live_test' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7d. Opper checks the key on /v3/compat/models and leaves embedding models out of the chat list.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return Response.json({
      data: [
        { id: 'claude-sonnet-4-6', opper: { kind: 'pool', type: 'llm' } },
        { id: 'anthropic/claude-sonnet-4-6', opper: { kind: 'model', type: 'llm' } },
        { id: 'gpt-5.4-mini', opper: { kind: 'pool', type: 'llm' } },
        { id: 'openai/text-embedding-3-small', opper: { kind: 'model', type: 'embedding' } },
      ],
    });
  };
  try {
    const ok = await runProbe('llm/opper', { LLM_OPPER_API_KEY: 'op_test' });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.models, ['anthropic/claude-sonnet-4-6', 'claude-sonnet-4-6', 'gpt-5.4-mini']);
    assert.deepEqual(calls, [
      { url: 'https://api.opper.ai/v3/compat/models', auth: 'Bearer op_test' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7d. Runcrate uses the generic OpenAI-compatible probe: Bearer key on /models.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; auth: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return Response.json({ data: [{ id: 'zai-org/GLM-5.3' }, { id: 'deepseek-ai/DeepSeek-V4.1-Flash' }] });
  };
  try {
    const ok = await runProbe('llm/runcrate', { LLM_RUNCRATE_API_KEY: 'rc-test' });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.models, ['deepseek-ai/DeepSeek-V4.1-Flash', 'zai-org/GLM-5.3']);
    assert.deepEqual(calls, [
      { url: 'https://api.runcrate.ai/v1/models', auth: 'Bearer rc-test' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

{
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => { requests++; throw new Error('unexpected network request'); };
  try {
    assert.equal((await runProbe('web/contextdev', { CONTEXT_DEV_API_KEY: '' })).ok, false);
    const local = await runProbe('web/contextdev', { CONTEXT_DEV_API_KEY: 'test-only-key' });
    assert.equal(local.ok, true);
    assert.match(local.message, /未验证鉴权/);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 7e. Keenable tests without a key: the public path plus the app-identifier header;
// an optional saved key switches to the authenticated path, which only lifts limits.
{
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; title: string | null; key: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), title: headers.get('X-Keenable-Title'), key: headers.get('X-API-Key') });
    return Response.json({ query: 'OpenChatCut connection test', results: [] });
  };
  try {
    const keyless = await runProbe('web/keenable', {});
    assert.equal(keyless.ok, true, 'keyless Keenable passes the connection test');
    assert.deepEqual(calls, [{
      url: 'https://api.keenable.ai/v1/search/public',
      title: 'OpenChatCut',
      key: null,
    }]);
    calls.length = 0;
    const keyed = await runProbe('web/keenable', { KEENABLE_API_KEY: 'keen-test' });
    assert.equal(keyed.ok, true);
    assert.deepEqual(calls, [{
      url: 'https://api.keenable.ai/v1/search',
      title: 'OpenChatCut',
      key: 'keen-test',
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 8. Local storage directory probe: empty group needs = can be tested if not filled in (not set = default directory); the relative path is configured// Level failure (postCheck copy, no HTTP prefix); success copy goes to okText. Neither case touched the plate.
{
  const unset = await runProbe('storage/local', {});
  assert.equal(unset.ok, true);
  assert.match(unset.message, /默认目录 .*public[/\\]media[/\\]uploads/); // The copy has a machine-related absolute path and only anchors the tail section.
  const relative = await runProbe('storage/local', { MEDIA_DIR: 'relative/path' });
  assert.equal(relative.ok, false);
  assert.match(relative.message, /绝对路径/);
  assert.doesNotMatch(relative.message, /HTTP/);
}

// 9. Project storage root probe: a local disk check, never a network request. Empty = the
// default root (legal), relative path rejected, writable folder accepted, and a root
// pinned by the environment refuses the change instead of pretending to accept it.
{
  const unset = await runProbe('storage/projects', { OPENCHATCUT_DATA_DIR: '' });
  assert.equal(unset.ok, true);
  assert.match(unset.message, /默认目录 .*\.openchatcut/); // machine-dependent absolute path, anchor the tail only

  const relative = await runProbe('storage/projects', { OPENCHATCUT_DATA_DIR: 'relative/saves' });
  assert.equal(relative.ok, false);
  assert.match(relative.message, /绝对路径/);
  assert.doesNotMatch(relative.message, /HTTP/);

  const target = join(fixtureHome, 'Saves');
  const writable = await runProbe('storage/projects', { OPENCHATCUT_DATA_DIR: target });
  assert.equal(writable.ok, true);
  assert.match(writable.message, /目录可写/);

  // Without the field in the payload, the probe tests the root already recorded by the
  // settings UI, so "test connection" answers for the storage actually in use.
  mkdirSync(join(fixtureHome, '.openchatcut'), { recursive: true });
  writeFileSync(
    join(fixtureHome, '.openchatcut', 'data-dir.json'),
    JSON.stringify({ version: 1, dataDir: target }),
  );
  const recorded = await runProbe('storage/projects', {});
  assert.equal(recorded.ok, true);
  // A Windows path interpolated into a RegExp loses separators to escape
  // sequences ("\T", "\S"), so match the recorded path literally.
  assert.ok(
    recorded.message.includes(`目录可写 · ${target}`),
    `expected the recorded root to be reported, got: ${recorded.message}`,
  );
  process.env.OPENCHATCUT_DATA_DIR = target;
  try {
    const pinned = await runProbe('storage/projects', { OPENCHATCUT_DATA_DIR: join(fixtureHome, 'Elsewhere') });
    assert.equal(pinned.ok, false);
    assert.match(pinned.message, /固定/);
  } finally {
    delete process.env.OPENCHATCUT_DATA_DIR;
  }
}

// Directory pages follow provider cursors, never a response-supplied URL.
{
  const original = globalThis.fetch;
  const calls: URL[] = [];
  let mode = 'google';
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push(url);
      assert.equal(init?.redirect, 'error');
      const headers = new Headers(init?.headers);
      if (mode === 'google') {
        assert.equal(headers.get('x-goog-api-key'), 'fixture');
        if (url.searchParams.has('pageToken')) return Response.json({ models: [
          { name: 'models/second' }, { name: 'models/first' }, { name: 'models/veo-3' }, null,
        ] });
        return Response.json({ nextPageToken: 'https://other.invalid/?x=1&y=2', models: [
          { name: 'models/first', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/no-chat', supportedGenerationMethods: ['embedContent'] },
        ] });
      }
      if (mode === 'anthropic' || mode === 'loop') {
        assert.equal(headers.get('x-api-key'), 'fixture');
        if (mode === 'anthropic' && url.searchParams.has('after_id')) {
          return Response.json({ data: [{ id: 'claude-next' }], has_more: false });
        }
        return Response.json({ data: [{ id: 'claude-first' }], has_more: true, last_id: 'cursor' });
      }
      return Response.json({ data: [
        { id: 'openai/gpt-image-2' }, { id: 'whisper-1' }, { id: 'text-embedding-3-small' },
        { id: 'vision-chat', architecture: { output_modalities: ['text', 'image'] } },
        { id: 'music', architecture: { output_modalities: ['audio'] } },
        { id: 'local/alias:v2' }, { id: 'local/alias:v2' }, {}, null,
      ] });
    }) as typeof fetch;
    const google = await runProbe('llm/gemini', { LLM_GEMINI_API_KEY: 'fixture' });
    assert.deepEqual(google.models, ['first', 'second']);
    assert.equal(calls[0]!.origin, calls[1]!.origin);
    assert.equal(calls[1]!.searchParams.get('pageToken'), 'https://other.invalid/?x=1&y=2');
    mode = 'anthropic';
    const anthropic = await runProbe('llm/anthropic', { LLM_ANTHROPIC_API_KEY: 'fixture' });
    assert.deepEqual(anthropic.models, ['claude-first', 'claude-next']);
    assert.equal(calls[3]!.searchParams.get('after_id'), 'cursor');
    mode = 'loop';
    assert.equal((await runProbe('llm/anthropic', { LLM_ANTHROPIC_API_KEY: 'fixture' })).ok, false);
    mode = 'gateway';
    assert.deepEqual((await runProbe('llm/openai', { LLM_OPENAI_API_KEY: 'fixture' })).models,
      ['local/alias:v2', 'vision-chat']);
  } finally {
    globalThis.fetch = original;
  }
}

console.log('key-probes.verify OK');
