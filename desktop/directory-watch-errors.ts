import { DirectoryScanLimitError } from '../shared/directory-scan.ts';
import { NormalizeLowSpaceError } from '../server/media-normalization-space.ts';
import { NormalizeMediaProbeError } from '../server/media-normalization-runner.ts';
export type DirectoryWatchOperation = 'start' | 'activate' | 'acknowledge' | 'stop';

const PUBLIC_MESSAGES: Record<DirectoryWatchOperation, string> = {
  start: 'unable to start directory watch',
  activate: 'unable to activate directory watch',
  acknowledge: 'unable to acknowledge directory import',
  stop: 'unable to stop directory watch',
};

export function publicDirectoryWatchError(error: unknown, fallback = 'unable to continue directory watch'): string {
  if (error instanceof NormalizeLowSpaceError) {
    return `Not enough destination space for media compatibility processing: need approximately ${error.requiredBytes} additional bytes `
      + `(including safety headroom), ${error.availableBytes} bytes available. Free space or choose another media directory and retry.`;
  }
  if (error instanceof NormalizeMediaProbeError) {
    return 'video compatibility check failed; the media could not be read. Check the source file and media tools, then retry.';
  }
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return 'selected folder was not found';
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return 'selected folder is not readable';
  }
  if (code === 'UNKNOWN' && error instanceof Error && /\bwatch\b/i.test(error.message)) {
    return 'selected folder cannot be watched by the native file watcher';
  }
  if (error instanceof Error) {
    if (error.message === 'the media destination cannot overlap the import directory') {
      return 'selected folder overlaps the media storage directory; choose a separate source folder';
    }
    if (error instanceof DirectoryScanLimitError) return error.message;
  }
  return fallback;
}

function publicMessage(operationName: DirectoryWatchOperation, error: unknown): string {
  return operationName === 'start' || error instanceof DirectoryScanLimitError
    || error instanceof NormalizeLowSpaceError || error instanceof NormalizeMediaProbeError
    ? publicDirectoryWatchError(error, PUBLIC_MESSAGES[operationName]) : PUBLIC_MESSAGES[operationName];
}

export interface DirectoryWatchWarningEmitter {
  emitWarning(message: string, options: { code: string }): void;
}

export function reportDirectoryWatchError(
  _error: unknown,
  emitter: DirectoryWatchWarningEmitter = process,
): void {
  emitter.emitWarning('directory watch operation failed', {
    code: 'OPENCHATCUT_DIRECTORY_WATCH',
  });
}

export async function invokeDirectoryWatch<T>(
  operationName: DirectoryWatchOperation,
  operation: () => Promise<T>,
  reporter: (error: unknown) => void = reportDirectoryWatchError,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    reporter(error);
    throw new Error(publicMessage(operationName, error));
  }
}
