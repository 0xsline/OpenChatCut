import type { BackgroundExportJob, ExportJobStore } from './backgroundExportStore';

/**
 * Persistent creation log for editor exports (the Xuất button flow).
 * One entry per finished export job: when it ran, how long it took, the
 * export spec, engine, output size, QA verdict and error — plus the cost
 * note (exports render on the VPS/browser, so they incur no per-job API
 * fee; costUsd is therefore exactly 0, never an estimate).
 */
export interface CreationLogEntry {
  jobId: string;
  projectId: string;
  label: string;
  targetPath: string | null;
  phase: 'completed' | 'failed' | 'cancelled';
  startedAt: number;
  finishedAt: number;
  elapsedMs: number;
  detail: string | null;
  renderEngine: string;
  engineLabel: string | null;
  outputSize: number | null;
  processedFrames: number | null;
  totalFrames: number | null;
  progressDetail: string | null;
  qaStatus: string | null;
  error: string | null;
  costUsd: 0;
  costNote: string;
}

export const MAX_CREATION_LOG_ENTRIES = 50;

export function creationLogStorageKey(projectId: string): string {
  return `cc.creationLog.${projectId}`;
}

export type CreationLogStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): CreationLogStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadCreationLog(
  projectId: string,
  storage: CreationLogStorage | null = defaultStorage(),
): CreationLogEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(creationLogStorageKey(projectId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is CreationLogEntry =>
      typeof entry === 'object' && entry !== null && typeof (entry as CreationLogEntry).jobId === 'string');
  } catch {
    return [];
  }
}

export function appendCreationLog(
  projectId: string,
  entry: CreationLogEntry,
  storage: CreationLogStorage | null = defaultStorage(),
): CreationLogEntry[] {
  const existing = loadCreationLog(projectId, storage).filter((item) => item.jobId !== entry.jobId);
  const next = [entry, ...existing].slice(0, MAX_CREATION_LOG_ENTRIES);
  if (storage) {
    try {
      storage.setItem(creationLogStorageKey(projectId), JSON.stringify(next));
    } catch {
      // Storage full/blocked: the in-memory export still succeeded; skip persisting.
    }
  }
  return next;
}

export function clearCreationLog(
  projectId: string,
  storage: CreationLogStorage | null = defaultStorage(),
): void {
  try {
    storage?.removeItem(creationLogStorageKey(projectId));
  } catch {
    // Ignore: clearing is best-effort.
  }
}

export function creationLogEntryFromJob(job: BackgroundExportJob, projectId: string): CreationLogEntry | null {
  const phase = job.progress.phase;
  if (phase !== 'completed' && phase !== 'failed' && phase !== 'cancelled') return null;
  const startedAt = job.progress.startedAt ?? job.createdAt;
  const finishedAt = job.progress.finishedAt ?? job.updatedAt;
  return {
    jobId: job.id,
    projectId,
    label: job.label,
    targetPath: job.targetPath,
    phase,
    startedAt,
    finishedAt,
    elapsedMs: Math.max(0, finishedAt - startedAt),
    detail: job.logDetail,
    renderEngine: job.renderEngine,
    engineLabel: job.engineInfo
      ? `${job.engineInfo.label} (${job.engineInfo.hardware ? 'hardware' : 'software'} · ${job.engineInfo.transport})`
      : null,
    outputSize: job.progress.outputSize ?? null,
    processedFrames: job.progress.processedFrames ?? null,
    totalFrames: job.progress.totalFrames ?? null,
    progressDetail: job.progress.detail ?? null,
    qaStatus: job.qa?.status ?? null,
    error: job.error ?? job.failure?.message ?? null,
    costUsd: 0,
    costNote: 'Render trên VPS/trình duyệt — không phát sinh phí API theo lần xuất',
  };
}

/**
 * Watch an export store and persist one log entry per finished job.
 * Scans the current snapshot immediately (jobs that finished before this
 * subscription) and then on every store change; storage dedupes by job id,
 * so re-subscribing never duplicates entries.
 */
export function subscribeExportCreationLog(
  store: ExportJobStore,
  projectId: string,
  storage: CreationLogStorage | null = defaultStorage(),
): () => void {
  const seen = new Set<string>();
  const scan = () => {
    for (const job of store.getSnapshot().jobs) {
      if (seen.has(job.id)) continue;
      const entry = creationLogEntryFromJob(job, projectId);
      if (!entry) continue;
      seen.add(job.id);
      appendCreationLog(projectId, entry, storage);
    }
  };
  scan();
  return store.subscribe(scan);
}
