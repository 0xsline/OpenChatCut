import {
  DIRECTORY_SCAN_MAX_DEPTH, DIRECTORY_SCAN_MAX_ENTRIES, DIRECTORY_SCAN_MAX_FILES,
  DirectoryScanLimitError, type DirectoryScanOptions,
} from '../../shared/directory-scan';
import { kindOf } from './mediaProbe';
export { DIRECTORY_SCAN_MAX_DEPTH, DIRECTORY_SCAN_MAX_ENTRIES, DIRECTORY_SCAN_MAX_FILES } from '../../shared/directory-scan';

interface WindowWithDirectoryPicker {
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
}


export interface DirectoryScanResult {
  readonly files: File[];
  readonly folderPaths: readonly (readonly string[])[];
  readonly directories: readonly (readonly string[])[];
  readonly scanned: boolean;
  readonly unsupportedFiles: number;
  readonly limitReached: boolean;
  readonly depthReached: boolean;
}

interface DirectoryScanState {
  files: File[];
  folderPaths: string[][];
  directories: string[][];
  scannedEntries: number;
  mediaFiles: number;
  options: DirectoryScanOptions;
  unsupportedFiles: number;
  limitReached: boolean;
  depthReached: boolean;
}

function newScanState(options: DirectoryScanOptions = {}): DirectoryScanState {
  return { files: [], folderPaths: [], directories: [], scannedEntries: 0, mediaFiles: 0, options, unsupportedFiles: 0, limitReached: false, depthReached: false };
}

function assertActive(state: DirectoryScanState): void {
  if (state.options.signal?.aborted) throw new DOMException('Directory scan cancelled', 'AbortError');
}

function reportProgress(state: DirectoryScanState): void {
  assertActive(state);
  state.options.onProgress?.({ scannedEntries: state.scannedEntries, mediaFiles: state.mediaFiles });
  assertActive(state);
}

async function visitEntry(state: DirectoryScanState): Promise<void> {
  assertActive(state);
  if (++state.scannedEntries > DIRECTORY_SCAN_MAX_ENTRIES) {
    throw new DirectoryScanLimitError('entries', DIRECTORY_SCAN_MAX_ENTRIES);
  }
  if (state.scannedEntries % 128 === 0) {
    reportProgress(state);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assertActive(state);
  }
}

function resultOf(state: DirectoryScanState, scanned: boolean): DirectoryScanResult {
  return {
    files: state.files,
    folderPaths: state.folderPaths,
    directories: state.directories,
    scanned,
    unsupportedFiles: state.unsupportedFiles,
    limitReached: state.limitReached,
    depthReached: state.depthReached,
  };
}

function collectFile(file: File, state: DirectoryScanState, folderPath: readonly string[] = []): void {
  assertActive(state);
  // Project folders also accept documents and opaque files; only media consumes
  // the media quota. Every file/directory still consumes the scan-entry budget.
  if (kindOf(file) && ++state.mediaFiles > DIRECTORY_SCAN_MAX_FILES) {
    throw new DirectoryScanLimitError('files', DIRECTORY_SCAN_MAX_FILES);
  }
  state.files.push(file);
  state.folderPaths.push([...folderPath]);
}

async function fileFromEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject));
}

async function collectEntry(
  entry: FileSystemEntry,
  state: DirectoryScanState,
  depth: number,
  folderPath: readonly string[] = [],
): Promise<void> {
  if (depth > 0 || !entry.isDirectory) await visitEntry(state);
  if (entry.isFile) {
    collectFile(await fileFromEntry(entry as FileSystemFileEntry), state, folderPath);
    return;
  }
  if (!entry.isDirectory) return;
  if (depth > DIRECTORY_SCAN_MAX_DEPTH) {
    throw new DirectoryScanLimitError('depth', DIRECTORY_SCAN_MAX_DEPTH);
  }
  const childFolderPath = [...folderPath, entry.name];
  state.directories.push(childFolderPath);
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    assertActive(state);
    if (!entries.length) return;
    for (const child of entries) {
      await collectEntry(child, state, depth + 1, childFolderPath);
    }
  }
}

export function hasDirectoryEntries(dataTransfer: DataTransfer): boolean {
  for (const item of Array.from(dataTransfer.items ?? [])) {
    try {
      if (item.webkitGetAsEntry?.()?.isDirectory === true) return true;
    } catch {
      // A broken legacy entry adapter must not divert ordinary FileList drops.
    }
  }
  return false;
}

export async function collectDroppedFiles(dataTransfer: DataTransfer, options: DirectoryScanOptions = {}): Promise<DirectoryScanResult> {
  if (options.signal?.aborted) throw new DOMException('Directory scan cancelled', 'AbortError');
  if (!hasDirectoryEntries(dataTransfer)) {
    return {
      files: Array.from(dataTransfer.files ?? []),
      folderPaths: Array.from(dataTransfer.files ?? [], () => []),
      directories: [],
      scanned: false,
      unsupportedFiles: 0,
      limitReached: false,
      depthReached: false,
    };
  }
  const state = newScanState(options);
  for (const item of Array.from(dataTransfer.items ?? [])) {
    assertActive(state);
    if (state.directories.length >= DIRECTORY_SCAN_MAX_ENTRIES) throw new DirectoryScanLimitError('entries', DIRECTORY_SCAN_MAX_ENTRIES);
    const entry = item.webkitGetAsEntry?.();
    if (entry) await collectEntry(entry, state, 0);
    else {
      const file = item.getAsFile();
      if (file) { await visitEntry(state); collectFile(file, state); }
    }
  }
  reportProgress(state);
  return resultOf(state, true);
}

async function collectHandle(
  handle: FileSystemDirectoryHandle,
  state: DirectoryScanState,
  depth: number,
  folderPath: readonly string[],
): Promise<void> {
  if (depth > DIRECTORY_SCAN_MAX_DEPTH) {
    throw new DirectoryScanLimitError('depth', DIRECTORY_SCAN_MAX_DEPTH);
  }
  state.directories.push([...folderPath]);
  for await (const [, child] of handle.entries()) {
    await visitEntry(state);
    if (child.kind === 'file') collectFile(await child.getFile(), state, folderPath);
    else await collectHandle(child, state, depth + 1, [...folderPath, child.name]);
  }
}

export async function pickMediaFolder(options: DirectoryScanOptions = {}): Promise<DirectoryScanResult> {
  if (typeof window === 'undefined') return resultOf(newScanState(), false);
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (typeof picker !== 'function') return resultOf(newScanState(), false);
  const state = newScanState(options);
  const root = await picker.call(window, { mode: 'read' });
  assertActive(state);
  await collectHandle(root, state, 0, [root.name]);
  reportProgress(state);
  return resultOf(state, true);
}

export function canPickMediaFolder(): boolean {
  return typeof window !== 'undefined'
    && typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function';
}
