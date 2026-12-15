import {
  defaultModelForProvider,
  normalizeLlmProvider,
  resolveModelRequestPolicy,
  requireLlmProvider,
} from '../../shared/llm-providers';
import { resolveLlmProviderConfig } from '../llm-config';
import { getKey, type KeyName } from '../keystore';
import { copilotProviderForModel } from '../../shared/model-capabilities';
import { serverRunBackend, type ServerRunInput } from './executor';
import type { ValidatedCreateInput } from './request';
import { digestValue } from './store-values';
import { resolveServerRunToolCatalog } from './tool-policy';

export function resolveRunExecution(
  body: Record<string, unknown>,
  input: ValidatedCreateInput,
  origin: string,
  askOnly: boolean,
): ServerRunInput {
  const provider = typeof body.provider === 'string' ? body.provider.trim() : body.provider;
  const requestedModel = input.model;
  const backend = serverRunBackend(body.backend);
  const readKey = (name: string): string => getKey(name as KeyName);
  const config = backend === 'codex'
    ? { provider: 'openai', model: '' }
    : backend === 'claude-code'
      ? { provider: 'anthropic', model: '' }
      : backend === 'copilot'
        ? { provider: copilotProviderForModel(requestedModel), model: '' }
        : resolveLlmProviderConfig(requireLlmProvider(
          provider === undefined || provider === null || provider === '' ? getKey('LLM_PROVIDER') : provider,
        ), readKey);
  const effectiveProvider = normalizeLlmProvider(config.provider);
  const effectiveModel = backend === 'copilot'
    ? requestedModel
    : requestedModel || config.model || defaultModelForProvider(effectiveProvider);
  const openAiApiMode = resolveModelRequestPolicy(effectiveProvider, body.openAiApiMode).apiMode;
  const tools = resolveServerRunToolCatalog(input.tools, askOnly);
  return {
    messages: input.messages,
    backend,
    provider: effectiveProvider,
    model: effectiveModel,
    ...((backend === 'codex' || backend === 'claude-code') && input.turnTimeoutMs !== undefined
      ? { turnTimeoutMs: input.turnTimeoutMs } : {}),
    ...((backend === 'codex' || backend === 'copilot') && typeof body.reasoningEffort === 'string'
      && /^[A-Za-z0-9_-]{1,64}$/.test(body.reasoningEffort)
      ? { reasoningEffort: body.reasoningEffort } : {}),
    openAiApiMode,
    cacheMode: input.cacheMode,
    maxOutputTokens: input.maxOutputTokens,
    autonomousAcceptance: input.autonomousAcceptance,
    maxAcceptanceIterations: input.maxAcceptanceIterations,
    ralphLoop: input.ralphLoop,
    ralphMaxIterations: input.ralphMaxIterations,
    origin,
    tools,
    instructions: input.instructions,
    ...(backend === 'claude-code' && (body.approvalMode === 'auto' || body.approvalMode === 'manual')
      ? { approvalMode: body.approvalMode } : {}),
  };
}

export function runRequestDigests(
  input: ValidatedCreateInput,
  execution: ServerRunInput,
  askOnly: boolean,
  sessionGeneration: string,
): { readonly userInputDigest: string; readonly requestShapeHash: string } {
  const userInputDigest = digestValue(input.messages);
  return {
    userInputDigest,
    requestShapeHash: digestValue({
      projectId: input.projectId,
      sessionGeneration,
      userInputDigest,
      askOnly,
      references: input.references,
      externalSessionId: input.externalSessionId,
      context: input.context,
      provider: execution.provider,
      model: execution.model,
      ...(execution.turnTimeoutMs !== undefined ? { turnTimeoutMs: execution.turnTimeoutMs } : {}),
      ...(execution.backend === 'copilot' || (execution.backend === 'codex' && execution.reasoningEffort)
        ? { backend: execution.backend, reasoningEffort: execution.reasoningEffort ?? null } : {}),
      ...(execution.backend === 'claude-code'
        ? { approvalMode: execution.approvalMode ?? null } : {}),
      openAiApiMode: execution.openAiApiMode,
      cacheMode: execution.cacheMode,
      maxOutputTokens: execution.maxOutputTokens,
      autonomousAcceptance: execution.autonomousAcceptance,
      maxAcceptanceIterations: execution.maxAcceptanceIterations,
      ralphLoop: execution.ralphLoop === true,
      ralphMaxIterations: execution.ralphMaxIterations ?? null,
      tools: execution.tools,
      instructions: execution.instructions,
    }),
  };
}
