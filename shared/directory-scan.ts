/** Per selected directory/drop, before publishing any imports. Root depth is zero. */
export const DIRECTORY_SCAN_MAX_FILES = 10_000;
export const DIRECTORY_SCAN_MAX_ENTRIES = 50_000;
export const DIRECTORY_SCAN_MAX_DEPTH = 32;
export const DIRECTORY_IMPORT_CONCURRENCY = 4;

export type DirectoryScanLimitKind = 'files' | 'entries' | 'depth';

export class DirectoryScanLimitError extends Error {
  readonly kind: DirectoryScanLimitKind;
  readonly limit: number;

  constructor(kind: DirectoryScanLimitKind, limit: number) {
    const subject = kind === 'files' ? 'media files' : kind === 'entries' ? 'scanned entries' : 'nested folder levels';
    super(`Selected folder exceeds ${limit} ${subject}; choose a smaller subfolder or split the import. No files from this scan were imported.`);
    this.name = 'DirectoryScanLimitError';
    this.kind = kind;
    this.limit = limit;
  }
}

export interface DirectoryScanProgress {
  readonly scannedEntries: number;
  readonly mediaFiles: number;
}

export interface DirectoryScanOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: DirectoryScanProgress) => void;
}
