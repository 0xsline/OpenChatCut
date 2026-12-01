import type { MediaNormalizationStatus } from './upload';
import { DIRECTORY_IMPORT_CONCURRENCY } from '../../shared/directory-scan';
import type { MediaAsset } from '../editor/types';
import { isMediaImportCancelled } from './mediaImportConflict';

interface MediaImportLifecycle {
  onNormalization?: (status: MediaNormalizationStatus) => void;
  onPlaceholder?: (asset: MediaAsset) => void;
  onAssetUpdated?: (asset: MediaAsset) => void;
  onFailure?: (asset: MediaAsset | null, error: unknown) => void;
}

interface ImportMediaBatchOptions {
  files: readonly File[];
  targetFolderId?: string;
  targetFolderIds?: readonly (string | undefined)[];
  onImport: (
    file: File,
    onProgress?: (ratio: number) => void,
    lifecycle?: MediaImportLifecycle,
  ) => Promise<MediaAsset>;
  onMoveAssets: (ids: string[], folderId?: string) => void;
  onProgress: (ratio: number) => void;
  signal?: AbortSignal;
  onNormalization?: (status: MediaNormalizationStatus | null) => void;
}

/**
 * Starts files sequentially through their first lifecycle event, while allowing
 * up to four already-started files to finish in parallel. Failures never prevent the next
 * file from starting; callers surface the first error after the batch settles.
 */
export async function importMediaBatch({
  files,
  targetFolderId,
  targetFolderIds,
  onImport,
  onMoveAssets,
  onProgress,
  signal,
  onNormalization,
}: ImportMediaBatchOptions): Promise<unknown[]> {
  const active = new Set<Promise<void>>();
  const normalizations = new Map<number, MediaNormalizationStatus>();
  const progress = files.map(() => 0);
  let totalProgress = 0;
  const updateProgress = (index: number, ratio: number) => {
    const next = Math.max(progress[index], ratio);
    totalProgress += next - progress[index];
    progress[index] = next;
    onProgress(Math.min(1, totalProgress / files.length));
  };
  const completionErrors: unknown[] = [];

  for (let index = 0; index < files.length; index += 1) {
    if (signal?.aborted) break;
    if (active.size >= DIRECTORY_IMPORT_CONCURRENCY) await Promise.race(active);
    if (signal?.aborted) break;
    const file = files[index]!;
    let started = false;
    let failureRecorded = false;
    let resolveStarted!: () => void;
    const firstLifecycleEvent = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    const settleStarted = () => {
      if (started) return;
      started = true;
      resolveStarted();
    };
    const placeAsset = (asset: MediaAsset) => {
      const folderId = targetFolderIds?.[index] ?? targetFolderId;
      if (folderId) onMoveAssets([asset.id], folderId);
      settleStarted();
    };
    const recordFailure = (reason: unknown) => {
      if (!failureRecorded && !isMediaImportCancelled(reason)) {
        failureRecorded = true;
        completionErrors.push(reason);
      }
      settleStarted();
    };
    let readyAssetId: string | undefined;

    let completion: Promise<void>;
    try {
      completion = onImport(file, (ratio) => {
        if (Number.isFinite(ratio)) updateProgress(index, Math.min(0.99, Math.max(0, ratio)));
      }, {
        onNormalization: (status) => { normalizations.set(index, status); onNormalization?.(status); },
        onPlaceholder: placeAsset,
        onAssetUpdated: (asset) => {
          readyAssetId = asset.id;
          placeAsset(asset);
        },
        onFailure: (_asset, reason) => recordFailure(reason),
      }).then((asset) => {
        if (readyAssetId !== asset.id) placeAsset(asset);
      }).catch(recordFailure);
    } catch (reason) {
      recordFailure(reason);
      completion = Promise.resolve();
    }

    const settled = completion.finally(() => {
      updateProgress(index, 1);
      active.delete(settled);
      normalizations.delete(index);
      onNormalization?.([...normalizations.values()].at(-1) ?? null);
    });
    active.add(settled);
    await firstLifecycleEvent;
  }

  await Promise.all(active);
  if (signal?.aborted) throw new DOMException('Import cancelled; already started files have finished', 'AbortError');
  onProgress(1);
  return completionErrors;
}
