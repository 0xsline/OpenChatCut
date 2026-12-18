import { startUiLocaleSync } from '../i18n/localeSync';
import { t } from '../i18n/locale';
import { useCallback, useEffect, useState } from 'react';
import { applyLiveCaps, applyLiveKeyStatus, applyLiveModels, applyLocalVieNeuKeyStatus, applyLocalWanGpMediaKeyStatus } from '../agent/capabilities';
import { fetchCodexModels, fetchCodexStatus } from '../agent/codex/client';
import { fetchCopilotModels, fetchCopilotStatus } from '../agent/copilot/client';
import { fetchClaudeCodeModels, fetchClaudeCodeStatus } from '../agent/claude-code/client';
import { applyAgentModelStatus, applyClaudeCodeAgentStatus, applyCodexAgentStatus, applyCopilotAgentStatus, selectAgentModel, getActiveAgentModelChoice, getAgentModelSnapshot } from '../agent/model-selection';
import { loadAgentModelPref } from '../persist/sessionPrefs';
import type { ProjectDoc, TimelineState } from '../editor/types';
import {
  createProject,
  docFromTimeline,
  hasProjectHistory,
  listProjects,
} from '../persist/projectStore';
import type { ProjectMeta } from '../persist/projectStoreCoordinators';
import { kvRemoteMode } from '../persist/sharedKv';
import { projectStoreWriteCredential } from '../persist/projectStoreTransport';

export type AppRoute = { name: 'dashboard' } | { name: 'editor'; id: string };

const LAST_PROJECT_KEY = 'cc.lastProjectId';

export function saveLastProjectId(id: string): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, id);
  } catch {
    // Best effort: storage may be unavailable in private mode.
  }
}

export function loadLastProjectId(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function clearLastProjectId(id?: string): void {
  try {
    const current = window.localStorage.getItem(LAST_PROJECT_KEY);
    if (!id || current === id) {
      window.localStorage.removeItem(LAST_PROJECT_KEY);
    }
  } catch {
    // Best effort.
  }
}

// Browser-local secrets (Settings "local-secret" fields) never reach the
// server keystore, so the /api/keys snapshot always reports them
// unconfigured. They are merged into the live capability state only from the
// Settings save path — which a plain page reload never re-runs — so without
// this re-merge at load the agent wrongly believes e.g. VieNeu TTS is
// unavailable even though the user already entered its key.
// NOTE: VIENEU_TTS_API_KEY and BAO_WANGP_MEDIA_API_KEY now use server keystore
// (secret kind) and sync across devices. No local-secret re-merge needed.
function hasLocalSecret(name: string): boolean {
  try {
    return Boolean(window.localStorage.getItem('cc.local-secret.' + name)?.trim());
  } catch {
    return false;
  }
}

interface LiveAgentStatus {
  readonly caps?: Record<string, boolean>;
  readonly keys?: Record<string, { readonly configured: boolean }>;
  readonly models?: Record<string, string>;
}

const emptyState = (): TimelineState => ({
  fps: 30,
  width: 1920,
  height: 1080,
  items: [],
  selectedId: null,
  trackOrder: ['track_v1'],
  tracks: { track_v1: { kind: 'video' } },
});

export const emptyProjectDoc = (): ProjectDoc => docFromTimeline(emptyState());
// Keep the sample timeline out of established users' startup bundle; it is needed only on first run.
const seedDoc = async (): Promise<ProjectDoc> => docFromTimeline((await import('../editor/initial')).INITIAL);

const EMBED_ROUTE_KEY = 'cc.embedRoute';

function embeddedMode(): boolean {
  return (window as Window & { __OPENCHATCUT_EMBEDDED__?: boolean }).__OPENCHATCUT_EMBEDDED__ === true;
}

function routeFromValue(value: string): AppRoute {
  let clean = value;
  if (clean.startsWith('#')) clean = clean.slice(1);
  while (clean.startsWith('/')) clean = clean.slice(1);
  const parts = clean.split('/');
  return parts[0] === 'editor' && parts.length > 1
    ? { name: 'editor', id: decodeURIComponent(parts.slice(1).join('/')) }
    : { name: 'dashboard' };
}

function parseHash(): AppRoute {
  if (embeddedMode()) {
    try { return routeFromValue(window.localStorage.getItem(EMBED_ROUTE_KEY) ?? ''); }
    catch { return { name: 'dashboard' }; }
  }
  return routeFromValue(window.location.hash);
}

export function navigateTo(hash: string): void {
  if (embeddedMode()) {
    const route = routeFromValue(hash);
    if (route.name === 'editor') saveLastProjectId(route.id);
    try { window.localStorage.setItem(EMBED_ROUTE_KEY, route.name === 'editor' ? '#/editor/' + encodeURIComponent(route.id) : '#/'); } catch { /* Session storage is optional. */ }
    window.dispatchEvent(new Event('openchatcut:routechange'));
    return;
  }
  const route = routeFromValue(hash);
  if (route.name === 'editor') saveLastProjectId(route.id);
  window.location.hash = hash;
}

async function syncCopilotBackend(
  isActive: () => boolean,
  savedModel?: string,
  savedReasoningEffort?: string,
): Promise<void> {
  try {
    const status = await fetchCopilotStatus();
    if (!isActive()) return;
    const models = status.installed && status.supported && status.authenticated
      ? await fetchCopilotModels().catch(() => null)
      : null;
    if (isActive()) applyCopilotAgentStatus(
      status, savedModel, savedReasoningEffort, models && !models.error ? models.models : [],
    );
  } catch {
    // An optional backend must not prevent configured API/Codex models from loading.
  }
}

/**
 * Claude Code is a first-class CLI backend like Codex, so its status has to be
 * discovered on app launch rather than the first time Settings mounts: the
 * model picker builds its Anthropic entries from this status, and before this
 * ran at startup the backend stayed invisible until the user opened Settings
 * and re-detected the CLI by hand.
 */
async function syncClaudeCodeBackend(isActive: () => boolean, savedModel?: string): Promise<void> {
  try {
    const status = await fetchClaudeCodeStatus();
    if (!isActive()) return;
    const models = status.installed && status.account?.loggedIn === true
      ? await fetchClaudeCodeModels().catch(() => null)
      : null;
    if (isActive()) {
      applyClaudeCodeAgentStatus(status, savedModel, models && !models.error ? models.models : []);
    }
  } catch {
    // An optional backend must not prevent configured API/Codex models from loading.
  }
}

export async function syncAgentBackends(isActive: () => boolean): Promise<void> {
  const [keyResult, codexResult] = await Promise.allSettled([
    fetch('/api/keys').then(async (response): Promise<LiveAgentStatus> => {
      if (!response.ok) throw new Error('Agent key status is unavailable.');
      return response.json() as Promise<LiveAgentStatus>;
    }),
    fetchCodexStatus(),
  ]);
  if (!isActive()) return;
  let savedCodexModel: string | undefined;
  let savedCodexReasoningEffort: string | undefined;
  let savedClaudeCodeModel: string | undefined;
  if (keyResult.status === 'fulfilled') {
    const { caps, keys, models } = keyResult.value;
    if (caps) applyLiveCaps(caps);
    if (keys) applyLiveKeyStatus(keys);
    // VieNeu and WanGP keys now use server keystore (synced across devices).
    // No local-secret re-merge needed.
    if (models) {
      applyLiveModels(models);
      applyAgentModelStatus(keys ?? {}, models);
      savedCodexModel = models.CODEX_MODEL;
      savedCodexReasoningEffort = models.CODEX_REASONING_EFFORT;
      savedClaudeCodeModel = models.CLAUDE_CODE_MODEL;
      if (models.COPILOT_MODEL || loadAgentModelPref()?.startsWith('copilot:')) {
        void syncCopilotBackend(isActive, models.COPILOT_MODEL, models.COPILOT_REASONING_EFFORT);
      }
    }
    startUiLocaleSync(models?.UI_LOCALE);
  }
  // Detached like the Copilot probe: `claude --version` plus `claude auth
  // status` can take seconds, and configured API/Codex models must stay usable
  // while it runs. Unlike Copilot it is never gated on a saved model, because
  // an unconfigured install is exactly the case this has to surface.
  void syncClaudeCodeBackend(isActive, savedClaudeCodeModel);
  if (codexResult.status !== 'fulfilled') return;
  const modelResult = codexResult.value.installed && codexResult.value.account?.type !== 'apiKey'
    ? await fetchCodexModels().catch(() => null)
    : null;
  if (!isActive()) return;
  applyCodexAgentStatus(
    codexResult.value,
    savedCodexModel,
    savedCodexReasoningEffort,
    modelResult && !modelResult.error ? modelResult.models : [],
  );
  // When Codex (the MCP route) is available and the user has never pinned a
  // model, make Codex the active model so the composer starts on the MCP
  // backend instead of the configured default LLM.
  const active = getActiveAgentModelChoice();
  if (active && active.backend !== 'codex' && !loadAgentModelPref()) {
    const codex = getAgentModelSnapshot().choices.find((choice) => choice.backend === 'codex');
    if (codex) selectAgentModel(codex.id);
  }
}

export function useAppRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(parseHash);
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    const eventName = embeddedMode() ? 'openchatcut:routechange' : 'hashchange';
    window.addEventListener(eventName, onHash);
    return () => window.removeEventListener(eventName, onHash);
  }, []);
  // Auto-restore last opened project on initial load when user lands on the
  // bare URL (no hash). This makes returning to edit.baobaooo.com show the
  // previous project with its chat history immediately instead of forcing
  // the user to hunt through the dashboard list every time. Explicit
  // navigation to dashboard (#/) is respected and does not auto-restore.
  useEffect(() => {
    if (embeddedMode()) {
      if (route.name === 'dashboard') {
        const lastId = loadLastProjectId();
        if (lastId) navigateTo('#/editor/' + lastId);
      }
      return;
    }
    if (window.location.hash === '') {
      const lastId = loadLastProjectId();
      if (lastId) {
        navigateTo(`#/editor/${lastId}`);
      }
    }
  }, []);
  return route;
}

export function useAgentBackendSync(): void {
  useEffect(() => {
    let alive = true;
    void syncAgentBackends(() => alive);
    return () => { alive = false; };
  }, []);
}

export interface ProjectStartupSource {
  list(): Promise<ProjectMeta[]>;
  hasHistory(): Promise<boolean>;
  canSeedDemo(): boolean;
  createDemo(): Promise<ProjectMeta>;
}

const projectStartupSource: ProjectStartupSource = {
  list: listProjects,
  hasHistory: hasProjectHistory,
  canSeedDemo: () => kvRemoteMode() === 'local' || projectStoreWriteCredential(),
  createDemo: async () => createProject(t('示例工程'), await seedDoc()),
};

export async function loadInitialProjects(
  source: ProjectStartupSource = projectStartupSource,
): Promise<ProjectMeta[]> {
  const list = await source.list();
  if (list.length > 0 || await source.hasHistory()) return list;
  if (!source.canSeedDemo()) return [];
  return [await source.createDemo()];
}

export function useProjects(): {
  projects: ProjectMeta[] | null;
  refresh: () => Promise<void>;
} {
  const [projects, setProjects] = useState<ProjectMeta[] | null>(null);
  const refresh = useCallback(async () => { setProjects(await listProjects()); }, []);
  useEffect(() => {
    void loadInitialProjects().then(setProjects);
  }, []);
  return { projects, refresh };
}
