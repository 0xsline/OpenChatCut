import { useEffect, useEffectEvent } from 'react';
import type { LlmProvider } from '../../shared/llm-providers';
import { refreshDirectory } from '../agent/api-model-directory';

export function useVisibleRefresh(enabled: boolean, refresh: () => void, onOpen?: string, revision?: unknown): void {
  const onRefresh = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled) return;
    const read = () => { if (!document.hidden) onRefresh(); };
    if (onOpen) read();
    const interval = window.setInterval(read, 60_000);
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', read);
    };
  }, [enabled, onOpen, revision]);
}

// Stable across directory publications. Publishing choices must not start a
// second fetch. The revision changes when the user saves new credentials.
export function useLiveDirectories(providers: readonly LlmProvider[], revision?: unknown): void {
  const unique = new Set(providers);
  useVisibleRefresh(unique.size > 0, () => {
    for (const provider of unique) void refreshDirectory(provider);
  }, [...unique].join(','), revision);
}
