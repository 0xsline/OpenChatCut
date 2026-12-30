import {
  advanceBrowserProjectOwnership,
  browserProjectOwnership,
  projectStoreRemoteAvailable,
  projectStoreWriteCredential,
  requestProjectStore,
  resetProjectStoreTransport,
  waitForBrowserProjectOwnership,
} from './projectStoreTransport';
import type {
  ProjectStoreMutationResponse,
  ProjectDocumentMutationResponse,
  ProjectStoreRequest,
} from '../../shared/project-store-transport';
import { projectIdFromProjectStoreKey } from '../../shared/project-store-validation';
import {
  configureLocalKvBackend, freshCache, hasIdb, injectedBackend,
  localDel, localGet, localKeys, localSet, resetLocalKvMemory,
  type SharedKvBackend,
} from './sharedKvLocal';
import {
  acknowledgePendingKeys, clearPendingKey, isProjectDocumentKey,
  loadPendingKeys, localEntries, locallyPendingKeys, markPendingKey,
  MIGRATION_KEY, PENDING_KEYS_KEY,
} from './sharedKvPending';
import { recoverUnmergedProjects } from './sharedKvRecovery';
import {
  requestEntry, requestMerge, requestMutation, requestProjectDocumentMutation,
  requestSnapshot, validMutationResponse, type EntryResponse,
} from './sharedKvRequests';
export type { SharedKvBackend } from './sharedKvLocal';
type AgentRuntimeWriteRequest = Extract<ProjectStoreRequest, { operation: 'agent-runtime-write' }>;
type AgentRunLeaseRequest = Extract<ProjectStoreRequest, { operation: 'agent-run-lease' }>;
type ProjectDocumentWriteRequest = Extract<ProjectStoreRequest, { operation: 'project-document-write' }>;
let remoteCache: Record<string, unknown> | null = null;
// Keys whose last write could not reach the server (offline/read-only):
// remote reads must never purge their local copy, or the only data copy
// is silently deleted on the next load.
const remoteKnown = new Set<string>();
let readyPromise: Promise<void> | undefined;
let projectMigrationPending = false;
const canSync = (): boolean => !injectedBackend && projectStoreRemoteAvailable();
export function configureSharedKvBackend(backend: SharedKvBackend | undefined): void {
  configureLocalKvBackend(backend);
  remoteCache = null;
  remoteKnown.clear();
  locallyPendingKeys.clear();
  projectMigrationPending = false;
  readyPromise = undefined;
}
function cacheEntry(key: string, entry: EntryResponse): void {
  remoteKnown.add(key);
  remoteCache = entry.found
    ? { ...remoteCache, [key]: entry.value }
    : Object.fromEntries(Object.entries(remoteCache ?? {}).filter(([name]) => name !== key));
}
async function fetchRemoteEntry(key: string): Promise<void> {
  const entry = await requestEntry(key);
  if (locallyPendingKeys.has(key) || (key === 'projects' && projectMigrationPending)) {
    const local = await localGet(key);
    remoteKnown.add(key);
    if (local === undefined) delete remoteCache?.[key];
    else if (remoteCache) remoteCache = { ...remoteCache, [key]: local };
    return;
  }
  await cacheConfirmedEntry(key, entry);
}
/** The shared database is authoritative; IndexedDB is a disposable read cache
 * once the server has confirmed a value. Cache quota/transaction failures must
 * never turn a committed project save into a failed Agent landing. */
async function cacheConfirmedEntry(key: string, entry: EntryResponse): Promise<void> {
  cacheEntry(key, entry);
  try {
    if (entry.found) await localSet(key, entry.value);
    else await localDel(key);
  } catch (error) {
    // Do not leave the older cached document available to offline reads or a
    // later migration when its replacement could not be cached.
    await localDel(key).catch(() => undefined);
    console.warn('[project-store] Server value confirmed; browser cache update failed:', error);
  }
}
async function cacheMutation(key: string, result: ProjectStoreMutationResponse): Promise<void> {
  await cacheConfirmedEntry(key, result);
}
export async function kvWriteAgentRuntime(
  request: AgentRuntimeWriteRequest,
): Promise<ProjectStoreMutationResponse> {
  await ready();
  const remote = !injectedBackend && canSync();
  const result = injectedBackend
    ? await injectedBackend.writeAgentRuntime(request)
    : remote
      ? await requestMutation(request)
      : await localAgentRuntimeWrite(request);
  if (!validMutationResponse(result)) throw new Error('invalid agent runtime CAS response');
  if (remote) await cacheMutation(request.key, result);
  return result;
}
async function localAgentRuntimeWrite(
  request: AgentRuntimeWriteRequest,
): Promise<ProjectStoreMutationResponse> {
  // CAS removed: local writes are serialized by the caller's enqueue/lock;
  // the expected revision is no longer compared.
  await localSet(request.key, request.value);
  return { accepted: true, found: true, value: request.value };
}

export async function kvUpdateAgentRunLease(
  request: AgentRunLeaseRequest,
): Promise<ProjectStoreMutationResponse | null> {
  await ready();
  if (!injectedBackend && !canSync()) return null;
  const result = injectedBackend
    ? await injectedBackend.updateAgentRunLease(request)
    : await requestMutation(request);
  if (!validMutationResponse(result)) throw new Error('invalid agent run lease response');
  if (!injectedBackend) await cacheMutation(request.key, result);
  return result;
}

async function bootstrap(): Promise<void> {
  if (!canSync()) return;
  let projects: EntryResponse;
  try {
    await loadPendingKeys();
    const migrated = await localGet<boolean>(MIGRATION_KEY);
    projects = await requestEntry('projects');
    const canWrite = projectStoreWriteCredential();
    let mergeFailed = false;
    if ((!migrated || !projects.found || locallyPendingKeys.size > 0) && canWrite) {
      try {
        const local = await localEntries();
        const result = await recoverUnmergedProjects(
          local, await requestMerge(local, [...locallyPendingKeys].filter(isProjectDocumentKey)),
          locallyPendingKeys,
          (entries) => requestMerge(entries, Object.keys(entries).filter(isProjectDocumentKey)),
          requestEntry,
        );
        const { snapshot } = result;
        projects = 'projects' in snapshot.entries
          ? { found: true, value: snapshot.entries.projects }
          : { found: false };
        await acknowledgePendingKeys(local, snapshot.entries, result.recovered);
      } catch {
        // Merge failure (lease contention, transient 5xx, timeout): keep the
        // remote cache usable for reads and retry the merge on a later load.
        // When a local 'projects' entry exists it must stay authoritative —
        // a failed merge is never allowed to fall through to the sync-down
        // branch below, which would overwrite it (or, with an empty remote
        // library, delete the only copy of the local project index).
        mergeFailed = (await localGet<unknown>('projects')) !== undefined;
      }
    }
    projectMigrationPending = locallyPendingKeys.has('projects') || mergeFailed || (!canWrite
      && (!projects.found || (Array.isArray(projects.value) && projects.value.length === 0)));
  } catch {
    await disableRemote();
    return;
  }
  remoteCache = {};
  remoteKnown.clear();
  cacheEntry('projects', projects);
  if (projectMigrationPending) {
    await localDel(MIGRATION_KEY).catch(() => undefined);
    return;
  }
  await cacheConfirmedEntry('projects', projects);
  try {
    await localSet(MIGRATION_KEY, true);
  } catch (error) {
    // Failing to cache a completed migration must not permanently reject the
    // shared readiness promise while the server library remains available.
    console.warn('[project-store] Unable to cache migration completion:', error);
  }
}

async function ready(): Promise<void> {
  readyPromise ??= bootstrap();
  await readyPromise;
}

async function disableRemote(): Promise<void> {
  remoteCache = null;
  remoteKnown.clear();
  try {
    await localDel(MIGRATION_KEY);
  } catch {
    // Local writes remain usable; the next successful page load can retry migration.
  }
}

// Fresh reads hit the network, but a short TTL cache absorbs repeated reads
// within one hydration (currentAgentSessionGeneration is consulted by
// loadChat, the runtime sidecar and the recovery chain).
const FRESH_CACHE_TTL_MS = 2_000;
// kvGet serves known keys from the in-memory remote cache; re-verify them
// against the server on a short TTL so a second port/instance that wrote
// newer data is not hidden forever (read-modify-write flows would then
// overwrite the newer remote value).
const KV_REMOTE_VERIFY_TTL_MS = 5_000;
const remoteVerifiedAt = new Map<string, number>();

export async function kvGetFresh<T>(key: string): Promise<T | undefined> {
  await ready();
  // Session generation is the cross-port cutover fence. It must observe an
  // external clear before a new run writes, so never serve it from the TTL
  // cache. Other fresh reads retain the hydration round-trip optimization.
  const cacheGeneration = !key.startsWith('agent-session-generation:');
  const cached = cacheGeneration ? freshCache.get(key) : undefined;
  if (cached && Date.now() - cached.at < FRESH_CACHE_TTL_MS) {
    return cached.value as T | undefined;
  }
  if (!injectedBackend && projectStoreRemoteAvailable()) {
    try {
      await fetchRemoteEntry(key);
    } catch {
      // Remote momentarily unreachable (bootstrap may have failed the same
      // way): serve the local copy instead of failing hydration.
      await disableRemote();
    }
    if (remoteCache) {
      const value = remoteCache[key] as T | undefined;
      if (cacheGeneration) freshCache.set(key, { value, at: Date.now() });
      return value;
    }
  }
  const value = await localGet<T>(key);
  if (cacheGeneration) freshCache.set(key, { value, at: Date.now() });
  return value;
}
/** Local-first read for per-machine session data (chat history, agent
 *  runtime sidecar): return the local copy immediately and refresh the
 *  remote cache in the background. Cross-port consistency for these keys is
 *  best-effort — they are regenerated by the editor, not shared documents. */
export async function kvGetLocalFirst<T>(key: string): Promise<T | undefined> {
  await ready();
  const local = await localGet<T>(key);
  if (!injectedBackend && remoteCache && !remoteKnown.has(key)) {
    void fetchRemoteEntry(key).catch(() => undefined);
  }
  return local ?? (remoteCache?.[key] as T | undefined);
}

export async function kvAdoptAuthoritativeValue(key: string, value: unknown): Promise<void> {
  await localSet(key, value);
  remoteKnown.add(key);
  remoteCache = { ...(remoteCache ?? {}), [key]: value };
}

export function kvForgetCachedAgentSessionEntries(projectId: string): void {
  const isSessionEntry = (key: string): boolean =>
    projectIdFromProjectStoreKey(key) === projectId
    && /^(?:chat:|proposal:|agent-runtime:|agent-artifact:|agent-session-(?:chat|proposal|runtime|artifact):)/.test(key);
  for (const key of remoteKnown) {
    if (isSessionEntry(key)) remoteKnown.delete(key);
  }
  // Never turn a null remoteCache into an empty object: {} is truthy and
  // makes later kvSet/kvGet take the remote branch (and fail) in
  // environments that never bootstrapped a remote store.
  remoteCache = remoteCache === null
    ? null
    : Object.fromEntries(Object.entries(remoteCache).filter(([key]) => !isSessionEntry(key)));
  for (const key of [...freshCache.keys()]) {
    if (isSessionEntry(key)) freshCache.delete(key);
  }
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  await ready();
  if (remoteCache) {
    try {
      const lastVerified = remoteVerifiedAt.get(key) ?? 0;
      if (key === 'projects' || !remoteKnown.has(key)
        || Date.now() - lastVerified > KV_REMOTE_VERIFY_TTL_MS) {
        await fetchRemoteEntry(key);
        remoteVerifiedAt.set(key, Date.now());
      }
    } catch {
      await disableRemote();
    }
  }
  if (remoteCache) return remoteCache[key] as T | undefined;
  return localGet<T>(key);
}

async function setProjectDocument(key: string, value: unknown): Promise<void> {
  if (injectedBackend || !canSync()) {
    await localSet(key, value);
    if (!injectedBackend) await markPendingKey(key);
    return;
  }
  if (!remoteCache) {
    // The remote bootstrap failed (desktop IPC / server briefly unreachable).
    // Fall back to a local write marked as pending so a later successful
    // bootstrap merge carries it into the shared store — the same offline
    // semantics as kvGet's local read fallback. Never hard-fail the editor.
    await localSet(key, value);
    await markPendingKey(key);
    return;
  }
  const projectId = key.slice('project:'.length);
  let ownership = browserProjectOwnership(projectId);
  // A project read from the server still exists if its browser cache write
  // failed. It must wait for registration instead of trying a create request.
  if (!ownership && (Object.hasOwn(remoteCache, key) || await localGet<unknown>(key) !== undefined)) {
    ownership = await waitForBrowserProjectOwnership(projectId);
    if (!ownership) throw new Error('工程编辑权尚未注册，工程未保存');
  }
  const request: ProjectDocumentWriteRequest = ownership
    ? {
      operation: 'project-document-write',
      key,
      expectedRevision: ownership.baseRevision,
      ownerId: ownership.ownerId,
      ownershipEpoch: ownership.epoch,
      value,
    }
    : { operation: 'project-document-write', key, expectedRevision: null, value };
  let result: ProjectDocumentMutationResponse;
  try {
    result = await requestProjectDocumentMutation(request);
  } catch (error) {
    // A validation/authentication rejection does not mean the server is down.
    // Keeping remote mode makes retries face the same authoritative checks;
    // otherwise the next retry could falsely succeed as a local-only write.
    const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
    if (typeof status !== 'number' || status < 400 || status >= 500) await disableRemote();
    throw error;
  }
  if (!result.accepted) {
    await cacheMutation(key, result);
    throw new Error('工程已被其他编辑器更新，请手动刷新页面后重试');
  }
  if (!result.found || typeof result.currentRevision !== 'string') {
    throw new Error('invalid successful project document CAS response');
  }
  if (ownership) {
    if (result.ownershipEpoch !== ownership.epoch) {
      throw new Error('project ownership epoch changed during save');
    }
    advanceBrowserProjectOwnership(ownership, result.currentRevision);
  }
  await cacheMutation(key, result);
  try {
    await clearPendingKey(key);
  } catch (error) {
    // Pending-marker housekeeping follows the authoritative commit. A local
    // cache failure cannot invalidate that commit or prevent its application.
    await localDel(key).catch(() => undefined);
    console.warn('[project-store] Saved project; unable to clear browser pending marker:', error);
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await ready();
  if (isProjectDocumentKey(key)) {
    await setProjectDocument(key, value);
    return;
  }
  if (!remoteCache) {
    await localSet(key, value);
    if (!injectedBackend) await markPendingKey(key);
    return;
  }
  if (!projectStoreWriteCredential()) {
    throw new Error('共享工程库为只读模式（未连接编辑器会话），修改未同步');
  }
  try {
    await requestProjectStore({ operation: 'set', key, value });
  } catch (error) {
    if (isAuthError(error)) {
      throw new Error('共享工程库只读（编辑器会话失效），修改未同步');
    }
    await disableRemote();
    await localSet(key, value);
    await markPendingKey(key);
    return;
  }
  await localSet(key, value);
  await clearPendingKey(key);
  remoteKnown.add(key);
  remoteCache = { ...remoteCache, [key]: value };
}

export async function kvDel(key: string): Promise<void> {
  await ready();
  // Deleting a project document must always go through the shared store: a
  // silent local-only delete is what let deleted projects "resurrect" on
  // other ports (their server copy + other ports' caches stayed intact).
  // Node memory fallback (no IndexedDB) keeps local semantics for checks.
  const requireSharedDelete = isProjectDocumentKey(key) && (canSync() || hasIdb());
  if (!remoteCache) {
    if (requireSharedDelete) throw new Error('共享工程数据库暂时不可用，工程未删除');
    await localDel(key);
    return;
  }
  if (isProjectDocumentKey(key) && !projectStoreWriteCredential()) {
    throw new Error('共享工程库为只读模式（未连接编辑器会话），工程未删除');
  }
  try {
    await requestProjectStore({ operation: 'delete', key });
  } catch (error) {
    if (isAuthError(error) && isProjectDocumentKey(key)) {
      throw new Error('共享工程库只读（编辑器会话失效），工程未删除');
    }
    await disableRemote();
    if (requireSharedDelete) throw error;
    await localDel(key);
    return;
  }
  await localDel(key);
  remoteKnown.add(key);
  remoteCache = Object.fromEntries(Object.entries(remoteCache).filter(([name]) => name !== key));
}

async function purgeLocalProjectEntries(projectId: string): Promise<void> {
  for (const key of await localKeys()) {
    if (projectIdFromProjectStoreKey(key) === projectId) await localDel(key);
  }
}

function forgetRemoteProjectEntries(projectId: string): void {
  remoteCache = Object.fromEntries(
    Object.entries(remoteCache ?? {}).filter(([key]) =>
      projectIdFromProjectStoreKey(key) !== projectId),
  );
  for (const key of remoteKnown) {
    if (projectIdFromProjectStoreKey(key) === projectId) remoteKnown.delete(key);
  }
}

export async function kvPurgeProject(projectId: string): Promise<void> {
  await ready();
  const requireSharedDelete = canSync();
  if (!remoteCache) {
    if (requireSharedDelete) throw new Error('共享工程数据库暂时不可用，工程未删除');
    await purgeLocalProjectEntries(projectId);
    return;
  }
  try {
    await requestProjectStore({ operation: 'purge-project', projectId });
  } catch (error) {
    await disableRemote();
    if (requireSharedDelete) throw error;
    await purgeLocalProjectEntries(projectId);
    return;
  }
  await purgeLocalProjectEntries(projectId);
  forgetRemoteProjectEntries(projectId);
}

/** Read/write/offline mode of the shared KV for UI hints. */
export function kvRemoteMode(): 'remote' | 'local' {
  return remoteCache ? 'remote' : 'local';
}

function isAuthError(error: unknown): error is Error & { status: number } {
  if (!(error instanceof Error)) return false;
  const status = Reflect.get(error, 'status');
  return typeof status === 'number' && status >= 400 && status < 500;
}

export async function kvKeys(): Promise<string[]> {
  await ready();
  if (remoteCache) {
    try {
      const snapshot = await requestSnapshot();
      const pending: Record<string, unknown> = {};
      for (const key of locallyPendingKeys) pending[key] = await localGet(key);
      remoteCache = { ...snapshot.entries, ...pending };
      remoteKnown.clear();
      for (const key of Object.keys(remoteCache)) remoteKnown.add(key);
      return Object.keys(remoteCache);
    } catch {
      await disableRemote();
    }
  }
  return (await localKeys()).filter((key) => key !== MIGRATION_KEY && key !== PENDING_KEYS_KEY);
}

/** Test helper: reset the Node fallback shared by all persistence modules. */
export function resetSharedKvMemory(): void {
  resetLocalKvMemory();
  remoteCache = null;
  remoteKnown.clear();
  locallyPendingKeys.clear();
  readyPromise = undefined;
  projectMigrationPending = false;
  resetProjectStoreTransport();
}
