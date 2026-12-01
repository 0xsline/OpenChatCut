// Local-media import/normalization glue for the directory importer, split
// out of directory-watch-import.ts to respect the 500-line source ceiling.
import { basename, extname, join } from 'node:path';
import { uploadDir } from './media-dir.ts';
import { importLocalMedia, type LocalMediaImport } from './local-media-import.ts';
import { normalizeMediaFile, type NormalizeMediaFileResult } from './media-normalization-runner.ts';

export function importDirectoryLocalMedia(sourcePath: string, name: string): Promise<LocalMediaImport> {
  return importLocalMedia(sourcePath, name);
}
export function normalizeDirectoryVideo(
  inputPath: string,
  publicSrc: string,
  signal: AbortSignal,
): Promise<NormalizeMediaFileResult> {
  const sourceName = basename(publicSrc);
  const outputPath = join(
    uploadDir(), `${basename(sourceName, extname(sourceName))}.normalized.mp4`,
  );
  return normalizeMediaFile({
    inputPath,
    publicSrc,
    outputPath,
    preserveInput: true,
    signal,
    publishR2: false,
    uploadsDirectory: uploadDir(),
  });
}


