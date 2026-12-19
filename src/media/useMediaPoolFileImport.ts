import type { MediaNormalizationStatus } from './upload';
import { DirectoryScanLimitError, type DirectoryScanProgress, type DirectoryScanOptions } from '../../shared/directory-scan';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { MediaAsset } from '../editor/types';
import type { t as translate } from '../i18n/locale';
import {
  canPickMediaFolder,
  collectDroppedFiles,
  hasDirectoryEntries,
  pickMediaFolder,
  type DirectoryScanResult,
} from './directoryDrop';
import { mediaImportErrorMessage } from './mediaImportConflict';
import { copyMountedMedia } from './cloudMedia';
import { importMediaBatch } from './mediaPoolImport';

interface ImportLifecycle {
  onNormalization?: (status: MediaNormalizationStatus) => void;
  onPlaceholder?: (asset: MediaAsset) => void;
  onAssetUpdated?: (asset: MediaAsset) => void;
  onFailure?: (asset: MediaAsset | null, error: unknown) => void;
}

export type ImportMedia = (
  file: File,
  onProgress?: (ratio: number) => void,
  lifecycle?: ImportLifecycle,
) => Promise<MediaAsset>;

interface UseMediaPoolFileImportOptions {
  onImport: ImportMedia;
  onMoveAssets: (ids: string[], folderId?: string) => void;
  onCreateFolder: (name: string, parentId?: string) => string;
  setError: (error: string | null) => void;
  t: typeof translate;
}

interface MediaPoolFileImportState {
  inputRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  uploadRatio: number | null;
  scanProgress: DirectoryScanProgress | null;
  normalizationStatus: MediaNormalizationStatus | null;
  cancelImport: () => void;
  setBusy: (busy: boolean) => void;
  canPickDirectory: boolean;
  pickFiles: (files: FileList | readonly File[] | null, folderId?: string, copy?: boolean) => Promise<boolean>;
  pickDirectory: (folderId?: string, copy?: boolean) => Promise<void>;
  handleDrop: (transfer: DataTransfer, folderId?: string) => Promise<void>;
}

function directoryNotice(result: DirectoryScanResult, t: typeof translate): string | null {
  const notices: string[] = [];
  if (result.unsupportedFiles > 0) {
    notices.push(t('已跳过 {n} 个不支持的文件。', { n: result.unsupportedFiles }));
  }
  return notices.length ? notices.join(' ') : null;
}

function isPickerCancellation(reason: unknown): boolean {
  return reason instanceof Error && reason.name === 'AbortError';
}

export function directoryImportErrorMessage(reason: unknown, t: typeof translate): string {
  if (reason instanceof DirectoryScanLimitError) {
    if (reason.kind === 'files') return t('文件夹包含超过 {n} 个媒体文件，请选择较小的子文件夹。本次扫描未导入任何文件。', { n: reason.limit });
    if (reason.kind === 'entries') return t('文件夹包含超过 {n} 个条目，请拆分导入。本次扫描未导入任何文件。', { n: reason.limit });
    return t('文件夹嵌套超过 {n} 层，请选择更深的子文件夹。本次扫描未导入任何文件。', { n: reason.limit });
  }
  return mediaImportErrorMessage(reason);
}

type PickFiles = MediaPoolFileImportState['pickFiles'];
type ImportFiles = (
  files: FileList | readonly File[] | null,
  folderId?: string,
  targetFolderIds?: readonly (string | undefined)[],
  signal?: AbortSignal,
  copy?: boolean,
) => Promise<boolean>;

export function materializeDirectoryFolders(
  result: DirectoryScanResult,
  parentFolderId: string | undefined,
  createFolder: (name: string, parentId?: string) => string,
): readonly (string | undefined)[] {
  const idsByPath = new Map<string, string>();
  const paths = [...result.directories, ...result.folderPaths];
  const folderIds = paths.map((path) => {
    let parentId = parentFolderId;
    for (const name of path) {
      const key = JSON.stringify([parentId ?? null, name]);
      const id = idsByPath.get(key) ?? createFolder(name, parentId);
      idsByPath.set(key, id);
      parentId = id;
    }
    return parentId;
  });
  return folderIds.slice(result.directories.length);
}

function useDirectoryFileActions(
  importFiles: ImportFiles,
  runScan: (scan: (options: DirectoryScanOptions) => Promise<DirectoryScanResult>, folderId?: string, copy?: boolean) => Promise<void>,
): Pick<MediaPoolFileImportState, 'pickDirectory' | 'handleDrop'> {
  const pickDirectory = useCallback(async (folderId?: string, copy?: boolean) => {
    await runScan(pickMediaFolder, folderId, copy);
  }, [runScan]);
  const handleDrop = useCallback(async (transfer: DataTransfer, folderId?: string) => {
    if (!hasDirectoryEntries(transfer)) {
      await importFiles(transfer.files, folderId);
      return;
    }
    await runScan((options) => collectDroppedFiles(transfer, options), folderId);
  }, [importFiles, runScan]);
  return { pickDirectory, handleDrop };
}

export function useMediaPoolFileImport(options: UseMediaPoolFileImportOptions): MediaPoolFileImportState {
  const { onImport, onMoveAssets, onCreateFolder, setError, t } = options;
  const inputRef = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [normalizationStatus, setNormalizationStatus] = useState<MediaNormalizationStatus | null>(null);
  const [scanProgress, setScanProgress] = useState<DirectoryScanProgress | null>(null);
  const cancelImport = useCallback(() => operation.current?.abort(), []);
  useEffect(() => () => { operation.current?.abort(); }, []);
  const [busy, setBusy] = useState(false);
  const [uploadRatio, setUploadRatio] = useState<number | null>(null);
  const importFiles = useCallback<ImportFiles>(async (files, folderId, targetFolderIds, scanSignal, copy) => {
    if (!files?.length) return true;
    if (operation.current && !scanSignal) return false;
    const controller = scanSignal ? null : new AbortController();
    if (controller) operation.current = controller;
    const signal = scanSignal ?? controller!.signal;
    setBusy(true);
    setError(null);
    setUploadRatio(0);
    try {
      const completionErrors = await importMediaBatch({
        files: Array.from(files), signal, targetFolderId: folderId, targetFolderIds, onMoveAssets,
        onImport: copy ? async (file, progress, lifecycle) => {
          const local = await copyMountedMedia(file, signal);
          return onImport(local, progress, lifecycle);
        } : onImport,
        onNormalization: setNormalizationStatus,
        onProgress: (ratio) => setUploadRatio((current) => Math.max(current ?? 0, ratio)),
      });
      if (completionErrors.length) throw completionErrors[0];
      setUploadRatio(1);
      return true;
    } catch (reason) {
      setError(isPickerCancellation(reason) ? t('已取消导入；已开始的文件已处理完成。') : mediaImportErrorMessage(reason));
      return false;
    } finally {
      if (controller && operation.current === controller) operation.current = null;
      setBusy(false);
      setUploadRatio(null);
      setNormalizationStatus(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }, [onImport, onMoveAssets, setError, t]);
  const pickFiles = useCallback<PickFiles>((files, folderId, copy) => (
    importFiles(files, folderId, undefined, undefined, copy)
  ), [importFiles]);
  const runScan = useCallback(async (scan: (options: DirectoryScanOptions) => Promise<DirectoryScanResult>, folderId?: string, copy?: boolean) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setUploadRatio(null); setError(null);
    setScanProgress({ scannedEntries: 0, mediaFiles: 0 });
    try {
      const result = await scan({ signal: controller.signal, onProgress: setScanProgress });
      controller.signal.throwIfAborted();
      setScanProgress(null);
      if (!result.scanned) return;
      if (!result.files.length) { setError(t('文件夹中没有文件。')); return; }
      const targets = materializeDirectoryFolders(result, folderId, onCreateFolder);
      const notice = directoryNotice(result, t);
      if (await importFiles(result.files, folderId, targets, controller.signal, copy) && notice) setError(notice);
    } catch (reason) {
      if (isPickerCancellation(reason)) setError(t('已取消文件夹扫描，未导入任何文件。'));
      else setError(directoryImportErrorMessage(reason, t));
    } finally {
      if (operation.current === controller) operation.current = null;
      setScanProgress(null); setBusy(false); setUploadRatio(null);
    }
  }, [importFiles, onCreateFolder, setError, t]);
  const directory = useDirectoryFileActions(importFiles, runScan);
  return {
    inputRef, busy, setBusy, uploadRatio, scanProgress, normalizationStatus, cancelImport, canPickDirectory: canPickMediaFolder(),
    pickFiles, ...directory,
  };
}
