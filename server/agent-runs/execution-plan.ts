import type { ModelMessage } from 'ai';
import type { LlmProvider, OpenAiApiMode } from '../../shared/llm-providers';
import { normalizeLlmProvider, resolveModelRequestPolicy } from '../../shared/llm-providers';
import {
  MODEL_CAPABILITY_OVERRIDES_KEY,
  parseModelCapabilityOverrides,
  resolveCopilotModelCapabilities,
  resolveModelCapabilities,
  type ModelBackend,
  type ModelCapabilities,
} from '../../shared/model-capabilities';
import { DEFAULT_RALPH_ITERATIONS } from '../../shared/agent-ralph';
import { getKey } from '../keystore';
import {
  canonicalServerRunToolCatalog,
  resolveServerRunToolCatalog,
} from './tool-policy';
import { createServerLanguageModel } from './model';
import {
  estimateContextTokens,
  estimateTextTokens,
} from '../../src/agent/context-compaction';
import type { AgentToolSchema } from '../../src/agent/tool-schema';
import { ToolActivation } from '../../src/agent/tool-activation';
import { buildServerRunPrompt } from './context';
import { resolveServerRunMaxOutputTokens } from './executor-events';
import type { ServerRun } from './store';
import { executeServerApiTurn as executeServerTurn } from './api-turn';
import { acceptanceInstructions, createAcceptanceLoop } from './acceptance-loop';
import { ToolFailureTracker } from '../../src/agent/toolFailure';
import { type ActivationState } from './browser-tool';
import { supportsDurableRunRecovery, type RunRecoveryRun } from './run-recovery-store';
import { createRalphLoop, ralphInstructions } from './ralph-loop';

export interface ServerRunInput {
  readonly messages: ModelMessage[];
  readonly backend?: string;
  readonly provider: string;
  readonly model: string;
  readonly reasoningEffort?: string | null;
  readonly turnTimeoutMs?: number;
  readonly openAiApiMode: OpenAiApiMode;
  readonly cacheMode: 'short' | 'long';
  readonly maxOutputTokens: number;
  readonly autonomousAcceptance: boolean;
  readonly maxAcceptanceIterations: number;
  /** Opt-in Ralph loop (issue #62); server-side only, default off. */
  readonly ralphLoop?: boolean;
  readonly ralphMaxIterations?: number;
  readonly origin: string;
  readonly tools: readonly AgentToolSchema[];
  readonly instructions?: string;
  /** claude-code only: enforced on that turn's own MCP server, not a model choice. */
  readonly approvalMode?: 'manual' | 'auto';
}

export function serverRunBackend(value: unknown): ModelBackend {
  return value === 'codex' || value === 'copilot' || value === 'claude-code' ? value : 'api';
}


/**
 * Capability resolution for server-side runs. The keystore-backed
 * AGENT_MODEL_CAPABILITY_OVERRIDES must apply here exactly like the browser
 * model-selection path: models absent from the bundled catalog otherwise fall
 * back to 8K, which the system prompt plus tool schemas exceed on the very
 * first message (issue #81).
 */
export function resolveServerRunCapabilities(
  provider: LlmProvider,
  backend: ModelBackend,
  modelId: string,
): ModelCapabilities {
  return resolveModelCapabilities(
    { backend, provider, modelId },
    parseModelCapabilityOverrides(getKey(MODEL_CAPABILITY_OVERRIDES_KEY)),
  );
}

/**
 * Copilot publishes exact per-model limits, so prefer them over the bundled
 * catalog; fall back to the catalog path when the runtime is unreachable.
 */
async function resolveCopilotRunCapabilities(
  provider: LlmProvider,
  modelId: string,
): Promise<ModelCapabilities> {
  const overrides = parseModelCapabilityOverrides(getKey(MODEL_CAPABILITY_OVERRIDES_KEY));
  const facts = await (await import('../copilot/client')).copilotModelFacts(modelId)
    .catch(() => null);
  if (!facts) return resolveServerRunCapabilities(provider, 'copilot', modelId);
  return resolveCopilotModelCapabilities(
    { backend: 'copilot', provider, modelId },
    {
      contextWindowTokens: facts.contextWindowTokens,
      maxInputTokens: facts.maxInputTokens,
      maxOutputTokens: facts.maxOutputTokens,
      supportsTools: facts.supportsTools,
      supportsVision: facts.supportsVision,
      reasoningEfforts: facts.supportedReasoningEfforts,
    },
    overrides,
  );
}

export async function createExecutionPlan(run: ServerRun, input: ServerRunInput, deps: ExecuteRunDeps) {
  const provider = normalizeLlmProvider(input.provider);
  const apiMode = resolveModelRequestPolicy(provider, input.openAiApiMode, input.cacheMode).apiMode;
  const backend = serverRunBackend(input.backend);
  const requested = resolveServerRunToolCatalog(input.tools, run.askOnly);
  const capabilities = backend === 'copilot'
    ? await resolveCopilotRunCapabilities(provider, input.model)
    : resolveServerRunCapabilities(provider, backend, input.model);
  const basePrompt = buildServerRunPrompt({
    ...input,
    projectId: run.projectId,
    askOnly: run.askOnly,
    references: run.references,
  });
  const estimatedInputTokens = estimateContextTokens(
    basePrompt.messages,
    basePrompt.instructions,
    estimateTextTokens(JSON.stringify(requested)),
  );
  const maxOutputTokens = resolveServerRunMaxOutputTokens(
    input.maxOutputTokens,
    capabilities.maxOutputTokens.value,
    capabilities.contextWindowTokens.value,
    estimatedInputTokens,
  );
  const maxInputTokens = capabilities.maxInputTokens.estimated
    ? Math.max(1, capabilities.contextWindowTokens.value - maxOutputTokens)
    : capabilities.maxInputTokens.value;
  const activation: ActivationState = {
    current: new ToolActivation(
      canonicalServerRunToolCatalog(run.askOnly),
      input.messages,
      requested.map((schema) => schema.name),
    ),
    tail: Promise.resolve(),
    followupText: null,
    toolFailures: new ToolFailureTracker(),
    acceptance: createAcceptanceLoop(
      input.autonomousAcceptance && !run.askOnly,
      input.maxAcceptanceIterations,
    ),
    ralph: createRalphLoop(
      supportsDurableRunRecovery(backend) && input.ralphLoop === true && !run.askOnly,
      input.ralphMaxIterations ?? DEFAULT_RALPH_ITERATIONS,
    ),
  };
  const prompt = {
    ...basePrompt,
    instructions: basePrompt.instructions
      + acceptanceInstructions(activation.acceptance.enabled)
      + ralphInstructions(activation.ralph),
  };
  return {
    backend,
    provider,
    apiMode,
    capabilities,
    maxOutputTokens,
    maxInputTokens,
    activation,
    prompt,
    model: backend === 'codex' || backend === 'copilot' || backend === 'claude-code'
      ? undefined
      : (deps.createApiModel ?? createServerLanguageModel)(
          provider,
          input.model,
          apiMode,
          input.origin,
        ),
  };
}

export interface ExecuteRunDeps {
  readonly resume?: RunRecoveryRun;
  readonly createApiModel?: typeof createServerLanguageModel;
  readonly executeApiTurn?: typeof executeServerTurn;
  readonly executeCodexTurn?: typeof import('./codex-turn.ts').executeServerCodexTurn;
}
