import { useLiveDirectories } from '../useLiveDirectories';
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  isLocalLlmProvider, LLM_PROVIDER_PRESETS, llmProviderConfigNames,
} from '../../../shared/llm-providers';
import { bundledChatModels } from '../../../shared/model-capabilities';
import {
  acceptDirectory, getDirectory, refreshDirectory, selectableIds, subscribeDirectories,
} from '../../agent/api-model-directory';
import type { KeyStatusResponse, SettingsVendorPage, StagedValues } from './settingsSchema';

export function useModelDirectory(
  page: SettingsVendorPage, status: KeyStatusResponse | null, values: StagedValues,
) {
  const provider = LLM_PROVIDER_PRESETS.find(p => 'llm/' + p.id === page.key)?.id;
  const names = provider && llmProviderConfigNames(provider);
  const key = names && values[names.apiKey];
  const url = names && values[names.baseUrl];
  // Bind callbacks to one draft without retaining the credentials in results.
  const scope = useMemo(() => ({
    provider, ready: Boolean(status), draft: key !== undefined || url !== undefined,
  }), [provider, key, url, status]);
  const current = useRef<typeof scope | null>(null);
  useLayoutEffect(() => {
    current.current = scope;
    return () => { current.current = null; };
  }, [scope]);
  const draft = scope.draft;
  const enabled = provider && names && status && !draft
    && (status.keys[names.apiKey]?.configured || isLocalLlmProvider(provider));
  const [preview, setPreview] = useState<{ scope: object; ids: readonly string[] }>();
  const live = useSyncExternalStore(subscribeDirectories, () => getDirectory(provider));
  const fallback = useMemo(() => provider ? bundledChatModels(provider) : [], [provider]);
  useLiveDirectories(enabled ? [provider] : [], status);
  if (!provider || !names) return undefined;
  const staged = preview?.scope === scope ? preview.ids : undefined;
  const ids = enabled ? live.ids : staged;
  return {
    field: names.model, scope, draft,
    models: ids?.length ? ids : fallback,
    source: ids?.length ? (enabled ? 'live' : 'preview') : 'bundled',
    pending: Boolean(enabled && live.pending),
    failed: enabled ? live.failed : staged?.length === 0,
    refresh: enabled ? () => void refreshDirectory(provider) : undefined,
    accept: (models: readonly string[]) => {
      if (scope !== current.current) return;
      if (enabled) acceptDirectory(provider, models);
      else setPreview({ scope, ids: selectableIds(models) });
    },
  } as const;
}

export type SettingsDirectory = NonNullable<ReturnType<typeof useModelDirectory>>;
