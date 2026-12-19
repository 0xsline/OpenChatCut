import { getDirectory, refreshDirectory } from './api-model-directory';
import assert from 'node:assert/strict';
import {
  isLocalLlmProvider,
  llmProviderPreset,
  normalizeLlmProvider,
} from '../../shared/llm-providers.ts';
import { KEY_NAMES } from '../../server/keystore.ts';
import {
  SETTINGS_CATEGORIES,
  vendorConfigured,
} from '../components/settings/settingsSchema.ts';
import {
  applyAgentModelStatus,
  applyCodexAgentStatus,
  getAgentModelSnapshot,
  refreshSubscriptionModels,
  selectAgentModel,
} from './model-selection.ts';
import { MODEL_CAPABILITY_OVERRIDES_KEY } from '../../shared/model-capabilities.ts';
import { MODEL, PROVIDER } from './providerConfig.ts';

assert.equal(normalizeLlmProvider('ollama'), 'ollama');
assert.equal(normalizeLlmProvider('lmstudio'), 'lmstudio');
assert.equal(isLocalLlmProvider('ollama'), true);
assert.equal(isLocalLlmProvider('anthropic'), false);
assert.equal(llmProviderPreset('ollama').baseUrl, 'http://localhost:11434/v1');
assert.equal(llmProviderPreset('lmstudio').baseUrl, 'http://localhost:1234/v1');

for (const name of [
  'LLM_OLLAMA_API_KEY',
  'LLM_OLLAMA_BASE_URL',
  'LLM_OLLAMA_MODEL',
  'LLM_LMSTUDIO_API_KEY',
  'LLM_LMSTUDIO_BASE_URL',
  'LLM_LMSTUDIO_MODEL',
] as const) {
  assert.ok(KEY_NAMES.includes(name), `${name} must be whitelisted`);
}

const llmGroup = SETTINGS_CATEGORIES.flatMap((category) => category.groups)
  .find((group) => group.key === 'llm');
assert.ok(llmGroup);
const ollamaPage = llmGroup.vendors.find((page) => page.vendor === 'ollama');
assert.ok(ollamaPage);
assert.equal(ollamaPage.fields.find((field) => field.kind === 'secret')?.label, 'API Key（可选）');

applyAgentModelStatus({}, {});
assert.deepEqual(getAgentModelSnapshot(), { activeId: '', choices: [], loaded: true });
assert.equal(vendorConfigured({ keys: {}, caps: {}, models: {} }, ollamaPage), false);

applyAgentModelStatus({}, { LLM_OLLAMA_MODEL: 'llama3.2' });
assert.deepEqual(
  getAgentModelSnapshot().choices.map((choice) => [choice.provider, choice.model]),
  [['ollama', 'llama3.2']],
);
assert.equal(vendorConfigured({
  keys: {},
  caps: {},
  models: { LLM_OLLAMA_MODEL: 'llama3.2' },
}, ollamaPage), true);

applyAgentModelStatus({ LLM_ANTHROPIC_API_KEY: { configured: true } }, {});
assert.equal(getAgentModelSnapshot().choices[0]?.provider, 'anthropic');

let persistenceCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  persistenceCalls += 1;
  return new Response('{}', { status: 200 });
}) as typeof fetch;
applyAgentModelStatus({
  LLM_OPENAI_API_KEY: { configured: true },
  LLM_GEMINI_API_KEY: { configured: true },
}, { LLM_PROVIDER: 'openai' });
assert.equal(PROVIDER, 'openai', 'preferred configured provider synchronizes runtime fallback');
assert.equal(MODEL, 'gpt-5', 'preferred configured model synchronizes runtime fallback');
const gemini = getAgentModelSnapshot().choices.find((choice) => choice.provider === 'gemini');
assert.ok(gemini);
selectAgentModel(gemini.id);
assert.equal(getAgentModelSnapshot().activeId, gemini.id);
assert.equal(PROVIDER, 'gemini', 'manual API selection synchronizes runtime metadata');
applyAgentModelStatus({
  LLM_OPENAI_API_KEY: { configured: true },
  LLM_GEMINI_API_KEY: { configured: true },
}, {
  LLM_PROVIDER: 'openai',
  [MODEL_CAPABILITY_OVERRIDES_KEY]: '[]',
});
assert.equal(getAgentModelSnapshot().activeId, gemini.id, 'override refresh preserves the active API model');
assert.equal(PROVIDER, 'gemini', 'refresh synchronizes the preserved API model, not the preferred fallback');
assert.equal(persistenceCalls, 0, 'conversation model switching must not rewrite server settings');

const signedInCodex = {
  installed: true,
  version: '0.146.0',
  account: { type: 'chatgpt' as const, email: 'editor@example.com', planType: 'pro' },
  loginPending: false,
};
applyCodexAgentStatus(signedInCodex, 'gpt-5.4', 'high');
const codex = getAgentModelSnapshot().choices.find((choice) => choice.backend === 'codex');
assert.ok(codex);
assert.equal(codex.reasoningEffort, 'high');
assert.equal(getAgentModelSnapshot().activeId, gemini.id, 'adding Codex must not replace the active API model');
selectAgentModel(codex.id);
applyAgentModelStatus({
  LLM_OPENAI_API_KEY: { configured: true },
  LLM_GEMINI_API_KEY: { configured: true },
}, { LLM_PROVIDER: 'openai' });
assert.equal(getAgentModelSnapshot().activeId, codex.id, 'key refresh must preserve an active Codex model');
assert.equal(PROVIDER, 'openai', 'Codex-active refresh synchronizes a valid API fallback');
assert.equal(MODEL, 'gpt-5');
applyAgentModelStatus({
  LLM_OPENAI_API_KEY: { configured: true },
}, {
  LLM_PROVIDER: 'openai',
  CODEX_MODEL: 'gpt-5.4',
  [MODEL_CAPABILITY_OVERRIDES_KEY]: JSON.stringify([{
    backend: 'codex',
    provider: 'openai',
    modelId: 'gpt-5.4',
    supportsTools: false,
  }]),
});
const overriddenCodex = getAgentModelSnapshot().choices.find((choice) => choice.backend === 'codex');
assert.equal(overriddenCodex?.capabilities.supportsTools.value, false,
  'saving a Codex override rebuilds the live Codex choice');
applyCodexAgentStatus(signedInCodex, '', '', [{
  id: 'gpt-5.6-sol',
  label: 'GPT-5.6 Sol',
  isDefault: true,
  defaultReasoningEffort: 'medium',
  supportedReasoningEfforts: [],
}]);
const defaultCodex = getAgentModelSnapshot().choices.find((choice) => choice.backend === 'codex');
assert.equal(defaultCodex?.model, 'gpt-5.6-sol');
assert.equal(defaultCodex?.requestModel, undefined, 'unset CODEX_MODEL keeps the request model omitted');

const codexPage = llmGroup.vendors.find((page) => page.connection === 'codex');
assert.ok(codexPage);
assert.equal(vendorConfigured(null, codexPage, signedInCodex), true);
applyCodexAgentStatus({
  installed: true,
  version: '0.146.0',
  account: { type: 'apiKey', email: null, planType: null },
  loginPending: false,
}, 'gpt-5.4');
assert.equal(getAgentModelSnapshot().choices.some((choice) => choice.backend === 'codex'), false);
assert.equal(vendorConfigured(null, codexPage, {
  ...signedInCodex,
  account: { type: 'apiKey', email: null, planType: null },
}), false);
globalThis.fetch = originalFetch;

// New live entries belong to a conversation, not to the saved key settings.
{
  const keys = { LLM_OPENAI_API_KEY: { configured: true } };
  applyAgentModelStatus(keys, { LLM_OPENAI_MODEL: 'gateway-default' });
  const reads: Array<(value: Response) => void> = [];
  const requests: Array<{ page: string; overrides: Record<string, string> }> = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/keys/test');
    requests.push(JSON.parse(String(init.body)));
    return new Promise<Response>(resolve => reads.push(resolve));
  }) as typeof fetch;
  try {
    const first = refreshDirectory('openai');
    await refreshDirectory('openai');
    assert.deepEqual(requests, [{ page: 'llm/openai', overrides: {} }]);
    reads.shift()!(Response.json({ ok: true, models: ['gpt-6.3-astra', 'old', 'old', null, ' ', 'whisper-1'] }));
    await first;
    assert.deepEqual(getDirectory('openai').ids, ['gpt-6.3-astra', 'old']);
    assert.equal(getAgentModelSnapshot().activeId, 'openai:gateway-default');
    selectAgentModel('openai:gpt-6.3-astra');
    assert.equal(MODEL, 'gpt-6.3-astra');
    const replaced = refreshDirectory('openai');
    reads.shift()!(Response.json({ ok: true, models: ['new'] }));
    await replaced;
    assert.equal(getAgentModelSnapshot().activeId, 'openai:gpt-6.3-astra');
    assert.ok(!getAgentModelSnapshot().choices.some(choice => choice.model === 'old'));
    assert.ok(getAgentModelSnapshot().choices.some(choice => choice.model === 'new'));
    const unavailable = refreshDirectory('openai');
    reads.shift()!(Response.json({ ok: false, models: ['invalid'] }));
    await unavailable;
    assert.equal(getDirectory('openai').failed, true);
    assert.deepEqual(getDirectory('openai').ids, ['new']);
    const stale = refreshDirectory('openai');
    applyAgentModelStatus({}, {});
    reads.shift()!(Response.json({ ok: true, models: ['stale'] }));
    await stale;
    assert.equal(getDirectory('openai').ids, undefined);
    assert.deepEqual(getAgentModelSnapshot().choices, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// Picking from a subscription must observe additions without reviving
// an account that signed out during a refresh.
{
  const reads: Array<(value: Response) => void> = [];
  globalThis.fetch = (async (url: string) => {
    assert.equal(url, '/api/codex/models');
    return new Promise<Response>(resolve => reads.push(resolve));
  }) as typeof fetch;
  const models = [{ id: 'codex-new', label: 'New', isDefault: true, supportedReasoningEfforts: [] }];
  try {
    applyCodexAgentStatus(signedInCodex, '', '', []);
    const adding = refreshSubscriptionModels();
    await refreshSubscriptionModels();
    assert.equal(reads.length, 1);
    reads.shift()!(Response.json({ models }));
    await adding;
    assert.equal(getAgentModelSnapshot().choices[0]?.model, 'codex-new');
    const late = refreshSubscriptionModels();
    applyCodexAgentStatus({ ...signedInCodex, installed: false, account: null }, '', '', []);
    reads.shift()!(Response.json({ models }));
    await late;
    assert.deepEqual(getAgentModelSnapshot().choices, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

console.log('local model verification passed');
