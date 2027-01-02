import assert from 'node:assert/strict';
import {
  bundledChatModels,
  listVisionModels,
  resolveModelCapabilities,
  type ModelIdentity,
} from './model-capabilities';

const identity = (provider: string, modelId: string): ModelIdentity => ({
  backend: 'api',
  provider,
  modelId,
} as unknown as ModelIdentity);

// Infron's default is a vendor-qualified id. Do not budget this model
// using the much larger generic fallback window.
const infron = identity('infron', 'openai/gpt-4o-mini');
const mini = resolveModelCapabilities(infron);
assert.equal(mini.contextWindowTokens.source, 'catalog');
assert.equal(mini.contextWindowTokens.value, 128_000);
assert.equal(mini.maxInputTokens.value, 128_000);
assert.equal(mini.maxOutputTokens.value, 16_384);
assert.equal(mini.supportsTools.value, true);
assert.equal(mini.supportsImages.value, true);
assert.ok(listVisionModels('infron').includes(infron.modelId));
assert.equal(resolveModelCapabilities(infron, [{ ...infron, maxOutputTokens: 2048 }]).maxOutputTokens.value, 2048);
assert.equal(resolveModelCapabilities(identity('infron', 'test/custom')).contextWindowTokens.estimated, true);

// Exact catalog entries resolve with their declared window.
const exact = resolveModelCapabilities(identity('qwen', 'qwen3.7-plus'));
assert.equal(exact.contextWindowTokens.value, 1_000_000, 'qwen3.7-plus carries its 1M window');
assert.equal(exact.contextWindowTokens.source, 'catalog', 'catalog source, not fallback');

// Snapshot ids share the base model's entry.
const snapshot = resolveModelCapabilities(identity('qwen', 'qwen3.7-plus-2026-05-26'));
assert.equal(snapshot.contextWindowTokens.value, 1_000_000, 'snapshot matches its base model');
assert.equal(snapshot.contextWindowTokens.source, 'catalog', 'snapshot still counts as catalog');
assert.equal(snapshot.maxOutputTokens.value, 65_536, 'snapshot inherits max output');
assert.equal(snapshot.supportsImages.value, true, 'snapshot inherits image support');

// Longest prefix wins when several bases share the prefix.
const ambiguous = resolveModelCapabilities(identity('qwen', 'qwen3-235b-a22b-2507'));
assert.equal(ambiguous.contextWindowTokens.source, 'catalog', 'prefix matching finds the base entry');

// Unknown ids still fall back (no crash) with the statistically grounded
// estimate, marked estimated so the UI can prompt for manual adjustment.
const unknown = resolveModelCapabilities(identity('qwen', 'definitely-not-a-model'));
assert.equal(unknown.contextWindowTokens.source, 'provider-fallback', 'unknown id falls back');
assert.equal(unknown.contextWindowTokens.estimated, true, 'fallback is marked estimated');
assert.equal(unknown.contextWindowTokens.value, 409_600, 'fallback context uses the catalog-grounded estimate');
assert.equal(unknown.maxOutputTokens.value, 65_536, 'fallback output uses the catalog-grounded estimate');

const deepseekVision = resolveModelCapabilities(identity('deepseek', 'deepseek-v4-flash-vision-exp'));
assert.equal(deepseekVision.supportsImages.value, true, 'DeepSeek vision input reaches the multimodal path');
assert.equal(deepseekVision.supportsImages.source, 'catalog');
assert.ok(listVisionModels('deepseek').includes('deepseek-v4-flash-vision-exp'));

const apiRouteDefault = resolveModelCapabilities(identity('api-route', 'gpt-5.5'));
assert.equal(apiRouteDefault.supportsTools.value, true, 'API Route default keeps agent tools enabled');
assert.equal(apiRouteDefault.supportsImages.value, true, 'API Route default accepts image input');
assert.ok(listVisionModels('api-route').includes('gpt-5.5'));
// The gateway's default must expose editing tools without a manual override.
const cheaperDefault = identity('cheaperinference', 'gpt-5.4-mini');
assert.deepEqual(
  resolveModelCapabilities(cheaperDefault),
  resolveModelCapabilities(identity('openai', 'gpt-5.4-mini')),
  'Cheaper Inference inherits its known upstream model capabilities',
);
assert.equal(resolveModelCapabilities(cheaperDefault).supportsTools.value, true);
assert.equal(resolveModelCapabilities(identity('cheaperinference', 'claude-sonnet-5')).supportsTools.value, true);
for (const [upstream, modelId] of [['deepseek', 'deepseek-v4-flash'], ['kimi', 'kimi-k3'], ['glm', 'glm-4.7']]) {
  assert.deepEqual(resolveModelCapabilities(identity('cheaperinference', modelId)),
    resolveModelCapabilities(identity(upstream, modelId)), `${modelId} keeps its known upstream capabilities`);
}
assert.deepEqual(listVisionModels('cheaperinference', 'gpt-5.4-mini'), ['gpt-5.4-mini'],
  'only the configured gateway model is offered for vision');
assert.equal(resolveModelCapabilities(identity('cheaperinference', 'unknown-custom-model')).supportsTools.value, false,
  'unknown gateway models keep the conservative fallback');
assert.equal(resolveModelCapabilities(cheaperDefault, [{ ...cheaperDefault, supportsTools: false }]).supportsTools.value,
  false, 'gateway-specific user overrides still win');

// Opper pool names are the upstream model ids, so they reuse the same catalog entries.
const opperDefault = identity('opper', 'claude-sonnet-4-6');
assert.deepEqual(
  resolveModelCapabilities(opperDefault),
  resolveModelCapabilities(identity('anthropic', 'claude-sonnet-4-6')),
  'Opper inherits its known upstream model capabilities',
);
assert.equal(resolveModelCapabilities(opperDefault).supportsTools.value, true);
assert.deepEqual(resolveModelCapabilities(identity('opper', 'gpt-5.4-mini')),
  resolveModelCapabilities(identity('openai', 'gpt-5.4-mini')), 'gpt-5.4-mini keeps its known upstream capabilities');
assert.equal(resolveModelCapabilities(identity('opper', 'unknown-custom-model')).supportsTools.value, false,
  'unknown Opper models keep the conservative fallback');

// Runcrate's hand-vendored catalog gives its default model editing tools.
const runcrateDefault = resolveModelCapabilities(identity('runcrate', 'deepseek-ai/DeepSeek-V4.1-Flash'));
assert.equal(runcrateDefault.supportsTools.value, true);
assert.equal(runcrateDefault.supportsTools.source, 'catalog');
assert.equal(runcrateDefault.contextWindowTokens.value, 1_048_576);
assert.ok(listVisionModels('runcrate').includes('moonshotai/Kimi-K3'));
assert.equal(resolveModelCapabilities(identity('runcrate', 'unknown-custom-model')).supportsTools.value, false,
  'unknown Runcrate models keep the conservative fallback');console.log('model-capabilities.verify: snapshot prefix matching passed');

const runtimeVision = { backend: 'codex', provider: 'openai', modelId: 'new-codex-model' } as const;
assert.equal(resolveModelCapabilities(runtimeVision, [], true).supportsImages.value, true);
assert.equal(resolveModelCapabilities(runtimeVision, [{ ...runtimeVision, supportsImages: false }], true).supportsImages.value, false);

// Pi 1.10 adds Astra ahead of the vendored models.dev snapshot. Exact
// application limits and explicit overrides continue to take precedence.
const astra = identity('openai', 'gpt-6.3-astra');
const facts = resolveModelCapabilities(astra);
assert.deepEqual(facts.contextWindowTokens, { value: 272_000, estimated: false, source: 'catalog' });
assert.equal(facts.maxOutputTokens.value, 128_000);
assert.equal(facts.supportsImages.value, true);
assert.equal(facts.supportsTools.value, true);
assert.deepEqual(facts.reasoningEfforts.value, ['low', 'medium', 'high', 'xhigh', 'max']);
assert.equal(resolveModelCapabilities(astra, [{ ...astra, supportsTools: false }]).supportsTools.value, false);
assert.deepEqual(resolveModelCapabilities(identity('opper', astra.modelId)), facts);
assert.ok(listVisionModels('openai').includes(astra.modelId));
assert.ok(bundledChatModels('openai').includes(astra.modelId));
assert.ok(!bundledChatModels('openai').includes('text-embedding-3-small'));
assert.ok(!bundledChatModels('openai').includes('gpt-image-1'));
assert.ok(!bundledChatModels('gemini').includes('gemini-3-pro-image'));
assert.ok(!listVisionModels('gemini').includes('gemini-3-pro-image'));
assert.ok(bundledChatModels('openrouter').includes('openai/gpt-6.3-astra'));
assert.equal(resolveModelCapabilities(identity('openrouter', 'openai/gpt-6.3-astra')).contextWindowTokens.value, 1_050_000);
