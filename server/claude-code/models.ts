import { query as sdkQuery, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeCodeAgentModel, ClaudeCodeAgentModelsResponse } from '../../shared/claude-code-agent.ts';
import { childEnvironment } from './turn-runner.ts';

/**
 * The model list comes from the official `@anthropic-ai/claude-agent-sdk`
 * `supportedModels()` API, which answers during initialization without starting
 * a turn or spending tokens. The picker follows the signed-in account's models
 * and default instead of a hardcoded list that goes stale with every release.
 */

const MODELS_TIMEOUT_MS = 10_000;
const SUCCESS_TTL_MS = 10 * 60_000;
// Short, so an install that is mid-update or signed out recovers quickly, but
// long enough that a broken setup is not respawned on every settings refresh.
const FAILURE_TTL_MS = 30_000;

// Used when the SDK cannot be asked (missing, too old, timed out, unparseable).
// Canonical model ids, not short aliases ("sonnet"/"opus"/"haiku"): the shared
// capability catalog is keyed by canonical id, and an alias misses every entry
// and falls through to the estimator.
export const FALLBACK_CLAUDE_CODE_MODELS: readonly ClaudeCodeAgentModel[] = [
  { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', isDefault: true },
  { id: 'claude-opus-5', label: 'Claude Opus 5', isDefault: false },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', isDefault: false },
];

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Turns SDK `ModelInfo[]` from `supportedModels()` into picker entries. Pure.
 *
 * - The id is `resolvedModel`, the canonical id Claude Code runs ("opus" ->
 *   "claude-opus-5-5"), for the same catalog reason as the fallback list.
 * - Aliases that resolve to the same model collapse into one entry; the first
 *   label wins, so "Opus 5.5" from the `opus` alias, not the `default` entry's
 *   "Default (recommended)".
 * - The `default` entry only says which model is the default: that model is
 *   marked and moved first, because the composer falls back to the first entry.
 *
 * Returns null when the list carries no usable model.
 */
export function parseClaudeCodeModels(listed: unknown): ClaudeCodeAgentModel[] | null {
  if (!Array.isArray(listed)) return null;

  let defaultId = '';
  let defaultHint = '';
  const labels = new Map<string, string>();
  for (const raw of listed) {
    const entry = record(raw);
    const id = text(entry?.resolvedModel);
    if (!entry || !id) continue;
    if (text(entry.value) === 'default') {
      defaultId ||= id;
      // "Opus 5.5 · Best for everyday, complex tasks" names the model when no
      // alias entry does.
      defaultHint ||= text(entry.description).split('·')[0]?.trim() ?? '';
      continue;
    }
    if (!labels.has(id)) labels.set(id, text(entry.displayName) || id);
  }
  if (defaultId && !labels.has(defaultId)) labels.set(defaultId, defaultHint || defaultId);
  if (labels.size === 0) return null;

  const ids = [...labels.keys()];
  const first = defaultId || ids[0];
  return [first, ...ids.filter((id) => id !== first)].map((id) => ({
    id,
    label: labels.get(id) ?? id,
    isDefault: id === first,
  }));
}

function idlePrompt(signal: AbortSignal): AsyncIterable<SDKUserMessage> {
  return {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (signal.aborted) return Promise.resolve({ done: true, value: undefined });
          return new Promise<IteratorResult<SDKUserMessage>>((resolve) => {
            signal.addEventListener('abort', () => resolve({ done: true, value: undefined }), { once: true });
          });
        },
      };
    },
  };
}

export interface ClaudeCodeModelsDeps {
  readonly query?: typeof sdkQuery;
}

/** Asks the SDK for its supported models. Rejects on timeout, error, or a bad answer. */
export async function requestClaudeCodeModels(
  claudePath: string | null,
  timeoutMs = MODELS_TIMEOUT_MS,
  deps?: ClaudeCodeModelsDeps,
): Promise<ClaudeCodeAgentModel[]> {
  const cwd = await mkdtemp(join(tmpdir(), 'occ-claude-code-models-'));
  const abortController = new AbortController();
  const options: Options = {
    cwd,
    env: childEnvironment(),
    strictMcpConfig: true,
    settingSources: [],
    tools: [],
    persistSession: false,
    abortController,
    ...(claudePath ? { pathToClaudeCodeExecutable: claudePath } : {}),
  };
  const runQuery = deps?.query ?? sdkQuery;
  let queryHandle: ReturnType<typeof sdkQuery> | null = null;
  let closed = false;
  const closeQuery = () => {
    if (closed || !queryHandle) return;
    closed = true;
    queryHandle.close();
  };
  const { promise: timeoutPromise, reject: rejectTimeout } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    abortController.abort(new Error('Claude Code model list timed out.'));
    closeQuery();
    rejectTimeout(new Error('Claude Code model list timed out.'));
  }, timeoutMs);

  try {
    queryHandle = runQuery({ prompt: idlePrompt(abortController.signal), options });
    const rawModels = await Promise.race([queryHandle.supportedModels(), timeoutPromise]);
    const models = parseClaudeCodeModels(rawModels);
    if (!models) throw new Error('Claude Code returned no usable models.');
    return models;
  } finally {
    clearTimeout(timer);
    abortController.abort();
    closeQuery();
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

interface CacheEntry {
  readonly expires: number;
  readonly models: readonly ClaudeCodeAgentModel[];
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<readonly ClaudeCodeAgentModel[]>>();

/**
 * The SDK's models, cached per executable path and version (an upgrade asks
 * again), with concurrent callers sharing one query. Never rejects: any failure
 * answers with the fallback list, without an `error`, because the settings UI
 * treats `error` as "no models" and would empty the picker.
 */
export async function listClaudeCodeModels(
  claudePath: string | null,
  version: string | null,
  timeoutMs = MODELS_TIMEOUT_MS,
  deps?: ClaudeCodeModelsDeps,
): Promise<ClaudeCodeAgentModelsResponse> {
  const key = `${claudePath ?? 'sdk-bundled'}\n${version ?? ''}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return { models: cached.models };
  let pending = inflight.get(key);
  if (!pending) {
    pending = requestClaudeCodeModels(claudePath, timeoutMs, deps).then(
      (models) => {
        cache.set(key, { expires: Date.now() + SUCCESS_TTL_MS, models });
        return models;
      },
      () => {
        cache.set(key, { expires: Date.now() + FAILURE_TTL_MS, models: FALLBACK_CLAUDE_CODE_MODELS });
        return FALLBACK_CLAUDE_CODE_MODELS;
      },
    ).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return { models: await pending };
}

/** Test hook: forget every cached answer. */
export function clearClaudeCodeModelCache(): void {
  cache.clear();
}
