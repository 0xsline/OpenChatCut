import { join } from 'node:path';
import {
  DIRECTORY_SCAN_MAX_FILES, DIRECTORY_SCAN_MAX_DEPTH, DIRECTORY_SCAN_MAX_ENTRIES,
  DirectoryScanLimitError, type DirectoryScanProgress,
} from '../shared/directory-scan.ts';
import { DirectoryImportCancelledError, directoryMediaKind } from './directory-watch-import.ts';
import type { DirectoryEntry } from './directory-watch-handle.ts';

export interface DirectoryScanDependencies {
  readonly readdir: (path: string) => Promise<readonly DirectoryEntry[]>;
  readonly iterateEntries?: (path: string) => AsyncIterable<DirectoryEntry>;
}

export interface ScanCandidate {
  readonly path: string;
  readonly name: string;
}

export async function scanImportDirectory(
  root: string,
  dependencies: DirectoryScanDependencies,
  cancelled: () => boolean = () => false,
  _reportFileError: (error: unknown) => void = () => undefined,
  onProgress: (progress: DirectoryScanProgress) => void = () => undefined,
  mediaOnly = false,
): Promise<readonly ScanCandidate[]> {
  const queue: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  const candidates: ScanCandidate[] = [];
  let scannedEntries = 0;
  let mediaFiles = 0;
  for (let index = 0; index < queue.length; index += 1) {
    if (cancelled()) throw new DirectoryImportCancelledError();
    const current = queue[index];
    // Production uses opendir so a very wide folder is not first buffered in full.
    // Tests and existing one-shot callers can retain their readdir adapter.
    const entries = dependencies.iterateEntries
      ? dependencies.iterateEntries(current.path)
      : await dependencies.readdir(current.path);
    if (cancelled()) throw new DirectoryImportCancelledError();
    for await (const entry of entries) {
      if (cancelled()) throw new DirectoryImportCancelledError();
      if (++scannedEntries > DIRECTORY_SCAN_MAX_ENTRIES) {
        throw new DirectoryScanLimitError('entries', DIRECTORY_SCAN_MAX_ENTRIES);
      }
      if (scannedEntries % 128 === 0) {
        onProgress({ scannedEntries, mediaFiles });
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (cancelled()) throw new DirectoryImportCancelledError();
      }
      if (entry.isSymbolicLink()) continue;
      const path = join(current.path, entry.name);
      if (entry.isDirectory()) {
        if (current.depth >= DIRECTORY_SCAN_MAX_DEPTH) {
          throw new DirectoryScanLimitError('depth', DIRECTORY_SCAN_MAX_DEPTH);
        }
        queue.push({ path, depth: current.depth + 1 });
      } else if (entry.isFile()) {
        const isMedia = Boolean(directoryMediaKind(entry.name));
        if (isMedia && ++mediaFiles > DIRECTORY_SCAN_MAX_FILES) {
          throw new DirectoryScanLimitError('files', DIRECTORY_SCAN_MAX_FILES);
        }
        if (isMedia || !mediaOnly) candidates.push({ path, name: entry.name });
      }
    }
  }
  if (cancelled()) throw new DirectoryImportCancelledError();
  onProgress({ scannedEntries, mediaFiles });
  if (cancelled()) throw new DirectoryImportCancelledError();
  return candidates.sort((left, right) => left.path.localeCompare(right.path));
}
