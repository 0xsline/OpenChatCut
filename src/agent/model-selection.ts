import type { CodexAgentModel, CodexAgentStatus } from '../../shared/codex-agent';
import type { CopilotAgentModel, CopilotAgentStatus } from '../../shared/copilot-agent';
import type { ClaudeCodeAgentModel, ClaudeCodeAgentStatus } from '../../shared/claude-code-agent';
import { loadAgentModelPref, saveAgentModelPref } from '../persist/sessionPrefs';
import {
  LLM_PROVIDER_PRESETS,
  defaultModelForProvider,
  isLocalLlmProvider,
  llmProviderConfigNames,
  normalizeLlmProvider,
  resolveModelRequestPolicy,
  type LlmProvider,
  type OpenAiApiMode,
} from '../../shared/llm-providers';
import {
  MODEL_CAPABILITY_OVERRIDES_KEY,
  copilotProviderForModel,
  parseModelCapabilityOverrides,
  resolveCopilotModelCapabilities,
  resolveModelCapabilities,
  type ModelCapabilities,
  type ModelCapabilityOverride,
  type ModelIdentity,
} from '../../shared/model-capabilities';
import { setLlmConfig } from './providerConfig';

interface KeyStateLike {
  readonly configured: boolean;
}

export interface OpenRouterModelDetails {
  readonly name: string;
  readonly upstream: string;
  readonly promptPrice: string;
  readonly completionPrice: string;
  readonly supportsTools: boolean;
  readonly supportsImages: boolean;
}

export interface AgentModelChoice {
  readonly id: string;
  readonly backend: 'api' | 'codex' | 'copilot' | 'claude-code';
  readonly provider: LlmProvider;
  readonly providerLabel: string;
  readonly model: string;
  readonly openRouter?: OpenRouterModelDetails;
  readonly requestModel?: string;
  readonly openAiApiMode?: OpenAiApiMode;
  readonly reasoningEffort?: string;
  readonly capabilities: ModelCapabilities;
}

export interface AgentModelSnapshot {
  readonly choices: readonly AgentModelChoice[];
  readonly activeId: string;
  readonly loaded: boolean;
}

let snapshot: AgentModelSnapshot = { choices: [], activeId: '', loaded: false };
let apiModelChoices: readonly AgentModelChoice[] = [];
let openRouterCatalog: readonly {
  id: string; name: string; provider: string; promptPrice: string; completionPrice: string;
  contextLength: number | null; supportsTools: boolean; supportsImages: boolean;
}[] = [];
let latestKeys: Record<string, KeyStateLike> = {};
let latestModels: Record<string, string> = {};
let openRouterCatalogRequest: Promise<{ count: number; stale: boolean }> | null = null;
let codexModelChoices: readonly AgentModelChoice[] = [];
let claudeCodeModelChoices: readonly AgentModelChoice[] = [];
let capabilityOverrides: readonly ModelCapabilityOverride[] = [];
let codexStatus: CodexAgentStatus | null = null;
let codexSavedModel = '';
let codexSavedReasoningEffort = '';
let codexDiscoveredModels: readonly CodexAgentModel[] = [];
let copilotModelChoices: readonly AgentModelChoice[] = [];
let copilotStatus: CopilotAgentStatus | null = null;
let copilotSavedModel = '';
let copilotSavedReasoningEffort = '';
let copilotDiscoveredModels: readonly CopilotAgentModel[] = [];
let claudeCodeStatus: ClaudeCodeAgentStatus | null = null;
let claudeCodeSavedModel = '';
let claudeCodeDiscoveredModels: readonly ClaudeCodeAgentModel[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function commit(choices: readonly AgentModelChoice[], activeId: string, loaded = snapshot.loaded): void {
  snapshot = { choices, activeId, loaded };
  emit();
}

function commitChoices(
  choices: readonly AgentModelChoice[],
  activeId: string,
  loaded = snapshot.loaded,
  fallbackApi?: AgentModelChoice,
): void {
  const active = choices.find((choice) => choice.id === activeId);
  const runtimeApi = active?.backend === 'api' ? active : fallbackApi;
  if (runtimeApi) {
    setLlmConfig(runtimeApi.provider, runtimeApi.model, runtimeApi.openAiApiMode);
  }
  commit(choices, activeId, loaded);
}

function safeOverrides(raw: unknown): readonly ModelCapabilityOverride[] {
  try { return parseModelCapabilityOverrides(raw); } catch { return []; }
}

function modelCapabilities(identity: ModelIdentity): ModelCapabilities {
  return resolveModelCapabilities(identity, capabilityOverrides);
}

function apiChoices(
  keys: Record<string, KeyStateLike>,
  models: Record<string, string>,
): readonly AgentModelChoice[] {
  return LLM_PROVIDER_PRESETS.flatMap((preset): AgentModelChoice[] => {
    const names = llmProviderConfigNames(preset.id);
    const savedModel = models[names.model]?.trim() ?? '';
    if (isLocalLlmProvider(preset.id) ? !savedModel : !keys[names.apiKey]?.configured) return [];
    const model = savedModel || defaultModelForProvider(preset.id);
    const identity: ModelIdentity = { backend: 'api', provider: preset.id, modelId: model };
    return [{
      id: `${preset.id}:${model}`,
      backend: 'api',
      provider: preset.id,
      providerLabel: preset.label,
      model,
      ...(preset.protocol === 'openai'
        ? { openAiApiMode: resolveModelRequestPolicy(preset.id, models.LLM_OPENAI_API_MODE).apiMode }
        : {}),
      capabilities: modelCapabilities(identity),
    }];
  });
}

function chooseInitialApiId(
  choices: readonly AgentModelChoice[],
  models: Record<string, string>,
): string {
  const preferred = normalizeLlmProvider(models.LLM_PROVIDER);
  return choices.find((choice) => choice.provider === preferred)?.id ?? choices[0]?.id ?? '';
}

function openRouterCatalogChoices(): readonly AgentModelChoice[] {
  if (!latestKeys.LLM_OPENROUTER_API_KEY?.configured) return [];
  return openRouterCatalog.map((model) => {
    const identity: ModelIdentity = { backend: 'api', provider: 'openrouter', modelId: model.id };
    const base = modelCapabilities(identity);
    const exact = <T,>(value: T) => ({ value, estimated: false, source: 'catalog' as const });
    const capabilities: ModelCapabilities = {
      ...base,
      ...(model.contextLength ? { contextWindowTokens: exact(model.contextLength) } : {}),
      supportsTools: exact(model.supportsTools),
      supportsImages: exact(model.supportsImages),
    };
    return {
      id: `openrouter:${model.id}`,
      backend: 'api' as const,
      provider: 'openrouter' as const,
      providerLabel: 'OpenRouter',
      model: model.id,
      openRouter: {
        name: model.name,
        upstream: model.provider,
        promptPrice: model.promptPrice,
        completionPrice: model.completionPrice,
        supportsTools: model.supportsTools,
        supportsImages: model.supportsImages,
      },
      capabilities,
    };
  });
}

function allChoices(): readonly AgentModelChoice[] {
  const catalogChoices = openRouterCatalogChoices();
  const catalogIds = new Set(catalogChoices.map((choice) => choice.model));
  const apiChoicesWithoutDuplicates = apiModelChoices.filter((choice) =>
    choice.provider !== 'openrouter' || !catalogIds.has(choice.model));
  return [
    ...apiChoicesWithoutDuplicates,
    ...catalogChoices,
    ...codexModelChoices,
    ...copilotModelChoices,
    ...claudeCodeModelChoices,
  ];
}

export async function loadOpenRouterModelCatalog(): Promise<{ count: number; stale: boolean }> {
  if (openRouterCatalogRequest) return openRouterCatalogRequest;
  if (!apiModelChoices.some((choice) => choice.provider === 'openrouter')) {
    return { count: 0, stale: false };
  }
  openRouterCatalogRequest = (async () => {
    const response = await fetch('/api/openrouter/models');
    if (!response.ok) throw new Error(`OpenRouter model list unavailable (HTTP ${response.status})`);
    const payload = await response.json() as { models?: unknown; stale?: boolean };
    if (!Array.isArray(payload.models)) throw new Error('OpenRouter model list response is invalid');
    openRouterCatalog = payload.models.flatMap((raw: any) => {
      if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') return [];
      return [{
        id: raw.id, name: raw.name, provider: typeof raw.provider === 'string' ? raw.provider : raw.id.split('/')[0],
        promptPrice: typeof raw.promptPrice === 'string' ? raw.promptPrice : '',
        completionPrice: typeof raw.completionPrice === 'string' ? raw.completionPrice : '',
        contextLength: typeof raw.contextLength === 'number' ? raw.contextLength : null,
        supportsTools: raw.supportsTools === true, supportsImages: raw.supportsImages === true,
      }];
    });
    const choices = allChoices();
    const preferred = loadAgentModelPref();
    const initialApiId = chooseInitialApiId(apiModelChoices, latestModels);
    const preserved = choices.some((choice) => choice.id === preferred) ? preferred
      : choices.some((choice) => choice.id === snapshot.activeId) ? snapshot.activeId : '';
    commitChoices(choices, preserved || initialApiId || choices[0]?.id || '', true,
      apiModelChoices.find((choice) => choice.id === initialApiId));
    return { count: openRouterCatalog.length, stale: payload.stale === true };
  })();
  try { return await openRouterCatalogRequest; }
  finally { openRouterCatalogRequest = null; }
}
function rebuildClaudeCodeChoices(): void {
  if (!claudeCodeStatus?.installed || claudeCodeStatus.account?.loggedIn !== true) {
    claudeCodeModelChoices = [];
    return;
  }
  const savedModel = claudeCodeSavedModel.trim();
  const entries = claudeCodeDiscoveredModels.length > 0
    ? claudeCodeDiscoveredModels
    : (savedModel ? [{ id: savedModel, label: savedModel, isDefault: false }] : []);
  claudeCodeModelChoices = entries.map((entry) => {
    const requested = entry.id === claudeCodeSavedModel;
    const identity: ModelIdentity = { backend: 'claude-code', provider: 'anthropic', modelId: entry.id };
    return {
      id: `claude-code:${entry.id}`,
      backend: 'claude-code',
      provider: 'anthropic',
      providerLabel: 'Claude Code',
      model: entry.id,
      ...(requested ? { requestModel: entry.id } : {}),
      capabilities: modelCapabilities(identity),
    };
  });
}
function rebuildCodexChoices(): void {
  if (!codexStatus?.installed || codexStatus.account?.type === 'apiKey') {
    codexModelChoices = [];
    return;
  }
  const entries = codexDiscoveredModels.length > 0
    ? codexDiscoveredModels
    : (codexSavedModel.trim() ? [{ id: codexSavedModel.trim() }] : []);
  codexModelChoices = entries.map((entry) => {
    const requested = entry.id === codexSavedModel;
    const identity: ModelIdentity = { backend: 'codex', provider: 'openai', modelId: entry.id };
    const capabilities = modelCapabilities(identity);
    return {
      id: `codex:${entry.id}`,
      backend: 'codex',
      provider: 'openai',
      providerLabel: 'OpenAI Codex',
      model: entry.id,
      ...(requested ? { requestModel: entry.id } : {}),
      reasoningEffort: selectedReasoningEffort(codexSavedReasoningEffort, capabilities),
      capabilities,
    };
  });
}

/**
 * Copilot serves models from several vendors behind one subscription, and the
 * runtime reports exact limits per model, so capabilities come from those facts
 * rather than the bundled catalog. Models without tool support are dropped:
 * every OpenChatCut editing flow needs tool calls.
 */
function rebuildCopilotChoices(): void {
  if (!copilotStatus?.installed || !copilotStatus.supported || !copilotStatus.authenticated) {
    copilotModelChoices = [];
    return;
  }
  const entries = copilotDiscoveredModels.length > 0
    ? copilotDiscoveredModels
    : (copilotSavedModel.trim()
      ? [{
          id: copilotSavedModel.trim(),
          label: copilotSavedModel.trim(),
          isDefault: false,
          supportsTools: true,
          supportsVision: false,
          contextWindowTokens: null,
          maxInputTokens: null,
          maxOutputTokens: null,
          supportedReasoningEfforts: [],
        } satisfies CopilotAgentModel]
      : []);
  copilotModelChoices = entries
    .filter((entry) => entry.supportsTools)
    .map((entry) => {
      const provider = copilotProviderForModel(entry.id);
      const identity: ModelIdentity = { backend: 'copilot', provider, modelId: entry.id };
      const capabilities = resolveCopilotModelCapabilities(identity, {
        contextWindowTokens: entry.contextWindowTokens,
        maxInputTokens: entry.maxInputTokens,
        maxOutputTokens: entry.maxOutputTokens,
        supportsTools: entry.supportsTools,
        supportsVision: entry.supportsVision,
        reasoningEfforts: entry.supportedReasoningEfforts,
      }, capabilityOverrides);
      return {
        id: `copilot:${entry.id}`,
        backend: 'copilot' as const,
        provider,
        providerLabel: 'GitHub Copilot',
        model: entry.id,
        ...(entry.id === copilotSavedModel ? { requestModel: entry.id } : {}),
        reasoningEffort: selectedReasoningEffort(copilotSavedReasoningEffort, capabilities),
        capabilities,
      };
    });
}

export function applyAgentModelStatus(
  keys: Record<string, KeyStateLike>,
  models: Record<string, string>,
): void {
  latestKeys = keys;
  latestModels = models;
  capabilityOverrides = safeOverrides(models[MODEL_CAPABILITY_OVERRIDES_KEY]);
  apiModelChoices = apiChoices(keys, models);
  codexSavedModel = models.CODEX_MODEL?.trim() ?? codexSavedModel;
  codexSavedReasoningEffort = models.CODEX_REASONING_EFFORT?.trim() ?? codexSavedReasoningEffort;
  copilotSavedModel = models.COPILOT_MODEL?.trim() ?? copilotSavedModel;
  copilotSavedReasoningEffort = models.COPILOT_REASONING_EFFORT?.trim() ?? copilotSavedReasoningEffort;
  claudeCodeSavedModel = models.CLAUDE_CODE_MODEL?.trim() ?? claudeCodeSavedModel;
  rebuildCodexChoices();
  rebuildCopilotChoices();
  rebuildClaudeCodeChoices();
  const choices = allChoices();
  const initialApiId = chooseInitialApiId(apiModelChoices, models);
  const preferred = loadAgentModelPref();
  const preserved = choices.some((choice) => choice.id === preferred) ? preferred
    : choices.some((choice) => choice.id === snapshot.activeId) ? snapshot.activeId : '';
  commitChoices(
    choices,
    preserved || codexModelChoices[0]?.id || claudeCodeModelChoices[0]?.id || initialApiId || choices[0]?.id || '',
    true,
    apiModelChoices.find((choice) => choice.id === initialApiId),
  );
}

function selectedReasoningEffort(requested: string | undefined, capabilities: ModelCapabilities): string {
  const effort = requested?.trim() ?? '';
  if (!effort) return '';
  if (!capabilities.supportsReasoning.estimated && !capabilities.supportsReasoning.value) return '';
  const supported = capabilities.reasoningEfforts.value;
  return supported.length === 0 || supported.includes(effort)
    ? effort
    : capabilities.defaultReasoningEffort?.value ?? '';
}


export function applyCodexAgentStatus(
  status: CodexAgentStatus,
  savedModel?: string,
  savedReasoningEffort?: string,
  discoveredModels?: readonly CodexAgentModel[],
): void {
  codexStatus = status;
  codexSavedModel = savedModel?.trim() ?? codexSavedModel;
  codexSavedReasoningEffort = savedReasoningEffort?.trim() ?? codexSavedReasoningEffort;
  if (discoveredModels) codexDiscoveredModels = discoveredModels;
  rebuildCodexChoices();
  const choices = allChoices();
  const preffered = loadAgentModelPref();
  const preserved = choices.some((choice) => choice.id === preffered) ? preffered
    : choices.some((choice) => choice.id === snapshot.activeId) ? snapshot.activeId : '';
  commitChoices(choices, preserved || codexModelChoices[0]?.id || choices[0]?.id || '', true);
}

export function applyCopilotAgentStatus(
  status: CopilotAgentStatus,
  savedModel?: string,
  savedReasoningEffort?: string,
  discoveredModels?: readonly CopilotAgentModel[],
): void {
  copilotStatus = status;
  copilotSavedModel = savedModel?.trim() ?? copilotSavedModel;
  copilotSavedReasoningEffort = savedReasoningEffort?.trim() ?? copilotSavedReasoningEffort;
  if (discoveredModels) copilotDiscoveredModels = discoveredModels;
  rebuildCopilotChoices();
  const choices = allChoices();
  const preferred = loadAgentModelPref();
  const preserved = choices.some((choice) => choice.id === preferred) ? preferred
    : choices.some((choice) => choice.id === snapshot.activeId) ? snapshot.activeId : '';
  commitChoices(choices, preserved || choices[0]?.id || '', true);
}

export function applyClaudeCodeAgentStatus(
  status: ClaudeCodeAgentStatus,
  savedModel?: string,
  discoveredModels?: readonly ClaudeCodeAgentModel[],
): void {
  claudeCodeStatus = status;
  claudeCodeSavedModel = savedModel?.trim() ?? claudeCodeSavedModel;
  if (discoveredModels) claudeCodeDiscoveredModels = discoveredModels;
  rebuildClaudeCodeChoices();
  const choices = allChoices();
  const preferred = loadAgentModelPref();
  const preserved = choices.some((choice) => choice.id === preferred) ? preferred
    : choices.some((choice) => choice.id === snapshot.activeId) ? snapshot.activeId : '';
  commitChoices(choices, preserved || claudeCodeModelChoices[0]?.id || choices[0]?.id || '', true);
}

export function getAgentModelSnapshot(): AgentModelSnapshot {
  return snapshot;
}

export function subscribeAgentModels(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isAgentModelReady(state: AgentModelSnapshot = snapshot): boolean {
  return state.loaded
    && Boolean(state.activeId)
    && state.choices.some((choice) => choice.id === state.activeId);
}

export function getActiveAgentModelChoice(): AgentModelChoice | undefined {
  return snapshot.choices.find((choice) => choice.id === snapshot.activeId);
}

export function selectAgentModel(id: string): void {
  const choice = snapshot.choices.find((candidate) => candidate.id === id);
  if (!choice) return;
  commitChoices(snapshot.choices, choice.id);
  saveAgentModelPref(id);
}
