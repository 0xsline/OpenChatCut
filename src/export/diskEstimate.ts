// How much free disk an export needs, checked before rendering starts. A 34-minute
// 4K export filled the disk at 81% (after 80 minutes): when the renderer cannot
// stream frames straight to the encoder (not enough free memory, e.g. 4K on an
// 8 GB Mac) it writes every frame to a temp folder first.

/** JPEG frame size per pixel. Measured 0.037 on a 4K screen recording; padded. */
export const FRAME_BYTES_PER_PIXEL = 0.045;
const AUDIO_BITRATE_BPS = 320_000;
const HEADROOM_BYTES = 1024 ** 3;

export interface ExportDiskEstimate {
  /** Temporary frame images (worst case: frames written to disk). */
  framesBytes: number;
  /** The finished file. */
  outputBytes: number;
  /** Frames + the rendered file + its download copy + headroom. */
  totalBytes: number;
}

export function estimateExportDiskBytes(input: {
  format: 'video' | 'audio';
  width: number;
  height: number;
  totalFrames: number;
  durationSeconds: number;
  videoBitrateBps: number;
}): ExportDiskEstimate {
  const video = input.format === 'video';
  const framesBytes = video ? input.width * input.height * FRAME_BYTES_PER_PIXEL * input.totalFrames : 0;
  const bitrate = (video ? input.videoBitrateBps : 0) + AUDIO_BITRATE_BPS;
  const outputBytes = (bitrate / 8) * Math.max(0, input.durationSeconds);
  // The server renders to a temp file, then the browser saves its own copy (Downloads,
  // usually the same disk).
  return { framesBytes, outputBytes, totalBytes: framesBytes + outputBytes * 2 + HEADROOM_BYTES };
}

export const gigabytes = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

export function insufficientDiskMessage(estimate: ExportDiskEstimate, freeBytes: number): string {
  return `Not enough free disk space for this export: it needs about ${gigabytes(estimate.totalBytes)} `
    + `(up to ${gigabytes(estimate.framesBytes)} of temporary frames, plus the ${gigabytes(estimate.outputBytes)} video and its download copy), `
    + `but only ${gigabytes(freeBytes)} is free. Free up space, or export at a lower resolution.`;
}
