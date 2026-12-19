import { isChatModelId } from '../../shared/chat-model-id';
import type { LlmProvider } from '../../shared/llm-providers';
import { filterSelectableModels } from '../../shared/model-retirements';

export interface ModelDirectory {
  readonly ids?: readonly string[];
  readonly pending: boolean;
  readonly failed: boolean;
}

const empty: ModelDirectory = { pending: false, failed: false };
const snapshots = new Map<LlmProvider, ModelDirectory>();
const listeners = new Set<(provider?: LlmProvider) => void>();
const requests = new Map<LlmProvider, AbortController>();

export function subscribeDirectories(listener: (provider?: LlmProvider) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDirectory(provider?: LlmProvider): ModelDirectory {
  return (provider && snapshots.get(provider)) || empty;
}

// No URLs or credentials in this cache. A settings write may change either,
// even when the configured flag and the selected model are unchanged.
export function clearDirectories(): void {
  for (const controller of requests.values()) controller.abort();
  requests.clear();
  snapshots.clear();
  for (const listener of listeners) listener();
}

function publish(provider: LlmProvider, next: ModelDirectory): void {
  snapshots.set(provider, next);
  for (const listener of listeners) listener(provider);
}

export function selectableIds(raw: readonly unknown[]): readonly string[] {
  const ids = raw.flatMap(id => typeof id === 'string' && id.trim() ? [id.trim()] : []);
  return filterSelectableModels([...new Set(ids)].filter(isChatModelId));
}

export function acceptDirectory(provider: LlmProvider, models: readonly unknown[]): void {
  requests.get(provider)?.abort();
  requests.delete(provider);
  const ids = selectableIds(models);
  publish(provider, {
    ids: ids.length ? ids : getDirectory(provider).ids,
    pending: false, failed: !ids.length,
  });
}

export async function refreshDirectory(provider: LlmProvider): Promise<void> {
  if (requests.has(provider)) return;
  const controller = new AbortController();
  requests.set(provider, controller);
  const timeout = setTimeout(() => controller.abort(), 20_000);
  publish(provider, { ...getDirectory(provider), pending: true, failed: false });
  let models: unknown[] = [];
  try {
    const response = await fetch('/api/keys/test', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      cache: 'no-store', signal: controller.signal,
      body: JSON.stringify({ page: 'llm/' + provider, overrides: {} }),
    });
    if (response.ok) {
      const body = await response.json();
      if (body?.ok === true && Array.isArray(body.models)) models = body.models;
    }
  } catch {
    // Automatic polling never exposes provider error bodies in the UI.
  } finally {
    clearTimeout(timeout);
  }
  if (requests.get(provider) !== controller) return;
  requests.delete(provider);
  acceptDirectory(provider, models);
}
