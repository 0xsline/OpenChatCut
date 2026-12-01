import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DirectoryImportedFile,
  DirectoryImportDisposition,
  DirectoryImportEvent,
  DirectoryWatchStartResult,
  DirectoryWatchProgressEvent,
} from '../../shared/directory-import';
import { normalizeSha256Hash } from '../../shared/content-hash';
import type { MediaAsset } from '../editor/types';
import type { t as translate } from '../i18n/locale';
import { directoryFileToAsset } from './directoryImportAsset';
import { mediaCompatibilityErrorMessage } from './mediaImportConflict';

export interface DirectoryImportDesktopApi {
  startImportDirectoryWatch(
    projectId: string,
    existingContentHashes: readonly string[],
  ): Promise<DirectoryWatchStartResult | null>;
  cancelImportDirectoryWatchStart?(projectId: string): Promise<void>;
  subscribeImportDirectoryProgress?(listener: (event: DirectoryWatchProgressEvent) => void): () => void;
  activateImportDirectoryWatch(watchId: string): Promise<void>;
  acknowledgeImportDirectoryFile(
    watchId: string,
    importId: string,
    disposition: DirectoryImportDisposition,
  ): Promise<void>;
  stopImportDirectoryWatch(watchId: string): Promise<void>;
  subscribeImportDirectory(listener: (event: DirectoryImportEvent) => void): () => void;
}

export interface ActiveDirectoryWatch {
  readonly watchId: string;
  readonly directoryName: string;
}

interface RuntimeSession extends ActiveDirectoryWatch {
  readonly projectId: string;
  readonly acceptedHashes: Set<string>;
  cancelled: boolean;
  queue: Promise<void>;
}

export interface DirectoryImportRuntimeOptions {
  api: DirectoryImportDesktopApi;
  getProjectId: () => string;
  getFps: () => number;
  getAssets: () => readonly MediaAsset[];
  /** `durationFps`: the rate the asset's duration was counted at, which the project may have left since. */
  ingest: (asset: MediaAsset, durationFps: number) => void;
  convert?: typeof directoryFileToAsset;
  onWatchChange: (watch: ActiveDirectoryWatch | null) => void;
  onBusyChange: (busy: boolean) => void;
  onProgressChange?: (progress: DirectoryWatchProgressEvent | null) => void;
  onError: (reason: unknown) => void;
}

function currentContentHashes(assets: readonly MediaAsset[]): string[] {
  const hashes = new Set<string>();
  for (const asset of assets) {
    const hash = normalizeSha256Hash(asset.sourceContentHash);
    if (hash) hashes.add(hash);
  }
  return [...hashes];
}
function publicationKey(watchId: string, importId: string): string {
  return `${watchId}\0${importId}`;
}

export class DirectoryImportRuntime {
  readonly #options: DirectoryImportRuntimeOptions;
  #session: RuntimeSession | null = null;
  readonly #pendingAccepted = new Map<string, { watchId: string; file: DirectoryImportedFile }>();
  #startVersion = 0;
  #pendingProjectId: string | null = null;

  constructor(options: DirectoryImportRuntimeOptions) {
    this.#options = options;
  }

  get activeWatch(): ActiveDirectoryWatch | null {
    const session = this.#session;
    return session ? { watchId: session.watchId, directoryName: session.directoryName } : null;
  }

  async start(): Promise<ActiveDirectoryWatch | null> {
    await this.stop();
    const version = ++this.#startVersion;
    const projectId = this.#options.getProjectId();
    this.#pendingProjectId = projectId;
    this.#options.onBusyChange(true);
    try {
      const hashes = currentContentHashes(this.#options.getAssets());
      const result = await this.#options.api.startImportDirectoryWatch(projectId, hashes);
      if (!result) return null;
      if (version !== this.#startVersion || result.projectId !== projectId
        || this.#options.getProjectId() !== projectId) {
        await this.#options.api.stopImportDirectoryWatch(result.watchId);
        if (result.projectId !== projectId) this.#options.onError(new Error('directory watch project mismatch'));
        return null;
      }
      const session = this.#createSession(result, hashes);
      for (const file of result.files) this.#enqueue(session, file);
      await session.queue;
      if (this.#isCurrent(session)) await this.#options.api.activateImportDirectoryWatch(session.watchId);
      return this.#isCurrent(session) ? this.activeWatch : null;
    } catch (reason) {
      if (version !== this.#startVersion) return null;
      this.#options.onError(reason);
      await this.stop();
      return null;
    } finally {
      if (version === this.#startVersion) {
        this.#pendingProjectId = null;
        this.#options.onProgressChange?.(null);
        this.#options.onBusyChange(false);
      }
    }
  }

  handleProgress(event: DirectoryWatchProgressEvent): void {
    if (event.projectId !== this.#options.getProjectId()) return;
    if (this.#session ? event.watchId !== this.#session.watchId : event.projectId !== this.#pendingProjectId) return;
    if (event.phase === 'stopped') {
      this.#startVersion += 1;
      this.#pendingProjectId = null;
      if (this.#session) this.#session.cancelled = true;
      this.#session = null;
      this.#options.onProgressChange?.(null);
      this.#options.onWatchChange(null);
      this.#options.onBusyChange(false);
      return;
    }
    this.#options.onProgressChange?.(event);
    if (event.phase === 'error') {
      this.#options.onError(new Error(event.error ?? 'Directory watch stopped; import was incomplete'));
      void this.stop();
    } else if (event.phase === 'ready' && event.failedFiles) {
      this.#options.onError(new Error(`${event.failedFiles} files could not be imported; check source permissions and retry.`));
    }
  }

  handleEvent(event: DirectoryImportEvent): void {
    const session = this.#session;
    if (!session || event.watchId !== session.watchId) return;
    if (event.projectId !== session.projectId) {
      this.#enqueueRejection(session, event.file);
      return;
    }
    this.#enqueue(session, event.file);
  }

  async settle(): Promise<void> {
    await this.#session?.queue;
  }

  async stop(): Promise<void> {
    this.#startVersion += 1;
    const pendingProjectId = this.#pendingProjectId;
    this.#pendingProjectId = null;
    this.#options.onProgressChange?.(null);
    if (pendingProjectId) {
      try { await this.#options.api.cancelImportDirectoryWatchStart?.(pendingProjectId); }
      catch (reason) { this.#options.onError(reason); }
    }
    const session = this.#session;
    this.#session = null;
    this.#options.onWatchChange(null);
    this.#options.onBusyChange(false);
    if (!session) {
      await this.#reconcileAccepted();
      return;
    }
    session.cancelled = true;
    await session.queue;
    try {
      await this.#options.api.stopImportDirectoryWatch(session.watchId);
    } catch (reason) {
      this.#options.onError(reason);
    }
    await this.#reconcileAccepted(session.watchId);
  }

  #createSession(result: DirectoryWatchStartResult, hashes: readonly string[]): RuntimeSession {
    this.#pendingProjectId = null;
    const session: RuntimeSession = {
      watchId: result.watchId,
      projectId: result.projectId,
      directoryName: result.directoryName,
      acceptedHashes: new Set(hashes),
      cancelled: false,
      queue: Promise.resolve(),
    };
    this.#session = session;
    this.#options.onWatchChange({ watchId: session.watchId, directoryName: session.directoryName });
    return session;
  }

  #enqueue(session: RuntimeSession, file: DirectoryImportedFile): void {
    session.queue = session.queue
      .then(() => this.#processFile(session, file))
      .catch((reason: unknown) => this.#options.onError(reason));
  }

  #enqueueRejection(session: RuntimeSession, file: DirectoryImportedFile): void {
    session.queue = session.queue
      .then(() => this.#acknowledge(session, file, 'rejected'))
      .catch((reason: unknown) => this.#options.onError(reason));
  }

  async #processFile(session: RuntimeSession, file: DirectoryImportedFile): Promise<void> {
    const fps = this.#options.getFps();
    let asset: MediaAsset;
    let hash: string | null;
    try {
      if (!this.#isCurrent(session)) {
        await this.#acknowledge(session, file, 'rejected');
        return;
      }
      const descriptorHash = normalizeSha256Hash(file.contentHash);
      if (descriptorHash && this.#hasContentHash(session, descriptorHash)) {
        await this.#acknowledge(session, file, 'duplicate');
        return;
      }
      asset = await (this.#options.convert ?? directoryFileToAsset)(file, fps);
      if (!this.#isCurrent(session)) {
        await this.#acknowledge(session, file, 'rejected');
        return;
      }
      hash = normalizeSha256Hash(asset.sourceContentHash) ?? null;
      if (hash && this.#hasContentHash(session, hash)) {
        await this.#acknowledge(session, file, 'duplicate');
        return;
      }
    } catch (reason) {
      let acknowledgementFailed = false;
      let acknowledgeError: unknown;
      try {
        await this.#acknowledge(session, file, 'rejected');
      } catch (error) {
        acknowledgementFailed = true;
        acknowledgeError = error;
      }
      this.#options.onError(reason);
      if (acknowledgementFailed) this.#options.onError(acknowledgeError);
      return;
    }

    try {
      await this.#acknowledge(session, file, 'reserved');
    } catch (reason) {
      this.#options.onError(reason);
      return;
    }
    if (!this.#isCurrent(session)) {
      try {
        await this.#acknowledge(session, file, 'rejected');
      } catch (reason) {
        this.#options.onError(reason);
      }
      return;
    }

    try {
      this.#options.ingest(asset, fps);
    } catch (reason) {
      let rollbackFailed = false;
      let rollbackError: unknown;
      try {
        await this.#acknowledge(session, file, 'rejected');
      } catch (error) {
        rollbackFailed = true;
        rollbackError = error;
      }
      this.#options.onError(reason);
      if (rollbackFailed) this.#options.onError(rollbackError);
      return;
    }
    if (hash) session.acceptedHashes.add(hash);

    const pendingKey = publicationKey(session.watchId, file.importId);
    this.#pendingAccepted.set(pendingKey, { watchId: session.watchId, file });
    try {
      await this.#acknowledge(session, file, 'accepted');
      this.#pendingAccepted.delete(pendingKey);
    } catch (reason) {
      try {
        await this.#acknowledge(session, file, 'accepted');
        this.#pendingAccepted.delete(pendingKey);
      } catch (retryReason) {
        this.#options.onError(reason);
        this.#options.onError(retryReason);
      }
    }
  }

  async #reconcileAccepted(watchId?: string): Promise<void> {
    for (const [pendingKey, pending] of [...this.#pendingAccepted]) {
      if (watchId && pending.watchId !== watchId) continue;
      try {
        await this.#options.api.acknowledgeImportDirectoryFile(
          pending.watchId,
          pending.file.importId,
          'accepted',
        );
        this.#pendingAccepted.delete(pendingKey);
      } catch (reason) {
        this.#options.onError(reason);
      }
    }
  }

  async #acknowledge(
    session: RuntimeSession,
    file: DirectoryImportedFile,
    disposition: DirectoryImportDisposition,
  ): Promise<void> {
    await this.#options.api.acknowledgeImportDirectoryFile(
      session.watchId,
      file.importId,
      disposition,
    );
  }

  #hasContentHash(session: RuntimeSession, hash: string): boolean {
    return session.acceptedHashes.has(hash)
      || this.#options.getAssets().some(
        (asset) => normalizeSha256Hash(asset.sourceContentHash) === hash,
      );
  }

  #isCurrent(session: RuntimeSession): boolean {
    return this.#session === session && !session.cancelled
      && this.#options.getProjectId() === session.projectId;
  }
}

export function bindDirectoryImportRuntime(
  api: DirectoryImportDesktopApi,
  runtime: DirectoryImportRuntime,
): () => Promise<void> {
  const unsubscribe = api.subscribeImportDirectory((event) => runtime.handleEvent(event));
  const unsubscribeProgress = api.subscribeImportDirectoryProgress?.((event) => runtime.handleProgress(event));
  return async () => {
    unsubscribe();
    unsubscribeProgress?.();
    await runtime.stop();
  };
}

interface UseDirectoryImportOptions {
  projectId: string;
  fps: number;
  assets: readonly MediaAsset[];
  ingest: (asset: MediaAsset, durationFps: number) => void;
  onError: (message: string | null) => void;
  t: typeof translate;
}

export interface UseDirectoryImportState {
  available: boolean;
  busy: boolean;
  activeWatch: ActiveDirectoryWatch | null;
  progress?: DirectoryWatchProgressEvent | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

function directoryApiOf(value: Window['openChatCutDesktop']): DirectoryImportDesktopApi | null {
  if (!value || typeof value.startImportDirectoryWatch !== 'function'
    || typeof value.activateImportDirectoryWatch !== 'function'
    || typeof value.acknowledgeImportDirectoryFile !== 'function'
    || typeof value.stopImportDirectoryWatch !== 'function'
    || typeof value.subscribeImportDirectory !== 'function') return null;
  return value;
}

export function useDirectoryImport(options: UseDirectoryImportOptions): UseDirectoryImportState {
  const optionsRef = useRef(options); optionsRef.current = options;
  const api = directoryApiOf(window.openChatCutDesktop);
  const runtimeRef = useRef<DirectoryImportRuntime | null>(null);
  const [progress, setProgress] = useState<DirectoryWatchProgressEvent | null>(null);
  const [busy, setBusy] = useState(false); const [activeWatch, setActiveWatch] = useState<ActiveDirectoryWatch | null>(null);

  useEffect(() => {
    setBusy(false); setActiveWatch(null);
    if (!api) {
      runtimeRef.current = null;
      return;
    }
    let live = true;
    const runtime = new DirectoryImportRuntime({
      api,
      getProjectId: () => optionsRef.current.projectId,
      getFps: () => optionsRef.current.fps,
      getAssets: () => optionsRef.current.assets,
      ingest: (asset, durationFps) => optionsRef.current.ingest(asset, durationFps),
      onWatchChange: (watch) => { if (live) setActiveWatch(watch); },
      onProgressChange: (next) => { if (live) setProgress(next); },
      onBusyChange: (next) => { if (live) setBusy(next); },
      onError: (reason) => {
        if (!live) return;
        optionsRef.current.onError(optionsRef.current.t('监听文件夹导入失败：{error}', {
          error: mediaCompatibilityErrorMessage(reason, optionsRef.current.t)
            ?? (reason instanceof Error ? reason.message : String(reason)),
        }));
      },
    });
    runtimeRef.current = runtime;
    const release = bindDirectoryImportRuntime(api, runtime);
    return () => {
      live = false;
      if (runtimeRef.current === runtime) runtimeRef.current = null;
      void release();
    };
  }, [api]);

  useEffect(() => {
    optionsRef.current.onError(null); void runtimeRef.current?.stop();
  }, [options.projectId]);

  const start = useCallback(async () => {
    optionsRef.current.onError(null);
    await runtimeRef.current?.start();
  }, []);
  const stop = useCallback(async () => {
    await runtimeRef.current?.stop();
  }, []);
  return { available: api !== null, busy, activeWatch, progress, start, stop };
}
