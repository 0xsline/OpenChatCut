import assert from 'node:assert/strict';
import {
  applyAgentModelStatus, applyAntigravityAgentStatus, applyClaudeCodeAgentStatus, getAgentModelSnapshot, isAgentModelReady, type AgentModelSnapshot,
} from './model-selection';
import {
  parseModelCapabilityOverrides,
  resolveModelCapabilities,
  serializeModelCapabilityOverrides,
} from '../../shared/model-capabilities';

const unknownCapabilities = resolveModelCapabilities({
  backend: 'api', provider: 'openai', modelId: 'custom/model:v2',
});
const configured: AgentModelSnapshot = {
  loaded: true,
  activeId: 'openai:gpt-test',
  choices: [{
    id: 'openai:gpt-test',
    backend: 'api',
    provider: 'openai',
    providerLabel: 'OpenAI',
    model: 'gpt-test',
    capabilities: unknownCapabilities,
  }],
};

assert.equal(isAgentModelReady(configured), true);
assert.equal(isAgentModelReady({ ...configured, loaded: false }), false, 'startup hydration blocks first send');
assert.equal(isAgentModelReady({ ...configured, activeId: '' }), false, 'missing active model blocks send');
assert.equal(isAgentModelReady({ ...configured, activeId: 'openai:missing' }), false, 'stale selection blocks send');
assert.equal(isAgentModelReady({ ...configured, choices: [] }), false, 'unconfigured providers block send');

const known = resolveModelCapabilities({ backend: 'api', provider: 'openai', modelId: 'gpt-5' });
assert.deepEqual(known.contextWindowTokens, { value: 400_000, estimated: false, source: 'catalog' });
assert.deepEqual(known.maxInputTokens, { value: 272_000, estimated: false, source: 'catalog' });
assert.deepEqual(known.maxOutputTokens, { value: 128_000, estimated: false, source: 'catalog' });
assert.deepEqual(known.supportsTools, { value: true, estimated: false, source: 'catalog' });
assert.deepEqual(known.supportsImages, { value: true, estimated: false, source: 'catalog' });
const gpt56 = resolveModelCapabilities({ backend: 'api', provider: 'openai', modelId: 'gpt-5.6-sol' });
assert.deepEqual(gpt56.contextWindowTokens, { value: 1_050_000, estimated: false, source: 'catalog' });
assert.deepEqual(gpt56.maxInputTokens, { value: 922_000, estimated: false, source: 'catalog' });
assert.deepEqual(gpt56.maxOutputTokens, { value: 128_000, estimated: false, source: 'catalog' });

assert.deepEqual(unknownCapabilities.contextWindowTokens, {
  value: 409_600, estimated: true, source: 'provider-fallback',
});
assert.deepEqual(unknownCapabilities.maxInputTokens, {
  value: 344_064, estimated: true, source: 'provider-fallback',
});
assert.deepEqual(unknownCapabilities.maxOutputTokens, {
  value: 65_536, estimated: true, source: 'provider-fallback',
});
assert.deepEqual(unknownCapabilities.supportsImages, {
  value: false, estimated: true, source: 'provider-fallback',
});
assert.deepEqual(unknownCapabilities.supportsTools, {
  value: false, estimated: true, source: 'provider-fallback',
});

const overrides = parseModelCapabilityOverrides(JSON.stringify([{
  backend: 'api',
  provider: 'openai',
  modelId: ' custom/model:v2 ',
  contextWindowTokens: 65_536,
  maxInputTokens: 60_000,
  maxOutputTokens: 4_096,
  supportsTools: false,
  supportsImages: true,
}]));
const overridden = resolveModelCapabilities(
  { backend: 'api', provider: 'openai', modelId: 'custom/model:v2' },
  overrides,
);
assert.deepEqual(overridden.contextWindowTokens, {
  value: 65_536, estimated: false, source: 'settings-override',
});
assert.deepEqual(overridden.maxInputTokens, {
  value: 60_000, estimated: false, source: 'settings-override',
});
assert.deepEqual(overridden.maxOutputTokens, {
  value: 4_096, estimated: false, source: 'settings-override',
});
assert.equal(overridden.supportsTools.value, false);
assert.equal(overridden.supportsImages.value, true);
assert.equal(serializeModelCapabilityOverrides(overrides).includes(' custom/model:v2 '), false);

assert.throws(() => parseModelCapabilityOverrides('[{"backend":"api","provider":"openai","modelId":"x","apiKey":"secret"}]'), /Unknown/);
assert.throws(() => parseModelCapabilityOverrides(JSON.stringify([
  { backend: 'api', provider: 'openai', modelId: 'x', supportsTools: true },
  { backend: 'api', provider: 'openai', modelId: 'x', supportsImages: true },
])), /Duplicate/);
assert.throws(() => parseModelCapabilityOverrides(JSON.stringify([{
  backend: 'api', provider: 'openai', modelId: 'x', supportsReasoning: false, reasoningEfforts: ['high'],
}])), /Disabled reasoning/);
assert.throws(() => parseModelCapabilityOverrides(JSON.stringify([{
  backend: 'api', provider: 'openai', modelId: 'x', contextWindowTokens: 8_192, maxInputTokens: 8_193,
}])), /input limit exceeds/);

// ── Claude Code backend: provider/backend pairing is enforced ────────────────
assert.throws(
  () => parseModelCapabilityOverrides(JSON.stringify([
    { backend: 'claude-code', provider: 'openai', modelId: 'sonnet', supportsTools: true },
  ])),
  /Anthropic provider/,
  'claude-code capabilities are rejected for a non-Anthropic provider',
);
assert.doesNotThrow(
  () => parseModelCapabilityOverrides(JSON.stringify([
    { backend: 'claude-code', provider: 'anthropic', modelId: 'sonnet', supportsTools: true },
  ])),
  'claude-code + anthropic is a valid capability identity',
);

// ── Claude Code choices only appear installed + signed in ────────────────────
applyClaudeCodeAgentStatus({ installed: false, version: null, account: null });
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'claude-code'),
  false,
  'not installed yields no claude-code choices',
);

applyClaudeCodeAgentStatus({
  installed: true,
  version: '2.1.260',
  account: { loggedIn: false, email: null, subscriptionType: null, authMethod: null },
});
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'claude-code'),
  false,
  'installed but signed out yields no claude-code choices',
);

applyClaudeCodeAgentStatus(
  {
    installed: true,
    version: '2.1.260',
    account: { loggedIn: true, email: 'user@example.com', subscriptionType: 'max', authMethod: 'claude.ai' },
  },
  '',
  [{ id: 'sonnet', label: 'Claude Sonnet', isDefault: true }],
);
const claudeCodeSnapshot = getAgentModelSnapshot();
const claudeCodeChoice = claudeCodeSnapshot.choices.find((choice) => choice.backend === 'claude-code');
assert.ok(claudeCodeChoice, 'installed + signed in with a discovered model yields a claude-code choice');
assert.equal(claudeCodeChoice!.id, 'claude-code:sonnet');
assert.equal(claudeCodeChoice!.provider, 'anthropic');
assert.equal(claudeCodeChoice!.model, 'sonnet');
assert.equal(claudeCodeSnapshot.activeId, 'claude-code:sonnet',
  'the sole claude-code choice becomes active when nothing else is configured');

// ── Legacy saved LLM_PROVIDER ('anthropic' / 'gemini') falls back cleanly ───
applyClaudeCodeAgentStatus({ installed: false, version: null, account: null });
for (const legacyProvider of ['anthropic', 'gemini']) {
  applyAgentModelStatus(
    { LLM_OPENAI_API_KEY: { configured: true }, LLM_KIMI_API_KEY: { configured: true } },
    { LLM_PROVIDER: legacyProvider },
  );
  assert.equal(
    getAgentModelSnapshot().activeId,
    'openai:gpt-5',
    `legacy LLM_PROVIDER=${legacyProvider} falls back to default openai choice`,
  );
}
applyAgentModelStatus(
  { LLM_KIMI_API_KEY: { configured: true } },
  { LLM_PROVIDER: 'anthropic' },
);
assert.equal(
  getAgentModelSnapshot().activeId,
  'kimi:kimi-k3',
  'legacy LLM_PROVIDER=anthropic falls back to first configured API choice when openai is unconfigured',
);

// ── Antigravity choices only appear installed + signed in ───────────────────
applyAntigravityAgentStatus({ installed: false, version: null, account: null });
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'antigravity'),
  false,
  'not installed yields no antigravity choices',
);

applyAntigravityAgentStatus({
  installed: true,
  version: '0.9.1',
  account: { loggedIn: false, email: null, authMethod: null },
});
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'antigravity'),
  false,
  'installed but signed out yields no antigravity choices',
);

applyAntigravityAgentStatus(
  {
    installed: true,
    version: '0.9.1',
    account: { loggedIn: true, email: 'user@example.com', authMethod: 'google' },
  },
  'gemini-2.5-pro',
  'high',
  [
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      isDefault: true,
      reasoningEfforts: ['low', 'medium', 'high'],
      defaultReasoningEffort: 'medium',
    },
    {
      id: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      isDefault: false,
    },
  ],
);
const antigravitySnapshot = getAgentModelSnapshot();
const agGemini = antigravitySnapshot.choices.find((choice) => choice.id === 'antigravity:gemini-2.5-pro');
const agClaude = antigravitySnapshot.choices.find((choice) => choice.id === 'antigravity:claude-sonnet-4-6');
assert.ok(agGemini, 'installed + signed in with discovered models yields antigravity choices');
assert.equal(agGemini!.backend, 'antigravity');
assert.equal(agGemini!.provider, 'gemini');
assert.equal(agGemini!.requestModel, 'gemini-2.5-pro');
assert.equal(agGemini!.reasoningEffort, 'high', 'supported saved reasoning effort is forwarded');
assert.ok(agClaude, 'non-Gemini Antigravity model is also included');
assert.equal(agClaude!.provider, 'anthropic', 'Antigravity attributes Claude models to anthropic');

// Unsupported saved reasoning effort is dropped instead of forwarded.
applyAgentModelStatus(
  { OPENAI_API_KEY: { configured: true } },
  { LLM_PROVIDER: 'openai', ANTIGRAVITY_MODEL: 'gemini-2.5-pro', ANTIGRAVITY_REASONING_EFFORT: 'unsupported-level' },
);
const agInvalidEffort = getAgentModelSnapshot().choices.find((choice) => choice.id === 'antigravity:gemini-2.5-pro');
assert.equal(agInvalidEffort?.reasoningEffort, undefined, 'unsupported reasoning effort is ignored');

// Clearing saved ANTIGRAVITY_MODEL / ANTIGRAVITY_REASONING_EFFORT via applyAgentModelStatus resets overrides.
applyAgentModelStatus(
  { OPENAI_API_KEY: { configured: true } },
  { LLM_PROVIDER: 'openai', ANTIGRAVITY_MODEL: '', ANTIGRAVITY_REASONING_EFFORT: '' },
);
const agCleared = getAgentModelSnapshot().choices.find((choice) => choice.id === 'antigravity:gemini-2.5-pro');
assert.equal(agCleared?.requestModel, undefined, 'clearing ANTIGRAVITY_MODEL removes requestModel override');
assert.equal(agCleared?.reasoningEffort, undefined, 'clearing ANTIGRAVITY_REASONING_EFFORT removes effort override');

// Manual saved ANTIGRAVITY_MODEL appears when no discovered models are present, and disappears when cleared.
applyAntigravityAgentStatus(
  {
    installed: true,
    version: '0.9.1',
    account: { loggedIn: true, email: 'user@example.com', authMethod: 'google' },
  },
  'custom-ag-only',
  '',
  [],
);
assert.ok(
  getAgentModelSnapshot().choices.some((choice) => choice.id === 'antigravity:custom-ag-only'),
  'manual saved ANTIGRAVITY_MODEL appears when discovered list is empty',
);
applyAgentModelStatus(
  { OPENAI_API_KEY: { configured: true } },
  { LLM_PROVIDER: 'openai', ANTIGRAVITY_MODEL: '', ANTIGRAVITY_REASONING_EFFORT: '' },
);
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.id === 'antigravity:custom-ag-only'),
  false,
  'clearing saved ANTIGRAVITY_MODEL removes the manual entry',
);

// Re-populate discovered models, then verify status-only sign-out clears the cache so a subsequent
// status-only sign-in cannot resurface stale models.
applyAntigravityAgentStatus(
  {
    installed: true,
    version: '0.9.1',
    account: { loggedIn: true, email: 'user@example.com', authMethod: 'google' },
  },
  '',
  '',
  [{ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', isDefault: true }],
);
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.id === 'antigravity:gemini-2.5-pro'),
  true,
  'discovered model is cached before sign-out',
);
applyAntigravityAgentStatus({
  installed: true,
  version: '0.9.1',
  account: { loggedIn: false, email: null, authMethod: null },
});
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'antigravity'),
  false,
  'signing out removes antigravity choices',
);
applyAntigravityAgentStatus({
  installed: true,
  version: '0.9.1',
  account: { loggedIn: true, email: 'user@example.com', authMethod: 'google' },
});
assert.equal(
  getAgentModelSnapshot().choices.some((choice) => choice.backend === 'antigravity'),
  false,
  'status-only sign-in after sign-out does not resurface stale discovered models',
);

console.log('model-selection.verify: ok');
